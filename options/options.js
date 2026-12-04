'use strict';
(function () {
  const { storage, model, C } = globalThis.SPX;
  const $ = (id) => document.getElementById(id);
  const ids = ['theme', 'pinnedStyle', 'layoutMode'];
  let pendingImport = null;

  const say = (id, text, kind) => {
    const el = $(id);
    el.textContent = text;
    el.className = 'msg' + (kind ? ' ' + kind : '');
  };

  function paint(p) {
    $('enabled').checked = p.enabled;
    $('allowReloadFallback').checked = p.allowReloadFallback;
    $('softNav').checked = p.softNav;
    for (const k of ids) $(k).value = p[k];
  }

  async function readPrefs() {
    const r = await storage.get(C.KEYS.PREFS);
    return model.sanitizePrefs(r[C.KEYS.PREFS]);
  }

  async function savePatch(patch) {
    const next = Object.assign(await readPrefs(), patch);
    await storage.set({ [C.KEYS.PREFS]: model.sanitizePrefs(next) });
  }

  $('enabled').addEventListener('change', (e) => savePatch({ enabled: e.target.checked }));
  $('allowReloadFallback').addEventListener('change', (e) => savePatch({ allowReloadFallback: e.target.checked }));
  $('softNav').addEventListener('change', (e) => savePatch({ softNav: e.target.checked }));
  for (const k of ids) $(k).addEventListener('change', (e) => savePatch({ [k]: e.target.value }));

  // ---- export ----------------------------------------------------------------------
  $('export').addEventListener('click', async () => {
    try {
      const all = await storage.getAllOwn();
      const workspaces = {};
      for (const k of Object.keys(all)) {
        if (k.startsWith(C.KEYS.WS_PREFIX)) workspaces[k.slice(C.KEYS.WS_PREFIX.length)] = model.sanitizeWorkspace(all[k], k.slice(C.KEYS.WS_PREFIX.length));
      }
      const data = model.buildExport(model.sanitizePrefs(all[C.KEYS.PREFS]), workspaces);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'slack-strip-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      say('backupMsg', 'Exported ' + Object.keys(workspaces).length + ' workspace(s).', 'ok');
    } catch (e) {
      say('backupMsg', 'Export failed: ' + e.message, 'err');
    }
  });

  // ---- import ----------------------------------------------------------------------
  $('import').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    $('importConfirm').hidden = true;
    pendingImport = null;
    if (!f) return;
    if (f.size > C.LIMITS.IMPORT_BYTES) return say('backupMsg', 'That file is too large.', 'err');
    const res = model.parseImport(await f.text());
    if (!res.ok) return say('backupMsg', res.error, 'err');
    pendingImport = res;
    say('backupMsg', '');
    $('importSummary').textContent = 'Found ' + res.counts.workspaces + ' workspace(s), ' + res.counts.sections + ' section(s), ' + res.counts.items + ' conversation(s). Importing replaces your current sections and pins.';
    $('importConfirm').hidden = false;
  });
  $('importCancel').addEventListener('click', () => {
    pendingImport = null;
    $('importConfirm').hidden = true;
  });
  $('importApply').addEventListener('click', async () => {
    if (!pendingImport) return;
    try {
      await storage.removeWorkspaces();
      const obj = { [C.KEYS.PREFS]: pendingImport.prefs };
      for (const t of Object.keys(pendingImport.workspaces)) obj[storage.wsKey(t)] = Object.assign(pendingImport.workspaces[t], { rev: 'imp' + Date.now().toString(36) });
      await storage.set(obj);
      say('backupMsg', 'Imported. Open Slack tabs update automatically.', 'ok');
    } catch (e) {
      say('backupMsg', 'Import failed: ' + e.message, 'err');
    }
    pendingImport = null;
    $('importConfirm').hidden = true;
  });

  // ---- reset (separate from OFF) --------------------------------------------------------
  $('resetPrefs').addEventListener('click', async () => {
    await storage.set({ [C.KEYS.PREFS]: model.sanitizePrefs(null) });
    say('resetMsg', 'Preferences reset. Your sections and pins were kept.', 'ok');
  });
  $('deleteData').addEventListener('click', () => {
    $('deleteConfirm').hidden = false;
  });
  $('deleteNo').addEventListener('click', () => {
    $('deleteConfirm').hidden = true;
  });
  $('deleteYes').addEventListener('click', async () => {
    await storage.removeWorkspaces();
    $('deleteConfirm').hidden = true;
    say('resetMsg', 'All sections, pins, colors and labels were deleted from this browser.', 'ok');
  });

  storage.onChanged((ch) => {
    if (ch[C.KEYS.PREFS]) paint(model.sanitizePrefs(ch[C.KEYS.PREFS].newValue));
  });
  readPrefs().then(paint);
})();
