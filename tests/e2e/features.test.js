'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./harness');
const U = require('./ui-helpers');
const { item, section, wsRecord } = H;

let x;
const seed = () => wsRecord(
  [section('s_imp00001', 'Important', ['C0GENERAL1', 'D0ADA00001', 'C0DEVOPS01']), section('s_two00001', 'Other', ['C0RANDOM01'])],
  { C0GENERAL1: item('C0GENERAL1', 'general'), D0ADA00001: item('D0ADA00001', 'Ada Lovelace'), C0DEVOPS01: item('C0DEVOPS01', 'devops'), C0RANDOM01: item('C0RANDOM01', 'random') }
);
const pinnedNames = (page) => page.locator('.strip .pins .chip .chip-name').allTextContents();
async function pinFromDropdown(page, sec, name) {
  await U.openSection(page, sec);
  await page.locator('.dd .ir', { hasText: name }).hover();
  await page.locator('.dd .ir', { hasText: name }).locator('.ir-more').click();
  await U.menuPick(page, 'Pin to quick access');
}

test.before(async () => { x = await H.launch('features'); });
test.after(async () => { await x.close(); });
test.beforeEach(async () => { await x.closeSlackPages(); await x.clear(); await x.seed(seed()); });

// ------------------------------------------------------------------ pinned
test('pinned: pin channel + DM, compact chips with star, distinct from sections, navigate without reload', async () => {
  const page = await x.open('C0RANDOM01');
  assert.equal(await page.locator('.strip .pins').isHidden(), true, 'no empty pinned area when nothing is pinned');
  await pinFromDropdown(page, 'Important', 'general');
  await pinFromDropdown(page, 'Important', 'Ada Lovelace');
  assert.deepEqual(await pinnedNames(page), ['general', 'Ada Lovelace']);
  assert.equal(await page.locator('.strip .pins .star svg').count(), 1);
  const pins = await page.locator('.strip .pins').boundingBox();
  assert.ok(pins.height <= 28 && pins.width < 420, 'compact');
  // sections keep their members (pin is additive)
  await U.openSection(page, 'Important');
  assert.deepEqual(await U.ddNames(page), ['general', 'Ada Lovelace', 'devops']);
  await page.keyboard.press('Escape');

  const marker = await U.marker(page);
  await page.locator('.strip .chip', { hasText: 'Ada Lovelace' }).click();
  await page.waitForFunction(() => location.pathname.endsWith('/D0ADA00001'));
  assert.equal(await U.marker(page), marker, 'no reload');
  assert.equal(page.__loads, 1);
  assert.equal(await page.locator('.strip .chip.current .chip-name').textContent(), 'Ada Lovelace');
});

test('pinned: reorder (strip menu + organizer drag), unpin, persist across reload', async () => {
  const page = await x.open('C0RANDOM01');
  for (const n of ['general', 'Ada Lovelace', 'devops']) await pinFromDropdown(page, 'Important', n);
  assert.deepEqual(await pinnedNames(page), ['general', 'Ada Lovelace', 'devops']);

  await page.locator('.strip .chip', { hasText: 'devops' }).click({ button: 'right' });
  await U.menuPick(page, 'Move left');
  assert.deepEqual(await pinnedNames(page), ['general', 'devops', 'Ada Lovelace']);

  await U.orgOpen(page);
  const rows = page.locator('.org .blk.pinned .orow');
  await rows.nth(2).dragTo(rows.nth(0), { targetPosition: { x: 40, y: 2 } });
  assert.deepEqual(await pinnedNames(page), ['Ada Lovelace', 'general', 'devops']);

  await page.reload();
  await page.locator('.strip .pins .chip').first().waitFor();
  assert.deepEqual(await pinnedNames(page), ['Ada Lovelace', 'general', 'devops']);

  await page.locator('.strip .chip', { hasText: 'general' }).click({ button: 'right' });
  await U.menuPick(page, 'Unpin');
  assert.deepEqual(await pinnedNames(page), ['Ada Lovelace', 'devops']);
  assert.deepEqual((await U.wsOf(x)).pinned, ['D0ADA00001', 'C0DEVOPS01']);
});

