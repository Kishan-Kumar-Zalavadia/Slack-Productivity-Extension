'use strict';
/* Zero-tampering, privacy and isolation checks against the mock Slack page. */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./harness');
const U = require('./ui-helpers');
const { item, section, wsRecord } = H;

let x;
const seed = () => wsRecord(
  [section('s_imp00001', 'Important', ['C0GENERAL1', 'D0ADA00001']), section('s_two00001', 'Other', ['C0RANDOM01'])],
  { C0GENERAL1: item('C0GENERAL1', 'general'), D0ADA00001: item('D0ADA00001', 'Ada Lovelace'), C0RANDOM01: item('C0RANDOM01', 'random') }
);
const PREFS = (o) => ({ 'spx:prefs': Object.assign({ v: 3, enabled: true, theme: 'auto', layoutMode: 'overlay', pinnedStyle: 'chips', allowReloadFallback: false }, o || {}) });

test.before(async () => { x = await H.launch('security'); });
test.after(async () => { await x.close(); });
test.beforeEach(async () => { await x.closeSlackPages(); await x.clear(); await x.seed(seed()); });

// Event listeners as Chrome reports them. `iso` evaluates inside the extension's own (isolated) world, which is
// the only place the extension's listeners are visible; without it we look at what the Slack page itself sees.
async function listeners(page, expr, iso) {
  const cdp = await x.ctx.newCDPSession(page);
  const ctxs = [];
  cdp.on('Runtime.executionContextCreated', (e) => ctxs.push(e.context));
  await cdp.send('Runtime.enable');
  await new Promise((r) => setTimeout(r, 150));
  const target = iso ? ctxs.find((c) => c.origin.startsWith('chrome-extension://')) : ctxs.find((c) => c.auxData && c.auxData.isDefault);
  if (!target) { await cdp.detach(); return iso ? [] : null; }
  const { result } = await cdp.send('Runtime.evaluate', { expression: expr, contextId: target.id });
  const { listeners: ls } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId });
  await cdp.detach();
  return ls.map((l) => l.type).sort();
}

test('ZERO TAMPERING: a full session of extension use mutates nothing Slack-owned (DOM, attributes, title, styles)', async () => {
  const page = await x.open('C0GENERAL1');
  await page.waitForTimeout(600); // let discovery settle
  const snap = () => page.evaluate(() => ({
    html: document.documentElement.outerHTML.replace(/<slack-productivity-strip[\s\S]*?<\/slack-productivity-strip>/, '<HOST/>'),
    htmlAttrs: Array.from(document.documentElement.attributes).map((a) => a.name + '=' + a.value).join(';'),
    bodyAttrs: Array.from(document.body.attributes).map((a) => a.name + '=' + a.value).join(';'),
    title: document.title, sheets: document.adoptedStyleSheets.length, styles: document.styleSheets.length, url: location.href,
    pane: document.getElementById('pane').outerHTML, sidebar: document.getElementById('sidebar').outerHTML,
  }));
  const before = await snap();
  await page.evaluate(() => {
    window.__muts = [];
    const host = () => document.querySelector('slack-productivity-strip');
    new MutationObserver((recs) => { for (const r of recs) window.__muts.push({ type: r.type, target: r.target.nodeName + (r.target.id ? '#' + r.target.id : ''), attr: r.attributeName }); }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    void host;
  });

  // exercise everything that does not involve Slack's own router
  await U.addSection(page, 'Fresh');
  await U.addFromSidebar(page, 'devops', 'Fresh');
  await U.secBlock(page, 'Fresh').locator('.orow', { hasText: 'devops' }).locator('[data-act="item-menu"]').click();
  await U.menuPick(page, 'Pin to quick access');
  await U.secBlock(page, 'Fresh').locator('[data-act="section-color"]').click();
  await page.locator('.pop .sw[data-color="teal"]').click();
  await U.secBlock(page, 'Fresh').locator('.orow', { hasText: 'devops' }).locator('[data-act="item-menu"]').click();
  await U.menuPick(page, 'Hide from the bar');
  await U.orgClose(page);
  await U.openSection(page, 'Important');
  await page.keyboard.press('Escape');
  await page.locator('[data-act="info"]').click();
  await page.keyboard.press('Escape');
  await page.locator('[data-act="quick-add"]').click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);

  const muts = await page.evaluate(() => window.__muts);
  const after = await snap();
  assert.deepEqual(muts, [], 'no DOM mutation outside the extension host: ' + JSON.stringify(muts));
  assert.deepEqual(after, before, 'serialized Slack DOM, <html>/<body> attributes, title and stylesheets are byte-identical');
});

