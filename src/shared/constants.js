/* Shared constants. Loaded first in every context (content script, popup, options page). */
(function (root) {
  'use strict';
  const SPX = (root.SPX = root.SPX || {});

  // Colors are stored by id only. The hex values live in CSS (base.css) so themes can adjust them.
  const COLORS = Object.freeze([
    Object.freeze({ id: 'red', name: 'Red', hint: 'Urgent' }),
    Object.freeze({ id: 'orange', name: 'Orange', hint: 'Waiting' }),
    Object.freeze({ id: 'yellow', name: 'Yellow', hint: 'Follow up' }),
    Object.freeze({ id: 'green', name: 'Green', hint: 'Important' }),
    Object.freeze({ id: 'teal', name: 'Teal', hint: 'Reference' }),
    Object.freeze({ id: 'blue', name: 'Blue', hint: 'Development' }),
    Object.freeze({ id: 'purple', name: 'Purple', hint: 'Projects' }),
    Object.freeze({ id: 'pink', name: 'Pink', hint: 'Personal' }),
    Object.freeze({ id: 'gray', name: 'Gray', hint: 'Low priority' }),
  ]);

  SPX.C = Object.freeze({
    VERSION: '1.0.6',
    SCHEMA: 1,
    APP_ID: 'slack-productivity-strip',
    KEYS: Object.freeze({ PREFS: 'spx:prefs', WS_PREFIX: 'spx:ws:' }),
    LIMITS: Object.freeze({
      SECTIONS: 100,
      ITEMS: 3000,
      NAME: 80,
      SECTION_NAME: 40,
      LABEL: 24,
      WORKSPACES: 50,
      IMPORT_BYTES: 5 * 1024 * 1024,
    }),
    COLORS,
    LABEL_PRESETS: Object.freeze(['Urgent', 'Development', 'Important', 'Projects', 'Follow up']),
    DEFAULT_PREFS: Object.freeze({
      v: 3,
      enabled: true,
      theme: 'auto', // auto | light | dark
      layoutMode: 'reserve', // reserve (adds 28px top padding to <html> so Slack starts below the strip) | overlay (floats over Slack, touches nothing)
      pinnedStyle: 'chips', // chips | menu
      softNav: false, // fast in-app switch for conversations Slack isn't listing (History API + popstate, verified, auto-fallback)
      allowReloadFallback: true, // last resort when Slack isn't listing a conversation: load its URL (reloads the page)
    }),
    STRIP_HEIGHT: 28,
  });
})(globalThis);
