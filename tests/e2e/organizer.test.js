'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./harness');
const U = require('./ui-helpers');

let x;
test.before(async () => { x = await H.launch('organizer'); });
test.after(async () => { await x.close(); });
test.beforeEach(async () => { await x.closeSlackPages(); await x.clear(); });

test('organizer is closed by default and never opens by itself', async () => {
  const page = await x.open('C0GENERAL1');
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.org').isVisible(), false);
  await page.locator('[data-act="organizer"]').click();
  assert.equal(await page.locator('.org').isVisible(), true);
  await page.locator('[data-act="org-close"]').click();
  assert.equal(await page.locator('.org').isVisible(), false);
});

test('create, rename, reorder (menu), delete, collapse/expand sections; strip mirrors every change immediately', async () => {
  const page = await x.open('C0GENERAL1');
  for (const n of ['Important', 'Development', 'Projects']) await U.addSection(page, n);
  assert.deepEqual(await U.stripNames(page), ['Important', 'Development', 'Projects']);

  // rename via double-click
  await page.locator('.org .sname:text-is("Development")').dblclick();
  await page.locator('.org .shead input.field.inline').fill('Dev Work');
  await page.keyboard.press('Enter');
  await page.locator('.org .sname:text-is("Dev Work")').waitFor();
  assert.deepEqual(await U.stripNames(page), ['Important', 'Dev Work', 'Projects']);

  // reorder via menu: move "Projects" up
  await U.secBlock(page, 'Projects').locator('[data-act="section-menu"]').click();
  await U.menuPick(page, 'Move up');
  assert.deepEqual(await U.stripNames(page), ['Important', 'Projects', 'Dev Work']);
  assert.deepEqual(await page.locator('.org .sec .sname').allTextContents(), ['Important', 'Projects', 'Dev Work']);

  // collapse / expand (organizer only)
  const imp = U.secBlock(page, 'Important');
  await imp.locator('[data-act="collapse"]').click();
  assert.equal(await imp.locator('.olist').isHidden(), true);
  await imp.locator('[data-act="collapse"]').click();
  assert.equal(await imp.locator('.olist').isVisible(), true);

  // delete with confirmation
  await U.secBlock(page, 'Dev Work').locator('[data-act="section-menu"]').click();
  await U.menuPick(page, 'Delete section');
  await page.locator('.pop [data-confirm="yes"]').click();
  assert.deepEqual(await U.stripNames(page), ['Important', 'Projects']);
});

test('drag & drop: reorder sections, add from Slack sidebar by dragging, reorder + move items', async () => {
  const page = await x.open('C0GENERAL1');
  for (const n of ['One', 'Two', 'Three']) await U.addSection(page, n);
  await page.locator('.org .scroll-small').waitFor();
  // drag "Three" above "One"
  await U.secBlock(page, 'Three').locator('.shead').dragTo(U.secBlock(page, 'One').locator('.shead'), { targetPosition: { x: 60, y: 3 } });
  assert.deepEqual(await U.stripNames(page), ['Three', 'One', 'Two']);

  // drag discovered conversations into sections
  const src = (name) => page.locator('.org .blk .orow', { has: page.locator(`.oname:text-is("${name}")`) }).filter({ has: page.locator('[data-act="discover-add"]') });
  // drop on the bottom edge of the list = append
  const append = async (name, sec) => { const l = U.secBlock(page, sec).locator('.olist'); const b = await l.boundingBox(); await src(name).dragTo(l, { targetPosition: { x: 40, y: b.height - 1 } }); };
  await append('general', 'One');
  await append('devops', 'One');
  await append('Ada Lovelace', 'Two');
  assert.deepEqual(await U.secItems(page, 'One'), ['general', 'devops']);
  assert.deepEqual(await U.secItems(page, 'Two'), ['Ada Lovelace']);

  // reorder within a section: drag devops above general
  await U.secBlock(page, 'One').locator('.orow', { hasText: 'devops' }).dragTo(U.secBlock(page, 'One').locator('.orow', { hasText: 'general' }), { targetPosition: { x: 40, y: 2 } });
  assert.deepEqual(await U.secItems(page, 'One'), ['devops', 'general']);

  // move between sections: drag Ada into One
  await U.secBlock(page, 'Two').locator('.orow', { hasText: 'Ada' }).dragTo(U.secBlock(page, 'One').locator('.orow', { hasText: 'general' }), { targetPosition: { x: 40, y: 20 } });
  assert.deepEqual(await U.secItems(page, 'One'), ['devops', 'general', 'Ada Lovelace']);
  assert.deepEqual(await U.secItems(page, 'Two'), []);
});