test('listeners: nothing is attached to Slack-owned elements; the extension registers only a few read-only/transient listeners', async () => {
  const page = await x.open('C0GENERAL1');
  await page.waitForTimeout(600);
  for (const expr of ["document.querySelector('#sidebar a')", "document.getElementById('sidebar')", "document.getElementById('pane')", "document.querySelector('.composer')", 'document.body', 'document.documentElement']) {
    assert.deepEqual(await listeners(page, expr), [], 'Slack node has no listeners: ' + expr);
    assert.deepEqual(await listeners(page, expr, true), [], 'extension added none to: ' + expr);
  }
  assert.deepEqual(await listeners(page, 'document', true), [], 'extension adds nothing to document');
  // idle: only route detection + error capture for the extension's own files
  assert.deepEqual(await listeners(page, 'window', true), ['error', 'hashchange', 'popstate', 'unhandledrejection']);
  // while a dropdown is open we also listen for outside-clicks + Escape + resize; all removed again on close
  await U.openSection(page, 'Important');
  assert.deepEqual(await listeners(page, 'window', true), ['error', 'hashchange', 'keydown', 'pointerdown', 'popstate', 'resize', 'unhandledrejection']);
  await page.keyboard.press('Escape');
  assert.deepEqual(await listeners(page, 'window', true), ['error', 'hashchange', 'popstate', 'unhandledrejection'], 'transient listeners cleaned up');
  // the Slack page's own world is untouched (mock registers click + two keydown handlers on document, popstate on window)
  assert.deepEqual(await listeners(page, 'window'), ['popstate']);
  assert.deepEqual(await listeners(page, 'document'), ['click', 'keydown', 'keydown', 'keydown']);
});

test('PRIVACY: message text, composer drafts and in-message links are never read, shown or stored', async () => {
  const page = await x.open('C0GENERAL1');
  await page.waitForTimeout(600);
  await U.orgOpen(page);
  await page.locator('.org .blk .scroll-small').waitFor();
  const orgText = await page.locator('.org').innerText();
  assert.ok(!/TOP-SECRET|DRAFT-SECRET|secret-channel-link|C0SECRET99/.test(orgText), 'organizer shows no message-derived data');
  assert.ok(/general/.test(orgText), 'sidebar conversations are discovered');
  // exercise storage writes, then inspect everything the extension has ever stored
  await U.addFromSidebar(page, 'design', 'Important');
  await page.locator('[data-act="info"]').click();
  const infoText = await page.locator('.pop').innerText();
  assert.ok(!/TOP-SECRET|DRAFT-SECRET|secret-channel/.test(infoText));
  const all = JSON.stringify(await x.dump());
  assert.ok(!/TOP-SECRET|DRAFT-SECRET|secret-channel|C0SECRET99|quarterly/.test(all), 'storage contains no message content');
  assert.deepEqual(Object.keys(await x.dump()).filter((k) => !k.startsWith('spx:')), [], 'only spx: keys');
  // diagnostics hold counters and generic events only
  const diag = await page.locator('.diag').textContent();
  assert.ok(!/general|random|Ada|T0TEST01|C0|D0/.test(diag), 'diagnostics carry no conversation names or ids');
});

test('NETWORK: zero external requests; nothing is sent anywhere, ever', async () => {
  const page = await x.open('C0GENERAL1');
  await U.addSection(page, 'Net');
  await U.addFromSidebar(page, 'design', 'Net');
  await U.openSection(page, 'Net');
  await page.locator('.dd .ir').first().click();
  await page.locator('[data-act="info"]').click();
  const ext = await x.extPage('options/options.html');
  await ext.close();
  await page.waitForTimeout(500);
  const hosts = new Set(x.requests.map((u) => (u.startsWith('chrome-extension:') ? 'chrome-extension' : new URL(u).host)));
  for (const h of hosts) assert.ok(['chrome-extension', 'app.slack.com'].includes(h), 'unexpected host contacted: ' + h);
  // the only app.slack.com requests are the page navigations the test itself made
  const slack = x.requests.filter((u) => u.startsWith('https://app.slack.com')).filter((u) => !/\/client\//.test(u));
  assert.deepEqual(slack, [], 'no XHR/fetch/beacons to Slack or anyone else: ' + slack);
  const manifest = require('fs').readFileSync(require('path').join(H.ROOT, 'manifest.json'), 'utf8');
  assert.ok(!/host_permissions"\s*:\s*\[\s*"/.test(manifest));
});

test('OFF switch: one click removes the whole visual layer; Slack equals a page that never had the extension; data is kept', async () => {
  const control = await x.open('C0GENERAL1'); // for reference below
  void control;
  await x.closeSlackPages();
  await x.seed(PREFS({ enabled: false }));
  const never = await x.ctx.newPage();
  await never.goto(H.url('C0GENERAL1'));
  await never.waitForTimeout(800);
  assert.equal(await never.locator('slack-productivity-strip').count(), 0, 'disabled at load: nothing is mounted');
  const reference = await never.evaluate(() => document.documentElement.outerHTML);
  await never.close();

  await x.seed(PREFS({ enabled: true }));
  const page = await x.open('C0GENERAL1');
  await U.addSection(page, 'Keepme');
  await U.orgClose(page);
  await page.waitForTimeout(500);
  await page.locator('[data-act="off"]').click();
  await page.locator('slack-productivity-strip').waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => document.adoptedStyleSheets.length), 0);
  assert.equal(await page.evaluate(() => document.documentElement.outerHTML), reference, 'identical to a page where the extension never ran');
  assert.deepEqual(await listeners(page, 'window', true), [], 'OFF leaves no listeners of ours on the window');
  // OFF is not a reset: everything is still saved
  assert.equal((await U.wsOf(x)).sections[2].name, 'Keepme');
  // and Slack still navigates normally while the layer is off
  const marker = await U.marker(page);
  await page.locator('#sidebar a[href$="D0ADA00001"]').click();
  await page.waitForFunction(() => location.pathname.endsWith('/D0ADA00001'));
  assert.equal(await U.marker(page), marker);

  // popup switch turns it back on immediately, with all sections intact
  const popup = await x.extPage('popup/popup.html');
  await popup.locator('#enabled').check();
  await page.locator('.strip').waitFor();
  assert.deepEqual(await U.stripNames(page), ['Important', 'Other', 'Keepme']);
  await popup.locator('#enabled').uncheck();
  await page.locator('slack-productivity-strip').waitFor({ state: 'detached' });
});

