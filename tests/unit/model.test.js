'use strict';
const test = require('node:test');
const strict = require('node:assert/strict');
// Values created inside the vm sandbox have a different Array/Object prototype; compare plain JSON copies.
const plain = (x) => JSON.parse(JSON.stringify(x));
const assert = Object.assign((...a) => strict(...a), strict, { deepEqual: (a, b, m) => strict.deepEqual(plain(a), plain(b), m) });
const { loadSandbox, SHARED } = require('./load');

const S = loadSandbox(SHARED).SPX;
const M = S.model;
const ch = (id, name) => ({ id, kind: id[0] === 'D' ? 'dm' : 'channel', name: name || id });

function ws() {
  const w = M.emptyWorkspace('T0TEST01');
  return w;
}

test('sections: create, rename, recolor, reorder, delete', () => {
  const w = ws();
  const a = M.createSection(w, { name: 'Important', color: 'green' });
  const b = M.createSection(w, { name: 'Development' });
  const c = M.createSection(w, { name: 'Projects' });
  assert.deepEqual(w.sections.map((s) => s.name), ['Important', 'Development', 'Projects']);
  assert.ok(M.renameSection(w, b.id, '  Dev   Work '));
  assert.equal(w.sections[1].name, 'Dev Work');
  assert.equal(M.renameSection(w, b.id, '   '), false);
  assert.ok(M.setSectionColor(w, c.id, 'purple'));
  assert.equal(M.setSectionColor(w, c.id, 'not-a-color'), true); // invalid -> cleared
  assert.equal(w.sections[2].color, null);
  assert.ok(M.moveSection(w, c.id, 0));
  assert.deepEqual(w.sections.map((s) => s.name), ['Projects', 'Important', 'Dev Work']);
  assert.ok(M.moveSection(w, c.id, 99));
  assert.equal(w.sections[2].id, c.id);
  assert.ok(M.setSectionCollapsed(w, a.id, true));
  assert.ok(M.deleteSection(w, b.id));
  assert.equal(w.sections.length, 2);
});

test('items live in one place: add, move, remove; no duplicated data', () => {
  const w = ws();
  const a = M.createSection(w, { name: 'A' });
  const b = M.createSection(w, { name: 'B' });
  M.addItem(w, ch('C0AAAAAA1', 'general'), a.id);
  M.addItem(w, ch('D0BBBBBB2', 'Ada'), a.id);
  M.addItem(w, ch('G0CCCCCC3', 'group'), b.id);
  assert.deepEqual(w.sections[0].items, ['C0AAAAAA1', 'D0BBBBBB2']);
  M.moveItem(w, 'C0AAAAAA1', b.id, 0);
  assert.deepEqual(w.sections[0].items, ['D0BBBBBB2']);
  assert.deepEqual(w.sections[1].items, ['C0AAAAAA1', 'G0CCCCCC3']);
  // adding the same conversation to another section MOVES it (single membership)
  M.addItem(w, ch('C0AAAAAA1'), a.id);
  assert.equal(w.sections.filter((s) => s.items.includes('C0AAAAAA1')).length, 1);
  assert.equal(Object.keys(w.items).length, 3);
  assert.ok(M.removeFromSection(w, 'D0BBBBBB2'));
  assert.equal(w.items['D0BBBBBB2'], undefined, 'unreferenced items are garbage-collected');
});

test('deleting a section removes its now-unreferenced items but keeps pinned/hidden ones', () => {
  const w = ws();
  const a = M.createSection(w, { name: 'A' });
  M.addItem(w, ch('C0AAAAAA1'), a.id);
  M.addItem(w, ch('C0AAAAAA2'), a.id);
  M.addItem(w, ch('C0AAAAAA3'), a.id);
  M.pin(w, ch('C0AAAAAA2'));
  M.hideItem(w, 'C0AAAAAA3');
  M.deleteSection(w, a.id);
  assert.deepEqual(Object.keys(w.items).sort(), ['C0AAAAAA2', 'C0AAAAAA3']);
});

test('pins: pin, order, unpin, independent of sections', () => {
  const w = ws();
  M.pin(w, ch('C0AAAAAA1'));
  M.pin(w, ch('D0BBBBBB2'));
  M.pin(w, ch('C0CCCCCC3'), 0);
  assert.deepEqual(w.pinned, ['C0CCCCCC3', 'C0AAAAAA1', 'D0BBBBBB2']);
  M.movePin(w, 'D0BBBBBB2', 0);
  assert.deepEqual(w.pinned, ['D0BBBBBB2', 'C0CCCCCC3', 'C0AAAAAA1']);
  M.pin(w, ch('C0AAAAAA1'), 0); // re-pin moves, never duplicates
  assert.deepEqual(w.pinned, ['C0AAAAAA1', 'D0BBBBBB2', 'C0CCCCCC3']);
  assert.ok(M.unpin(w, 'D0BBBBBB2'));
  assert.equal(w.items['D0BBBBBB2'], undefined);
});

