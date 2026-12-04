/*
 * Drag-and-Drop Manager (HTML5 DnD, event-delegated on ONE container inside our shadow root).
 *
 * Markup contract (data attributes on our own elements):
 *   data-drag="item|section"  data-key / data-id  data-from       -> what can be dragged
 *   data-drop="row|list"      data-kind="item|section|items"      -> where it can land
 *   data-list="section:<id>|pinned"                               -> which list a row/list belongs to
 * The manager only works out WHERE (target + before/after) and paints the indicator;
 * the organizer decides what the drop means and changes the model through the store.
 */
(function (root) {
  'use strict';
  const SPX = (root.SPX = root.SPX || {});

  function create(container, opts) {
    let payload = null;
    let marked = [];

    function clearMarks() {
      for (const el of marked) el.classList.remove('drop-before', 'drop-after', 'drop-into');
      marked = [];
    }

    function targetFor(el) {
      if (!payload || !el || !el.closest) return null;
      if (payload.type === 'section') {
        const t = el.closest('[data-drop="row"][data-kind="section"]');
        return t ? { el: t, kind: 'row', list: 'sections', id: t.dataset.id } : null;
      }
      const row = el.closest('[data-drop="row"][data-kind="item"]');
      if (row) return { el: row, kind: 'row', list: row.dataset.list, key: row.dataset.key };
      const list = el.closest('[data-drop="list"][data-kind="items"]');
      if (list) return { el: list, kind: 'list', list: list.dataset.list };
      return null;
    }

    function position(t, y) {
      if (t.kind !== 'row') return 'end';
      const r = t.el.getBoundingClientRect();
      return y < r.top + r.height / 2 ? 'before' : 'after';
    }

    function onDragStart(e) {
      const src = e.target && e.target.closest ? e.target.closest('[data-drag]') : null;
      if (!src || (e.target.matches && e.target.matches('input, textarea'))) return;
      payload = { type: src.dataset.drag, key: src.dataset.key, id: src.dataset.id, from: src.dataset.from };
      e.dataTransfer.effectAllowed = 'move';
      try {
        e.dataTransfer.setData('text/plain', 'spx');
      } catch (err) {
        /* ignore */
      }
      src.classList.add('dragging');
    }

    function onDragOver(e) {
      if (!payload) return;
      const t = targetFor(e.target);
      clearMarks();
      if (!t) return;
      const pos = position(t, e.clientY);
      if (!opts.canDrop(payload, Object.assign({ pos }, t))) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (t.kind === 'row') {
        t.el.classList.add(pos === 'before' ? 'drop-before' : 'drop-after');
      } else {
        t.el.classList.add('drop-into');
      }
      marked.push(t.el);
      // auto-scroll the nearest scroll area while dragging near its edges
      const sc = opts.scroller;
      if (sc) {
        const r = sc.getBoundingClientRect();
        if (e.clientY < r.top + 28) sc.scrollTop -= 12;
        else if (e.clientY > r.bottom - 28) sc.scrollTop += 12;
      }
    }

    function onDrop(e) {
      if (!payload) return;
      const t = targetFor(e.target);
      if (!t) return;
      const pos = position(t, e.clientY);
      const full = Object.assign({ pos }, t);
      if (!opts.canDrop(payload, full)) return;
      e.preventDefault();
      const p = payload;
      end();
      opts.onDrop(p, full);
    }

    function end() {
      clearMarks();
      for (const el of container.querySelectorAll('.dragging')) el.classList.remove('dragging');
      payload = null;
    }

    container.addEventListener('dragstart', onDragStart);
    container.addEventListener('dragover', onDragOver);
    container.addEventListener('drop', onDrop);
    container.addEventListener('dragend', end);
    container.addEventListener('dragleave', (e) => {
      if (!e.relatedTarget || !container.contains(e.relatedTarget)) clearMarks();
    });

    return {
      destroy() {
        container.removeEventListener('dragstart', onDragStart);
        container.removeEventListener('dragover', onDragOver);
        container.removeEventListener('drop', onDrop);
        container.removeEventListener('dragend', end);
        payload = null;
      },
    };
  }

  SPX.dnd = { create };
})(globalThis);