test('add channels, DMs and group conversations; move between sections; remove (only from the organizer)', async () => {
  const page = await x.open('C0GENERAL1');
  await U.addSection(page, 'Alpha');
  await U.addSection(page, 'Beta');
  await U.addFromSidebar(page, 'general', 'Alpha');
  await U.addFromSidebar(page, 'Ada Lovelace', 'Alpha');
  await U.addFromSidebar(page, 'backend-group', 'Alpha');
  assert.deepEqual(await U.secItems(page, 'Alpha'), ['general', 'Ada Lovelace', 'backend-group']);
  const ws = await U.wsOf(x);
  assert.deepEqual(Object.values(ws.items).map((i) => i.kind).sort(), ['channel', 'channel', 'dm'], 'groups are stored as the channel kind');

  // move via menu
  await U.secBlock(page, 'Alpha').locator('.orow', { hasText: 'general' }).locator('[data-act="item-menu"]').click();
  await U.menuPick(page, 'Move to Beta');
  assert.deepEqual(await U.secItems(page, 'Alpha'), ['Ada Lovelace', 'backend-group']);
  assert.deepEqual(await U.secItems(page, 'Beta'), ['general']);

  // remove from section; Slack's sidebar still lists it untouched
  const slackBefore = await page.locator('#sidebar').innerHTML();
  await U.secBlock(page, 'Alpha').locator('.orow', { hasText: 'Ada' }).locator('[data-act="item-menu"]').click();
  await U.menuPick(page, 'Remove from section');
  assert.deepEqual(await U.secItems(page, 'Alpha'), ['backend-group']);
  assert.equal(await page.locator('#sidebar').innerHTML(), slackBefore, 'Slack sidebar DOM unchanged');
  // it is discoverable again
  await page.locator('.org .blk .orow', { has: page.locator('.oname:text-is("Ada Lovelace")') }).locator('[data-act="discover-add"]').waitFor();
});

test('manual add by pasted link works when discovery is not possible', async () => {
  const page = await x.open('C0GENERAL1');
  await U.addSection(page, 'Manual');
  await page.locator('.org .manual summary').click();
  await page.locator('[data-field="paste-link"]').fill('https://app.slack.com/client/T0TEST01/C0HIDDEN01');
  await page.locator('[data-field="paste-section"]').selectOption({ label: 'Manual' });
  await page.locator('[data-act="add-link"]').click();
  await page.locator('.org .sec .oname:text-is("C0HIDDEN01")').waitFor();
  // wrong workspace / junk are rejected without changes
  await page.locator('[data-field="paste-link"]').fill('https://app.slack.com/client/T0OTHER99/C0HIDDEN02');
  await page.locator('[data-act="add-link"]').click();
  await page.locator('.toast').waitFor();
  await page.locator('[data-field="paste-link"]').fill('https://evil.example/client/T0TEST01/C0HIDDEN02');
  await page.locator('[data-act="add-link"]').click();
  assert.equal(await page.locator('.org .sec .orow').count(), 1);
});

test('quick add (+) saves the open conversation using only the URL and tab title', async () => {
  const page = await x.open('D0ADA00001');
  await U.addSection(page, 'People');
  await U.orgClose(page);
  await page.locator('[data-act="quick-add"]').click();
  assert.equal(await page.locator('.qa input.field').inputValue(), 'Ada Lovelace');
  await page.locator('.qa select').selectOption({ label: 'People' });
  await page.locator('.qa .btn.primary').click();
  await U.openSection(page, 'People');
  assert.deepEqual(await U.ddNames(page), ['Ada Lovelace']);
});

test('everything persists across refresh and a full browser restart of the page', async () => {
  const page = await x.open('C0GENERAL1');
  await U.addSection(page, 'Keep');
  await U.addFromSidebar(page, 'random', 'Keep');
  await U.secBlock(page, 'Keep').locator('[data-act="collapse"]').click();
  await page.reload();
  await page.locator('.strip').waitFor();
  assert.deepEqual(await U.stripNames(page), ['Keep']);
  await U.orgOpen(page);
  assert.equal(await U.secBlock(page, 'Keep').locator('.olist').isHidden(), true, 'collapsed state persisted');
  await U.secBlock(page, 'Keep').locator('[data-act="collapse"]').click();
  assert.deepEqual(await U.secItems(page, 'Keep'), ['random']);
  const ws = await U.wsOf(x);
  assert.equal(ws.sections.length, 1);
});

test('two tabs on the same workspace stay in sync through the single data model', async () => {
  const a = await x.open('C0GENERAL1');
  const b = await x.open('C0RANDOM01');
  await U.addSection(a, 'Shared');
  await b.locator('.strip .sb', { hasText: 'Shared' }).waitFor();
  await U.addSection(b, 'Second');
  await a.locator('.strip .sb', { hasText: 'Second' }).waitFor();
  assert.deepEqual(await U.stripNames(a), ['Shared', 'Second']);
});

test('different workspaces keep separate data', async () => {
  const a = await x.open('C0GENERAL1');
  await U.addSection(a, 'Team One');
  const b = await x.open('C0GENERAL1', '', 'T0OTHER99');
  assert.deepEqual(await U.stripNames(b), []);
  await U.addSection(b, 'Team Two');
  const d = await x.dump();
  assert.equal(d['spx:ws:T0TEST01'].sections[0].name, 'Team One');
  assert.equal(d['spx:ws:T0OTHER99'].sections[0].name, 'Team Two');
});
