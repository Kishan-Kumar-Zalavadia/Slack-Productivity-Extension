/*
 * Slack Read-only Adapter.
 *
 * What it reads:   the href of conversation links in Slack's sidebar and the short visible NAME text of each.
 * What it never does: read messages, history, the composer, attachments, cookies, tokens, app state or React
 *                     internals; call any Slack API; modify, move or add listeners to any Slack-owned element.
 *
 * Discovery is best-effort and fails safe: if nothing is recognised the strip keeps working with manually added
 * conversations (current conversation / pasted link).
 *
 * Watching is scoped: a MutationObserver (childList only, debounced) runs on the sidebar container only. If the
 * only container that holds the links would be the whole page, nothing is observed and scans are on demand.
 */
(function (root) {
  'use strict';
  const SPX = (root.SPX = root.SPX || {});
  const { cleanText, debounce } = SPX.util;

  // Slack ids: team/enterprise ids start T/E/W, conversation ids start C (channel), D (DM), G (group).
  const TEAM = '[TEW][A-Z0-9]{4,29}';
  const CONV = '[CDG][A-Z0-9]{4,24}';
  const LINK_RE = new RegExp('/client/(?:' + TEAM + '/)*(' + TEAM + ')/(' + CONV + ')(?=[/?#]|$)');
  const TEAM_RE = new RegExp('/client/(?:' + TEAM + '/)*(' + TEAM + ')(?=[/?#]|$)');
  const CONV_ONLY_RE = new RegExp('^' + CONV + '$');
  const ARCHIVE_RE = new RegExp('^/archives/(' + CONV + ')(?:/|$)');

  // Containers that hold messages / the composer / dialogs. Links inside them are NEVER read.
  const EXCLUDE =
    'main, [role="main"], [data-qa="message_pane"], [data-qa="message_list"], [data-qa="message_container"], ' +
    '[data-qa="messages_container"], .c-message_kit__message, [data-qa="message_input"], .ql-editor, ' +
    '[contenteditable="true"], [role="textbox"], [role="dialog"], [role="menu"]';

  // Best-effort known sidebar containers. The generic heuristic below is the fallback.
  const ROOT_SELECTORS = ['[data-qa="channel_sidebar"]', '.p-channel_sidebar', '.p-workspace__sidebar'];

  // Specific name elements. We never take a link's full textContent (it can include previews/badges).
  const NAME_SELECTORS = ['[data-qa^="channel_sidebar_name_"]', '.p-channel_sidebar__name', '[data-qa="channel_sidebar_name"]'];

  const kindOf = (convId) => (convId[0] === 'D' ? 'dm' : 'channel');

  function parsePath(path) {
    if (typeof path !== 'string' || path.length > 600) return null;
    const m = LINK_RE.exec(path);
    return m ? { teamId: m[1], convId: m[2], kind: kindOf(m[2]) } : null;
  }

  function currentTeamId() {
    const m = TEAM_RE.exec(root.location.pathname);
    return m ? m[1] : null;
  }

  // "general - Acme - Slack" -> "general"; tolerates unread markers and "3 new items" segments.
  function parseTitleName(title) {
    if (typeof title !== 'string') return '';
    let t = title.replace(/^\s*(\*|!|\(\d+\+?\))\s*/, '');
    const parts = t.split(' - ').map((p) => p.trim());
    if (parts.length && parts[parts.length - 1].toLowerCase() === 'slack') parts.pop();
    while (parts.length > 1 && /^\d+\+?\s+new\s+(item|message|notification)s?$/i.test(parts[parts.length - 1])) parts.pop();
    if (parts.length > 1) parts.pop(); // workspace name
    let name = parts.join(' - ');
    name = name.replace(/\s*\(DM\)$/i, '').replace(/^#/, '');
    return cleanText(name, SPX.C.LIMITS.NAME);
  }

  // The conversation open right now, from the URL and the tab title only.
  function currentRef() {
    const r = parsePath(root.location.pathname);
    if (!r) return null;
    return Object.assign({}, r, { name: parseTitleName(root.document.title) });
  }

  // Manual add: accepts an app.slack.com/client/... link, a <workspace>.slack.com/archives/... link, or a bare id.
  function parseSlackLink(text, activeTeamId) {
    const s = String(text || '').trim();
    if (!s || s.length > 400) return null;
    if (CONV_ONLY_RE.test(s)) return activeTeamId ? { teamId: activeTeamId, convId: s, kind: kindOf(s) } : null;
    let u;
    try {
      u = new URL(s);
    } catch (e) {
      return null;
    }
    if (u.protocol !== 'https:' || !/(^|\.)slack\.com$/i.test(u.hostname)) return null;
    const r = parsePath(u.pathname);
    if (r) return r;
    const a = ARCHIVE_RE.exec(u.pathname);
    if (a && activeTeamId) return { teamId: activeTeamId, convId: a[1], kind: kindOf(a[1]) };
    return null;
  }

  function hrefPath(a) {
    const raw = a.getAttribute('href');
    if (!raw) return null;
    if (raw[0] === '/') return raw;
    try {
      const u = new URL(raw, root.location.href);
      return u.origin === root.location.origin ? u.pathname : null;
    } catch (e) {
      return null;
    }
  }

  const refOf = (a) => {
    const p = hrefPath(a);
    return p ? parsePath(p) : null;
  };

  function firstText(el) {
    const w = root.document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n;
    let guard = 0;
    while ((n = w.nextNode()) && guard++ < 25) {
      const t = cleanText(n.nodeValue, SPX.C.LIMITS.NAME);
      if (t) return t;
    }
    return '';
  }

  function extractName(a) {
    for (const sel of NAME_SELECTORS) {
      const el = a.querySelector(sel);
      if (el) {
        const t = firstText(el);
        if (t) return t.replace(/^#/, '');
      }
    }
    const al = a.getAttribute('aria-label');
    if (al) {
      const t = cleanText(al.split(/[,(]/)[0], SPX.C.LIMITS.NAME);
      if (t) return t;
    }
    return firstText(a).replace(/^#/, '');
  }

  const DELAYS = [0, 250, 500, 1000, 2000, 3000, 5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000]; // ~55 s, then stop

  function createScanner(opts) {
    const o = Object.assign({ onUpdate() {}, onStatus() {} }, opts);
    let status = 'stopped';
    let rootEl = null;
    let heuristic = false;
    let observer = null;
    let timer = null;
    let attempt = 0;
    let running = false;
    let sig = '';
    const seen = new Map(); // convId -> {teamId, convId, kind, name}   (names only - never elements)
    const live = new Map(); // convId -> link element (short-lived cache; cleared on stop)

    const setStatus = (s) => {
      if (s === status) return;
      status = s;
      o.onStatus(s);
    };

    function candidates(scope) {
      const out = [];
      const maxX = Math.min(520, root.innerWidth * 0.45);
      const nodes = scope.querySelectorAll('a[href*="/client/"]');
      for (const a of nodes) {
        if (out.length >= 4000) break;
        if (a.closest(EXCLUDE)) continue;
        const ref = refOf(a);
        if (!ref) continue;
        if (heuristic) {
          const r = a.getBoundingClientRect();
          if (!(r.width > 0 && r.height > 0 && r.right <= maxX)) continue;
        }
        out.push({ a, ref });
      }
      return out;
    }

    function commonAncestor(els) {
      let node = els[0].parentElement;
      while (node && !els.every((e) => node.contains(e))) node = node.parentElement;
      return node;
    }

    function findRoot() {
      heuristic = false;
      for (const sel of ROOT_SELECTORS) {
        const el = root.document.querySelector(sel);
        if (el && candidates(el).length) return { root: el, observe: true };
      }
      heuristic = true;
      const cands = candidates(root.document);
      if (!cands.length) return null;
      const anc = commonAncestor(cands.map((c) => c.a));
      const tooBroad = !anc || anc === root.document.body || anc === root.document.documentElement || anc.querySelector('main, [role="main"]');
      return { root: tooBroad ? null : anc, observe: !tooBroad };
    }

    function scan() {
      if (!running) return;
      SPX.safety.count('scans');
      const team = currentTeamId();
      const scope = rootEl && rootEl.isConnected ? rootEl : root.document;
      for (const { a, ref } of candidates(scope)) {
        if (team && ref.teamId !== team) continue;
        if (!seen.has(ref.convId) || !seen.get(ref.convId).name) {
          seen.set(ref.convId, { teamId: ref.teamId, convId: ref.convId, kind: ref.kind, name: extractName(a) });
        } else {
          const nm = extractName(a);
          if (nm) seen.get(ref.convId).name = nm;
        }
        live.set(ref.convId, a);
      }
      let s = '';
      for (const v of seen.values()) s += v.convId + ':' + v.name + '|';
      if (s !== sig) {
        sig = s;
        o.onUpdate(Array.from(seen.values()));
      }
    }

    const debouncedScan = debounce(
      SPX.safety.guard('adapter.observe', () => {
        if (!running) return;
        if (rootEl && !rootEl.isConnected) {
          searchAgain();
          return;
        }
        scan();
      }),
      400
    );

    function adopt(found) {
      rootEl = found.root;
      scan();
      if (found.observe && rootEl) {
        observer = new MutationObserver(debouncedScan);
        observer.observe(rootEl, { childList: true, subtree: true });
        setStatus('ready');
      } else {
        setStatus('ondemand');
      }
    }

    const tryFind = SPX.safety.guard('adapter.find', () => {
      timer = null;
      if (!running) return;
      const found = findRoot();
      if (found) {
        adopt(found);
        return;
      }
      attempt++;
      if (attempt >= DELAYS.length) {
        setStatus('unrecognized');
        return;
      }
      timer = setTimeout(tryFind, DELAYS[attempt]);
    });

    function disconnect() {
      if (observer) observer.disconnect();
      observer = null;
      debouncedScan.cancel();
      clearTimeout(timer);
      timer = null;
    }

    function searchAgain() {
      disconnect();
      rootEl = null;
      attempt = 0;
      setStatus('searching');
      timer = setTimeout(tryFind, 0);
    }

    return {
      start() {
        running = true;
        seen.clear();
        live.clear();
        sig = '';
        status = 'stopped';
        searchAgain();
      },
      stop() {
        running = false;
        disconnect();
        rootEl = null;
        live.clear();
        seen.clear();
        sig = '';
        setStatus('stopped');
      },
      rescan() {
        if (!running) return;
        searchAgain();
      },
      scan, // on-demand (route change, organizer open, "Rescan")
      items: () => Array.from(seen.values()),
      status: () => status,
      has: (convId) => seen.has(convId),

      // The Slack-owned link for a conversation, or null when Slack isn't currently rendering it.
      findAnchor(convId) {
        if (!/^[CDG][A-Z0-9]{4,24}$/.test(convId)) return null;
        const cached = live.get(convId);
        if (cached && cached.isConnected) {
          const r = refOf(cached);
          if (r && r.convId === convId) return cached;
        }
        const team = currentTeamId();
        const scope = rootEl && rootEl.isConnected ? rootEl : root.document;
        for (const a of scope.querySelectorAll('a[href*="' + convId + '"]')) {
          if (a.closest(EXCLUDE)) continue;
          const r = refOf(a);
          if (r && r.convId === convId && (!team || r.teamId === team)) {
            live.set(convId, a);
            return a;
          }
        }
        return null;
      },
    };
  }

  SPX.slack = { parsePath, currentTeamId, currentRef, parseTitleName, parseSlackLink, createScanner, kindOf };
})(globalThis);
