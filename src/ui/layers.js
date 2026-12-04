/*
 * Layers: one transient surface at a time (dropdown, context menu or popover) plus toasts.
 *
 * Close rules (all live only WHILE something is open, then the listeners are removed):
 *   - pointerdown outside the surface (and outside its anchor)  -> close; the click still reaches its target
 *   - Escape                                                    -> close; the key is consumed so Slack never sees it
 *     (Slack uses Esc for "mark as read" - an Esc that only meant "close my dropdown" must not trigger that)
 *   - window resize                                             -> close
 */
(function (root) {
  'use strict';
  const SPX = (root.SPX = root.SPX || {});
  const { h } = SPX.util;

  function createLayers(layerEl, hostEl, shadowRoot) {
    let cur = null; // { el, anchor, onClose, kind }
    let toastEl = null;
    let toastTimer = null;
    let lastToast = { text: '', at: 0 };

    const rectOf = (spec) => spec.rect || (spec.anchor && spec.anchor.getBoundingClientRect()) || { left: 8, right: 8, top: 40, bottom: 40 };

    function place(el, rect, opts) {
      const o = opts || {};
      const vw = root.document.documentElement.clientWidth;
      const vh = root.document.documentElement.clientHeight;
      const w = el.offsetWidth;
      const hh = el.offsetHeight;
      let left = o.align === 'right' ? rect.right - w : rect.left;
      left = Math.max(8, Math.min(left, vw - w - 8));
      const gap = o.gap === undefined ? 3 : o.gap;
      let top = rect.bottom + gap;
      if (top + hh > vh - 8) {
        const above = rect.top - hh - gap;
        if (above >= 8) top = above;
        else {
          top = Math.max(8, vh - hh - 8);
          el.style.setProperty('max-height', vh - 16 + 'px');
        }
      }
      el.style.setProperty('left', left + 'px');
      el.style.setProperty('top', top + 'px');
    }

    // Outside-click detection must work with a CLOSED shadow root. For a listener outside the shadow tree the event is
    // retargeted to the host element and composedPath() does not expose our internals, so it is done in two parts:
    //   1. window (capture): a pointerdown whose target is NOT our host is certainly outside -> close
    //   2. shadow root (capture): for pointerdowns inside our UI, composedPath() is complete -> close unless the press
    //      is on the open surface or on its anchor
    function onWindowDown(e) {
      if (!cur) return;
      if (hostEl && e.target === hostEl) return; // inside our UI; the shadow-root listener decides
      close('outside');
    }
    function onShadowDown(e) {
      if (!cur) return;
      const path = e.composedPath();
      if (path.includes(cur.el) || (cur.anchor && path.includes(cur.anchor))) return;
      close('outside');
    }
    function onKey(e) {
      if (!cur) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        close('escape');
      }
    }
    const onResize = () => close('resize');

    function attach() {
      root.addEventListener('pointerdown', onWindowDown, true);
      if (shadowRoot) shadowRoot.addEventListener('pointerdown', onShadowDown, true);
      root.addEventListener('keydown', onKey, true);
      root.addEventListener('resize', onResize);
    }
    function detach() {
      root.removeEventListener('pointerdown', onWindowDown, true);
      if (shadowRoot) shadowRoot.removeEventListener('pointerdown', onShadowDown, true);
      root.removeEventListener('keydown', onKey, true);
      root.removeEventListener('resize', onResize);
    }

    function close(reason) {
      if (!cur) return;
      const c = cur;
      cur = null;
      detach();
      c.el.remove();
      if (c.onClose) {
        try {
          c.onClose(reason);
        } catch (e) {
          SPX.safety.reportError('layers.onClose', e);
        }
      }
      if (reason === 'escape' && c.anchor && c.anchor.isConnected && c.anchor.focus) {
        try {
          c.anchor.focus({ preventScroll: true });
        } catch (e) {
          /* ignore */
        }
      }
    }

    // spec: { el, anchor?, rect?, align?, gap?, onClose?, kind? }
    function open(spec) {
      close('replace');
      spec.el.style.setProperty('visibility', 'hidden');
      layerEl.appendChild(spec.el);
      place(spec.el, rectOf(spec), spec);
      spec.el.style.removeProperty('visibility');
      cur = { el: spec.el, anchor: spec.anchor || null, onClose: spec.onClose, kind: spec.kind || 'popover' };
      attach();
      return { close: () => close('api'), el: spec.el, reposition: () => place(spec.el, rectOf(spec), spec) };
    }

    // items: [{label, onSelect, danger, disabled, checked, sep:true, heading:'text'}]
    function menu(spec) {
      const el = h('div', { class: 'menu', role: 'menu', 'aria-label': spec.label || 'Actions' });
      const buttons = [];
      for (const it of spec.items) {
        if (!it) continue;
        if (it.sep) {
          el.append(h('div', { class: 'msep', role: 'separator' }));
          continue;
        }
        if (it.heading) {
          el.append(h('div', { class: 'mhead' }, it.heading));
          continue;
        }
        const b = h(
          'button',
          {
            class: 'mi' + (it.danger ? ' danger' : ''),
            type: 'button',
            role: it.checked !== undefined ? 'menuitemcheckbox' : 'menuitem',
            disabled: !!it.disabled,
            'aria-checked': it.checked !== undefined ? String(!!it.checked) : null,
            on: {
              click: () => {
                handle.close();
                if (it.onSelect) it.onSelect();
              },
            },
          },
          h('span', { class: 'mi-check', 'aria-hidden': 'true' }, it.checked ? SPX.icon('check', 12) : null),
          h('span', { class: 'mi-label' }, it.label)
        );
        buttons.push(b);
        el.append(b);
      }
      el.addEventListener('keydown', (e) => {
        const enabled = buttons.filter((b) => !b.disabled);
        const i = enabled.indexOf(root.document.activeElement && el.getRootNode().activeElement);
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          (enabled[i + 1] || enabled[0]) && (enabled[i + 1] || enabled[0]).focus();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          const t = i <= 0 ? enabled[enabled.length - 1] : enabled[i - 1];
          t && t.focus();
        } else if (e.key === 'Home') {
          e.preventDefault();
          enabled[0] && enabled[0].focus();
        } else if (e.key === 'End') {
          e.preventDefault();
          enabled[enabled.length - 1] && enabled[enabled.length - 1].focus();
        } else if (e.key === 'Tab') {
          handle.close();
        }
      });
      const handle = open(Object.assign({}, spec, { el, kind: 'menu' }));
      const first = buttons.find((b) => !b.disabled);
      if (first) first.focus({ preventScroll: true });
      return handle;
    }

    function popover(spec) {
      const el = h('div', { class: 'pop', role: 'dialog', 'aria-label': spec.label || 'Details' }, spec.content);
      if (spec.width) el.style.setProperty('width', spec.width + 'px');
      return open(Object.assign({}, spec, { el, kind: 'popover' }));
    }

    function toast(text, opts) {
      const o = opts || {};
      const now = Date.now();
      if (text === lastToast.text && now - lastToast.at < 8000) return; // never nag with the same message
      lastToast = { text, at: now };
      if (toastEl) toastEl.remove();
      clearTimeout(toastTimer);
      toastEl = h(
        'div',
        { class: 'toast', role: 'status' },
        h('span', null, text),
        o.actionLabel
          ? h(
              'button',
              {
                class: 'toast-act',
                type: 'button',
                on: {
                  click: () => {
                    clearToast();
                    if (o.onAction) o.onAction();
                  },
                },
              },
              o.actionLabel
            )
          : null
      );
      layerEl.appendChild(toastEl);
      toastTimer = setTimeout(clearToast, o.timeout || 4500);
    }
    function clearToast() {
      clearTimeout(toastTimer);
      if (toastEl) toastEl.remove();
      toastEl = null;
    }

    function destroy() {
      close('destroy');
      clearToast();
    }

    return { open, menu, popover, toast, close, destroy, isOpen: () => !!cur, kind: () => (cur ? cur.kind : null), place };
  }

  SPX.createLayers = createLayers;
})(globalThis);
