/*
 * Local Storage Manager - the ONLY module that touches chrome.storage, and only chrome.storage.local.
 * (No sync storage, no cookies, no page localStorage, no network.)
 */
(function (root) {
  'use strict';
  const SPX = (root.SPX = root.SPX || {});
  const { KEYS } = SPX.C;
  const area = () => root.chrome.storage.local;

  const storage = {
    wsKey: (teamId) => KEYS.WS_PREFIX + teamId,

    async get(keys) {
      return area().get(keys);
    },
    async set(obj) {
      return area().set(obj);
    },
    async remove(keys) {
      return area().remove(keys);
    },

    // Everything this extension owns (all keys are prefixed "spx:").
    async getAllOwn() {
      const all = await area().get(null);
      const out = {};
      for (const k of Object.keys(all)) if (k.startsWith('spx:')) out[k] = all[k];
      return out;
    },
    async removeAllOwn() {
      const all = await storage.getAllOwn();
      await area().remove(Object.keys(all));
    },
    async removeWorkspaces() {
      const all = await storage.getAllOwn();
      await area().remove(Object.keys(all).filter((k) => k.startsWith(KEYS.WS_PREFIX)));
    },

    onChanged(cb) {
      const handler = (changes, areaName) => {
        if (areaName === 'local') cb(changes);
      };
      root.chrome.storage.onChanged.addListener(handler);
      return () => root.chrome.storage.onChanged.removeListener(handler);
    },
  };

  SPX.storage = storage;
})(globalThis);
