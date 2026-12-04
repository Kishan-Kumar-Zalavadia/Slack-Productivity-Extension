'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./harness');
const U = require('./ui-helpers');
const { item, section, wsRecord } = H;

let x;
const base = () => wsRecord(
  [
    section('s_imp00001', 'Important', ['C0GENERAL1', 'D0ADA00001'], { color: 'green' }),
    section('s_dev00001', 'Development', ['C0DEVOPS01', 'G0BACKEND1'], { color: 'blue' }),
    section('s_empty001', 'Meetings', []),
    section('s_per00001', 'Personal', ['C0RANDOM01']),
  ],
  {
    C0GENERAL1: item('C0GENERAL1', 'general', { color: 'red', label: 'Urgent' }),
    D0ADA00001: item('D0ADA00001', 'Ada Lovelace', { label: 'Follow up', color: 'yellow' }),
    C0DEVOPS01: item('C0DEVOPS01', 'devops'),
    G0BACKEND1: item('G0BACKEND1', 'backend-group', { color: 'purple' }),
    C0RANDOM01: item('C0RANDOM01', 'random'),
  }
);

test.before(async () => { x = await H.launch('strip'); });
test.after(async () => { await x.close(); });
test.beforeEach(async () => { await x.closeSlackPages(); await x.clear(); await x.seed(base()); });

test('every section appears in the organizer order; slim bookmark-bar geometry', async () => {
  const page = await x.open('C0GENERAL1');
  assert.deepEqual(await U.stripNames(page), ['Important', 'Development', 'Meetings', 'Personal']);
  const strip = await page.locator('.strip').boundingBox();
  assert.equal(strip.height, 28);
  assert.equal(strip.y, 0);
  // single row: every section button is on the same line, inside the strip
  const boxes = await page.locator('.strip .sb').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.top, r.bottom, r.left, r.right]; }));
  for (const b of boxes) { assert.ok(b[0] >= 0 && b[1] <= 28); }
  for (let i = 1; i < boxes.length; i++) assert.ok(boxes[i][2] >= boxes[i - 1][3] - 0.5, 'buttons do not overlap');
  // each has a subtle dropdown arrow
  assert.equal(await page.locator('.strip .sb .caret svg').count(), 4);
});

test('dropdown: opens directly below, shows names, labels and color indicators, compact', async () => {
  const page = await x.open('C0GENERAL1');
  await U.openSection(page, 'Important');
  const btn = await page.locator('.strip .sb', { hasText: 'Important' }).boundingBox();
  const dd = await page.locator('.dd').boundingBox();
  assert.ok(Math.abs(dd.x - btn.x) <= 2, 'left-aligned with its button');
  assert.ok(dd.y >= btn.y + btn.height - 1 && dd.y <= btn.y + btn.height + 4, 'directly below');
  assert.ok(dd.width <= 340 && dd.height < 120, 'compact');
  assert.deepEqual(await U.ddNames(page), ['general', 'Ada Lovelace']);
  assert.deepEqual(await page.locator('.dd .ir .tag').allTextContents(), ['Urgent', 'Follow up']);
  const dots = await page.locator('.dd .ir .dot').evaluateAll((els) => els.map((e) => e.classList.contains('nocolor')));
  assert.deepEqual(dots, [false, false]);
  const colors = await page.locator('.dd .ir').evaluateAll((els) => els.map((e) => e.style.getPropertyValue('--c')));
  assert.deepEqual(colors, ['var(--c-red)', 'var(--c-yellow)']);
  assert.equal(await page.locator('.dd .ir[data-kind="dm"] .kind').textContent(), '@');
  // an empty section says so, once, quietly
  await page.keyboard.press('Escape');
  await U.openSection(page, 'Meetings');
  assert.match(await page.locator('.dd .empty').textContent(), /Nothing here yet/);
});

test('clicking another section switches the dropdown; hover switches while open; toggling closes', async () => {
  const page = await x.open('C0GENERAL1');
  await U.openSection(page, 'Important');
  await page.locator('.strip .sb', { hasText: 'Development' }).click();
  assert.deepEqual(await U.ddNames(page), ['devops', 'backend-group']);
  assert.equal(await page.locator('.dd').count(), 1, 'only one dropdown at a time');
  await page.locator('.strip .sb', { hasText: 'Personal' }).hover();
  assert.deepEqual(await U.ddNames(page), ['random']);
  await page.locator('.strip .sb', { hasText: 'Personal' }).click();
  assert.deepEqual(await U.ddNames(page), ['random'], 'a click right after hover-switching keeps the dropdown open');
  await page.locator('.strip .sb', { hasText: 'Personal' }).click();
  assert.equal(await page.locator('.dd').count(), 0, 'clicking the open section again closes it');
  assert.equal(await page.locator('.strip .sb[aria-expanded="true"]').count(), 0);
});

test('clicking outside closes (and the click still reaches its target); Escape closes and is not leaked to Slack', async () => {
  const page = await x.open('C0GENERAL1');
  await U.openSection(page, 'Important');
  await page.locator('#pane-title').click();
  assert.equal(await page.locator('.dd').count(), 0);

  await U.openSection(page, 'Important');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.dd').count(), 0);
  assert.equal(await page.evaluate(() => window.__escSeen), 0, 'Slack never saw the Escape that only closed our dropdown');
  // with nothing of ours open, Escape belongs to Slack as usual
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => window.__escSeen), 1);

  // the strip's own buttons don't close-and-reopen weirdly: a click on a *different* open anchor works
  await U.openSection(page, 'Important');
  await page.locator('[data-act="info"]').click();
  assert.equal(await page.locator('.dd').count(), 0);
  assert.equal(await page.locator('.pop').count(), 1);
});

