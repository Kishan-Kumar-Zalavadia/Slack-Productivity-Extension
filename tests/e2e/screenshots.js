'use strict';
/* Renders documentation screenshots from the mock Slack page (not part of the test run): node tests/e2e/screenshots.js <outDir> */
const fs = require('fs');
const H = require('./harness');
const U = require('./ui-helpers');
const { item, section, wsRecord } = H;
(async () => {
  const out = process.argv[2] || H.TMP;
  fs.mkdirSync(out, { recursive: true });
  const x = await H.launch('shots');
  const secs = [
    section('s_imp00001', 'Important', ['C0GENERAL1', 'D0ADA00001', 'C0RELEASE1'], { color: 'green' }),
    section('s_dev00001', 'Development', ['C0DEVOPS01', 'G0BACKEND1'], { color: 'blue' }),
    section('s_pro00001', 'Projects', ['C0DESIGN01'], { color: 'purple' }),
    section('s_rev00001', 'Code Reviews', []), section('s_mee00001', 'Meetings', ['G0OFFSITE1']),
    section('s_tea00001', 'Team Discussions', ['C0RANDOM01']), section('s_per00001', 'Personal', ['D0GRACE001'], { color: 'pink' }),
  ];
  const items = {
    C0GENERAL1: item('C0GENERAL1', 'general', { color: 'red', label: 'Urgent' }), D0ADA00001: item('D0ADA00001', 'Ada Lovelace', { color: 'yellow', label: 'Follow up' }),
    C0RELEASE1: item('C0RELEASE1', 'release-notes'), C0DEVOPS01: item('C0DEVOPS01', 'devops', { color: 'blue', label: 'Development' }), G0BACKEND1: item('G0BACKEND1', 'backend-group'),
    C0DESIGN01: item('C0DESIGN01', 'design'), G0OFFSITE1: item('G0OFFSITE1', 'offsite-plan'), C0RANDOM01: item('C0RANDOM01', 'random'), D0GRACE001: item('D0GRACE001', 'Grace Hopper'),
  };
  await x.seed(wsRecord(secs, items, ['C0GENERAL1', 'D0ADA00001']));
  for (const theme of ['light', 'dark']) {
    await x.seed({ 'spx:prefs': { v: 3, enabled: true, theme, layoutMode: 'overlay', pinnedStyle: 'chips', allowReloadFallback: false } });
    const page = await x.open('C0RANDOM01');
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${out}/strip-${theme}.png`, clip: { x: 0, y: 0, width: 1000, height: 60 } });
    await U.openSection(page, 'Important');
    await page.screenshot({ path: `${out}/dropdown-${theme}.png`, clip: { x: 0, y: 0, width: 1000, height: 170 } });
    await page.keyboard.press('Escape');
    await U.orgOpen(page);
    await page.screenshot({ path: `${out}/organizer-${theme}.png`, clip: { x: 640, y: 0, width: 640, height: 720 } });
    await page.close();
  }
  await x.close();
})();
