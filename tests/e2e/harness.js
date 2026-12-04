'use strict';
/*
 * E2E harness: loads the REAL extension (a temp copy whose only difference is SHADOW_MODE 'open' so Playwright can
 * pierce the shadow root) into real Chrome, and serves tests/fixtures/mock-slack.html as https://app.slack.com/client/*.
 * No real Slack, account or network is involved: every request is recorded and anything outside the mock is aborted.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/opt/npm-tools/node_modules/playwright');

const ROOT = path.join(__dirname, '..', '..');
const MOCK = fs.readFileSync(path.join(ROOT, 'tests/fixtures/mock-slack.html'), 'utf8');
const TMP = process.env.SPX_TMP || fs.mkdtempSync(path.join(os.tmpdir(), 'spx-e2e-'));
const TEAM = 'T0TEST01';
const url = (conv, qs, team) => `https://app.slack.com/client/${team || TEAM}/${conv || ''}${qs ? '?' + qs : ''}`;

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (['tests', 'node_modules', 'dist', '.git'].includes(e.name)) continue;
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function buildTestExtension(name, closedHook) {
  const dst = path.join(TMP, 'ext-' + name);
  fs.rmSync(dst, { recursive: true, force: true });
  copyDir(ROOT, dst);
  const f = path.join(dst, 'src/content/main.js');
  const src = fs.readFileSync(f, 'utf8');
  if (!src.includes("const SHADOW_MODE = 'closed'")) throw new Error('main.js does not ship a closed shadow root');
  if (closedHook) {
    // stays CLOSED exactly like the shipped build; only adds a handle that a test driver can reach from the extension's
    // isolated world via the DevTools protocol (the Slack page itself still cannot see inside).
    const hooked = src.replace("const shadow = host.attachShadow({ mode: SHADOW_MODE });", "const shadow = host.attachShadow({ mode: SHADOW_MODE });\n    SPX.__shadow = shadow;");
    if (hooked === src) throw new Error('closed-hook anchor not found');
    fs.writeFileSync(f, hooked);
  } else {
    fs.writeFileSync(f, src.replace("const SHADOW_MODE = 'closed'", "const SHADOW_MODE = 'open'"));
  }
  return dst;
}

async function launch(name, opts) {
  const o = Object.assign({ shadowOpen: true, closedHook: false }, opts || {});
  const extDir = o.closedHook ? buildTestExtension(name, true) : o.shadowOpen ? buildTestExtension(name) : ROOT;
  const profile = fs.mkdtempSync(path.join(TMP, 'profile-'));
  const ctx = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
    headless: false,
    viewport: { width: 1280, height: 800 },
    acceptDownloads: true,
    args: ['--headless=new', '--no-sandbox', `--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`, '--disable-features=DisableLoadExtensionCommandLineSwitch'],
  });
  const requests = [];
  ctx.on('request', (r) => requests.push(r.url()));
  await ctx.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.protocol === 'chrome-extension:' || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
    if (u.origin === 'https://app.slack.com' && u.pathname.startsWith('/client')) return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: MOCK });
    if (u.origin === 'https://app.slack.com' && u.pathname === '/favicon.ico') return route.fulfill({ status: 204, body: '' });
    if (u.origin === 'https://app.slack.com' && u.pathname === '/other') return route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>not the client</body></html>' });
    return route.abort(); // anything else = external communication; it is recorded in `requests` and blocked
  });
  let sw = ctx.serviceWorkers()[0];
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 10000 });
  const extId = new URL(sw.url()).host;

  const api = {
    ctx,
    extId,
    requests,
    extDir,
    async extPage(p) {
      const page = await ctx.newPage();
      await page.goto(`chrome-extension://${extId}/${p}`);
      return page;
    },
    // read/write chrome.storage.local from an extension page (test-only access)
    async storage(fn, arg) {
      const page = await api.extPage('options/options.html');
      const r = await page.evaluate(fn, arg);
      await page.close();
      return r;
    },
    seed: (obj) => api.storage((o) => chrome.storage.local.set(o), obj),
    dump: () => api.storage(() => chrome.storage.local.get(null)),
    clear: () => api.storage(() => chrome.storage.local.clear()),
    async open(conv, qs, team) {
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.__errors = errors;
      page.__loads = 0;
      page.on('load', () => page.__loads++);
      await page.goto(url(conv, qs, team));
      if (!o.closedHook) await page.locator('.strip').waitFor({ timeout: 8000 });
      else await page.waitForFunction(() => !!document.querySelector('slack-productivity-strip'), null, { timeout: 8000 });
      return page;
    },
    async closeSlackPages() {
      for (const p of ctx.pages()) if (p.url().startsWith('https://app.slack.com')) await p.close();
    },
    async close() {
      await ctx.close();
      fs.rmSync(profile, { recursive: true, force: true });
    },
  };
  return api;
}

// ---- model seeding helpers -----------------------------------------------------------------
const key = (team) => 'spx:ws:' + (team || TEAM);
function wsRecord(sections, items, pinned, team) {
  return { [key(team)]: { v: 1, teamId: team || TEAM, sections, items, pinned: pinned || [], updatedAt: 1, rev: 'seed' } };
}
const item = (id, name, extra) => Object.assign({ id, kind: id[0] === 'D' ? 'dm' : 'channel', name, nameLocked: false, color: null, label: '', hidden: false }, extra || {});
const section = (id, name, items, extra) => Object.assign({ id, name, color: null, collapsed: false, items: items || [] }, extra || {});

module.exports = { launch, url, TEAM, wsRecord, item, section, key, ROOT, TMP };