test('pinned: drag a Slack-sidebar conversation straight into Pinned; "menu" style collapses pins into one dropdown', async () => {
  const page = await x.open('C0RANDOM01');
  await U.orgOpen(page);
  const src = page.locator('.org .blk .orow', { has: page.locator('.oname:text-is("Grace Hopper")') }).filter({ has: page.locator('[data-act="discover-add"]') });
  await src.dragTo(page.locator('.org .blk.pinned .olist'));
  assert.deepEqual(await pinnedNames(page), ['Grace Hopper']);
  await x.seed({ 'spx:prefs': { v: 3, enabled: true, theme: 'auto', layoutMode: 'overlay', pinnedStyle: 'menu', allowReloadFallback: false } });
  await page.locator('.strip .pin-menu').waitFor();
  assert.equal(await page.locator('.strip .chip').count(), 0);
  await page.locator('.strip .pin-menu').click();
  assert.deepEqual(await U.ddNames(page), ['Grace Hopper']);
});

// ------------------------------------------------------------------ hide / collapse
test('hide / restore: only the extension UI changes; Slack, its sidebar and storage of Slack data are untouched', async () => {
  const page = await x.open('C0RANDOM01');
  const slack = () => page.evaluate(() => document.querySelector('.top').outerHTML + document.getElementById('sidebar').outerHTML + document.getElementById('pane').outerHTML + document.title);
  const slackBefore = await slack();
  const reqBefore = x.requests.length;

  await U.openSection(page, 'Important');
  await page.locator('.dd .ir', { hasText: 'devops' }).locator('.ir-more').evaluate((e) => e.click());
  await U.menuPick(page, 'Hide from bar');
  await page.locator('.toast', { hasText: 'Hidden from this bar only' }).waitFor();
  await U.openSection(page, 'Important');
  assert.deepEqual(await U.ddNames(page), ['general', 'Ada Lovelace']);
  await page.keyboard.press('Escape');

  await U.orgOpen(page);
  await page.locator('.org .hid summary').click();
  assert.deepEqual(await page.locator('.org .hid .orow .oname').allTextContents(), ['devops']);
  // hidden items are not offered again in the discovery list
  assert.equal(await page.locator('.org .blk .orow', { has: page.locator('.oname:text-is("devops")') }).filter({ has: page.locator('[data-act="discover-add"]') }).count(), 0);
  await page.locator('.org .hid [data-act="restore"]').click();
  await U.openSection(page, 'Important');
  assert.deepEqual(await U.ddNames(page), ['general', 'Ada Lovelace', 'devops']);

  assert.equal(await slack(), slackBefore, 'Slack DOM + title untouched');
  assert.deepEqual(x.requests.slice(reqBefore).filter((u) => !u.startsWith('chrome-extension://')), [], 'no network activity at all');
});

test('hide: Undo from the toast, hidden pins disappear from chips and return on restore', async () => {
  const page = await x.open('C0RANDOM01');
  await pinFromDropdown(page, 'Important', 'general');
  await U.openSection(page, 'Important');
  await page.locator('.dd .ir', { hasText: 'general' }).locator('.ir-more').evaluate((e) => e.click());
  await U.menuPick(page, 'Hide from bar');
  assert.deepEqual(await pinnedNames(page), []);
  await page.locator('.toast .toast-act').click();
  assert.deepEqual(await pinnedNames(page), ['general']);
});

// ------------------------------------------------------------------ colors & labels
test('colors & labels: assign, change, add, edit, remove; indicators on strip dropdown; persisted', async () => {
  const page = await x.open('C0RANDOM01');
  const edit = async () => {
    await U.openSection(page, 'Important');
    await page.locator('.dd .ir', { hasText: 'general' }).locator('.ir-more').evaluate((e) => e.click());
    await U.menuPick(page, 'Color & label');
    await page.locator('.style-ed').waitFor();
  };
  await edit();
  await page.locator('.style-ed .sw[data-color="red"]').click();
  await page.locator('.style-ed input.field').fill('Urgent');
  await page.locator('.style-ed .btn.primary').click();
  await U.openSection(page, 'Important');
  assert.equal(await page.locator('.dd .ir', { hasText: 'general' }).evaluate((e) => e.style.getPropertyValue('--c')), 'var(--c-red)');
  assert.equal(await page.locator('.dd .ir', { hasText: 'general' }).locator('.tag').textContent(), 'Urgent');
  await page.keyboard.press('Escape');

  // change color, edit label via preset
  await edit();
  await page.locator('.style-ed .sw[data-color="blue"]').click();
  await page.locator('.style-ed .chipbtn', { hasText: 'Development' }).click();
  await page.locator('.style-ed .btn.primary').click();
  let ws = await U.wsOf(x);
  assert.equal(ws.items.C0GENERAL1.color, 'blue');
  assert.equal(ws.items.C0GENERAL1.label, 'Development');

  // survives reload
  await page.reload();
  await page.locator('.strip').waitFor();
  await U.openSection(page, 'Important');
  assert.equal(await page.locator('.dd .ir', { hasText: 'general' }).locator('.tag').textContent(), 'Development');
  await page.keyboard.press('Escape');

  // remove label + color
  await edit();
  await page.locator('.style-ed .btn', { hasText: 'Clear label' }).click();
  await page.locator('.style-ed .sw[data-color="none"]').click();
  await page.locator('.style-ed .btn.primary').click();
  ws = await U.wsOf(x);
  assert.equal(ws.items.C0GENERAL1.label, '');
  assert.equal(ws.items.C0GENERAL1.color, null);
  await U.openSection(page, 'Important');
  assert.equal(await page.locator('.dd .ir', { hasText: 'general' }).locator('.tag').count(), 0);
});