test('keyboard: arrows move between sections and items; Enter selects; Escape returns focus', async () => {
  const page = await x.open('C0RANDOM01');
  await page.locator('.strip .sb', { hasText: 'Important' }).focus();
  await page.keyboard.press('ArrowDown');
  await page.locator('.dd').waitFor();
  assert.equal(await page.evaluate(() => document.querySelector('slack-productivity-strip').shadowRoot.activeElement.dataset.conv), 'C0GENERAL1');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await U.ddNames(page), ['devops', 'backend-group']);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => location.pathname.endsWith('/C0DEVOPS01'));
  assert.equal(await page.locator('.dd').count(), 0);
});

test('close after selecting; current conversation is highlighted in dropdown and follows Slack-driven navigation', async () => {
  const page = await x.open('C0GENERAL1');
  await U.openSection(page, 'Important');
  assert.equal(await page.locator('.dd .ir.current .ir-name').textContent(), 'general');
  await page.locator('.dd .ir', { hasText: 'Ada Lovelace' }).click();
  assert.equal(await page.locator('.dd').count(), 0, 'dropdown closes after selection');
  await page.waitForFunction(() => location.pathname.endsWith('/D0ADA00001'));
  await U.openSection(page, 'Important');
  assert.equal(await page.locator('.dd .ir.current .ir-name').textContent(), 'Ada Lovelace');
  await page.keyboard.press('Escape');
  // Slack navigates on its own (not through us): the highlight still follows
  await page.locator('#slack-nav-general').click();
  await U.openSection(page, 'Important');
  assert.equal(await page.locator('.dd .ir.current .ir-name').textContent(), 'general');
});

test('overflow: 40 sections stay on one slim row, scroll smoothly, arrows + "all sections" menu, nothing overlaps or shrinks', async () => {
  const secs = []; const items = {};
  for (let i = 0; i < 40; i++) secs.push(section('s_sec' + String(10000 + i), 'Section number ' + (i + 1), []));
  await x.clear();
  await x.seed(wsRecord(secs, items));
  const page = await x.open('C0GENERAL1');
  assert.equal((await U.stripNames(page)).length, 40);
  assert.equal((await page.locator('.strip').boundingBox()).height, 28, 'strip height does not grow');
  await page.locator('.strip [aria-label="All sections"]').waitFor({ state: 'visible' });
  await page.locator('.strip [aria-label="Scroll sections right"]').waitFor({ state: 'visible' });
  assert.equal(await page.locator('.strip [aria-label="Scroll sections left"]').isVisible(), false);
  const m = await page.locator('.strip .sections').evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  assert.ok(m.sw > m.cw);
  // names are not squeezed: every label is fully visible inside its own button
  const truncated = await page.locator('.strip .sb .sb-name').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).length);
  assert.equal(truncated, 0, 'no label is truncated');
  const gaps = await page.locator('.strip .sb').evaluateAll((els) => els.slice(1).map((e, i) => e.getBoundingClientRect().left - els[i].getBoundingClientRect().right));
  assert.ok(gaps.every((g) => g >= -0.5), 'no overlapping buttons');
  // arrows scroll
  await page.locator('.strip [aria-label="Scroll sections right"]').click();
  await page.waitForFunction(() => document.querySelector('slack-productivity-strip').shadowRoot.querySelector('.sections').scrollLeft > 50);
  assert.equal(await page.locator('.strip [aria-label="Scroll sections left"]').isVisible(), true);
  // wheel scrolls horizontally
  const before = await page.locator('.strip .sections').evaluate((el) => el.scrollLeft);
  await page.locator('.strip .sections').hover();
  await page.mouse.wheel(0, 200);
  await page.waitForFunction((b) => document.querySelector('slack-productivity-strip').shadowRoot.querySelector('.sections').scrollLeft > b, before);
  // overflow menu lists every section and opens the chosen one
  await page.locator('.strip [aria-label="All sections"]').click();
  assert.equal(await page.locator('.menu .mi').count(), 40);
  await page.locator('.menu .mi', { hasText: 'Section number 33 ' }).click();
  await page.locator('.dd').waitFor();
  const dd = await page.locator('.dd').boundingBox();
  assert.ok(dd.y >= 26, 'dropdown sits below the strip');
});

test('no persistent warning banner: unrecognised sidebar stays quiet, details live behind the info icon', async () => {
  await x.clear();
  const page = await x.open('C0GENERAL1', 'nosidebar=1');
  await page.waitForTimeout(1200);
  const text = (await page.locator('.strip').innerText()).toLowerCase();
  assert.ok(!/couldn|recogni|warning|error|bookmark button/.test(text), 'strip text: ' + text);
  assert.equal(await page.locator('.toast').count(), 0);
  assert.equal(await page.locator('.pop').count(), 0);
  await page.locator('[data-act="info"]').click();
  const pop = (await page.locator('.pop').innerText());
  assert.match(pop, /Sidebar/);
  assert.match(pop, /never messages/i);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.pop').count(), 0);
  // manual path still works with no discovery
  await page.locator('[data-act="quick-add"]').click();
  await page.locator('.qa .btn.primary').waitFor();
});