test('hide / restore only flip extension data; hidden items leave visible lists', () => {
  const w = ws();
  const a = M.createSection(w, { name: 'A' });
  M.addItem(w, ch('C0AAAAAA1'), a.id);
  M.pin(w, ch('C0AAAAAA1'));
  assert.equal(M.visibleItems(w, a).length, 1);
  M.hideItem(w, 'C0AAAAAA1');
  assert.equal(M.visibleItems(w, a).length, 0);
  assert.equal(M.visiblePinned(w).length, 0);
  assert.equal(M.hiddenItems(w).length, 1);
  M.restoreItem(w, 'C0AAAAAA1');
  assert.equal(M.visibleItems(w, a).length, 1);
  assert.equal(M.visiblePinned(w).length, 1);
});

test('colors and labels: validate, edit, clear', () => {
  const w = ws();
  const a = M.createSection(w, { name: 'A' });
  M.addItem(w, ch('C0AAAAAA1'), a.id);
  assert.ok(M.setItemColor(w, 'C0AAAAAA1', 'red'));
  assert.equal(w.items['C0AAAAAA1'].color, 'red');
  M.setItemColor(w, 'C0AAAAAA1', 'chartreuse<script>');
  assert.equal(w.items['C0AAAAAA1'].color, null);
  assert.ok(M.setItemLabel(w, 'C0AAAAAA1', '  Follow   up '));
  assert.equal(w.items['C0AAAAAA1'].label, 'Follow up');
  assert.ok(M.setItemLabel(w, 'C0AAAAAA1', ''));
  assert.equal(w.items['C0AAAAAA1'].label, '');
  M.setItemLabel(w, 'C0AAAAAA1', 'x'.repeat(500));
  assert.equal(w.items['C0AAAAAA1'].label.length, 24);
});

test('names: detected names update unless the user renamed; empty rename re-enables auto', () => {
  const w = ws();
  const a = M.createSection(w, { name: 'A' });
  M.addItem(w, ch('C0AAAAAA1', 'old-name'), a.id);
  assert.equal(M.updateDetectedNames(w, [{ id: 'C0AAAAAA1', name: 'new-name' }]), 1);
  assert.equal(w.items['C0AAAAAA1'].name, 'new-name');
  M.renameItem(w, 'C0AAAAAA1', 'My Alias', 'new-name');
  assert.equal(w.items['C0AAAAAA1'].nameLocked, true);
  assert.equal(M.updateDetectedNames(w, [{ id: 'C0AAAAAA1', name: 'newer' }]), 0);
  assert.equal(w.items['C0AAAAAA1'].name, 'My Alias');
  M.renameItem(w, 'C0AAAAAA1', '', 'newer');
  assert.equal(w.items['C0AAAAAA1'].nameLocked, false);
  assert.equal(w.items['C0AAAAAA1'].name, 'newer');
});

test('invalid conversation ids and unknown sections are rejected', () => {
  const w = ws();
  const a = M.createSection(w, { name: 'A' });
  assert.equal(M.addItem(w, ch('not an id'), a.id), null);
  assert.equal(M.addItem(w, ch('C0AAAAAA1'), 's_nope'), null);
  assert.equal(M.pin(w, { id: '../../etc', kind: 'channel', name: 'x' }), null);
});

test('sanitizeWorkspace: drops junk, dedupes, strips control + bidi chars, clamps sizes', () => {
  const raw = {
    sections: [
      { id: 's_aaaaaa11', name: 'Evil‮\u0000 name', color: 'red', collapsed: 1, items: ['C0AAAAAA1', 'C0AAAAAA1', 'X', 'C0NOPE0001'] },
      { id: 's_aaaaaa11', name: 'dup id', items: ['C0AAAAAA1', 'C0BBBBBB2'] },
      'junk',
      null,
    ],
    items: {
      C0AAAAAA1: { kind: 'dm', name: 'a'.repeat(500), color: 'nope', label: '<img src=x onerror=1>', hidden: 'yes', extra: 'dropped' },
      C0BBBBBB2: { name: 'b' },
      '../../evil': { name: 'x' },
      __proto__: { name: 'p' },
    },
    pinned: ['C0BBBBBB2', 'C0BBBBBB2', 'ZZZ'],
    unknownTop: 1,
  };
  const w = M.sanitizeWorkspace(raw, 'T0TEST01');
  assert.equal(w.sections.length, 2);
  assert.equal(w.sections[0].name, 'Evil name');
  assert.notEqual(w.sections[0].id, w.sections[1].id);
  assert.deepEqual(w.sections[0].items, ['C0AAAAAA1']);
  assert.deepEqual(w.sections[1].items, ['C0BBBBBB2']);
  assert.equal(w.items['C0AAAAAA1'].name.length, 80);
  assert.equal(w.items['C0AAAAAA1'].color, null);
  assert.equal(w.items['C0AAAAAA1'].hidden, false);
  assert.equal(w.items['C0AAAAAA1'].extra, undefined);
  assert.equal(w.items['C0AAAAAA1'].kind, 'dm');
  assert.deepEqual(w.pinned, ['C0BBBBBB2']);
  assert.equal(Object.keys(w.items).includes('../../evil'), false);
  assert.equal(w.unknownTop, undefined);
  // labels are stored as plain text; rendering uses textContent so markup is inert
  assert.equal(w.items['C0AAAAAA1'].label.includes('<'), true);
});

