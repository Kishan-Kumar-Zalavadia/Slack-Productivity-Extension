'use strict';
/* Small helpers that drive OUR UI the way a person would (clicks/typing in the strip and organizer). */
const H = require('./harness');

const stripNames = (page) => page.locator('.strip .sections .sb .sb-name').allTextContents();
const orgOpen = async (page) => {
  if (!(await page.locator('.org').isVisible())) await page.locator('[data-act="organizer"]').click();
  await page.locator('.org').waitFor({ state: 'visible' });
};
const orgClose = async (page) => { if (await page.locator('.org').isVisible()) await page.locator('[data-act="org-close"]').click(); };
async function addSection(page, name) {
  await orgOpen(page);
  await page.locator('[data-field="new-section"]').fill(name);
  await page.locator('[data-act="add-section"]').click();
  await page.locator(`.org .sec .sname:text-is("${name}")`).waitFor();
}
const secBlock = (page, name) => page.locator('.org .sec', { has: page.locator(`.sname:text-is("${name}")`) });
const secItems = (page, name) => secBlock(page, name).locator('.orow .oname').allTextContents();
async function menuPick(page, label) { await page.locator('.menu .mi', { hasText: label }).first().click(); }
// add a discovered conversation to a section through the menu alternative to drag & drop
async function addFromSidebar(page, convName, sectionName) {
  await orgOpen(page);
  const row = page.locator('.org .blk .orow', { has: page.locator(`.oname:text-is("${convName}")`) }).filter({ has: page.locator('[data-act="discover-add"]') });
  await row.locator('[data-act="discover-add"]').click();
  await menuPick(page, 'Add to ' + sectionName);
  await secBlock(page, sectionName).locator(`.oname:text-is("${convName}")`).waitFor();
}
const openSection = async (page, name) => { await page.locator('.strip .sb', { hasText: name }).first().click(); await page.locator('.dd').waitFor(); };
const ddNames = (page) => page.locator('.dd .ir .ir-name').allTextContents();
const store = (x) => x.dump();
const wsOf = async (x, team) => (await x.dump())[H.key(team)];
const path = (page) => page.evaluate(() => location.pathname);
const marker = (page) => page.evaluate(() => window.__loadMarker);

module.exports = { stripNames, orgOpen, orgClose, addSection, secBlock, secItems, menuPick, addFromSidebar, openSection, ddNames, store, wsOf, path, marker };
