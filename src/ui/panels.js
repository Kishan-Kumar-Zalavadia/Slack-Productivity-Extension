/*
 * Panels: small popovers shared by the strip and the organizer.
 *   info          - status + diagnostics (replaces any persistent warning banner)
 *   quickAdd      - add/pin the conversation that is open right now (read from URL + tab title only)
 *   styleEditor   - color + label of one conversation
 *   colorPicker   - color of a section
 *   confirm       - small confirmation popover
 */
(function (root) {
  'use strict';
  const SPX = (root.SPX = root.SPX || {});
  const { h } = SPX.util;
  const { COLORS, LABEL_PRESETS, LIMITS } = SPX.C;

  function createPanels(ctx) {
    const { store, scanner, layers } = ctx;

    function swatches(current, onPick, allowNone) {
      const wrap = h('div', { class: 'swatches', role: 'group', 'aria-label': 'Color' });
      const make = (id, name) =>
        h('button', {
          class: 'sw' + (id ? '' : ' none') + (current === id ? ' on' : ''),
          type: 'button',
          title: name,
          'aria-label': name,
          'aria-pressed': String(current === id),
          dataset: { color: id || 'none' },
          style: id ? { '--c': 'var(--c-' + id + ')' } : null,
          on: {
            click: () => {
              onPick(id);
              for (const b of wrap.children) {
                const on = b.dataset.color === (id || 'none');
                b.classList.toggle('on', on);
                b.setAttribute('aria-pressed', String(on));
              }
            },
          },
        });
      if (allowNone !== false) wrap.append(make(null, 'No color'));
      for (const c of COLORS) wrap.append(make(c.id, c.name + (c.hint ? ' - ' + c.hint : '')));
      return wrap;
    }

    // ---- info ---------------------------------------------------------------
    function openInfo(anchor) {
      const st = scanner.status();
      const n = scanner.items().length;
      const text = {
        searching: 'Looking for Slack’s sidebar…',
        ready: 'Sidebar recognised - ' + n + ' conversation' + (n === 1 ? '' : 's') + ' seen',
        ondemand: 'Sidebar recognised (checked on demand) - ' + n + ' seen',
        unrecognized: 'Slack’s sidebar wasn’t recognised',
        stopped: 'Stopped',
      }[st];
      const diag = JSON.stringify(SPX.safety.counters(), null, 1);
      const content = h(
        'div',
        { class: 'info' },
        h('div', { class: 'pop-title' }, 'Slack Productivity Strip ', h('span', { class: 'muted' }, 'v' + SPX.C.VERSION)),
        h('p', { class: 'muted' }, 'A local, visual layer on top of Slack. It reads only the names and links of conversations in Slack’s sidebar - never messages - and changes nothing in Slack.'),
        h('div', { class: 'kv' }, h('span', null, 'Sidebar'), h('b', { class: 'status', dataset: { status: st } }, text)),
        st === 'unrecognized' || (st !== 'searching' && n === 0)
          ? h('p', { class: 'muted' }, 'Nothing was found automatically. You can still add conversations: open one in Slack and click “+” on this bar, or paste a link in the organizer.')
          : null,
        h(
          'label',
          { class: 'chk', title: 'Overlay floats above Slack and changes nothing in it, but covers the top 28 px of Slack’s header. Reserve space moves the page down instead (experimental).' },
          h('input', { type: 'checkbox', dataset: { field: 'reserve' }, checked: store.prefs.layoutMode === 'reserve', on: { change: (e) => store.setPrefs({ layoutMode: e.currentTarget.checked ? 'reserve' : 'overlay' }) } }),
          h('span', null, 'Make room: move Slack down 28 px')
        ),
        h(
          'div',
          { class: 'btns' },
          h('button', { class: 'btn', type: 'button', on: { click: () => { scanner.rescan(); layers.close('api'); layers.toast('Looking for Slack’s sidebar again…'); } } }, 'Rescan'),
          h('button', { class: 'btn', type: 'button', on: { click: (e) => copyDiagnostics(e.currentTarget) } }, 'Copy diagnostics'),
          h('button', { class: 'btn', type: 'button', on: { click: () => { layers.close('api'); ctx.openSettings(); } } }, 'Settings…')
        ),
        h('details', null, h('summary', null, 'Diagnostics'), h('pre', { class: 'diag' }, diag))
      );
      layers.popover({ anchor, content, width: 300, align: 'right', label: 'About this bar' });
    }

    async function copyDiagnostics(btn) {
      const snap = JSON.stringify(SPX.safety.snapshot({ sidebar: scanner.status(), seen: scanner.items().length }), null, 2);
      try {
        await root.navigator.clipboard.writeText(snap);
        btn.textContent = 'Copied';
      } catch (e) {
        const ta = h('textarea', { class: 'diag-ta', readOnly: true, rows: '6' });
        ta.value = snap;
        btn.after(ta);
        ta.select();
      }
    }

    // ---- quick add ----------------------------------------------------------
    function openQuickAdd(anchor) {
      const cur = SPX.slack.currentRef();
      if (!cur) {
        layers.popover({
          anchor,
          width: 260,
          align: 'right',
          label: 'Add this conversation',
          content: h('div', null, h('div', { class: 'pop-title' }, 'Add this conversation'), h('p', { class: 'muted' }, 'Open a channel or direct message in Slack first, then click “+” again.')),
        });
        return;
      }
      const ws = store.ws;
      const known = ws.items[cur.convId];
      const existingSection = known ? SPX.model.sectionOf(ws, cur.convId) : null;
      const nameInput = h('input', { class: 'field', type: 'text', value: (known && known.name) || cur.name || cur.convId, maxlength: String(LIMITS.NAME), 'aria-label': 'Display name', spellcheck: 'false' });
      const select = h('select', { class: 'field', 'aria-label': 'Section' }, h('option', { value: '' }, ws.sections.length ? 'No section' : 'No sections yet'));
      for (const s of ws.sections) select.append(h('option', { value: s.id }, s.name));
      if (existingSection) select.value = existingSection.id;
      const pinBox = h('input', { type: 'checkbox', id: 'qa-pin', checked: SPX.model.isPinned(ws, cur.convId) });
      const addBtn = h('button', { class: 'btn primary', type: 'button', on: { click: submit } }, known ? 'Save' : 'Add');
      function submit() {
        const sectionId = select.value;
        const wantPin = pinBox.checked;
        if (!sectionId && !wantPin) {
          layers.toast('Choose a section or pin it.');
          return;
        }
        const typed = nameInput.value;
        store.mutate((w, m) => {
          const ref = { id: cur.convId, kind: cur.kind, name: typed || cur.name };
          if (sectionId) m.addItem(w, ref, sectionId);
          if (wantPin) m.pin(w, ref);
          else m.unpin(w, cur.convId);
          if (!sectionId && !wantPin) return false;
          if (typed && typed !== cur.name) m.renameItem(w, cur.convId, typed, cur.name);
          return true;
        });
        layers.close('api');
      }
      nameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') submit();
      });
      const content = h(
        'div',
        { class: 'qa' },
        h('div', { class: 'pop-title' }, known ? 'This conversation' : 'Add this conversation'),
        h('label', { class: 'lbl-col' }, h('span', null, 'Name'), nameInput),
        h('label', { class: 'lbl-col' }, h('span', null, 'Section'), select),
        h('label', { class: 'chk' }, pinBox, h('span', null, 'Pin to quick access')),
        h('div', { class: 'btns right' }, addBtn)
      );
      layers.popover({ anchor, content, width: 270, align: 'right', label: 'Add this conversation' });
      nameInput.focus();
      nameInput.select();
    }

    // ---- color + label of one conversation ----------------------------------
    function openStyleEditor(spec) {
      const key = spec.key;
      const it = store.ws.items[key];
      if (!it) return;
      const labelInput = h('input', { class: 'field', type: 'text', value: it.label, placeholder: 'Label (optional)', maxlength: String(LIMITS.LABEL), 'aria-label': 'Label', spellcheck: 'false' });
      const saveLabel = () => store.mutate((w, m) => m.setItemLabel(w, key, labelInput.value));
      labelInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          saveLabel();
          layers.close('api');
        }
      });
      const presets = h('div', { class: 'presets' });
      for (const p of LABEL_PRESETS) {
        presets.append(
          h('button', { class: 'chipbtn', type: 'button', on: { click: () => { labelInput.value = p; saveLabel(); } } }, p)
        );
      }
      const content = h(
        'div',
        { class: 'style-ed' },
        h('div', { class: 'pop-title' }, 'Color & label'),
        swatches(it.color, (c) => store.mutate((w, m) => m.setItemColor(w, key, c))),
        h('label', { class: 'lbl-col' }, h('span', null, 'Label'), labelInput),
        presets,
        h(
          'div',
          { class: 'btns right' },
          h('button', { class: 'btn', type: 'button', on: { click: () => { labelInput.value = ''; saveLabel(); } } }, 'Clear label'),
          h('button', { class: 'btn primary', type: 'button', on: { click: () => { saveLabel(); layers.close('api'); } } }, 'Done')
        )
      );
      layers.popover({ anchor: spec.anchor, rect: spec.rect, content, width: 270, label: 'Color and label', onClose: () => { if (labelInput.value !== store.ws.items[key]?.label) saveLabel(); } });
    }

    // ---- section color --------------------------------------------------------
    function openColorPicker(spec) {
      const content = h('div', null, h('div', { class: 'pop-title' }, 'Section color'), swatches(spec.current, (c) => { spec.onPick(c); layers.close('api'); }));
      layers.popover({ anchor: spec.anchor, rect: spec.rect, content, width: 240, label: 'Section color' });
    }

    // ---- confirm ----------------------------------------------------------------
    function confirm(spec) {
      const content = h(
        'div',
        { class: 'confirm' },
        h('p', null, spec.message),
        h(
          'div',
          { class: 'btns right' },
          h('button', { class: 'btn', type: 'button', on: { click: () => layers.close('api') } }, 'Cancel'),
          h('button', { class: 'btn ' + (spec.danger ? 'danger' : 'primary'), type: 'button', dataset: { confirm: 'yes' }, on: { click: () => { layers.close('api'); spec.onConfirm(); } } }, spec.confirmLabel || 'OK')
        )
      );
      layers.popover({ anchor: spec.anchor, rect: spec.rect, content, width: 260, label: 'Confirm' });
    }

    return { openInfo, openQuickAdd, openStyleEditor, openColorPicker, confirm, swatches };
  }

  SPX.createPanels = createPanels;
})(globalThis);
