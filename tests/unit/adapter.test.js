'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSandbox, SHARED } = require('./load');

const sb = loadSandbox([...SHARED, 'src/core/safety.js', 'src/slack/adapter.js'], { location: { pathname: '/client/T0TEST01/C0GENERAL1', href: 'https://app.slack.com/client/T0TEST01/C0GENERAL1', origin: 'https://app.slack.com' }, document: { title: 'general - Acme - Slack' } });
const A = sb.SPX.slack;
const plain = (x) => (x ? JSON.parse(JSON.stringify(x)) : x);

test('parsePath: channels, DMs, groups, enterprise grid paths', () => {
  assert.deepEqual(plain(A.parsePath('/client/T0TEST01/C0GENERAL1')), { teamId: 'T0TEST01', convId: 'C0GENERAL1', kind: 'channel' });
  assert.deepEqual(plain(A.parsePath('/client/T0TEST01/D0ADA00001')), { teamId: 'T0TEST01', convId: 'D0ADA00001', kind: 'dm' });
  assert.equal(A.parsePath('/client/T0TEST01/G0GROUP001').kind, 'channel');
  assert.equal(A.parsePath('/client/E0ENT0001/T0TEST01/C0GENERAL1').teamId, 'T0TEST01');
  assert.equal(A.parsePath('/client/T0TEST01/C0GENERAL1/thread/C0GENERAL1-1.2').convId, 'C0GENERAL1');
});

test('parsePath rejects things that are not conversation links', () => {
  for (const p of ['/client/T0TEST01', '/client/T0TEST01/threads', '/client/T0TEST01/activity', '/archives/C0GENERAL1', '/client/T0TEST01/c0lower0001', '', null, undefined, 5, '/client/T0TEST01/' + 'C'.repeat(40)]) {
    assert.equal(A.parsePath(p), null, String(p));
  }
});

test('parseTitleName extracts the conversation name from the tab title only', () => {
  assert.equal(A.parseTitleName('general - Acme - Slack'), 'general');
  assert.equal(A.parseTitleName('* general - Acme - Slack'), 'general');
  assert.equal(A.parseTitleName('(3) general - Acme - Slack'), 'general');
  assert.equal(A.parseTitleName('Ada Lovelace - Acme - Slack'), 'Ada Lovelace');
  assert.equal(A.parseTitleName('general - Acme - 2 new items - Slack'), 'general');
  assert.equal(A.parseTitleName('Slack'), '');
  assert.equal(A.parseTitleName(undefined), '');
});

test('parseSlackLink: accepts Slack links and bare ids, rejects everything else', () => {
  assert.deepEqual(plain(A.parseSlackLink('https://app.slack.com/client/T0TEST01/C0GENERAL1', 'T0TEST01')), { teamId: 'T0TEST01', convId: 'C0GENERAL1', kind: 'channel' });
  assert.equal(A.parseSlackLink('https://acme.slack.com/archives/D0ADA00001', 'T0TEST01').kind, 'dm');
  assert.equal(A.parseSlackLink('C0GENERAL1', 'T0TEST01').convId, 'C0GENERAL1');
  assert.equal(A.parseSlackLink('C0GENERAL1', null), null);
  for (const bad of ['', 'hello', 'javascript:alert(1)', 'http://app.slack.com/client/T0TEST01/C0GENERAL1', 'https://evil.com/client/T0TEST01/C0GENERAL1', 'https://slack.com.evil.com/archives/C0GENERAL1', 'https://evilslack.com/archives/C0GENERAL1']) {
    assert.equal(A.parseSlackLink(bad, 'T0TEST01'), null, bad);
  }
  // a message-permalink style archive link still resolves to its conversation
  assert.equal(A.parseSlackLink('https://acme.slack.com/archives/C0GENERAL1/p1700000000000100', 'T0TEST01').convId, 'C0GENERAL1');
  assert.equal(A.parseSlackLink('https://evil.com/client/T0TEST01/C0GENERAL1', 'T0TEST01'), null);
  assert.equal(A.parseSlackLink('http://app.slack.com/client/T0TEST01/C0GENERAL1', 'T0TEST01'), null);
  assert.equal(A.parseSlackLink('https://slack.com.evil.com/client/T0TEST01/C0GENERAL1', 'T0TEST01'), null);
  assert.equal(A.parseSlackLink('javascript:alert(1)', 'T0TEST01'), null);
});

test('currentTeamId / currentRef read only the URL and tab title', () => {
  assert.equal(A.currentTeamId(), 'T0TEST01');
  const r = A.currentRef();
  assert.equal(r.convId, 'C0GENERAL1');
  assert.equal(r.name, 'general');
});
