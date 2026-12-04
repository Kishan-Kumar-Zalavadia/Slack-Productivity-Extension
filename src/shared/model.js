/*
 * Data model - the ONE source of truth for sections, conversations, pins, colors and labels.
 * Pure functions over plain objects: no DOM, no chrome.*, so it is unit-tested in Node.
 *
 * One record per Slack workspace (team id):
 *   { v, teamId, sections:[{id,name,color,collapsed,items:[convId]}],
 *     items:{ [convId]:{id,kind,name,nameLocked,color,label,hidden} },
 *     pinned:[convId], updatedAt, rev }
 *
 * - An item is stored once. Sections and `pinned` only reference its id (no duplicated data).
 * - An item belongs to at most one section; pinning is independent of sections.
 * - Item records that nothing references (not in a section, not pinned, not hidden) are garbage-collected,
 *   so only deliberately organised metadata is ever kept.
 */
(function (root) {
  'use strict';
  const SPX = (root.SPX = root.SPX || {});
  const { cleanText, uid } = SPX.util;
  const { COLORS, LIMITS: L } = SPX.C;

  const COLOR_IDS = COLORS.map((c) => c.id);
  const ID_RE = /^[A-Z][A-Z0-9]{4,24}$/; // Slack conversation ids, e.g. C01ABCDEF23
  const TEAM_RE = /^[A-Z][A-Z0-9]{4,29}$/; // Slack team/workspace ids
  const SEC_RE = /^s_[a-z0-9]{6,12}$/;

  const colorOrNull = (v) => (COLOR_IDS.includes(v) ? v : null);
  const clampIdx = (i, len) => (Number.isInteger(i) ? Math.max(0, Math.min(len, i)) : len);

  function emptyWorkspace(teamId) {
    return { v: SPX.C.SCHEMA, teamId, sections: [], items: {}, pinned: [], updatedAt: 0, rev: '' };
  }

  function gc(ws) {
    const ref = new Set(ws.pinned);
    for (const s of ws.sections) for (const k of s.items) ref.add(k);
    let removed = 0;
    for (const k of Object.keys(ws.items)) {
      if (!ref.has(k) && !ws.items[k].hidden) {
        delete ws.items[k];
        removed++;
      }
    }
    return removed;
  }

  // Validates untrusted data (storage / import) and returns a clean copy. Unknown fields are dropped.
  function sanitizeWorkspace(raw, teamId) {
    const ws = emptyWorkspace(teamId);
    if (!raw || typeof raw !== 'object') return ws;

    const items = {};
    const rawItems = raw.items && typeof raw.items === 'object' ? raw.items : {};
    let n = 0;
    for (const key of Object.keys(rawItems)) {
      const it = rawItems[key];
      if (!ID_RE.test(key) || !it || typeof it !== 'object') continue;
      if (++n > L.ITEMS) break;
      items[key] = {
        id: key,
        kind: it.kind === 'dm' ? 'dm' : 'channel',
        name: cleanText(it.name, L.NAME) || key,
        nameLocked: it.nameLocked === true,
        color: colorOrNull(it.color),
        label: cleanText(it.label, L.LABEL),
        hidden: it.hidden === true,
      };
    }

    const seen = new Set();
    const claimed = new Set();
    for (const s of Array.isArray(raw.sections) ? raw.sections : []) {
      if (ws.sections.length >= L.SECTIONS) break;
      if (!s || typeof s !== 'object') continue;
      let id = typeof s.id === 'string' && SEC_RE.test(s.id) ? s.id : uid('s_');
      if (seen.has(id)) id = uid('s_');
      seen.add(id);
      const list = [];
      for (const k of Array.isArray(s.items) ? s.items : []) {
        if (typeof k === 'string' && items[k] && !claimed.has(k)) {
          claimed.add(k);
          list.push(k);
        }
      }
      ws.sections.push({
        id,
        name: cleanText(s.name, L.SECTION_NAME) || 'Section',
        color: colorOrNull(s.color),
        collapsed: s.collapsed === true,
        items: list,
      });
    }

    const pinSeen = new Set();
    for (const k of Array.isArray(raw.pinned) ? raw.pinned : []) {
      if (typeof k === 'string' && items[k] && !pinSeen.has(k)) {
        pinSeen.add(k);
        ws.pinned.push(k);
      }
    }

    ws.items = items;
    ws.updatedAt = Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0;
    ws.rev = typeof raw.rev === 'string' ? raw.rev.slice(0, 24) : '';
    gc(ws);
    return ws;
  }

  function sanitizePrefs(raw) {
    const d = SPX.C.DEFAULT_PREFS;
    const r = raw && typeof raw === 'object' ? raw : {};
    return {
      v: 3,
      enabled: r.enabled !== false,
      theme: ['auto', 'light', 'dark'].includes(r.theme) ? r.theme : d.theme,
      // before v3 'overlay' was only the default, so an explicit choice counts from v3 on
      layoutMode: r.v >= 3 && ['overlay', 'reserve'].includes(r.layoutMode) ? r.layoutMode : d.layoutMode,
      pinnedStyle: ['chips', 'menu'].includes(r.pinnedStyle) ? r.pinnedStyle : d.pinnedStyle,
      softNav: r.softNav === true,
      // v1 stored `false` simply because that was the default, so only an explicit false saved by v2+ is respected
      allowReloadFallback: !(r.v >= 2 && r.allowReloadFallback === false),
    };
  }

  // ---- lookups ------------------------------------------------------------
  const findSection = (ws, id) => ws.sections.find((s) => s.id === id) || null;
  const sectionOf = (ws, key) => ws.sections.find((s) => s.items.includes(key)) || null;
  function detach(ws, key) {
    for (const s of ws.sections) {
      const i = s.items.indexOf(key);
      if (i >= 0) s.items.splice(i, 1);
    }
  }

  // ---- items --------------------------------------------------------------
  // ref: { id, kind, name } as discovered/typed by the user.
  function ensureItem(ws, ref) {
    if (!ref || !ID_RE.test(ref.id)) return null;
    let it = ws.items[ref.id];
    if (!it) {
      if (Object.keys(ws.items).length >= L.ITEMS) return null;
      it = ws.items[ref.id] = {
        id: ref.id,
        kind: ref.kind === 'dm' ? 'dm' : 'channel',
        name: cleanText(ref.name, L.NAME) || ref.id,
        nameLocked: false,
        color: null,
        label: '',
        hidden: false,
      };
    } else if (!it.nameLocked && ref.name) {
      const n = cleanText(ref.name, L.NAME);
      if (n) it.name = n;
    }
    return it;
  }

  function placeItem(ws, key, sectionId, index) {
    const s = findSection(ws, sectionId);
    if (!s || !ws.items[key]) return false;
    detach(ws, key);
    s.items.splice(clampIdx(index, s.items.length), 0, key);
    ws.items[key].hidden = false;
    return true;
  }

  // Returns the item id, or null when nothing could be added.
  function addItem(ws, ref, sectionId, index) {
    if (!findSection(ws, sectionId)) return null;
    const it = ensureItem(ws, ref);
    if (!it) return null;
    return placeItem(ws, it.id, sectionId, index) ? it.id : null;
  }
  const moveItem = (ws, key, sectionId, index) => placeItem(ws, key, sectionId, index);

  function removeFromSection(ws, key) {
    const had = !!sectionOf(ws, key);
    detach(ws, key);
    gc(ws);
    return had;
  }

  function setItemColor(ws, key, color) {
    const it = ws.items[key];
    const c = colorOrNull(color);
    if (!it || it.color === c) return false;
    it.color = c;
    return true;
  }

  function setItemLabel(ws, key, label) {
    const it = ws.items[key];
    const l = cleanText(label, L.LABEL);
    if (!it || it.label === l) return false;
    it.label = l;
    return true;
  }

  // Display name only - it never changes anything in Slack. Empty input re-enables automatic naming.
  function renameItem(ws, key, name, detectedName) {
    const it = ws.items[key];
    if (!it) return false;
    const n = cleanText(name, L.NAME);
    if (!n) {
      if (!it.nameLocked) return false;
      it.nameLocked = false;
      if (detectedName) it.name = cleanText(detectedName, L.NAME) || it.name;
      return true;
    }
    if (n === it.name && it.nameLocked) return false;
    it.name = n;
    it.nameLocked = true;
    return true;
  }

  function hideItem(ws, key) {
    const it = ws.items[key];
    if (!it || it.hidden) return false;
    it.hidden = true;
    return true;
  }

  function restoreItem(ws, key) {
    const it = ws.items[key];
    if (!it || !it.hidden) return false;
    it.hidden = false;
    gc(ws);
    return true;
  }

  // Keeps display names in sync with what Slack currently shows (unless the user renamed the item).
  function updateDetectedNames(ws, refs) {
    let n = 0;
    for (const r of refs) {
      const it = ws.items[r.id];
      if (!it || it.nameLocked) continue;
      const nm = cleanText(r.name, L.NAME);
      if (nm && nm !== it.name) {
        it.name = nm;
        n++;
      }
    }
    return n;
  }

  // ---- sections -----------------------------------------------------------
  function createSection(ws, opts) {
    if (ws.sections.length >= L.SECTIONS) return null;
    const o = opts || {};
    const s = {
      id: uid('s_'),
      name: cleanText(o.name, L.SECTION_NAME) || 'New section',
      color: colorOrNull(o.color),
      collapsed: false,
      items: [],
    };
    ws.sections.push(s);
    return s;
  }

  function renameSection(ws, id, name) {
    const s = findSection(ws, id);
    const n = cleanText(name, L.SECTION_NAME);
    if (!s || !n || n === s.name) return false;
    s.name = n;
    return true;
  }

  function setSectionColor(ws, id, color) {
    const s = findSection(ws, id);
    const c = colorOrNull(color);
    if (!s || s.color === c) return false;
    s.color = c;
    return true;
  }

  function setSectionCollapsed(ws, id, collapsed) {
    const s = findSection(ws, id);
    if (!s || s.collapsed === !!collapsed) return false;
    s.collapsed = !!collapsed;
    return true;
  }

  // toIndex = final index in the resulting array.
  function moveSection(ws, id, toIndex) {
    const from = ws.sections.findIndex((s) => s.id === id);
    if (from < 0) return false;
    const [s] = ws.sections.splice(from, 1);
    const to = clampIdx(toIndex, ws.sections.length);
    ws.sections.splice(to, 0, s);
    return to !== from;
  }

  function deleteSection(ws, id) {
    const i = ws.sections.findIndex((s) => s.id === id);
    if (i < 0) return false;
    ws.sections.splice(i, 1);
    gc(ws);
    return true;
  }

  // ---- pins ---------------------------------------------------------------
  function pin(ws, ref, index) {
    const it = ensureItem(ws, ref);
    if (!it) return null;
    ws.pinned = ws.pinned.filter((k) => k !== it.id);
    ws.pinned.splice(clampIdx(index, ws.pinned.length), 0, it.id);
    return it.id;
  }

  function unpin(ws, key) {
    const n = ws.pinned.length;
    ws.pinned = ws.pinned.filter((k) => k !== key);
    gc(ws);
    return ws.pinned.length !== n;
  }

  function movePin(ws, key, toIndex) {
    const from = ws.pinned.indexOf(key);
    if (from < 0) return false;
    ws.pinned.splice(from, 1);
    const to = clampIdx(toIndex, ws.pinned.length);
    ws.pinned.splice(to, 0, key);
    return to !== from;
  }

  // ---- derived (read-only) views -------------------------------------------
  const visibleItems = (ws, section) => section.items.map((k) => ws.items[k]).filter((it) => it && !it.hidden);
  const visiblePinned = (ws) => ws.pinned.map((k) => ws.items[k]).filter((it) => it && !it.hidden);
  const hiddenItems = (ws) => Object.keys(ws.items).map((k) => ws.items[k]).filter((it) => it.hidden);
  const isPinned = (ws, key) => ws.pinned.includes(key);

  // ---- backup / restore -----------------------------------------------------
  function buildExport(prefs, workspaces) {
    return {
      app: SPX.C.APP_ID,
      format: 1,
      version: SPX.C.VERSION,
      exportedAt: new Date().toISOString(),
      prefs: sanitizePrefs(prefs),
      workspaces: workspaces,
    };
  }

  // Never throws. Returns {ok:true, prefs, workspaces:{teamId:ws}, counts} or {ok:false, error}.
  function parseImport(text) {
    if (typeof text !== 'string' || text.length > L.IMPORT_BYTES) return { ok: false, error: 'File is empty or too large.' };
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      return { ok: false, error: 'This is not a valid JSON file.' };
    }
    if (!data || typeof data !== 'object' || data.app !== SPX.C.APP_ID || data.format !== 1) {
      return { ok: false, error: 'This file was not created by Slack Productivity Strip.' };
    }
    const workspaces = {};
    const raw = data.workspaces && typeof data.workspaces === 'object' ? data.workspaces : {};
    let count = 0;
    let sections = 0;
    let items = 0;
    for (const teamId of Object.keys(raw)) {
      if (!TEAM_RE.test(teamId)) continue;
      if (++count > L.WORKSPACES) break;
      const ws = sanitizeWorkspace(raw[teamId], teamId);
      workspaces[teamId] = ws;
      sections += ws.sections.length;
      items += Object.keys(ws.items).length;
    }
    return {
      ok: true,
      prefs: sanitizePrefs(data.prefs),
      workspaces,
      counts: { workspaces: Object.keys(workspaces).length, sections, items },
    };
  }

  SPX.model = {
    ID_RE,
    TEAM_RE,
    emptyWorkspace,
    sanitizeWorkspace,
    sanitizePrefs,
    gc,
    findSection,
    sectionOf,
    ensureItem,
    addItem,
    moveItem,
    removeFromSection,
    setItemColor,
    setItemLabel,
    renameItem,
    hideItem,
    restoreItem,
    updateDetectedNames,
    createSection,
    renameSection,
    setSectionColor,
    setSectionCollapsed,
    moveSection,
    deleteSection,
    pin,
    unpin,
    movePin,
    visibleItems,
    visiblePinned,
    hiddenItems,
    isPinned,
    buildExport,
    parseImport,
  };
})(globalThis);
