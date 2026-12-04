'use strict';
/*
 * Regression tests for the SHIPPED configuration: a CLOSED shadow root, driven with real (trusted) mouse + keyboard.
 * The Slack page cannot see inside a closed root, and neither can Playwright selectors, so positions are read from the
 * extension's isolated world over the DevTools protocol and then clicked/typed with page.mouse / page.keyboard.
 *
 * Covers the bugs that only showed up in the real (closed) build:
 *   1. typing in an extension input must never leak to Slack's message box ("type anywhere to focus the composer")
 *   2. menus/popovers must survive clicks on their own items (outside-click detection with a closed shadow root)
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./harness');
const { item, section, wsRecord } = H;

let x;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function driver(page) {
  const cdp = await x.ctx.newCDPSession(page);
  const ctxs = [];
  cdp.on('Runtime.executionContextCreated', (e) => ctxs.push(e.context));
  await cdp.send('Runtime.enable');
  await sleep(200);
  const c = ctxs.find((k) => k.origin.startsWith('chrome-extension://'));
  assert.ok(c, 'extension isolated world found');
  const ev = async (expr) => {
    const r = await cdp.send('Runtime.evaluate', { expression: expr, contextId: c.id, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception.description);
    return r.result.value;
  };
  const q = (sel, text) => `(()=>{const L=[...SPX.__shadow.querySelectorAll(${JSON.stringify(sel)})].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&(!${JSON.stringify(text || '')}||e.textContent.includes(${JSON.stringify(text || '')}))});return L[0]||null})()`;
  const d = {
    ev,
    async center(sel, text, wait = 3000) {
      const t0 = Date.now();
      for (;;) {
        const p = await ev(`(()=>{const e=${q(sel, text)};if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
        if (p) return p;
        if (Date.now() - t0 > wait) throw new Error('not found/visible: ' + sel + (text ? ' ~ ' + text : ''));
        await sleep(60);
      }
    },
    async click(sel, text) {
      const p = await d.center(sel, text);
      await page.mouse.click(p.x, p.y);
      await sleep(120);
    },
    exists: (sel, text) => ev(`!!${q(sel, text)}`),
    count: (sel) => ev(`SPX.__shadow.querySelectorAll(${JSON.stringify(sel)}).length`),
    value: (sel) => ev(`SPX.__shadow.querySelector(${JSON.stringify(sel)}).value`),
    focusedIsIn: (sel) => ev(`(()=>{const a=SPX.__shadow.activeElement;return !!a&&a.matches(${JSON.stringify(sel)})})()`),
    texts: (sel) => ev(`[...SPX.__shadow.querySelectorAll(${JSON.stringify(sel)})].map(e=>e.textContent.trim())`),
  };
  return d;
}
const composer = (page) => page.evaluate(() => document.querySelector('.composer').textContent);
const stolen = (page) => page.evaluate(() => window.__stolenKeys || '');
const wsOf = async () => (await x.dump())['spx:ws:T0TEST01'];

async function newSection(page, d, name) {
  await d.click('[data-act="organizer"]');
  await d.click('[data-field="new-section"]');
  await page.keyboard.type(name, { delay: 15 });
  await page.keyboard.press('Enter');
  await sleep(150);
}

test.before(async () => { x = await H.launch('closed', { closedHook: true }); });
test.after(async () => { await x.close(); });
test.beforeEach(async () => { await x.closeSlackPages(); await x.clear(); });

test('the page cannot see inside the shadow root (this really is the closed/shipped configuration)', async () => {
  const page = await x.open('C0GENERAL1');
  assert.equal(await page.evaluate(() => document.querySelector('slack-productivity-strip').shadowRoot), null);
});

test('BUG 1: typing a section name goes into the organizer input, never into Slack\'s message box', async () => {
  const page = await x.open('C0GENERAL1');
  const d = await driver(page);
  const before = await composer(page);
  await d.click('[data-act="organizer"]');
  await d.click('[data-field="new-section"]');
  await page.keyboard.type('Important stuff', { delay: 20 });
  assert.equal(await d.value('[data-field="new-section"]'), 'Important stuff', 'text landed in the organizer input');
  assert.equal(await composer(page), before, 'Slack\'s composer is untouched');
  assert.equal(await stolen(page), '', 'Slack never saw a printable key');
  await page.keyboard.press('Enter');
  await sleep(150);
  assert.deepEqual(await d.texts('.org .sec .sname'), ['Important stuff']);
  assert.deepEqual(await d.texts('.strip .sb-name'), ['Important stuff']);
});

test('BUG 1b: it also works with no click at all (the organizer focuses the field when it opens)', async () => {
  const page = await x.open('C0GENERAL1');
  const d = await driver(page);
  await d.click('[data-act="organizer"]');
  await page.keyboard.type('Dev', { delay: 20 });
  assert.equal(await d.value('[data-field="new-section"]'), 'Dev');
  assert.equal(await stolen(page), '');
});

test('BUG 2: section options (rename, color, collapse, delete) can be clicked and do their job', async () => {
  const page = await x.open('C0GENERAL1');
  const d = await driver(page);
  await newSection(page, d, 'Alpha');

  // --- rename via the ⋯ menu
  await d.click('[data-act="section-menu"]');
  assert.ok(await d.exists('.menu .mi', 'Rename'), 'menu opened');
  await d.click('.menu .mi', 'Rename');
  assert.ok(await d.exists('.shead input.field.inline'), 'inline rename editor appeared (the menu click was not swallowed)');
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Renamed', { delay: 15 });
  assert.equal(await stolen(page), '', 'typing while renaming does not leak to Slack');
  await page.keyboard.press('Enter');
  await sleep(150);
  assert.deepEqual(await d.texts('.org .sec .sname'), ['Renamed']);
  assert.deepEqual(await d.texts('.strip .sb-name'), ['Renamed']);

  // --- color via the swatch button
  await d.click('[data-act="section-color"]');
  assert.ok(await d.exists('.pop .sw[data-color="purple"]'), 'color popover opened');
  await d.click('.pop .sw[data-color="purple"]');
  await sleep(200);
  assert.equal((await wsOf()).sections[0].color, 'purple');

  // --- color via the ⋯ menu -> popover (menu closes, popover must stay open for the next click)
  await d.click('[data-act="section-menu"]');
  await d.click('.menu .mi', 'Color');
  await sleep(150);
  assert.ok(await d.exists('.pop .sw[data-color="green"]'), 'popover opened from the menu stays open');
  await d.click('.pop .sw[data-color="green"]');
  await sleep(200);
  assert.equal((await wsOf()).sections[0].color, 'green');

  // --- collapse / expand
  await d.click('[data-act="collapse"]');
  assert.equal(await d.ev(`SPX.__shadow.querySelector('.org .sec .olist').hidden`), true);
  assert.equal((await wsOf()).sections[0].collapsed, true);
  await d.click('[data-act="collapse"]');
  assert.equal((await wsOf()).sections[0].collapsed, false);

  // --- move down/up are disabled for a single section; delete with confirmation
  await d.click('[data-act="section-menu"]');
  await d.click('.menu .mi', 'Delete section');
  assert.ok(await d.exists('.pop [data-confirm="yes"]'), 'confirmation popover opened');
  await d.click('.pop [data-confirm="yes"]');
  await sleep(200);
  assert.equal((await wsOf()).sections.length, 0);
  assert.deepEqual(await d.texts('.strip .sb-name'), []);
});

test('BUG 2b: item menus and the style editor work too (add from sidebar, pin, color & label, hide)', async () => {
  const page = await x.open('C0GENERAL1');
  const d = await driver(page);
  await newSection(page, d, 'Work');
  // "+" next to a conversation Slack shows -> menu -> "Add to Work"
  const rowSel = '.org .blk .orow';
  const p = await d.ev(`(()=>{const r=[...SPX.__shadow.querySelectorAll('${rowSel}')].find(e=>e.querySelector('.oname')&&e.querySelector('.oname').textContent==='devops');const b=r.querySelector('[data-act="discover-add"]').getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}})()`);
  await page.mouse.click(p.x, p.y);
  await sleep(150);
  await d.click('.menu .mi', 'Add to Work');
  await sleep(200);
  assert.deepEqual(await d.texts('.org .sec .oname'), ['devops']);
  // item menu -> Color & label… -> pick color, type label (typing must not leak), Done
  await d.click('.org .sec [data-act="item-menu"]');
  await d.click('.menu .mi', 'Color & label');
  await d.click('.style-ed .sw[data-color="red"]');
  await d.click('.style-ed input.field');
  await page.keyboard.type('Urgent', { delay: 15 });
  assert.equal(await stolen(page), '');
  await d.click('.style-ed .btn.primary');
  await sleep(200);
  const w = await wsOf();
  assert.equal(w.items.C0DEVOPS01.color, 'red');
  assert.equal(w.items.C0DEVOPS01.label, 'Urgent');
  // pin from the item menu
  await d.click('.org .sec [data-act="item-menu"]');
  await d.click('.menu .mi', 'Pin to quick access');
  await sleep(200);
  assert.deepEqual((await wsOf()).pinned, ['C0DEVOPS01']);
  assert.deepEqual(await d.texts('.strip .chip-name'), ['devops']);
});

test('BUG 3: "add this conversation" popover - choose a section, pin, rename, save', async () => {
  const page = await x.open('D0ADA00001');
  const d = await driver(page);
  await newSection(page, d, 'People');
  await d.click('[data-act="org-close"]');
  await d.click('[data-act="quick-add"]');
  assert.ok(await d.exists('.qa'), 'popover opened');
  assert.equal(await d.value('.qa input.field'), 'Ada Lovelace', 'name prefilled from the tab title');
  // rename: select all in the name box and type
  await d.click('.qa input.field');
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Ada L.', { delay: 15 });
  assert.equal(await stolen(page), '', 'typing in the popover does not leak to Slack');
  assert.equal(await d.value('.qa input.field'), 'Ada L.');
  // choose the section (native <select>: focus + arrow key, no OS popup needed)
  await d.ev(`SPX.__shadow.querySelector('.qa select').focus()`);
  await page.keyboard.press('ArrowDown');
  assert.equal(await d.ev(`SPX.__shadow.querySelector('.qa select').selectedOptions[0].textContent`), 'People');
  assert.ok(await d.exists('.qa'), 'popover is still open after interacting with the select');
  // pin checkbox (a real click on the label)
  await d.click('.qa .chk');
  assert.equal(await d.ev(`SPX.__shadow.querySelector('.qa input[type=checkbox]').checked`), true);
  await d.click('.qa .btn.primary');
  await sleep(250);
  assert.equal(await d.exists('.qa'), false, 'popover closes after saving');
  const w = await wsOf();
  assert.deepEqual(w.sections[0].items, ['D0ADA00001']);
  assert.deepEqual(w.pinned, ['D0ADA00001']);
  assert.equal(w.items.D0ADA00001.name, 'Ada L.');
  assert.equal(w.items.D0ADA00001.nameLocked, true);
  assert.deepEqual(await d.texts('.strip .chip-name'), ['Ada L.']);
});

test('dropdown items are clickable with a real mouse and navigate without a reload', async () => {
  await x.seed(wsRecord([section('s_imp00001', 'Important', ['C0GENERAL1', 'D0ADA00001'])], { C0GENERAL1: item('C0GENERAL1', 'general'), D0ADA00001: item('D0ADA00001', 'Ada Lovelace') }));
  const page = await x.open('C0GENERAL1');
  const d = await driver(page);
  await sleep(500);
  const marker = await page.evaluate(() => window.__loadMarker);
  await d.click('.strip .sb', 'Important');
  assert.ok(await d.exists('.dd'), 'dropdown opened');
  await sleep(300);
  assert.ok(await d.exists('.dd'), 'dropdown stays open until something is chosen');
  await d.click('.dd .ir', 'Ada Lovelace');
  await page.waitForFunction(() => location.pathname.endsWith('/D0ADA00001'));
  assert.equal(await page.evaluate(() => window.__loadMarker), marker, 'no reload');
  assert.equal(await d.exists('.dd'), false, 'closed after selecting');
});

test('closing still works: outside click and Escape close a popover; Escape does not reach Slack', async () => {
  const page = await x.open('C0GENERAL1');
  const d = await driver(page);
  await d.click('[data-act="info"]');
  assert.ok(await d.exists('.pop'));
  await page.mouse.click(700, 400); // empty Slack area
  await sleep(150);
  assert.equal(await d.exists('.pop'), false, 'outside click closes');
  await d.click('[data-act="info"]');
  await page.keyboard.press('Escape');
  await sleep(100);
  assert.equal(await d.exists('.pop'), false, 'Escape closes');
  assert.equal(await page.evaluate(() => window.__escSeen), 0, 'Slack never saw that Escape');
});

test('Slack keeps its own shortcuts while focus is on the strip (only TEXT fields are isolated)', async () => {
  await x.seed(wsRecord([section('s_imp00001', 'Important', ['C0GENERAL1'])], { C0GENERAL1: item('C0GENERAL1', 'general') }));
  const page = await x.open('C0RANDOM01');
  const d = await driver(page);
  await sleep(400);
  await d.click('.strip .sb', 'Important');           // focus now sits on a strip button
  await page.keyboard.press('Escape');                // closes our dropdown (consumed)
  assert.equal(await page.evaluate(() => window.__escSeen), 0);
  await page.keyboard.press('Escape');                // nothing of ours open: this one belongs to Slack
  assert.equal(await page.evaluate(() => window.__escSeen), 1, 'Esc reaches Slack when focus is on a strip button');
  await page.keyboard.press('Control+K');
  assert.deepEqual(await page.evaluate(() => window.__shortcuts.map((k) => k.toLowerCase())), ['k'], 'Ctrl+K (Slack quick switcher) still reaches Slack');
  // ...but typing in OUR text field is isolated from Slack
  await d.click('[data-act="organizer"]');
  await d.click('[data-field="new-section"]');
  await page.keyboard.press('Control+K');
  assert.deepEqual(await page.evaluate(() => window.__shortcuts.map((k) => k.toLowerCase())), ['k'], 'a shortcut typed in our input does not also fire Slack');
});
