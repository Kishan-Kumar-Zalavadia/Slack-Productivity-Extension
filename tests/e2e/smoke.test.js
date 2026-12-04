'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./harness');

test('smoke: extension loads, strip mounts on a Slack client page', async () => {
  const x = await H.launch('smoke');
  try {
    const page = await x.open('C0GENERAL1');
    const box = await page.locator('.strip').boundingBox();
    console.log('strip box', JSON.stringify(box));
    assert.ok(box.height <= 30 && box.height >= 24);
    assert.equal(page.__errors.length, 0, page.__errors.join('\n'));
    // not mounted on a non-client path
    const other = await x.ctx.newPage();
    await other.goto('https://app.slack.com/other');
    assert.equal(await other.locator('slack-productivity-strip').count(), 0);
  } finally { await x.close(); }
});
