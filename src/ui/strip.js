/*
 * Top Navigation Manager - the bookmark-style strip.
 * Renders ONLY from the store (sections, order, names, colors, labels, pins), so it is always identical to the
 * organizer. Never keeps its own copy of the data.
 *
 * Layout:  [★ pinned] | [ Section ▾ ][ Section ▾ ] … (scrolls, with arrows + "all sections" menu) | [+][≡][ⓘ][⏻]
 */
(function (root) {
  'use strict';
  const SPX = (root.SPX = root.SPX || {});
  const { h } = SPX.util;
  const icon = SPX.icon;

  function createStrip(ctx) {
    const { store, layers, panels, navigator, scanner } = ctx;
    const M = SPX.model;

    const el = h('div', { class: 'strip', role: 'toolbar', 'aria-label': 'Slack Productivity Strip', 'aria-orientation': 'horizontal' });
    const pinsEl = h('div', { class: 'pins' });
    const sepEl = h('div', { class: 'sep', 'aria-hidden': 'true' });
    const arrowL = h('button', { class: 'ib scroll-btn', type: 'button', 'aria-label': 'Scroll sections left', hidden: true, on: { click: () => scrollBy(-1) } }, icon('chevL', 12));
    const arrowR = h('button', { class: 'ib scroll-btn', type: 'button', 'aria-label': 'Scroll sections right', hidden: true, on: { click: () => scrollBy(1) } }, icon('chevR', 12));
    const scroller = h('div', { class: 'sections', role: 'presentation' });
    const moreBtn = h('button', { class: 'ib', type: 'button', 'aria-label': 'All sections', title: 'All sections', hidden: true, 'aria-haspopup': 'menu', on: { click: () => openAllSections() } }, icon('more', 14));
    const tools = h('div', { class: 'tools' });
    el.append(pinsEl, sepEl, arrowL, scroller, arrowR, moreBtn, tools);

    let openSectionId = null; // 'pins' or a section id
    let hoverOpenedId = null; // dropdown opened by hover-switching: the click that follows must keep it open, not toggle it shut
    let dropdownEl = null;
    let disposers = [];
    let nowId = null; // currently open conversation id (read-only, for highlighting)

    const dis = (target, type, fn, opts) => {
      target.addEventListener(type, fn, opts);
      disposers.push(() => target.removeEventListener(type, fn, opts));
    };

    // ---- helpers ------------------------------------------------------------
    function colorStyle(c) {
      return c ? { '--c': 'var(--c-' + c + ')' } : null;
    }

    function itemRow(it, opts) {
      const o = opts || {};
      const nameEl = h('span', { class: 'ir-name' }, it.name);
      const row = h(
        'button',
        {
          class: 'ir' + (nowId === it.id ? ' current' : ''),
          type: 'button',
          role: 'menuitem',
          title: it.name + (it.label ? ' - ' + it.label : ''),
          dataset: { conv: it.id, kind: it.kind },
          'aria-current': nowId === it.id ? 'page' : null,
          style: colorStyle(it.color),
          on: {
            click: () => go(it.id),
            contextmenu: (e) => {
              e.preventDefault();
              itemMenu(it, { rect: { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }, sectionId: o.sectionId });
            },
          },
        },
        h('span', { class: 'dot' + (it.color ? '' : ' nocolor'), 'aria-hidden': 'true' }),
        h('span', { class: 'kind', 'aria-hidden': 'true' }, it.kind === 'dm' ? '@' : '#'),
        nameEl,
        it.label ? h('span', { class: 'tag' }, it.label) : null,
        h('span', {
          class: 'ir-more',
          role: 'button',
          'aria-label': 'Options for ' + it.name,
          title: 'Options',
          tabindex: '-1',
          on: {
            click: (e) => {
              e.stopPropagation();
              itemMenu(it, { anchor: e.currentTarget, sectionId: o.sectionId });
            },
          },
        }, icon('more', 14))
      );
      return row;
    }

    function itemMenu(it, o) {
      const ws = store.ws;
      const pinned = M.isPinned(ws, it.id);
      const sec = M.sectionOf(ws, it.id);
      const move = ws.sections.filter((s) => !sec || s.id !== sec.id).map((s) => ({ label: 'Move to ' + s.name, onSelect: () => store.mutate((w, m) => m.moveItem(w, it.id, s.id)) }));
      layers.menu({
        anchor: o.anchor,
        rect: o.rect,
        align: o.anchor ? 'right' : 'left',
        label: 'Options for ' + it.name,
        items: [
          { label: pinned ? 'Unpin' : 'Pin to quick access', onSelect: () => store.mutate((w, m) => (pinned ? m.unpin(w, it.id) : m.pin(w, it))) },
          { label: 'Color & label…', onSelect: () => setTimeout(() => panels.openStyleEditor({ key: it.id, rect: o.rect || (o.anchor && o.anchor.getBoundingClientRect()) }), 0) },
          ...(move.length ? [{ sep: true }, ...move] : []),
          { sep: true },
          ...(o.sectionId === 'pins' ? [{ label: 'Move left', onSelect: () => movePin(it.id, -1) }, { label: 'Move right', onSelect: () => movePin(it.id, 1) }] : []),
          { label: 'Hide from bar', onSelect: () => hide(it) },
          ...(sec ? [{ label: 'Remove from “' + sec.name + '”', onSelect: () => store.mutate((w, m) => m.removeFromSection(w, it.id)) }] : []),
        ],
      });
    }

    function hide(it) {
      store.mutate((w, m) => m.hideItem(w, it.id));
      layers.toast('Hidden from this bar only - restore it from the organizer.', { actionLabel: 'Undo', onAction: () => store.mutate((w, m) => m.restoreItem(w, it.id)) });
    }

    function movePin(key, d) {
      const i = store.ws.pinned.indexOf(key);
      if (i >= 0) store.mutate((w, m) => m.movePin(w, key, i + d));
    }

    async function go(convId) {
      layers.close('select'); // closes immediately after selecting
      const r = await navigator.navigate(convId);
      if (!r.ok) {
        const msg =
          r.reason === 'not-in-sidebar'
            ? 'Slack isn’t listing that conversation in its sidebar right now, and “open by loading the page” is turned off in Settings.'
            : 'Slack didn’t open that conversation. Nothing was changed.';
        layers.toast(msg, { timeout: 7000 });
      }
    }

    // ---- dropdowns ------------------------------------------------------------
    function buildDropdownContent(sectionId) {
      const ws = store.ws;
      if (sectionId === 'pins') {
        const list = M.visiblePinned(ws);
        return list.length ? list.map((it) => itemRow(it, { sectionId: 'pins' })) : [h('div', { class: 'empty' }, 'No pinned conversations yet.')];
      }
      const s = M.findSection(ws, sectionId);
      if (!s) return [h('div', { class: 'empty' }, 'Section not found.')];
      const list = M.visibleItems(ws, s);
      return list.length ? list.map((it) => itemRow(it, { sectionId })) : [h('div', { class: 'empty' }, 'Nothing here yet. Use the organizer to add conversations.')];
    }

    function anchorFor(sectionId) {
      const q = sectionId === 'pins' ? '[data-pins-menu]' : '[data-sec="' + sectionId + '"]';
      return el.querySelector(q);
    }

    function openDropdown(sectionId) {
      const anchor = anchorFor(sectionId);
      if (!anchor) return;
      const ws = store.ws;
      const sec = sectionId === 'pins' ? null : M.findSection(ws, sectionId);
      const box = h('div', { class: 'dd', role: 'menu', 'aria-label': sectionId === 'pins' ? 'Pinned' : sec ? sec.name : 'Section', style: colorStyle(sec && sec.color) }, ...buildDropdownContent(sectionId));
      box.addEventListener('keydown', (e) => ddKey(e, box, sectionId));
      dropdownEl = box;
      openSectionId = sectionId;
      const ar = anchor.getBoundingClientRect();
      layers.open({
        el: box,
        anchor,
        rect: { left: ar.left, right: ar.right, top: ar.top, bottom: el.getBoundingClientRect().bottom },
        gap: 0,
        kind: 'dropdown',
        onClose: (reason) => {
          if (dropdownEl !== box) return; // a newer dropdown already replaced this one; keep its state
          hoverOpenedId = null;
          dropdownEl = null;
          openSectionId = null;
          renderButtonsState();
          if (reason === 'escape' && anchor.isConnected) anchor.focus({ preventScroll: true });
        },
      });
      renderButtonsState();
      const first = box.querySelector('.ir');
      if (first && root.__spxFocusDropdown !== false) first.focus({ preventScroll: true });
    }

    function toggleDropdown(sectionId) {
      if (openSectionId === sectionId && layers.isOpen()) {
        if (hoverOpenedId === sectionId) hoverOpenedId = null; // the person clicked what hover just opened: keep it
        else layers.close('toggle');
      } else {
        hoverOpenedId = null;
        openDropdown(sectionId);
      }
    }

    function hoverSwitch(sectionId) {
      if (layers.isOpen() && layers.kind() === 'dropdown' && openSectionId !== sectionId) {
        openDropdown(sectionId);
        hoverOpenedId = sectionId;
      }
    }

    function ddKey(e, box, sectionId) {
      const rows = Array.from(box.querySelectorAll('.ir'));
      const idx = rows.indexOf(box.getRootNode().activeElement);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        (rows[idx + 1] || rows[0]) && (rows[idx + 1] || rows[0]).focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        (idx <= 0 ? rows[rows.length - 1] : rows[idx - 1]) && (idx <= 0 ? rows[rows.length - 1] : rows[idx - 1]).focus();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const ids = order();
        const i = ids.indexOf(sectionId);
        const n = ids[(i + (e.key === 'ArrowRight' ? 1 : -1) + ids.length) % ids.length];
        if (n) openDropdown(n);
      } else if (e.key === 'Tab') {
        layers.close('tab');
      }
    }

    const order = () => {
      const ids = store.ws.sections.map((s) => s.id);
      return store.prefs.pinnedStyle === 'menu' ? ['pins', ...ids] : ids;
    };

    function renderButtonsState() {
      for (const b of el.querySelectorAll('[data-sec], [data-pins-menu]')) {
        const id = b.dataset.sec || 'pins';
        const open = openSectionId === id && layers.isOpen();
        b.classList.toggle('open', open);
        b.setAttribute('aria-expanded', String(open));
      }
    }

    function openAllSections() {
      const ws = store.ws;
      layers.menu({
        anchor: moreBtn,
        align: 'right',
        label: 'All sections',
        items: ws.sections.length ? ws.sections.map((s) => ({ label: s.name + ' (' + M.visibleItems(ws, s).length + ')', onSelect: () => setTimeout(() => { const b = scroller.querySelector('[data-sec="' + s.id + '"]'); if (b) b.scrollIntoView({ inline: 'center', block: 'nearest' }); openDropdown(s.id); }, 0) })) : [{ label: 'No sections yet', disabled: true }],
      });
    }

    // ---- render -----------------------------------------------------------------
    function sectionButton(s) {
      const count = M.visibleItems(store.ws, s).length;
      return h(
        'button',
        {
          class: 'sb' + (s.color ? ' colored' : ''),
          type: 'button',
          'aria-haspopup': 'menu',
          'aria-expanded': 'false',
          title: s.name + ' (' + count + ')',
          dataset: { sec: s.id },
          style: colorStyle(s.color),
          on: {
            click: () => toggleDropdown(s.id),
            pointerenter: () => hoverSwitch(s.id), // bookmark-bar style hover switching
            keydown: (e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                openDropdown(s.id);
              } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                const btns = Array.from(el.querySelectorAll('.sb, .pin-menu'));
                const i = btns.indexOf(e.currentTarget);
                const n = btns[i + (e.key === 'ArrowRight' ? 1 : -1)];
                if (n) {
                  e.preventDefault();
                  n.focus();
                }
              }
            },
          },
        },
        s.color ? h('span', { class: 'sb-dot', 'aria-hidden': 'true' }) : null,
        h('span', { class: 'sb-name' }, s.name),
        h('span', { class: 'caret', 'aria-hidden': 'true' }, icon('caret', 10))
      );
    }

    function renderPins() {
      const ws = store.ws;
      const list = M.visiblePinned(ws);
      const kids = [];
      if (store.prefs.pinnedStyle === 'menu') {
        kids.push(
          h('button', { class: 'sb pin-menu', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: 'Pinned (' + list.length + ')', dataset: { pinsMenu: '1' }, on: { click: () => toggleDropdown('pins'), pointerenter: () => hoverSwitch('pins') } }, h('span', { class: 'star' }, icon('star', 12, { filled: true })), h('span', { class: 'sb-name' }, 'Pinned'), h('span', { class: 'caret' }, icon('caret', 10)))
        );
      } else if (list.length) {
        kids.push(h('span', { class: 'star', title: 'Pinned', 'aria-hidden': 'true' }, icon('star', 12, { filled: true })));
        for (const it of list) {
          kids.push(
            h(
              'button',
              {
                class: 'chip' + (nowId === it.id ? ' current' : ''),
                type: 'button',
                title: it.name + (it.label ? ' - ' + it.label : ''),
                dataset: { conv: it.id, pin: '1' },
                style: colorStyle(it.color),
                'aria-current': nowId === it.id ? 'page' : null,
                on: {
                  click: () => go(it.id),
                  contextmenu: (e) => {
                    e.preventDefault();
                    itemMenu(it, { rect: { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }, sectionId: 'pins' });
                  },
                },
              },
              it.color ? h('span', { class: 'dot' }) : null,
              h('span', { class: 'kind' }, it.kind === 'dm' ? '@' : '#'),
              h('span', { class: 'chip-name' }, it.name),
              it.label ? h('span', { class: 'tag' }, it.label) : null
            )
          );
        }
      }
      pinsEl.replaceChildren(...kids);
      pinsEl.hidden = !kids.length;
      sepEl.hidden = !kids.length;
    }

    function renderTools() {
      const ws = store.ws;
      const kids = [];
      if (ws) {
        kids.push(
          h('button', { class: 'ib', type: 'button', title: 'Add the open conversation', 'aria-label': 'Add the open conversation to a section or pin it', dataset: { act: 'quick-add' }, on: { click: (e) => panels.openQuickAdd(e.currentTarget) } }, icon('bookmarkPlus', 15)),
          h('button', { class: 'ib', type: 'button', title: 'Organizer', 'aria-label': 'Show or hide the organizer', 'aria-pressed': String(ctx.isOrganizerOpen()), dataset: { act: 'organizer' }, on: { click: () => ctx.toggleOrganizer() } }, icon('panel', 15))
        );
      }
      kids.push(
        h('button', { class: 'ib', type: 'button', title: 'About / status', 'aria-label': 'About and status', dataset: { act: 'info' }, on: { click: (e) => panels.openInfo(e.currentTarget) } }, icon('info', 15)),
        h('button', { class: 'ib power', type: 'button', title: 'Turn the strip off', 'aria-label': 'Turn the strip off', dataset: { act: 'off' }, on: { click: () => ctx.turnOff() } }, icon('power', 15))
      );
      tools.replaceChildren(...kids);
    }

    function render() {
      const ws = store.ws;
      if (!ws) {
        scroller.replaceChildren(h('span', { class: 'hint' }, 'Open a Slack workspace to organise it'));
        pinsEl.replaceChildren();
        pinsEl.hidden = sepEl.hidden = true;
        renderTools();
        updateOverflow();
        return;
      }
      renderPins();
      if (ws.sections.length) {
        scroller.replaceChildren(...ws.sections.map(sectionButton));
      } else {
        scroller.replaceChildren(
          h('button', { class: 'hint-btn', type: 'button', on: { click: () => ctx.openOrganizer() } }, 'No sections yet - open the organizer to create one')
        );
      }
      renderTools();
      // keep an open dropdown live-updated
      if (layers.isOpen() && layers.kind() === 'dropdown' && dropdownEl && openSectionId) {
        const focusedConv = dropdownEl.getRootNode().activeElement && dropdownEl.getRootNode().activeElement.dataset && dropdownEl.getRootNode().activeElement.dataset.conv;
        if (openSectionId !== 'pins' && !M.findSection(ws, openSectionId)) layers.close('gone');
        else {
          dropdownEl.replaceChildren(...buildDropdownContent(openSectionId));
          if (focusedConv) {
            const again = dropdownEl.querySelector('[data-conv="' + focusedConv + '"]');
            if (again) again.focus({ preventScroll: true });
          }
        }
        renderButtonsState();
      }
      updateOverflow();
    }

    // ---- overflow ------------------------------------------------------------------
    function updateOverflow() {
      const over = scroller.scrollWidth - scroller.clientWidth > 2;
      moreBtn.hidden = !over;
      arrowL.hidden = !over || scroller.scrollLeft <= 1;
      arrowR.hidden = !over || scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 1;
    }
    function scrollBy(dir) {
      scroller.scrollBy({ left: dir * Math.max(120, scroller.clientWidth * 0.6), behavior: 'smooth' });
    }

    function markCurrent(ref) {
      const next = ref ? ref.convId : null;
      if (next === nowId) return;
      nowId = next;
      for (const b of el.querySelectorAll('[data-conv]')) {
        const on = b.dataset.conv === nowId;
        b.classList.toggle('current', on);
        if (on) b.setAttribute('aria-current', 'page');
        else b.removeAttribute('aria-current');
      }
    }

    // ---- lifecycle -------------------------------------------------------------------
    function mount(parent) {
      parent.appendChild(el);
      scroller.addEventListener('scroll', updateOverflow, { passive: true });
      disposers.push(() => scroller.removeEventListener('scroll', updateOverflow));
      scroller.addEventListener(
        'wheel',
        (e) => {
          if (scroller.scrollWidth <= scroller.clientWidth) return;
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            e.preventDefault();
            scroller.scrollLeft += e.deltaY;
          }
        },
        { passive: false }
      );
      let ro = null;
      if (typeof ResizeObserver === 'function') {
        ro = new ResizeObserver(SPX.util.debounce(SPX.safety.guard('strip.resize', updateOverflow), 80));
        ro.observe(el);
        ro.observe(scroller);
        disposers.push(() => ro.disconnect());
      }
      markCurrent(navigator.current());
      render();
    }

    function destroy() {
      disposers.forEach((fn) => fn());
      disposers = [];
      el.remove();
    }

    return { el, mount, destroy, render, markCurrent, openDropdown, updateOverflow, scroller, get openSectionId() { return openSectionId; } };
  }

  SPX.createStrip = createStrip;
})(globalThis);
