'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const H = require('./harness');
const U = require('./ui-helpers');
const { item, section, wsRecord } = H;

let x;
const seed = () => Object.assign(wsRecord(
  [section('s_imp00001', 'Important', ['C0GENERAL1'], { color: 'green' }), section('s_two00001', 'Other', ['D0ADA00001'])],
  { C0GENERAL1: item('C0GENERAL1', 'general', { label: 'Urgent', color: 'red' }), D0ADA00001: item('D0ADA00001', 'Ada Lovelace') }, ['C0GENERAL1']
), { 'spx:prefs': { v: 3, enabled: true, theme: 'auto', layoutMode: 'overlay', pinnedStyle: 'chips', allowReloadFallback: false } });

test.before(async () => { x = await H.launch('pages'); });
test.after(async () => { await x.close(); });
test.beforeEach(async () => { await x.closeSlackPages(); await x.clear(); await x.seed(seed()); });

test('options: settings apply live to open Slack tabs (theme, pinned style)', async () => {
  const slack = await x.open('C0RANDOM01');
  const opt = await x.extPage('options/options.html');
  await opt.locator('#theme').selectOption('dark');
  await slack.waitForFunction(() => document.querySelector('slack-productivity-strip').shadowRoot.querySelector('.spx').dataset.theme === 'dark');
  const bg = await slack.locator('.strip').evaluate((e) => getComputedStyle(e).backgroundColor);
  assert.equal(bg, 'rgb(31, 29, 33)');
  await opt.locator('#pinnedStyle').selectOption('menu');
  await slack.locator('.strip .pin-menu').waitFor();
  await opt.locator('#theme').selectOption('light');
  await slack.waitForFunction(() => document.querySelector('slack-productivity-strip').shadowRoot.querySelector('.spx').dataset.theme === 'light');
});

test('reset preferences keeps organization data; delete data keeps preferences; both are separate from OFF', async () => {
  const opt = await x.extPage('options/options.html');
  await opt.locator('#theme').selectOption('dark');
  await opt.locator('#enabled').uncheck();
  assert.equal((await x.dump())['spx:prefs'].enabled, false);
  await opt.locator('#resetPrefs').click();
  await opt.locator('#resetMsg.ok').waitFor();
  let d = await x.dump();
  assert.equal(d['spx:prefs'].theme, 'auto');
  assert.equal(d['spx:prefs'].enabled, true);
  assert.equal(d['spx:ws:T0TEST01'].sections.length, 2, 'sections survive a preferences reset');

  await opt.locator('#theme').selectOption('dark');
  await opt.locator('#deleteData').click();
  await opt.locator('#deleteNo').click();
  assert.ok((await x.dump())['spx:ws:T0TEST01'], 'cancel deletes nothing');
  await opt.locator('#deleteData').click();
  await opt.locator('#deleteYes').click();
  await opt.locator('#resetMsg.ok').waitFor();
  d = await x.dump();
  assert.equal(d['spx:ws:T0TEST01'], undefined);
  assert.equal(d['spx:prefs'].theme, 'dark', 'preferences survive a data deletion');
});

test('open Slack tab reacts to a data deletion without reload', async () => {
  const slack = await x.open('C0RANDOM01');
  assert.deepEqual(await U.stripNames(slack), ['Important', 'Other']);
  const opt = await x.extPage('options/options.html');
  await opt.locator('#deleteData').click();
  await opt.locator('#deleteYes').click();
  await slack.locator('.strip .hint-btn').waitFor();
  assert.deepEqual(await U.stripNames(slack), []);
});

test('export -> import round trip restores sections, pins, colors and labels', async () => {
  const opt = await x.extPage('options/options.html');
  const [dl] = await Promise.all([opt.waitForEvent('download'), opt.locator('#export').click()]);
  assert.match(dl.suggestedFilename(), /^slack-strip-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const file = H.TMP + '/backup.json';
  await dl.saveAs(file);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(data.app, 'slack-productivity-strip');
  assert.equal(data.workspaces.T0TEST01.sections.length, 2);
  assert.equal(data.workspaces.T0TEST01.items.C0GENERAL1.label, 'Urgent');
  assert.ok(!/TOP-SECRET|DRAFT-SECRET/.test(JSON.stringify(data)));

  await x.clear();
  await opt.reload();
  await opt.locator('#file').setInputFiles(file);
  await opt.locator('#importConfirm').waitFor({ state: 'visible' });
  assert.match(await opt.locator('#importSummary').textContent(), /1 workspace\(s\), 2 section\(s\), 2 conversation\(s\)/);
  await opt.locator('#importApply').click();
  await opt.locator('#backupMsg.ok').waitFor();
  const ws = (await x.dump())['spx:ws:T0TEST01'];
  assert.deepEqual(ws.sections.map((s) => s.name), ['Important', 'Other']);
  assert.deepEqual(ws.pinned, ['C0GENERAL1']);
  assert.equal(ws.items.C0GENERAL1.color, 'red');
  const slack = await x.open('C0RANDOM01');
  assert.deepEqual(await U.stripNames(slack), ['Important', 'Other']);
});

test('import rejects bad files with a clear message and changes nothing', async () => {
  const opt = await x.extPage('options/options.html');
  const bad = H.TMP + '/bad.json';
  for (const [content, re] of [['not json at all', /not a valid JSON/], ['{"app":"something-else","format":1}', /not created by/], ['', /empty|valid/]]) {
    fs.writeFileSync(bad, content);
    await opt.locator('#file').setInputFiles(bad);
    await opt.locator('#backupMsg.err').waitFor();
    assert.match(await opt.locator('#backupMsg').textContent(), re);
    assert.equal(await opt.locator('#importConfirm').isHidden(), true);
  }
  assert.equal((await x.dump())['spx:ws:T0TEST01'].sections.length, 2);
  // a hostile-but-valid file is sanitised on import
  fs.writeFileSync(bad, JSON.stringify({ app: 'slack-productivity-strip', format: 1, prefs: { theme: 'x<script>' }, workspaces: { T0TEST01: { sections: [{ id: '../x', name: '<b>bold</b>‮', color: 'javascript:1', items: ['C0GENERAL1', '__proto__'] }], items: { C0GENERAL1: { name: 'g', color: 'evil', label: 'x'.repeat(999) } } } } }));
  await opt.locator('#file').setInputFiles(bad);
  await opt.locator('#importApply').click();
  await opt.locator('#backupMsg.ok').waitFor();
  const d = await x.dump();
  assert.equal(d['spx:prefs'].theme, 'auto');
  assert.equal(d['spx:ws:T0TEST01'].sections[0].color, null);
  assert.equal(d['spx:ws:T0TEST01'].items.C0GENERAL1.label.length, 24);
  assert.match(d['spx:ws:T0TEST01'].sections[0].id, /^s_[a-z0-9]+$/);
});

test('popup: one-click switch mirrors the options page and Slack tabs', async () => {
  const slack = await x.open('C0RANDOM01');
  const popup = await x.extPage('popup/popup.html');
  assert.equal(await popup.locator('#enabled').isChecked(), true);
  await popup.locator('#enabled').uncheck();
  await slack.locator('slack-productivity-strip').waitFor({ state: 'detached' });
  assert.match(await popup.locator('#state').textContent(), /Off/);
  const opt = await x.extPage('options/options.html');
  assert.equal(await opt.locator('#enabled').isChecked(), false);
  await opt.locator('#enabled').check();
  await slack.locator('.strip').waitFor();
  await popup.waitForFunction(() => document.getElementById('enabled').checked);
});
