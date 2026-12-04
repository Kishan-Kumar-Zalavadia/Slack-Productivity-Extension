/*
 * Safety & Recovery Manager.
 *  - error boundary: every callback is wrapped with guard(); errors never reach Slack.
 *  - error budget: too many errors in a short time switches the visual layer OFF for this page (fail safe).
 *  - orphan detection: if the extension is reloaded/updated while Slack is open, this content script tears down.
 *  - diagnostics: an in-memory ring buffer of events and counters. It never contains conversation names,
 *    message text or anything from Slack's DOM, and it is never persisted or transmitted.
 */
(function (root) {
  'use strict';
  const SPX = (root.SPX = root.SPX || {});

  const MAX_EVENTS = 100;
  const WINDOW_MS = 10000;
  const MAX_ERRORS = 6;

  const diag = { events: [], counters: {} };
  let errTimes = [];
  let tripped = false;
  let lost = false;
  let handlers = { onTrip() {}, onContextLost() {} };
  let installed = null;

  function note(kind, message, data) {
    diag.events.push({ t: Date.now(), kind, message: String(message).slice(0, 200), data: data || null });
    if (diag.events.length > MAX_EVENTS) diag.events.shift();
  }

  function count(name, n) {
    diag.counters[name] = (diag.counters[name] || 0) + (n || 1);
  }

  function alive() {
    try {
      return !!(root.chrome && root.chrome.runtime && root.chrome.runtime.id);
    } catch (e) {
      return false;
    }
  }

  function contextLost() {
    if (lost) return;
    lost = true;
    note('lost', 'Extension context invalidated (extension was reloaded/updated)');
    try {
      handlers.onContextLost();
    } catch (e) {
      /* nothing else to do */
    }
  }

  function reportError(where, e) {
    const msg = (e && e.message) || String(e);
    if (/context invalidated/i.test(msg) || !alive()) {
      contextLost();
      return;
    }
    count('errors');
    note('error', `${where}: ${msg}`);
    const now = Date.now();
    errTimes = errTimes.filter((t) => now - t < WINDOW_MS);
    errTimes.push(now);
    if (errTimes.length >= MAX_ERRORS && !tripped) {
      tripped = true;
      note('trip', 'Error budget exceeded - visual layer switched off for this page');
      try {
        handlers.onTrip();
      } catch (err) {
        /* nothing else to do */
      }
    }
  }

  function guard(where, fn) {
    return function guarded(...args) {
      try {
        const r = fn.apply(this, args);
        if (r && typeof r.catch === 'function') r.catch((e) => reportError(where, e));
        return r;
      } catch (e) {
        reportError(where, e);
        return undefined;
      }
    };
  }

  // Listen for uncaught errors that come from OUR files only (never react to Slack's own errors).
  function install() {
    if (installed) return;
    let prefix = '';
    try {
      prefix = root.chrome.runtime.getURL('');
    } catch (e) {
      /* ignore */
    }
    const onError = (ev) => {
      if (prefix && ev.filename && ev.filename.startsWith(prefix)) reportError('window.error', ev.error || new Error(ev.message));
    };
    const onRejection = (ev) => {
      const st = ev.reason && ev.reason.stack;
      if (prefix && typeof st === 'string' && st.includes(prefix)) reportError('unhandledrejection', ev.reason);
    };
    root.addEventListener('error', onError);
    root.addEventListener('unhandledrejection', onRejection);
    installed = () => {
      root.removeEventListener('error', onError);
      root.removeEventListener('unhandledrejection', onRejection);
    };
  }

  function uninstall() {
    if (installed) installed();
    installed = null;
  }

  SPX.safety = {
    note,
    count,
    alive,
    guard,
    reportError,
    contextLost,
    install,
    uninstall,
    setHandlers(h) {
      handlers = Object.assign({ onTrip() {}, onContextLost() {} }, h);
    },
    isTripped: () => tripped,
    isLost: () => lost,
    reset() {
      tripped = false;
      errTimes = [];
    },
    counters: () => Object.assign({}, diag.counters),
    snapshot(extra) {
      return {
        version: SPX.C.VERSION,
        at: new Date().toISOString(),
        tripped,
        counters: Object.assign({}, diag.counters),
        events: diag.events.map((e) => ({ t: e.t, kind: e.kind, message: e.message, data: e.data })),
        extra: extra || null,
      };
    },
  };
})(globalThis);