test('sanitizeWorkspace tolerates garbage input', () => {
  for (const g of [null, undefined, 5, 'x', [], { sections: 'no', items: 7, pinned: {} }]) {
    const w = M.sanitizeWorkspace(g, 'T0TEST01');
    assert.deepEqual(w.sections, []);
    assert.deepEqual(w.pinned, []);
  }
});

test('limits: sections are capped', () => {
  const w = ws();
  for (let i = 0; i < 130; i++) M.createSection(w, { name: 'S' + i });
  assert.equal(w.sections.length, 100);
});

test('prefs sanitize to known values', () => {
  const p = M.sanitizePrefs({ v: 3, enabled: false, theme: 'neon', layoutMode: 'reserve', pinnedStyle: 'x', allowReloadFallback: 'true' });
  assert.deepEqual(JSON.parse(JSON.stringify(p)), { v: 3, enabled: false, theme: 'auto', layoutMode: 'reserve', pinnedStyle: 'chips', softNav: false, allowReloadFallback: true });
  assert.equal(M.sanitizePrefs(null).enabled, true);
  assert.equal(M.sanitizePrefs(null).allowReloadFallback, true, 'opening unlisted conversations by URL is on by default');
  assert.equal(M.sanitizePrefs({ v: 2, allowReloadFallback: false }).allowReloadFallback, false, 'an explicit choice made in v2+ is respected');
  assert.equal(M.sanitizePrefs({ v: 1, allowReloadFallback: false }).allowReloadFallback, true, 'v1 stored false only because it was the default: migrated');
  assert.equal(M.sanitizePrefs(null).layoutMode, 'reserve', 'Slack starts below the strip by default');
  assert.equal(M.sanitizePrefs({ v: 2, layoutMode: 'overlay' }).layoutMode, 'reserve', 'pre-v3 overlay was only the default: migrated');
  assert.equal(M.sanitizePrefs({ v: 3, layoutMode: 'overlay' }).layoutMode, 'overlay', 'an explicit choice is respected');
  assert.equal(M.sanitizePrefs(null).softNav, false);
  assert.equal(M.sanitizePrefs({ v: 2, softNav: true }).softNav, true);
  assert.equal(M.sanitizePrefs({ v: 2, allowReloadFallback: 'no' }).allowReloadFallback, true, 'junk falls back to the default');
});

test('export/import round-trips and rejects bad files', () => {
  const w = ws();
  const a = M.createSection(w, { name: 'Important', color: 'green' });
  M.addItem(w, ch('C0AAAAAA1', 'general'), a.id);
  M.setItemLabel(w, 'C0AAAAAA1', 'Urgent');
  M.pin(w, ch('D0BBBBBB2', 'Ada'));
  const text = JSON.stringify(M.buildExport({ enabled: true }, { T0TEST01: w }));
  const r = M.parseImport(text);
  assert.equal(r.ok, true);
  assert.equal(r.counts.sections, 1);
  assert.equal(r.workspaces.T0TEST01.items['C0AAAAAA1'].label, 'Urgent');
  assert.deepEqual(r.workspaces.T0TEST01.pinned, ['D0BBBBBB2']);
  assert.equal(M.parseImport('not json').ok, false);
  assert.equal(M.parseImport('{"app":"other","format":1}').ok, false);
  assert.equal(M.parseImport('x'.repeat(6 * 1024 * 1024)).ok, false);
  const evil = M.parseImport(JSON.stringify({ app: S.C.APP_ID, format: 1, workspaces: { 'bad key!': {}, T0TEST01: { items: { C0AAAAAA1: { name: 'x' } }, sections: [{ name: 'S', items: ['C0AAAAAA1'] }] } } }));
  assert.equal(evil.ok, true);
  assert.deepEqual(Object.keys(evil.workspaces), ['T0TEST01']);
});