test('colors: section color shows on the strip button and dropdown edge; hostile label text stays inert text', async () => {
  const page = await x.open('C0RANDOM01');
  await U.orgOpen(page);
  await U.secBlock(page, 'Important').locator('[data-act="section-color"]').click();
  await page.locator('.pop .sw[data-color="purple"]').click();
  assert.equal(await page.locator('.strip .sb', { hasText: 'Important' }).evaluate((e) => e.style.getPropertyValue('--c')), 'var(--c-purple)');
  assert.equal(await page.locator('.strip .sb', { hasText: 'Important' }).locator('.sb-dot').count(), 1);
  // hostile label
  await U.openSection(page, 'Important');
  await page.locator('.dd .ir', { hasText: 'general' }).locator('.ir-more').evaluate((e) => e.click());
  await U.menuPick(page, 'Color & label');
  await page.locator('.style-ed input.field').fill('<img src=x onerror="window.__pwn=1">');
  await page.locator('.style-ed .btn.primary').click();
  await U.openSection(page, 'Important');
  assert.equal(await page.locator('.dd .ir', { hasText: 'general' }).locator('img').count(), 0);
  assert.equal(await page.evaluate(() => window.__pwn), undefined);
  assert.match(await page.locator('.dd .ir', { hasText: 'general' }).locator('.tag').textContent(), /<img/);
});

// ------------------------------------------------------------------ regression: swatches must actually show their color
test('color swatches are VISIBLE (computed background is the real color, not transparent) in every picker', async () => {
  const page = await x.open('C0RANDOM01');
  const bg = (sel) => page.locator(sel).evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor));
  const distinct = (a) => new Set(a).size;
  // 1. section color from the organizer ⋯ menu -> "Color…"
  await U.orgOpen(page);
  await U.secBlock(page, 'Important').locator('[data-act="section-menu"]').click();
  await U.menuPick(page, 'Color');
  await page.locator('.pop .sw').first().waitFor();
  let colors = await bg('.pop .sw:not(.none)');
  assert.equal(colors.length, 9);
  assert.ok(colors.every((c) => c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent'), 'no transparent swatch: ' + colors);
  assert.equal(distinct(colors), 9, 'nine distinct colors');
  await page.keyboard.press('Escape');
  // 2. section color via the little dot button: the dot itself shows the chosen color afterwards
  await U.secBlock(page, 'Important').locator('[data-act="section-color"]').click();
  await page.locator('.pop .sw[data-color="blue"]').click();
  const dot = await U.secBlock(page, 'Important').locator('.sw-mini').evaluate((e) => getComputedStyle(e).backgroundColor);
  assert.notEqual(dot, 'rgba(0, 0, 0, 0)');
  // 3. conversation color + label editor
  await U.orgClose(page);
  await U.openSection(page, 'Important');
  await page.locator('.dd .ir', { hasText: 'general' }).locator('.ir-more').evaluate((e) => e.click());
  await U.menuPick(page, 'Color & label');
  await page.locator('.style-ed .sw').first().waitFor();
  colors = await bg('.style-ed .sw:not(.none)');
  assert.equal(distinct(colors), 9);
  assert.ok(colors.every((c) => c !== 'rgba(0, 0, 0, 0)'));
  // the "no color" swatch is a visible dashed ring, not an invisible box
  assert.match(await page.locator('.style-ed .sw.none').evaluate((e) => getComputedStyle(e).borderTopStyle), /dashed/);
  // buttons got their backgrounds back too (the same bug)
  assert.notEqual(await page.locator('.style-ed .btn.primary').evaluate((e) => getComputedStyle(e).backgroundColor), 'rgba(0, 0, 0, 0)');
});
