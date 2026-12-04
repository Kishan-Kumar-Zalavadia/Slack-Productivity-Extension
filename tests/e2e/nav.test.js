'use strict';
/*
 * Success criterion: switching conversations from the top strip must NOT trigger a full document reload.
 * Four independent signals are checked each time:
 *   1. window.__loadMarker (set once per document load by the mock page)   - must be unchanged
 *   2. performance.timeOrigin                                              - must be unchanged
 *   3. Playwright's page 'load' event count                                - must stay 1
 *   4. number of tabs/pages in the browser context                         - must not grow (no new tab)
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./harness');
const U = require('./ui-helpers');
const { item, section, wsRecord } = H;

let x;
const data = () => wsRecord(
  [
    section('s_imp00001', 'Important', ['C0GENERAL1', 'D0ADA00001', 'G0BACKEND1']),
    section('s_dev00001', 'Development', ['C0DEVOPS01', 'C0HIDDEN01', 'D0LINUS001']),
  ],
  {
    C0GENERAL1: item('C0GENERAL1', 'general'), D0ADA00001: item('D0ADA00001', 'Ada Lovelace'), G0BACKEND1: item('G0BACKEND1', 'backend-group'),
    C0DEVOPS01: item('C0DEVOPS01', 'devops'), C0HIDDEN01: item('C0HIDDEN01', 'not-in-sidebar'), D0LINUS001: item('D0LINUS001', 'Linus Torvalds'),
  },
  ['C0RANDOM01'].length ? [] : []
);

async function fingerprint(page) {
  return page.evaluate(() => ({ marker: window.__loadMarker, origin: performance.timeOrigin, navEntries: performance.getEntriesByType('navigation').length, path: location.pathname }));
}
async function assertNoReload(page, before, tabsBefore) {
  const after = await fingerprint(page);
  assert.equal(after.marker, before.marker, 'document was not reloaded (marker)');
  assert.equal(after.origin, before.origin, 'document was not reloaded (timeOrigin)');
  assert.equal(page.__loads, 1, 'only the initial load event ever fired');
  assert.equal(x.ctx.pages().filter((p) => p.url().startsWith('https://app.slack.com')).length, tabsBefore, 'no new tab');
}
const slackTabs = () => x.ctx.pages().filter((p) => p.url().startsWith('https://app.slack.com')).length;
const go = async (page, section, name) => { await U.openSection(page, section); await page.locator('.dd .ir', { hasText: name }).first().click(); };
const titleOf = (page) => page.locator('#pane-title').textContent();

test.before(async () => { x = await H.launch('nav'); });
test.after(async () => { await x.close(); });
test.beforeEach(async () => { await x.closeSlackPages(); await x.clear(); await x.seed(data()); });

test('channel -> DM -> group -> channel: in-app navigation, no reload, no new tab, Slack state intact', async () => {
  const page = await x.open('C0GENERAL1');
  const before = await fingerprint(page);
  const tabs = slackTabs();
  await page.evaluate(() => { window.__sentinel = 'still-here'; document.getElementById('pane').dataset.keep = 'yes'; });

  await go(page, 'Important', 'Ada Lovelace');
  await page.waitForFunction(() => location.pathname.endsWith('/D0ADA00001'));
  assert.equal(await titleOf(page), 'Ada Lovelace');
  await go(page, 'Important', 'backend-group');
  await page.waitForFunction(() => location.pathname.endsWith('/G0BACKEND1'));
  assert.equal(await titleOf(page), 'backend-group');
  await go(page, 'Development', 'devops');
  await page.waitForFunction(() => location.pathname.endsWith('/C0DEVOPS01'));
  await go(page, 'Development', 'Linus Torvalds');
  await page.waitForFunction(() => location.pathname.endsWith('/D0LINUS001'));
  await go(page, 'Important', 'general');
  await page.waitForFunction(() => location.pathname.endsWith('/C0GENERAL1'));

  await assertNoReload(page, before, tabs);
  assert.equal(await page.evaluate(() => window.__sentinel), 'still-here', 'page JS state survived (no restart)');
  assert.equal(page.__errors.length, 0, page.__errors.join('|'));
});

test('the strip stays put across Slack route changes (no flicker / re-mount)', async () => {
  const page = await x.open('C0GENERAL1');
  const stripId = await page.evaluate(() => { const el = document.querySelector('slack-productivity-strip').shadowRoot.querySelector('.strip'); el.dataset.probe = 'same-node'; return 1; });
  void stripId;
  await go(page, 'Important', 'Ada Lovelace');
  await page.waitForFunction(() => location.pathname.endsWith('/D0ADA00001'));
  await page.locator('#slack-nav-general').click();
  await page.goBack();
  await page.waitForFunction(() => location.pathname.endsWith('/D0ADA00001'));
  assert.equal(await page.locator('.strip[data-probe="same-node"]').count(), 1, 'the very same strip element survived every route change');
  assert.equal(await page.locator('slack-productivity-strip').count(), 1, 'exactly one host element');
});

test('browser back/forward and Slack-driven navigation keep working; highlight follows', async () => {
  const page = await x.open('C0GENERAL1');
  const before = await fingerprint(page);
  const tabs = slackTabs();
  await go(page, 'Important', 'Ada Lovelace');
  await page.waitForFunction(() => location.pathname.endsWith('/D0ADA00001'));
  await page.goBack();
  await page.waitForFunction(() => location.pathname.endsWith('/C0GENERAL1'));
  assert.equal(await titleOf(page), 'general');
  await page.goForward();
  await page.waitForFunction(() => location.pathname.endsWith('/D0ADA00001'));
  // Slack's own sidebar still navigates normally
  await page.locator('#sidebar a[href$="C0DEVOPS01"]').click();
  await page.waitForFunction(() => location.pathname.endsWith('/C0DEVOPS01'));
  await U.openSection(page, 'Development');
  assert.equal(await page.locator('.dd .ir.current .ir-name').textContent(), 'devops');
  await assertNoReload(page, before, tabs);
});

test('already-open conversation: no-op, no reload', async () => {
  const page = await x.open('C0GENERAL1');
  const before = await fingerprint(page);
  await go(page, 'Important', 'general');
  assert.equal(await page.locator('.toast').count(), 0);
  await assertNoReload(page, before, slackTabs());
});

test('uses Slack\'s own sidebar link: exactly one click on Slack\'s anchor, never an extra navigation', async () => {
  const page = await x.open('C0GENERAL1');
  await page.evaluate(() => { window.__clicks = []; document.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('a'); window.__clicks.push({ href: a && a.getAttribute('href'), trusted: e.isTrusted }); }, true); });
  await go(page, 'Important', 'Ada Lovelace');
  await page.waitForFunction(() => location.pathname.endsWith('/D0ADA00001'));
  const clicks = await page.evaluate(() => window.__clicks.filter((c) => c.href));
  assert.deepEqual(clicks, [{ href: '/client/T0TEST01/D0ADA00001', trusted: false }]);
});

test('survives Slack re-rendering its sidebar (cached links go stale)', async () => {
  const page = await x.open('C0GENERAL1');
  const before = await fingerprint(page);
  await go(page, 'Important', 'Ada Lovelace');
  await page.waitForFunction(() => location.pathname.endsWith('/D0ADA00001'));
  await page.locator('#rerender').click();            // every sidebar node is replaced
  await page.waitForTimeout(600);
  await go(page, 'Development', 'Linus Torvalds');
  await page.waitForFunction(() => location.pathname.endsWith('/D0LINUS001'));
  await assertNoReload(page, before, slackTabs());
});

test('delayed initialisation: a click before Slack\'s sidebar exists does not wait - the page load starts at once and lands on the conversation', async () => {
  const page = await x.open('C0GENERAL1', 'delay=1800');
  assert.deepEqual(await U.stripNames(page), ['Important', 'Development']);
  const m = await U.marker(page);
  const t0 = Date.now();
  await go(page, 'Important', 'Ada Lovelace');            // the sidebar does not exist yet at this moment
  await page.waitForFunction((v) => window.__loadMarker !== v, m, { timeout: 8000 });
  assert.ok(Date.now() - t0 < 900, 'load started without waiting: ' + (Date.now() - t0) + ' ms');
  await page.waitForFunction(() => location.pathname.endsWith('/D0ADA00001'));
});

test('FAIL-SAFE (fallback switched off): conversation Slack is not rendering -> explanatory toast, URL unchanged, NO reload', async () => {
  await x.seed({ 'spx:prefs': { v: 3, enabled: true, theme: 'auto', layoutMode: 'overlay', pinnedStyle: 'chips', softNav: false, allowReloadFallback: false } });
  const page = await x.open('C0GENERAL1');
  const before = await fingerprint(page);
  await go(page, 'Development', 'not-in-sidebar');
  await page.locator('.toast').waitFor();
  assert.match(await page.locator('.toast').textContent(), /isn.t listing that conversation/);
  const after = await fingerprint(page);
  assert.equal(after.path, before.path);
  await assertNoReload(page, before, slackTabs());
});

test('FAIL-SAFE (fallback switched off): if Slack does not handle the click, the browser default (full page load) is cancelled', async () => {
  await x.seed({ 'spx:prefs': { v: 3, enabled: true, theme: 'auto', layoutMode: 'overlay', pinnedStyle: 'chips', softNav: false, allowReloadFallback: false } });
  const page = await x.open('C0GENERAL1', 'norouter=1');
  await page.waitForTimeout(500);
  const before = await fingerprint(page);
  await go(page, 'Important', 'Ada Lovelace');
  await page.locator('.toast').waitFor({ timeout: 5000 });
  await page.waitForTimeout(800);
  const after = await fingerprint(page);
  assert.equal(after.path, before.path, 'URL unchanged');
  await assertNoReload(page, before, slackTabs());
});

test('FALLBACK: if Slack ignores the in-app URL change, the page loads the URL (page loads its URL) - lands on the right conversation', async () => {
  const page = await x.open('C0GENERAL1', 'nopop=1');
  const before = await fingerprint(page);
  await go(page, 'Development', 'not-in-sidebar');
  await page.waitForFunction(() => location.pathname.endsWith('/C0HIDDEN01') && window.__loadMarker !== undefined, null, { timeout: 8000 });
  await page.locator('.strip').waitFor();
  await page.waitForFunction(() => document.getElementById('pane-title') && document.getElementById('pane-title').textContent === 'not-in-sidebar');
  const after = await fingerprint(page);
  assert.notEqual(after.marker, before.marker, 'the fallback is a full load (the only case where that happens)');
  assert.equal(await page.locator('.toast').count(), 0, 'no error message');
  // the strip is back and still works after the load
  assert.deepEqual(await U.stripNames(page), ['Important', 'Development']);
  const m2 = await U.marker(page);
  await go(page, 'Important', 'Ada Lovelace');
  await page.waitForFunction(() => location.pathname.endsWith('/D0ADA00001'));
  assert.equal(await U.marker(page), m2, 'listed conversations still navigate in-app after the reload');
});

test('FALLBACK: if Slack ignores our click, the conversation still opens, never a dead click', async () => {
  const page = await x.open('C0GENERAL1', 'norouter=1&nopop=1');
  await page.waitForTimeout(500);
  await go(page, 'Important', 'Ada Lovelace');
  await page.waitForFunction(() => location.pathname.endsWith('/D0ADA00001'), null, { timeout: 8000 });
  await page.waitForFunction(() => document.getElementById('pane-title').textContent === 'Ada Lovelace');
});

test('listed conversations never reload even with the fallback enabled (in-app click wins)', async () => {
  const page = await x.open('C0GENERAL1');
  const before = await fingerprint(page);
  await go(page, 'Important', 'Ada Lovelace');
  await page.waitForFunction(() => location.pathname.endsWith('/D0ADA00001'));
  await go(page, 'Development', 'devops');
  await page.waitForFunction(() => location.pathname.endsWith('/C0DEVOPS01'));
  await assertNoReload(page, before, slackTabs());
});

test('Enterprise-style URL keeps its shape when the fallback builds a URL (soft switch off, reload path)', async () => {
  await x.seed({ 'spx:prefs': { v: 3, enabled: true, theme: 'auto', layoutMode: 'overlay', pinnedStyle: 'chips', softNav: false, allowReloadFallback: true } });
  await x.seed(wsRecord([section('s_imp00001', 'Important', ['C0HIDDEN01'])], { C0HIDDEN01: item('C0HIDDEN01', 'not-in-sidebar') }, [], 'T0TEST01'));
  const page = await x.ctx.newPage();
  await page.goto('https://app.slack.com/client/E0ENTERPR1/T0TEST01/C0GENERAL1');
  await page.locator('.strip').waitFor();
  await go(page, 'Important', 'not-in-sidebar');
  await page.waitForFunction(() => location.pathname === '/client/E0ENTERPR1/T0TEST01/C0HIDDEN01', null, { timeout: 8000 });
});

// ---------------- fast in-app switching (conversation Slack is not listing) ----------------
test('FAST: an unlisted conversation opens in-app (no reload) in well under 1 second', async () => {
  await x.seed({ 'spx:prefs': { v: 3, enabled: true, theme: 'auto', layoutMode: 'overlay', pinnedStyle: 'chips', softNav: true, allowReloadFallback: true } });
  const page = await x.open('C0GENERAL1');
  const before = await fingerprint(page);
  const tabs = slackTabs();
  await U.openSection(page, 'Development');
  const t0 = Date.now();
  await page.locator('.dd .ir', { hasText: 'not-in-sidebar' }).first().click();
  await page.waitForFunction(() => document.getElementById('pane-title').textContent === 'not-in-sidebar', null, { timeout: 5000 });
  const ms = Date.now() - t0;
  assert.ok(ms < 1000, 'switched in ' + ms + ' ms');
  assert.equal(await page.evaluate(() => location.pathname.endsWith('/C0HIDDEN01')), true);
  await assertNoReload(page, before, tabs);
  assert.equal(await page.locator('.toast').count(), 0);
  console.log('      unlisted conversation switch: ' + ms + ' ms (mock Slack)');
});

test('FAST: works even when the sidebar link click is ignored (router only reacts to the URL)', async () => {
  await x.seed({ 'spx:prefs': { v: 3, enabled: true, theme: 'auto', layoutMode: 'overlay', pinnedStyle: 'chips', softNav: true, allowReloadFallback: true } });
  const page = await x.open('C0GENERAL1', 'norouter=1');
  await page.waitForTimeout(400);
  const before = await fingerprint(page);
  const tabs = slackTabs();
  const t0 = Date.now();
  await go(page, 'Important', 'Ada Lovelace');
  await page.waitForFunction(() => location.pathname.endsWith('/D0ADA00001'), null, { timeout: 5000 });
  assert.ok(Date.now() - t0 < 2500);
  await assertNoReload(page, before, tabs);
});

test('FAST: browser Back after an in-app switch returns to the previous conversation without reload', async () => {
  await x.seed({ 'spx:prefs': { v: 3, enabled: true, theme: 'auto', layoutMode: 'overlay', pinnedStyle: 'chips', softNav: true, allowReloadFallback: true } });
  const page = await x.open('C0GENERAL1');
  const before = await fingerprint(page);
  await go(page, 'Development', 'not-in-sidebar');
  await page.waitForFunction(() => location.pathname.endsWith('/C0HIDDEN01'));
  await page.goBack();
  await page.waitForFunction(() => location.pathname.endsWith('/C0GENERAL1'));
  await assertNoReload(page, before, slackTabs());
});

test('FAST -> FALLBACK: a Slack that ignores the URL change is detected and the page loads the URL; after repeated failures soft switching is skipped', async () => {
  await x.seed({ 'spx:prefs': { v: 3, enabled: true, theme: 'auto', layoutMode: 'overlay', pinnedStyle: 'chips', softNav: true, allowReloadFallback: true } });
  const page = await x.open('C0GENERAL1', 'nopop=1');
  await go(page, 'Development', 'not-in-sidebar');
  await page.waitForFunction(() => location.pathname.endsWith('/C0HIDDEN01') && document.getElementById('pane-title').textContent === 'not-in-sidebar', null, { timeout: 8000 });
  // second failure
  await page.locator('.strip').waitFor();
  await go(page, 'Development', 'devops'); // listed -> sidebar click, not a soft attempt
  await page.waitForFunction(() => location.pathname.endsWith('/C0DEVOPS01'));
  const p2 = await x.open('C0GENERAL1', 'nopop=1');
  await go(p2, 'Development', 'not-in-sidebar');
  const m2 = await U.marker(p2);
  await p2.waitForFunction((m) => window.__loadMarker !== m, m2, { timeout: 8000 }); // the page load that follows the failed attempt
  const stats = (await x.dump())['spx:navstats'];
  assert.equal(stats.fail >= 2 && stats.ok === 0, true, 'two failures remembered: ' + JSON.stringify(stats));
  // now a third attempt must go straight to the page load (no waiting for a soft attempt)
  const p3 = await x.open('C0GENERAL1', 'nopop=1');
  const m3 = await U.marker(p3);
  const t0 = Date.now();
  await go(p3, 'Development', 'not-in-sidebar');
  await p3.waitForFunction((m) => window.__loadMarker !== m, m3, { timeout: 8000 });
  assert.ok(Date.now() - t0 < 1100, 'no soft attempt wasted: ' + (Date.now() - t0) + ' ms');
});

test('DEFAULT (fast switch off): goes straight to the page load', async () => {
  await x.seed({ 'spx:prefs': { v: 3, enabled: true, theme: 'auto', layoutMode: 'overlay', pinnedStyle: 'chips', softNav: false, allowReloadFallback: true } });
  const page = await x.open('C0GENERAL1');
  const before = await fingerprint(page);
  await go(page, 'Development', 'not-in-sidebar');
  await page.waitForFunction(() => location.pathname.endsWith('/C0HIDDEN01') && document.getElementById('pane-title').textContent === 'not-in-sidebar', null, { timeout: 8000 });
  assert.notEqual((await fingerprint(page)).marker, before.marker, 'reloaded');
});

test('FAST: with both switches off nothing is pushed to history and nothing reloads', async () => {
  await x.seed({ 'spx:prefs': { v: 3, enabled: true, theme: 'auto', layoutMode: 'overlay', pinnedStyle: 'chips', softNav: false, allowReloadFallback: false } });
  const page = await x.open('C0GENERAL1');
  const len = await page.evaluate(() => history.length);
  await go(page, 'Development', 'not-in-sidebar');
  await page.locator('.toast').waitFor();
  assert.equal(await page.evaluate(() => history.length), len);
});

test('navigation does not read, mark, or change anything else: Slack DOM outside our host is untouched', async () => {
  const page = await x.open('C0GENERAL1');
  const snap = () => page.evaluate(() => document.getElementById('sidebar').outerHTML + document.querySelector('.top').outerHTML);
  const before = await snap();
  await go(page, 'Important', 'Ada Lovelace');
  await page.waitForFunction(() => location.pathname.endsWith('/D0ADA00001'));
  // only Slack's own router re-rendered the active class; compare with a pure-Slack navigation to the same place
  const viaStrip = await snap();
  await page.locator('#slack-nav-general').click();
  await page.locator('#sidebar a[href$="D0ADA00001"]').click();
  await page.waitForFunction(() => location.pathname.endsWith('/D0ADA00001'));
  const viaSlack = await snap();
  assert.equal(viaStrip, viaSlack, 'identical DOM whether navigated by the strip or by Slack itself');
  assert.notEqual(before, viaStrip);
});

test('INSTANT RELOAD: default settings, an unlisted conversation starts loading right away (no waiting before the page load)', async () => {
  const page = await x.open('C0GENERAL1');
  const m = await U.marker(page);
  await U.openSection(page, 'Development');
  const t0 = Date.now();
  await page.locator('.dd .ir', { hasText: 'not-in-sidebar' }).first().click();
  await page.waitForFunction((v) => window.__loadMarker !== v, m, { timeout: 8000 });
  const ms = Date.now() - t0;
  assert.ok(ms < 700, 'page load started/finished after ' + ms + ' ms');
  console.log('      click -> new page: ' + ms + ' ms (mock)');
});

test('INSTANT RELOAD every time: repeated clicks on unlisted conversations, each right after a fresh page load, never wait', async () => {
  await x.seed(wsRecord(
    [section('s_a0000001', 'Away', ['C0HIDDEN01', 'C0HIDDEN02'])],
    { C0HIDDEN01: item('C0HIDDEN01', 'hidden-one'), C0HIDDEN02: item('C0HIDDEN02', 'hidden-two') }, []));
  const page = await x.open('C0GENERAL1');
  for (const [i, name] of ['hidden-one', 'hidden-two', 'hidden-one', 'hidden-two'].entries()) {
    const m = await U.marker(page);
    const t0 = Date.now();
    await U.openSection(page, 'Away');
    await page.locator('.dd .ir', { hasText: name }).first().click();
    await page.waitForFunction((v) => window.__loadMarker !== v, m, { timeout: 8000 });
    const ms = Date.now() - t0;
    assert.ok(ms < 900, 'click ' + (i + 1) + ': ' + ms + ' ms');
    await page.locator('.strip').waitFor(); // fresh document: click again immediately
  }
});
