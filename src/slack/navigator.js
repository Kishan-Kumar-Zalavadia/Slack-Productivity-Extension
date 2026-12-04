/*
 * Client-side Navigation Manager.
 *
 * Opens a conversation the way a person would: by clicking Slack's own sidebar link, so Slack's router performs a
 * normal in-app navigation. Nothing is patched, no history/route is manipulated, no private API is used.
 *
 * Order of attempts: (1) click Slack's own sidebar link - an in-app navigation, no reload ; (2) no link / click ignored (no waiting): fast in-app switch via the standard History API + popstate, which Slack's own
 * router handles like Back/Forward - VERIFIED by the tab title changing; (3) otherwise load the conversation's URL (reloads the
 * page; can be switched off in Settings, in which case a short message is shown instead).
 * The synthetic click is wrapped so that if Slack does NOT handle it, the browser's own default action is cancelled first.
 *
 * Route changes are observed read-only through the Navigation API (no timers, no polling).
 */
(function (root) {
  'use strict';
  const SPX = (root.SPX = root.SPX || {});

  function createNavigator(deps) {
    const { scanner, store } = deps;
    const STATS_KEY = 'spx:navstats';
    let stats = { ok: 0, fail: 0 }; // outcomes of fast in-app switching on THIS Slack, remembered so a Slack that ignores it is never retried forever
    const cbs = new Set();
    let last = '';
    let cleanups = [];

    const signature = () => {
      const r = SPX.slack.parsePath(root.location.pathname);
      return r ? r.teamId + '/' + r.convId : root.location.pathname;
    };

    const check = SPX.safety.guard('nav.route', () => {
      const sig = signature();
      if (sig === last) return;
      last = sig;
      const ref = SPX.slack.currentRef();
      for (const cb of Array.from(cbs)) {
        try {
          cb(ref);
        } catch (e) {
          SPX.safety.reportError('nav.route.cb', e);
        }
      }
    });

    let statsReady = Promise.resolve();
    function loadStats() {
      statsReady = SPX.storage.get(STATS_KEY).then((r) => {
        const v = r[STATS_KEY];
        if (v && Number.isFinite(v.ok) && Number.isFinite(v.fail)) stats = { ok: Math.min(v.ok, 1e6), fail: Math.min(v.fail, 1e6) };
      }).catch(() => {});
    }
    const saveStats = () => Promise.race([SPX.storage.set({ [STATS_KEY]: stats }).catch(() => {}), new Promise((r) => setTimeout(r, 300))]);
    // Stop trying after two failures with no success ever: this Slack does not react to it.
    const softAllowed = () => store.prefs.softNav && !(stats.fail >= 2 && stats.ok === 0);

    function start() {
      loadStats();
      stop();
      last = signature();
      const nav = root.navigation;
      if (nav && typeof nav.addEventListener === 'function') {
        nav.addEventListener('currententrychange', check);
        cleanups.push(() => nav.removeEventListener('currententrychange', check));
      } else {
        // Very old Chromium without the Navigation API: re-check after clicks (still no polling).
        const later = () => {
          setTimeout(check, 0);
          setTimeout(check, 250);
        };
        root.addEventListener('click', later, true);
        cleanups.push(() => root.removeEventListener('click', later, true));
      }
      root.addEventListener('popstate', check);
      root.addEventListener('hashchange', check);
      cleanups.push(() => root.removeEventListener('popstate', check));
      cleanups.push(() => root.removeEventListener('hashchange', check));
    }

    function stop() {
      cleanups.forEach((fn) => fn());
      cleanups = [];
    }

    function onRoute(cb) {
      cbs.add(cb);
      return () => cbs.delete(cb);
    }

    function waitForRoute(convId, ms) {
      return new Promise((resolve) => {
        let done = false;
        const finish = (v) => {
          if (done) return;
          done = true;
          clearTimeout(t);
          off();
          resolve(v);
        };
        const off = onRoute((ref) => {
          if (ref && ref.convId === convId) finish(true);
        });
        const t = setTimeout(() => finish(false), ms);
      });
    }

    // Dispatches a plain click on Slack's own link. Returns whether Slack's code handled (cancelled) it.
    function guardedClick(el) {
      const ev = new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, view: root, button: 0, detail: 1 });
      let handledBySlack = null;
      const bubbleGuard = (e) => {
        if (e !== ev) return;
        handledBySlack = e.defaultPrevented;
        if (!e.defaultPrevented) e.preventDefault(); // Slack didn't route it: don't let the browser load the URL
      };
      // Only OUR synthetic event is ever touched (e === ev). Slack's own events and navigations are left alone.
      root.addEventListener('click', bubbleGuard, false);
      try {
        el.dispatchEvent(ev);
      } finally {
        root.removeEventListener('click', bubbleGuard, false);
      }
      return { handledBySlack };
    }

    // /client/<enterprise?>/<workspace>/<conversation>, built from the current URL so Enterprise Grid paths keep their shape.
    function conversationPath(convId) {
      const team = SPX.slack.currentTeamId();
      if (!team) return null;
      const ids = root.location.pathname.split('/').filter((s) => /^[TEW][A-Z0-9]{4,29}$/.test(s));
      return '/client/' + (ids.length ? ids.join('/') : team) + '/' + convId;
    }

    // Last resort: let the browser load Slack's own URL for that conversation. This reloads the page, so it is only used
    // when there was no in-app way, and it can be switched off in Settings. `replace` swaps out an entry we pushed ourselves.
    function fullLoad(convId, replace) {
      if (!store.prefs.allowReloadFallback) return null;
      const path = conversationPath(convId);
      if (!path) return null;
      SPX.safety.count('nav.fullload');
      if (replace) root.location.replace(path);
      else root.location.assign(path);
      return { ok: true, method: 'full-load' };
    }

    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    // Fast in-app switch for a conversation Slack is not listing: do what the browser does for Back/Forward - change the
    // address with the standard History API and fire `popstate` - and let SLACK'S OWN router react to the new URL.
    // Nothing of Slack is touched or called. Success is VERIFIED by Slack's tab title changing; if it does not, the caller
    // falls back to a normal page load (and after repeated failures this method is no longer attempted on this Slack).
    async function softNavigate(convId) {
      const path = conversationPath(convId);
      if (!path || !root.history) return { ok: false, pushed: false };
      const before = root.document.title;
      try {
        root.history.pushState(root.history.state, '', path);
        root.dispatchEvent(new root.PopStateEvent('popstate', { state: root.history.state }));
      } catch (e) {
        SPX.safety.reportError('nav.soft', e);
        return { ok: false, pushed: false };
      }
      const end = Date.now() + 1200;
      while (Date.now() < end) {
        if (root.document.title !== before) {
          stats.ok++;
          saveStats();
          SPX.safety.count('nav.soft.ok');
          return { ok: true, pushed: true };
        }
        await sleep(40);
      }
      stats.fail++;
      await saveStats(); // must be written before a fallback page load can interrupt us
      SPX.safety.count('nav.soft.fail');
      SPX.safety.note('nav', 'Slack did not react to the in-app URL change');
      return { ok: false, pushed: true };
    }

    async function navigate(convId) {
      const cur = SPX.slack.currentRef();
      if (cur && cur.convId === convId) return { ok: true, method: 'already-open' };
      const a = scanner.findAnchor(convId);
      // No waiting: if Slack is not listing it at this moment (including while its sidebar is still rendering right after a
      // page load), the page load below starts immediately.
      // 1. Slack lists it: click Slack's own sidebar link (an ordinary in-app navigation, ~instant)
      if (a) {
        const waiter = waitForRoute(convId, 1600);
        const res = guardedClick(a);
        const ok = await waiter;
        SPX.safety.count(ok ? 'nav.ok' : 'nav.fail');
        if (ok) return { ok: true, method: 'sidebar-click' };
        SPX.safety.note('nav', 'sidebar link click did not change the route', { handledBySlack: res.handledBySlack });
        if (res.handledBySlack !== false) return { ok: false, reason: 'no-route-change' };
        // Slack ignored our click entirely (our guard already cancelled the browser's default): continue below
      }
      // 2. Not listed (or click ignored): ask Slack's router through the standard History API, verified
      await Promise.race([statsReady, sleep(300)]); // remembered outcomes must be loaded before deciding
      let pushed = false;
      if (softAllowed()) {
        const r = await softNavigate(convId);
        if (r.ok) return { ok: true, method: 'soft' };
        pushed = r.pushed;
      }
      // 3. Last resort: load the URL (reloads the page)
      const f = fullLoad(convId, pushed);
      if (f) return f;
      if (pushed) root.history.back(); // undo our own unverified URL change so address bar and page agree
      SPX.safety.count('nav.fail');
      return { ok: false, reason: a ? 'click-not-handled' : 'not-in-sidebar' };
    }

    return { start, stop, onRoute, navigate, current: () => SPX.slack.currentRef() };
  }

  SPX.createNavigator = createNavigator;
})(globalThis);
