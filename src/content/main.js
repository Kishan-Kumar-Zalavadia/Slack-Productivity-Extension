/*
 * Extension UI Manager - content-script entry point (runs on https://app.slack.com/client/* only).
 *
 * Everything visible lives in ONE host element inside its own Shadow DOM, appended to <html>.
 * Nothing Slack-owned is moved, removed, replaced or given listeners. Turning the extension OFF removes the host
 * and every observer/listener; Slack is then exactly as if the extension were not installed.
 */
(function (root) {
  'use strict';
  const SPX = (root.SPX = root.SPX || {});
  if (SPX.__started) return;
  SPX.__started = true;

  // 'closed' in the shipped build: page scripts cannot reach into the extension UI. The e2e harness builds a
  // temporary copy with 'open' (see tests/e2e/harness.js) so Playwright can pierce it; a unit test asserts this
  // file ships as 'closed'.
  const SHADOW_MODE = 'closed';
  const HOST_TAG = 'slack-productivity-strip';

  const { h } = SPX.util;
  const store = SPX.createStore();
  let ui = null;
  let layoutSheet = null;
  let routeOff = null;
  let storeOff = null;
  let dead = false;

  const contextOf = () => ui;

  // ---- layout (optional "reserve space") ---------------------------------------------------------
  function applyLayout() {
    const want = store.prefs.layoutMode === 'reserve' && ui;
    if (want && !layoutSheet) {
      try {
        layoutSheet = new CSSStyleSheet();
        layoutSheet.replaceSync('html{padding-top:' + SPX.C.STRIP_HEIGHT + 'px !important;box-sizing:border-box !important;scrollbar-width:none !important}');
        root.document.adoptedStyleSheets = [...root.document.adoptedStyleSheets, layoutSheet];
      } catch (e) {
        layoutSheet = null;
      }
    } else if (!want && layoutSheet) {
      root.document.adoptedStyleSheets = root.document.adoptedStyleSheets.filter((s) => s !== layoutSheet);
      layoutSheet = null;
    }
  }

  // Slack moves focus to its message box when you type while "nothing editable" is focused. Events from inside a shadow
  // root are retargeted to our host element (not an input), so without this, typing in OUR inputs would end up in the chat.
  // Keyboard/text events that originate in one of our TEXT CONTROLS therefore stop at our shadow boundary and never reach Slack's
  // handlers. Events from our buttons are deliberately left alone, so Slack's own shortcuts (Esc, Ctrl/Cmd+K, ...) keep working
  // while focus happens to sit on the strip. (Escape-to-close is handled earlier, in the capture phase, by layers.js.)
  const ISOLATED_EVENTS = ['keydown', 'keypress', 'keyup', 'beforeinput', 'input', 'paste', 'cut', 'copy', 'compositionstart', 'compositionupdate', 'compositionend'];
  function isolateKeyboard(el) {
    const stop = (e) => {
      const t = e.target;
      if (t && t.matches && t.matches('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) e.stopPropagation();
    };
    for (const t of ISOLATED_EVENTS) el.addEventListener(t, stop);
  }

  // ---- mount / unmount -----------------------------------------------------------------------------
  function mountUI() {
    if (ui || dead) return;
    SPX.safety.install(); // error capture lives exactly as long as the visual layer
    const host = root.document.createElement(HOST_TAG);
    const shadow = host.attachShadow({ mode: SHADOW_MODE });

    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(SPX.CSS);
      shadow.adoptedStyleSheets = [sheet];
    } catch (e) {
      const st = root.document.createElement('style');
      st.textContent = SPX.CSS;
      shadow.appendChild(st);
    }

    const wrap = h('div', { class: 'spx', dataset: { theme: store.prefs.theme } });
    const layerEl = h('div', { class: 'layer' });
    shadow.appendChild(wrap);
    isolateKeyboard(wrap);

    const layers = SPX.createLayers(layerEl, host, shadow);
    const scanner = SPX.slack.createScanner({
      onUpdate: SPX.safety.guard('scanner.update', (refs) => {
        // keep display names in step with Slack (skips items the user renamed)
        if (store.ws) store.mutate((w, m) => m.updateDetectedNames(w, refs.map((r) => ({ id: r.convId, name: r.name })).filter((r) => r.name)) > 0);
        if (ui) ui.organizer.render();
      }),
      onStatus: SPX.safety.guard('scanner.status', () => {
        if (ui) ui.organizer.render();
      }),
    });
    const navigator = SPX.createNavigator({ scanner, store });

    const ctx = {
      store,
      layers,
      scanner,
      navigator,
      isOrganizerOpen: () => !!(ui && ui.organizer.isOpen()),
      toggleOrganizer: () => ui && ui.organizer.toggle(),
      openOrganizer: () => ui && ui.organizer.show(),
      onOrganizerChange: (open) => {
        const b = ui && ui.strip.el.querySelector('[data-act="organizer"]');
        if (b) b.setAttribute('aria-pressed', String(open));
      },
      turnOff: () => {
        layers.close('api');
        store.setPrefs({ enabled: false });
      },
      openSettings: () => {
        try {
          root.chrome.runtime.sendMessage({ type: 'spx:open-options' });
        } catch (e) {
          SPX.safety.reportError('openSettings', e);
        }
      },
    };
    ctx.panels = SPX.createPanels(ctx);
    const strip = SPX.createStrip(ctx);
    const organizer = SPX.createOrganizer(ctx);

    strip.mount(wrap);
    organizer.mount(wrap);
    wrap.appendChild(layerEl); // last = on top

    ui = { host, shadow, wrap, layers, scanner, navigator, strip, organizer, ctx };
    root.document.documentElement.appendChild(host);
    requestAnimationFrame(() => ui && ui.strip.updateOverflow()); // sizes are real only after attach

    navigator.onRoute(onRoute);
    navigator.start();
    scanner.start();
    applyLayout();
  }

  function unmountUI() {
    if (!ui) return;
    const u = ui;
    ui = null;
    try {
      u.layers.destroy();
      u.navigator.stop();
      u.scanner.stop();
      u.organizer.destroy();
      u.strip.destroy();
    } catch (e) {
      /* tear everything down regardless */
    }
    u.host.remove();
    SPX.safety.uninstall();
    applyLayout();
  }

  // ---- reactions -----------------------------------------------------------------------------------
  const onRoute = SPX.safety.guard('main.route', (ref) => {
    if (!ui) return;
    if (!ui.host.isConnected) root.document.documentElement.appendChild(ui.host); // survive a stray DOM reset
    const team = SPX.slack.currentTeamId();
    if (team !== store.teamId) {
      store.setWorkspace(team).then(() => {
        if (ui) {
          ui.strip.markCurrent(SPX.slack.currentRef());
          ui.scanner.rescan();
        }
      });
    }
    ui.strip.markCurrent(ref);
    if (ui.scanner.status() === 'ondemand') setTimeout(() => ui && ui.scanner.scan(), 300);
  });

  const onStore = SPX.safety.guard('main.store', (type) => {
    if (type === 'prefs') {
      const p = store.prefs;
      if (p.enabled && !ui && !SPX.safety.isTripped()) mountUI();
      else if (!p.enabled && ui) unmountUI();
      if (ui) {
        ui.wrap.dataset.theme = p.theme;
        applyLayout();
        ui.strip.render();
      }
    } else if (type === 'ws' && ui) {
      ui.strip.render();
      ui.organizer.render();
    }
  });

  // ---- boot ------------------------------------------------------------------------------------------
  function shutdown() {
    dead = true;
    unmountUI();
    if (storeOff) storeOff();
    store.destroy();
    SPX.safety.uninstall();
  }

  async function boot() {
    SPX.safety.setHandlers({
      // Too many errors: switch the visual layer off for this page only. Saved data and prefs are untouched.
      onTrip: () => unmountUI(),
      onContextLost: shutdown,
    });
    await store.init();
    storeOff = store.subscribe(onStore);
    await store.setWorkspace(SPX.slack.currentTeamId());
    if (store.prefs.enabled) mountUI();
  }

  boot().catch((e) => SPX.safety.reportError('boot', e));

  // test/diagnostic hook: read-only status, no data
  SPX.__status = () => ({ mounted: !!ui, teamId: store.teamId, sidebar: ui ? ui.scanner.status() : 'off', counters: SPX.safety.counters() });
  void contextOf;
})(globalThis);
