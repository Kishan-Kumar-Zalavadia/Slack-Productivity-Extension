/* Inline SVG icons (original, simple stroke glyphs). Built with createElementNS - no markup strings. */
(function (root) {
  'use strict';
  const SPX = (root.SPX = root.SPX || {});

  const P = {
    caret: ['M6 9l6 6 6-6'],
    chevL: ['M15 6l-6 6 6 6'],
    chevR: ['M9 6l6 6-6 6'],
    chevD: ['M6 9l6 6 6-6'],
    star: ['M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9 6.8 19.6l1-5.8-4.3-4.1 5.9-.9z'],
    plus: ['M12 5v14M5 12h14'],
    panel: ['M4 6h16M4 12h16M4 18h10'],
    info: ['M12 3a9 9 0 100 18 9 9 0 000-18z', 'M12 11v5M12 8h.01'],
    power: ['M12 3v8', 'M6.3 6.3a8 8 0 1011.4 0'],
    close: ['M6 6l12 12M18 6L6 18'],
    more: ['M5 12h.01M12 12h.01M19 12h.01'],
    grip: ['M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01'],
    eyeOff: ['M3 3l18 18', 'M10.6 6.2A9.8 9.8 0 0112 6c5 0 8.5 4 9.5 6a14 14 0 01-2.7 3.4', 'M6.6 7.6C4.7 9 3.4 10.9 2.5 12c1 2 4.5 6 9.5 6 1.3 0 2.5-.3 3.6-.8'],
    restore: ['M9 14L4 9l5-5', 'M4 9h10a6 6 0 010 12h-3'],
    bookmarkPlus: ['M7 4h10a1 1 0 011 1v15l-6-4-6 4V5a1 1 0 011-1z', 'M12 7.5v5M9.5 10h5'],
    check: ['M5 12l5 5 9-10'],
    search: ['M11 4a7 7 0 100 14 7 7 0 000-14z', 'M20 20l-4-4'],
  };
  const THICK = new Set(['more', 'grip']);

  function icon(name, size, opts) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    const s = String(size || 14);
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', s);
    svg.setAttribute('height', s);
    svg.setAttribute('fill', opts && opts.filled ? 'currentColor' : 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', THICK.has(name) ? '3' : '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    for (const d of P[name] || []) {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    }
    return svg;
  }

  SPX.icon = icon;
})(globalThis);
