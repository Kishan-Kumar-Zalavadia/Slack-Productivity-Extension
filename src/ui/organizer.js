/*
 * Organizer Manager - the management drawer. Opened only on request; never opens by itself.
 * Reads from the store, writes through store.mutate(); the strip updates automatically from the same store.
 *
 * Everything here is extension-owned UI. "Hide", "Remove" and "Delete" only change extension data.
 */
(function (root) {
  'use strict';
  const SPX = (root.SPX = root.SPX || {});
  const { h, cleanText } = SPX.util;
  const icon = SPX.icon;
  const M = SPX.model;
  const L = SPX.C.LIMITS;

  function createOrganizer(ctx) {
    const { store, layers, panels, scanner } = ctx;

    const body = h('div', { class: 'org-body' });
    const el = h(
      'section',
      { class: 'org', role: 'dialog', 'aria-label': 'Organizer', hidden: true },
      h('header', { class: 'org-head' }, h('span', { class: 'org-title' }, 'Organizer'), h('button', { class: 'ib', type: 'button', 'aria-label': 'Close organizer', title: 'Close', dataset: { act: 'org-close' }, on: { click: () => close() } }, icon('close', 14))),
      body
    );

    let open = false;
    let filter = '';
    let showHidden = false;
    let manualOpen = false;
    let deferred = false;
    let dndHandle = null;
    let mounted = false;

    const colorStyle = (c) => (c ? { '--c': 'var(--c-' + c + ')' } : null);
    const root_ = () => el.getRootNode();

    function isEditing() {
      const a = root_().activeElement;
      return !!(a && a.matches && a.matches('input.field') && body.contains(a));
    }

    // ---- row builders ---------------------------------------------------------
    function itemRow(it, listId, extra) {
      const x = extra || {};
      return h(
        'div',
        {
          class: 'orow' + (it.hidden ? ' is-hidden' : ''),
          draggable: 'true',
          style: colorStyle(it.color),
          dataset: { drag: 'item', drop: 'row', kind: 'item', key: it.id, from: listId, list: listId, conv: it.id },
        },
        h('span', { class: 'grip', 'aria-hidden': 'true' }, icon('grip', 12)),
        h('span', { class: 'dot' + (it.color ? '' : ' nocolor'), 'aria-hidden': 'true' }),
        h('span', { class: 'kind', 'aria-hidden': 'true' }, it.kind === 'dm' ? '@' : '#'),
        h('span', { class: 'oname', title: it.name }, it.name),
        it.label ? h('span', { class: 'tag' }, it.label) : null,
        x.restore
          ? h('button', { class: 'ib', type: 'button', title: 'Restore', 'aria-label': 'Restore ' + it.name, dataset: { act: 'restore' }, on: { click: () => store.mutate((w, m) => m.restoreItem(w, it.id)) } }, icon('restore', 13))
          : h('button', { class: 'ib', type: 'button', title: 'Options', 'aria-label': 'Options for ' + it.name, 'aria-haspopup': 'menu', dataset: { act: 'item-menu' }, on: { click: (e) => itemMenu(it, listId, e.currentTarget) } }, icon('more', 14))
      );
    }

    function itemMenu(it, listId, anchor) {
      const ws = store.ws;
      const sec = M.sectionOf(ws, it.id);
      const pinned = M.isPinned(ws, it.id);
      const moves = ws.sections.filter((s) => !sec || s.id !== sec.id).map((s) => ({ label: (sec ? 'Move to ' : 'Add to ') + s.name, onSelect: () => store.mutate((w, m) => m.moveItem(w, it.id, s.id)) }));
      layers.menu({
        anchor,
        align: 'right',
        label: 'Options for ' + it.name,
        items: [
          ...moves,
          ...(moves.length ? [{ sep: true }] : []),
          { label: pinned ? 'Unpin' : 'Pin to quick access', onSelect: () => store.mutate((w, m) => (pinned ? m.unpin(w, it.id) : m.pin(w, it))) },
          { label: 'Color & label…', onSelect: () => setTimeout(() => panels.openStyleEditor({ key: it.id, anchor }), 0) },
          { label: 'Rename (display only)…', onSelect: () => setTimeout(() => renamePopover(it, anchor), 0) },
          ...(listId === 'pinned' ? [{ label: 'Move up', onSelect: () => { const i = ws.pinned.indexOf(it.id); store.mutate((w, m) => m.movePin(w, it.id, i - 1)); } }, { label: 'Move down', onSelect: () => { const i = ws.pinned.indexOf(it.id); store.mutate((w, m) => m.movePin(w, it.id, i + 1)); } }] : []),
          { sep: true },
          { label: 'Hide from the bar', onSelect: () => store.mutate((w, m) => m.hideItem(w, it.id)) },
          ...(sec ? [{ label: 'Remove from section', onSelect: () => store.mutate((w, m) => m.removeFromSection(w, it.id)) }] : []),
          ...(listId === 'pinned' ? [{ label: 'Unpin', onSelect: () => store.mutate((w, m) => m.unpin(w, it.id)) }] : []),
        ],
      });
    }

    function renamePopover(it, anchor) {
      const input = h('input', { class: 'field', type: 'text', value: it.name, maxlength: String(L.NAME), 'aria-label': 'Display name', spellcheck: 'false' });
      const detected = (scanner.items().find((r) => r.convId === it.id) || {}).name;
      const save = () => {
        store.mutate((w, m) => m.renameItem(w, it.id, input.value, detected));
        layers.close('api');
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') save();
      });
      layers.popover({
        anchor,
        width: 250,
        align: 'right',
        label: 'Rename',
        content: h('div', null, h('div', { class: 'pop-title' }, 'Display name'), h('p', { class: 'muted' }, 'Only changes how it appears here. Slack is not touched. Leave empty to follow Slack’s name.'), input, h('div', { class: 'btns right' }, h('button', { class: 'btn primary', type: 'button', on: { click: save } }, 'Save'))),
      });
      input.focus();
      input.select();
    }

    function sectionBlock(s) {
      const ws = store.ws;
      const items = s.items.map((k) => ws.items[k]).filter((it) => it && !it.hidden);
      const hiddenCount = s.items.length - items.length;
      const head = h(
        'div',
        { class: 'shead', style: colorStyle(s.color), draggable: 'true', dataset: { drag: 'section', id: s.id, drop: 'row', kind: 'section' } },
        h('span', { class: 'grip', 'aria-hidden': 'true', title: 'Drag to reorder' }, icon('grip', 12)),
        h('button', { class: 'ib twist', type: 'button', 'aria-expanded': String(!s.collapsed), 'aria-label': (s.collapsed ? 'Expand ' : 'Collapse ') + s.name, dataset: { act: 'collapse' }, on: { click: () => store.mutate((w, m) => m.setSectionCollapsed(w, s.id, !s.collapsed)) } }, icon(s.collapsed ? 'chevR' : 'chevD', 13)),
        h('button', { class: 'sw-mini' + (s.color ? '' : ' none'), type: 'button', title: 'Section color', 'aria-label': 'Section color', dataset: { act: 'section-color' }, on: { click: (e) => panels.openColorPicker({ anchor: e.currentTarget, current: s.color, onPick: (c) => store.mutate((w, m) => m.setSectionColor(w, s.id, c)) }) } }),
        h('span', { class: 'sname', title: 'Double-click to rename', on: { dblclick: (e) => startRename(s, e.currentTarget) } }, s.name),
        h('span', { class: 'count' }, String(items.length)),
        h('button', { class: 'ib', type: 'button', title: 'Section options', 'aria-label': 'Options for section ' + s.name, 'aria-haspopup': 'menu', dataset: { act: 'section-menu' }, on: { click: (e) => sectionMenu(s, e.currentTarget) } }, icon('more', 14))
      );
      const list = h(
        'div',
        { class: 'olist', hidden: s.collapsed, dataset: { drop: 'list', kind: 'items', list: 'section:' + s.id } },
        ...(items.length ? items.map((it) => itemRow(it, 'section:' + s.id)) : [h('div', { class: 'empty small' }, 'Drop conversations here')]),
        hiddenCount ? h('div', { class: 'muted small pad' }, hiddenCount + ' hidden') : null
      );
      return h('div', { class: 'sec', dataset: { sid: s.id } }, head, list);
    }

    function startRename(s, nameEl) {
      const input = h('input', { class: 'field inline', type: 'text', value: s.name, maxlength: String(L.SECTION_NAME), 'aria-label': 'Section name' });
      let done = false;
      const commit = (save) => {
        if (done) return;
        done = true;
        if (save) store.mutate((w, m) => m.renameSection(w, s.id, input.value));
        render(true);
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') commit(true);
        else if (e.key === 'Escape') {
          e.stopPropagation();
          commit(false);
        }
      });
      input.addEventListener('blur', () => commit(true));
      nameEl.replaceWith(input);
      input.focus();
      input.select();
    }

    function sectionMenu(s, anchor) {
      const ws = store.ws;
      const i = ws.sections.findIndex((x) => x.id === s.id);
      layers.menu({
        anchor,
        align: 'right',
        label: 'Options for section ' + s.name,
        items: [
          { label: 'Rename', onSelect: () => setTimeout(() => { const n = body.querySelector('[data-sid="' + s.id + '"] .sname'); if (n) startRename(s, n); }, 0) },
          { label: 'Color…', onSelect: () => setTimeout(() => panels.openColorPicker({ anchor, current: s.color, onPick: (c) => store.mutate((w, m) => m.setSectionColor(w, s.id, c)) }), 0) },
          { label: s.collapsed ? 'Expand' : 'Collapse', onSelect: () => store.mutate((w, m) => m.setSectionCollapsed(w, s.id, !s.collapsed)) },
          { sep: true },
          { label: 'Move up', disabled: i <= 0, onSelect: () => store.mutate((w, m) => m.moveSection(w, s.id, i - 1)) },
          { label: 'Move down', disabled: i >= ws.sections.length - 1, onSelect: () => store.mutate((w, m) => m.moveSection(w, s.id, i + 1)) },
          { sep: true },
          { label: 'Delete section…', danger: true, onSelect: () => setTimeout(() => confirmDelete(s, anchor), 0) },
        ],
      });
    }

    function confirmDelete(s, anchor) {
      const n = s.items.length;
      panels.confirm({
        anchor,
        message: 'Delete “' + s.name + '”' + (n ? ' and its ' + n + ' shortcut' + (n === 1 ? '' : 's') : '') + '? Nothing in Slack is affected.',
        confirmLabel: 'Delete',
        danger: true,
        onConfirm: () => store.mutate((w, m) => m.deleteSection(w, s.id)),
      });
    }

    // ---- add section / manual add ------------------------------------------------
    function addSectionRow() {
      const input = h('input', { class: 'field', type: 'text', placeholder: 'New section name', maxlength: String(L.SECTION_NAME), 'aria-label': 'New section name', dataset: { field: 'new-section' } });
      const add = () => {
        const name = cleanText(input.value, L.SECTION_NAME);
        if (!name) {
          input.focus();
          return;
        }
        const ok = store.mutate((w, m) => !!m.createSection(w, { name }));
        if (ok === false) {
          layers.toast('Section limit reached.');
          return;
        }
        // The field is still focused (Enter), so the store-driven redraw was deferred to protect typing. Redraw now and put
        // the cursor back in the fresh field so the next section name can be typed straight away.
        render(true);
        const f = body.querySelector('[data-field="new-section"]');
        if (f) f.focus({ preventScroll: true });
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') add();
      });
      return h('div', { class: 'row-add' }, input, h('button', { class: 'btn primary', type: 'button', dataset: { act: 'add-section' }, on: { click: add } }, 'Add'));
    }

    function manualAddRow() {
      const input = h('input', { class: 'field', type: 'text', placeholder: 'Paste a Slack conversation link', 'aria-label': 'Slack conversation link', spellcheck: 'false', dataset: { field: 'paste-link' } });
      const sel = h('select', { class: 'field', 'aria-label': 'Section for pasted link', dataset: { field: 'paste-section' } }, h('option', { value: '' }, 'Choose section'));
      for (const s of store.ws.sections) sel.append(h('option', { value: s.id }, s.name));
      const add = () => {
        const parsed = SPX.slack.parseSlackLink(input.value, store.teamId);
        if (!parsed) return layers.toast('That doesn’t look like a Slack conversation link.');
        if (parsed.teamId !== store.teamId) return layers.toast('That link belongs to a different workspace.');
        if (!sel.value) return layers.toast('Choose a section first.');
        const known = (scanner.items().find((r) => r.convId === parsed.convId) || {}).name;
        const ok = store.mutate((w, m) => !!m.addItem(w, { id: parsed.convId, kind: parsed.kind, name: known || parsed.convId }, sel.value));
        if (ok) {
          input.value = '';
          layers.toast('Added. Use “Rename” to give it a friendlier name.');
        }
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') add();
      });
      return h('details', { class: 'manual', open: manualOpen, on: { toggle: (e) => { manualOpen = e.currentTarget.open; } } }, h('summary', null, 'Add by link'), h('div', { class: 'row-add col' }, input, h('div', { class: 'row-add' }, sel, h('button', { class: 'btn', type: 'button', dataset: { act: 'add-link' }, on: { click: add } }, 'Add'))));
    }

    // ---- discovered conversations -------------------------------------------------
    function discoveredBlock() {
      const ws = store.ws;
      const all = scanner.items();
      const f = filter.toLowerCase();
      const list = all.filter((r) => {
        const it = ws.items[r.convId];
        if (it && (M.sectionOf(ws, r.convId) || it.hidden)) return false;
        return !f || r.name.toLowerCase().includes(f);
      });
      const search = h('input', { class: 'field', type: 'search', placeholder: 'Filter…', value: filter, 'aria-label': 'Filter conversations', dataset: { field: 'filter' } });
      search.addEventListener('input', () => {
        filter = search.value;
        render(true, 'filter');
      });
      const rows = list.slice(0, 200).map((r) => {
        const ref = { id: r.convId, kind: r.kind, name: r.name || r.convId };
        const fake = { id: r.convId, kind: r.kind, name: r.name || r.convId, color: null, label: '', hidden: false };
        const row = h(
          'div',
          { class: 'orow', draggable: 'true', dataset: { drag: 'item', key: r.convId, from: 'discovered', conv: r.convId } },
          h('span', { class: 'grip', 'aria-hidden': 'true' }, icon('grip', 12)),
          h('span', { class: 'kind' }, fake.kind === 'dm' ? '@' : '#'),
          h('span', { class: 'oname', title: fake.name }, fake.name),
          h('button', { class: 'ib', type: 'button', title: 'Add to a section', 'aria-label': 'Add ' + fake.name + ' to a section', 'aria-haspopup': 'menu', dataset: { act: 'discover-add' }, on: { click: (e) => discoverMenu(ref, e.currentTarget) } }, icon('plus', 14))
        );
        return row;
      });
      const st = scanner.status();
      let empty = null;
      if (!rows.length) {
        empty = h('div', { class: 'empty small' }, all.length ? (f ? 'No matches.' : 'Everything Slack showed is already organised.') : st === 'searching' ? 'Looking for Slack’s sidebar…' : 'None found automatically. Use “+” on the bar while a conversation is open, or add by link.');
      }
      return h('div', { class: 'blk' }, h('div', { class: 'blk-title' }, h('span', null, 'In Slack’s sidebar'), h('button', { class: 'linkbtn', type: 'button', on: { click: () => { scanner.scan(); render(true); } } }, 'Rescan')), all.length > 6 ? search : null, h('div', { class: 'olist scroll-small' }, ...rows, empty));
    }

    function discoverMenu(ref, anchor) {
      const ws = store.ws;
      layers.menu({
        anchor,
        align: 'right',
        label: 'Add ' + ref.name,
        items: [
          ...(ws.sections.length ? ws.sections.map((s) => ({ label: 'Add to ' + s.name, onSelect: () => store.mutate((w, m) => !!m.addItem(w, ref, s.id)) })) : [{ label: 'Create a section first', disabled: true }]),
          { sep: true },
          { label: 'Pin to quick access', onSelect: () => store.mutate((w, m) => !!m.pin(w, ref)) },
        ],
      });
    }

    function pinnedBlock() {
      const ws = store.ws;
      const list = ws.pinned.map((k) => ws.items[k]).filter(Boolean);
      return h('div', { class: 'blk pinned' }, h('div', { class: 'blk-title' }, h('span', null, h('span', { class: 'star' }, icon('star', 11, { filled: true })), ' Pinned')), h('div', { class: 'olist', dataset: { drop: 'list', kind: 'items', list: 'pinned' } }, ...(list.length ? list.map((it) => itemRow(it, 'pinned')) : [h('div', { class: 'empty small' }, 'Drag conversations here to pin')])));
    }

    function hiddenBlock() {
      const hid = M.hiddenItems(store.ws);
      if (!hid.length) return null;
      return h('details', { class: 'blk hid', open: showHidden, on: { toggle: (e) => { showHidden = e.currentTarget.open; } } }, h('summary', null, 'Hidden (' + hid.length + ')'), h('div', { class: 'olist' }, ...hid.map((it) => itemRow(it, 'hidden', { restore: true }))));
    }

    // ---- render --------------------------------------------------------------------
    function render(force, keepFocus) {
      if (!open || !mounted) return;
      if (!force && isEditing()) {
        deferred = true;
        return;
      }
      deferred = false;
      const ws = store.ws;
      const sc = body.scrollTop;
      if (!ws) {
        body.replaceChildren(h('div', { class: 'empty' }, 'Open a Slack workspace to start organising.'));
        return;
      }
      const fFocus = keepFocus === 'filter';
      body.replaceChildren(
        addSectionRow(),
        pinnedBlock(),
        h('div', { class: 'blk' }, h('div', { class: 'blk-title' }, h('span', null, 'Sections')), h('div', { class: 'secs', dataset: { drop: 'list', kind: 'sections', list: 'sections' } }, ...(ws.sections.length ? ws.sections.map(sectionBlock) : [h('div', { class: 'empty' }, 'Create your first section above, e.g. “Important”.')]))),
        discoveredBlock(),
        manualAddRow(),
        hiddenBlock()
      );
      body.scrollTop = sc;
      if (fFocus) {
        const f = body.querySelector('[data-field="filter"]');
        if (f) {
          f.focus();
          f.setSelectionRange(f.value.length, f.value.length);
        }
      }
    }

    // ---- drag & drop semantics -------------------------------------------------------
    function canDrop(p, t) {
      if (p.type === 'section') return t.list === 'sections' && t.id !== p.id;
      if (t.list === 'sections') return false;
      if (t.list === 'pinned') return true;
      return typeof t.list === 'string' && t.list.startsWith('section:');
    }

    function onDrop(p, t) {
      if (p.type === 'section') {
        store.mutate((w, m) => {
          const from = w.sections.findIndex((s) => s.id === p.id);
          let to = w.sections.findIndex((s) => s.id === t.id);
          if (from < 0 || to < 0) return false;
          if (t.pos === 'after') to += 1;
          if (from < to) to -= 1;
          return m.moveSection(w, p.id, to);
        });
        return;
      }
      const key = p.key;
      const found = scanner.items().find((r) => r.convId === key);
      store.mutate((w, m) => {
        const ref = { id: key, kind: (found && found.kind) || (w.items[key] && w.items[key].kind) || 'channel', name: (found && found.name) || (w.items[key] && w.items[key].name) || key };
        const targetKey = t.kind === 'row' ? t.key : null;
        if (t.list === 'pinned') {
          const arr = w.pinned.filter((k) => k !== key);
          let idx = targetKey ? arr.indexOf(targetKey) : arr.length;
          if (idx < 0) idx = arr.length;
          if (t.pos === 'after' && targetKey) idx += 1;
          return !!m.pin(w, ref, idx);
        }
        const sid = t.list.slice('section:'.length);
        const s = m.findSection(w, sid);
        if (!s) return false;
        const without = s.items.filter((k) => k !== key);
        let idx = targetKey ? without.indexOf(targetKey) : without.length;
        if (idx < 0) idx = without.length;
        if (t.pos === 'after' && targetKey) idx += 1;
        return !!m.addItem(w, ref, sid, idx);
      });
    }

    // ---- lifecycle -------------------------------------------------------------------
    function mount(parent) {
      parent.appendChild(el);
      mounted = true;
      dndHandle = SPX.dnd.create(el, { canDrop, onDrop, scroller: body });
      el.addEventListener('focusout', () => {
        if (deferred) setTimeout(() => render(false), 0);
      });
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !layers.isOpen() && !isEditing()) {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      });
    }

    function show() {
      if (open) return;
      open = true;
      el.hidden = false;
      scanner.scan();
      render(true);
      ctx.onOrganizerChange(true);
      const f = body.querySelector('[data-field="new-section"]');
      if (f) f.focus({ preventScroll: true });
    }
    function close() {
      if (!open) return;
      open = false;
      el.hidden = true;
      layers.close('organizer-close');
      ctx.onOrganizerChange(false);
    }

    function destroy() {
      if (dndHandle) dndHandle.destroy();
      open = false;
      mounted = false;
      el.remove();
    }

    return { el, mount, show, close, destroy, render: () => render(false), toggle: () => (open ? close() : show()), isOpen: () => open };
  }

  SPX.createOrganizer = createOrganizer;
})(globalThis);
