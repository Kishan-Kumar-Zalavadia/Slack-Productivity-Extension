/* Small, dependency-free helpers. DOM creation here NEVER uses innerHTML: all text goes through textContent / text nodes. */
(function (root) {
  'use strict';
  const SPX = (root.SPX = root.SPX || {});

  // Control chars, zero-width chars and bidi overrides are stripped from every stored string.
  const UNSAFE = new RegExp(
    '[\\u0000-\\u001F\\u007F-\\u009F\\u200B-\\u200F\\u2028\\u2029\\u202A-\\u202E\\u2060-\\u2064\\u2066-\\u2069\\uFEFF]',
    'g'
  );

  function cleanText(v, max) {
    if (typeof v !== 'string') return '';
    let s = v.replace(UNSAFE, ' ').replace(/\s+/g, ' ').trim();
    if (max && s.length > max) s = s.slice(0, max).trim();
    return s;
  }

  function uid(prefix) {
    const bytes = new Uint8Array(8);
    root.crypto.getRandomValues(bytes);
    let s = '';
    for (const b of bytes) s += (b % 36).toString(36);
    return (prefix || '') + s;
  }

  function debounce(fn, ms) {
    let t = null;
    const d = (...a) => {
      clearTimeout(t);
      t = setTimeout(() => {
        t = null;
        fn(...a);
      }, ms);
    };
    d.cancel = () => {
      clearTimeout(t);
      t = null;
    };
    return d;
  }

  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

  // ---- DOM builder -------------------------------------------------------
  const PROPS = new Set(['value', 'checked', 'disabled', 'hidden', 'selected', 'readOnly']);

  function appendKids(el, kids) {
    for (const k of kids) {
      if (k === null || k === undefined || k === false) continue;
      if (Array.isArray(k)) appendKids(el, k);
      else el.append(k instanceof Node ? k : document.createTextNode(String(k)));
    }
  }

  // h('div', {class:'x', on:{click:fn}, style:{'--c':'red'}, dataset:{a:1}}, child, 'text')
  // Styles use CSSOM (setProperty) so they work under strict page CSPs.
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const k of Object.keys(attrs)) {
        const v = attrs[k];
        if (v === undefined || v === null) continue;
        if (k === 'class') {
          if (v) el.className = v;
        } else if (k === 'style') {
          for (const p of Object.keys(v)) if (v[p] !== null && v[p] !== undefined) el.style.setProperty(p, v[p]);
        } else if (k === 'dataset') {
          for (const d of Object.keys(v)) if (v[d] !== null && v[d] !== undefined) el.dataset[d] = String(v[d]);
        } else if (k === 'on') {
          for (const ev of Object.keys(v)) el.addEventListener(ev, v[ev]);
        } else if (PROPS.has(k)) {
          el[k] = v;
        } else if (k.startsWith('aria-')) {
          el.setAttribute(k, String(v));
        } else if (v !== false) {
          el.setAttribute(k, v === true ? '' : String(v));
        }
      }
    }
    appendKids(el, kids);
    return el;
  }

  // True when a key/input event originates in one of OUR text controls.
  function isTextTarget(e) {
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    const t = path[0] || e.target;
    if (!t || !t.matches) return false;
    return t.matches('input, textarea, select, [contenteditable=""], [contenteditable="true"]');
  }

  SPX.util = { cleanText, uid, debounce, clamp, h, isTextTarget };
})(globalThis);
