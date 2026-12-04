'use strict';
/* Static checks: manifest, permissions, banned APIs, syntax, generated files, packaging hygiene. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { ROOT } = require('./load');

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'tests', 'dist'].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
const shipped = walk(ROOT);
const jsFiles = shipped.filter((f) => f.endsWith('.js') && !f.includes(`${path.sep}tools${path.sep}`));
const rel = (f) => path.relative(ROOT, f);

test('manifest: MV3 with the minimum surface', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ['storage'], 'only the storage permission');
  assert.deepEqual(manifest.host_permissions || [], [], 'no host permissions');
  assert.equal(manifest.optional_permissions, undefined);
  assert.equal(manifest.web_accessible_resources, undefined, 'nothing is exposed to the Slack page');
  assert.equal(manifest.externally_connectable, undefined);
  assert.equal(manifest.background.type, undefined);
  assert.equal(manifest.update_url, undefined);
  assert.equal(manifest.content_scripts.length, 1);
  assert.deepEqual(manifest.content_scripts[0].matches, ['https://app.slack.com/client/*']);
  assert.equal(manifest.content_scripts[0].all_frames, false);
  assert.match(manifest.content_security_policy.extension_pages, /script-src 'self'/);
  assert.doesNotMatch(manifest.content_security_policy.extension_pages, /unsafe-|https?:/);
});

test('manifest: every referenced file exists', () => {
  const refs = [...manifest.content_scripts[0].js, manifest.background.service_worker, manifest.action.default_popup, manifest.options_ui.page, ...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon)];
  for (const f of refs) assert.ok(fs.existsSync(path.join(ROOT, f)), 'missing ' + f);
});

test('every shipped JS file parses (node --check)', () => {
  for (const f of jsFiles) {
    const r = cp.spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
    assert.equal(r.status, 0, rel(f) + '\n' + r.stderr);
  }
});

test('no network primitives, remote code or dynamic code execution in shipped JS', () => {
  const banned = [
    [/\bfetch\s*\(/, 'fetch'], [/XMLHttpRequest/, 'XMLHttpRequest'], [/\bWebSocket\b/, 'WebSocket'], [/\bEventSource\b/, 'EventSource'],
    [/sendBeacon/, 'sendBeacon'], [/\bimportScripts\b/, 'importScripts'], [/\beval\s*\(/, 'eval'], [/new\s+Function\s*\(/, 'new Function'],
    [/\bimport\s*\(/, 'dynamic import'], [/https?:\/\/(?!www\.w3\.org)/i, 'hard-coded URL'], [/document\.write/, 'document.write'],
  ];
  for (const f of jsFiles) {
    const src = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const [re, name] of banned) {
      if (rel(f) === 'src/ui/styles.js') continue; // generated CSS string
      assert.doesNotMatch(src, re, `${name} found in ${rel(f)}`);
    }
  }
});

test('no access to cookies, tokens, web storage, tabs, history or Slack internals', () => {
  const banned = [
    [/document\.cookie/, 'document.cookie'], [/chrome\.cookies/, 'chrome.cookies'], [/chrome\.tabs/, 'chrome.tabs'], [/chrome\.history/, 'chrome.history'],
    [/chrome\.webRequest|declarativeNetRequest/, 'request interception'], [/chrome\.storage\.sync/, 'sync storage'], [/localStorage|sessionStorage|indexedDB/, 'page storage'],
    [/__reactFiber|__reactProps|_reactRootContainer|__REACT/, 'React internals'], [/\bTS\.|window\.TS\b|boot_data|\bxoxc\b|\bxoxd\b|xoxp/, 'Slack internals/tokens'],
    [/world\s*:\s*['"]MAIN['"]/, 'MAIN world injection'], [/chrome\.scripting/, 'scripting API'], [/addEventListener\(\s*['"]message['"]/, 'window message listener'],
    [/\.postMessage\s*\(/, 'postMessage'], [/location\.reload\b/, 'forced reload'],
    [/\.submit\s*\(/, 'form submit'],
  ];
  for (const f of jsFiles) {
    const src = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    if (rel(f) === 'src/ui/styles.js') continue;
    for (const [re, name] of banned) assert.doesNotMatch(src, re, `${name} found in ${rel(f)}`);
  }
});

test('History API and location.replace are used only in navigator.js (verified in-app switch / URL fallback)', () => {
  const hits = [];
  for (const f of jsFiles) {
    const src = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    if (/history\.(pushState|replaceState)|location\.replace\b/.test(src)) hits.push(rel(f));
  }
  assert.deepEqual(hits, ['src/slack/navigator.js']);
  const nav = fs.readFileSync(path.join(ROOT, 'src/slack/navigator.js'), 'utf8');
  assert.doesNotMatch(nav, /replaceState/, 'only pushState is used, never replaceState');
  assert.match(nav, /store\.prefs\.softNav/, 'in-app switching is gated by its preference');
});

test('the only page-navigation call is the switchable URL fallback in navigator.js', () => {
  const hits = [];
  for (const f of jsFiles) {
    const src = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    if (/location\.(assign|href\s*=)/.test(src)) hits.push(rel(f));
  }
  assert.deepEqual(hits, ['src/slack/navigator.js']);
  const nav = fs.readFileSync(path.join(ROOT, 'src/slack/navigator.js'), 'utf8');
  assert.match(nav, /if \(!store\.prefs\.allowReloadFallback\) return null;/, 'guarded by the preference, which can be switched off');
});

test('XSS hygiene: no innerHTML / outerHTML / insertAdjacentHTML / DOMParser in shipped JS', () => {
  for (const f of jsFiles) {
    const src = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    if (rel(f) === 'src/ui/styles.js') continue;
    assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|DOMParser|createContextualFragment/, rel(f));
  }
});

test('the extension never writes to Slack-owned elements (no mutations through page selectors)', () => {
  const adapter = fs.readFileSync(path.join(ROOT, 'src/slack/adapter.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(adapter, /\.(remove|append|appendChild|prepend|before|after|replaceWith|replaceChildren|insertBefore|setAttribute|removeAttribute|classList|style|textContent\s*=|dataset\s*=)\b/, 'adapter must be read-only');
  assert.doesNotMatch(adapter, /addEventListener/, 'adapter adds no listeners to Slack elements');
});

test('only the content-script entry may touch the document; it attaches exactly one host element', () => {
  const main = fs.readFileSync(path.join(ROOT, 'src/content/main.js'), 'utf8');
  assert.equal((main.match(/documentElement\.appendChild/g) || []).length, 2, 'host attach (mount + re-attach)');
  assert.match(main, /const SHADOW_MODE = 'closed'/, 'ships with a closed shadow root');
});

test('generated styles.js is in sync with ui.css', () => {
  const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'tools/build-styles.js'), '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});

test('permission-free pages: popup/options use no inline scripts (MV3 CSP)', () => {
  for (const f of ['popup/popup.html', 'options/options.html']) {
    const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, f);
    assert.doesNotMatch(html, /\son\w+\s*=/i, f + ' inline handler');
    assert.doesNotMatch(html, /(src|href)="https?:/i, f + ' remote resource');
  }
});

test('shipped tree contains no stray artifacts', () => {
  for (const f of shipped) assert.doesNotMatch(rel(f), /\.(map|log|DS_Store|swp|zip)$|node_modules|\.env/, rel(f));
});