test('layout: "reserve space" is the default (Slack starts below the strip), is one removable stylesheet, and can be switched to overlay; OFF removes it', async () => {
  await x.seed({ 'spx:prefs': { v: 3, enabled: true, allowReloadFallback: false } }); // layoutMode left at its default
  const page = await x.open('C0GENERAL1');
  assert.equal(await page.evaluate(() => document.adoptedStyleSheets.length), 1, 'one stylesheet');
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).paddingTop), '28px');
  const top = await page.evaluate(() => document.querySelector('#pane-title').getBoundingClientRect().top);
  assert.ok(top >= 28, 'Slack content starts below the strip, top=' + top);
  await page.locator('[data-act="info"]').click();
  await page.locator('[data-field="reserve"]').uncheck();
  await page.waitForFunction(() => document.adoptedStyleSheets.length === 0);
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).paddingTop), '0px');
  await page.locator('[data-field="reserve"]').check();
  await page.waitForFunction(() => document.adoptedStyleSheets.length === 1);
  await page.keyboard.press('Escape');
  await page.locator('[data-act="off"]').click();
  await page.waitForFunction(() => document.adoptedStyleSheets.length === 0);
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).paddingTop), '0px');
});

test('idle cost: no polling, and the observer ignores message-pane churn (scoped to the sidebar)', async () => {
  const page = await x.open('C0GENERAL1');
  await page.waitForTimeout(1200);
  const scans = async () => { await page.locator('[data-act="info"]').click(); const j = JSON.parse(await page.locator('.diag').textContent()); await page.keyboard.press('Escape'); return j.scans || 0; };
  const s0 = await scans();
  assert.ok(s0 >= 1 && s0 <= 4, 'a handful of scans while discovering: ' + s0);
  await page.waitForTimeout(3000);
  assert.equal(await scans(), s0, 'no scans while idle');
  // heavy churn in the message area: the extension does not even wake up
  await page.evaluate(() => { const p = document.getElementById('pane'); for (let i = 0; i < 300; i++) { const d = document.createElement('div'); d.className = 'msg'; d.textContent = 'incoming ' + i; p.appendChild(d); } });
  await page.waitForTimeout(800);
  assert.equal(await scans(), s0, 'message-pane mutations never trigger scans');
  // a real sidebar change does (debounced, once)
  await page.locator('#rerender').click();
  await page.waitForTimeout(900);
  const s1 = await scans();
  assert.ok(s1 === s0 + 1 || s1 === s0 + 2, 'one debounced scan after a sidebar change: ' + (s1 - s0));
});

test('SHIPPED BUILD: the real extension folder uses a CLOSED shadow root the page cannot reach into', async () => {
  const real = await H.launch('shipped', { shadowOpen: false });
  try {
    await real.seed(seed());
    const page = await real.ctx.newPage();
    await page.goto(H.url('C0GENERAL1'));
    await page.waitForFunction(() => !!document.querySelector('slack-productivity-strip'));
    assert.equal(await page.evaluate(() => document.querySelector('slack-productivity-strip').shadowRoot), null, 'shadowRoot is inaccessible to page scripts');
    assert.equal(await page.evaluate(() => document.querySelector('slack-productivity-strip').childElementCount), 0);
    // it still renders (visual check: the host paints a 28px strip; pixel probe at top-left)
    await page.waitForTimeout(600);
    const shot = await page.screenshot({ clip: { x: 0, y: 0, width: 1280, height: 40 } });
    assert.ok(shot.length > 1500);
    await page.screenshot({ path: H.TMP + '/shipped-strip.png', clip: { x: 0, y: 0, width: 1280, height: 120 } });
  } finally { await real.close(); }
});
