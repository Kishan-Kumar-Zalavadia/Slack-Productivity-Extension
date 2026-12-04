'use strict';
(function () {
  const { storage, model, C } = globalThis.SPX;
  const box = document.getElementById('enabled');
  const state = document.getElementById('state');

  const paint = (p) => {
    box.checked = p.enabled;
    state.textContent = p.enabled ? 'On - shown in Slack' : 'Off - hidden';
  };

  async function load() {
    const r = await storage.get(C.KEYS.PREFS);
    paint(model.sanitizePrefs(r[C.KEYS.PREFS]));
  }

  box.addEventListener('change', async () => {
    const r = await storage.get(C.KEYS.PREFS);
    const next = Object.assign(model.sanitizePrefs(r[C.KEYS.PREFS]), { enabled: box.checked });
    await storage.set({ [C.KEYS.PREFS]: next }); // open Slack tabs react immediately via storage.onChanged
    paint(next);
  });

  document.getElementById('settings').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
    window.close();
  });

  storage.onChanged((ch) => {
    if (ch[C.KEYS.PREFS]) paint(model.sanitizePrefs(ch[C.KEYS.PREFS].newValue));
  });

  load();
})();
