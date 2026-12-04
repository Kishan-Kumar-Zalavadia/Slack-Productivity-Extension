/*
 * Store - single source of truth at runtime. Holds preferences and the model of the CURRENT workspace.
 * The strip, the organizer and every popover read from here and write ONLY through mutate()/setPrefs(),
 * so they can never disagree. Persisting goes through the Local Storage Manager.
 */
(function (root) {
  'use strict';
  const SPX = (root.SPX = root.SPX || {});

  function createStore() {
    const { model, storage, C } = SPX;
    let prefs = model.sanitizePrefs(null);
    let teamId = null;
    let ws = null;
    let seq = 0;
    let writing = false;
    let dirty = false;
    let unsub = null;
    const ownRevs = [];
    const subs = new Set();

    const emit = (type) => {
      for (const cb of Array.from(subs)) {
        try {
          cb(type);
        } catch (e) {
          if (SPX.safety) SPX.safety.reportError('store.subscriber', e);
        }
      }
    };
    const report = (where, e) => {
      if (SPX.safety) SPX.safety.reportError(where, e);
    };

    async function flush() {
      if (writing) {
        dirty = true;
        return;
      }
      writing = true;
      try {
        do {
          dirty = false;
          if (!ws) break;
          const snap = structuredClone(ws);
          snap.updatedAt = Date.now();
          snap.rev = SPX.util.uid('r');
          ownRevs.push(snap.rev);
          if (ownRevs.length > 30) ownRevs.shift();
          await storage.set({ [storage.wsKey(snap.teamId)]: snap });
        } while (dirty);
      } catch (e) {
        report('store.persist', e);
      } finally {
        writing = false;
      }
    }

    // Changes made elsewhere (another Slack tab, the popup, the options page) arrive here.
    function onStorage(changes) {
      if (changes[C.KEYS.PREFS]) {
        const next = model.sanitizePrefs(changes[C.KEYS.PREFS].newValue);
        if (JSON.stringify(next) !== JSON.stringify(prefs)) {
          prefs = next;
          emit('prefs');
        }
      }
      if (teamId) {
        const k = storage.wsKey(teamId);
        if (changes[k]) {
          const nv = changes[k].newValue;
          if (!nv) {
            ws = model.emptyWorkspace(teamId);
            emit('ws');
          } else if (!ownRevs.includes(nv.rev)) {
            ws = model.sanitizeWorkspace(nv, teamId);
            emit('ws');
          }
        }
      }
    }

    return {
      async init() {
        const r = await storage.get(C.KEYS.PREFS);
        prefs = model.sanitizePrefs(r[C.KEYS.PREFS]);
        unsub = storage.onChanged(onStorage);
      },

      async setWorkspace(id) {
        const mine = ++seq;
        if (id && !model.TEAM_RE.test(id)) id = null;
        if (id === teamId && ws) return;
        if (!id) {
          teamId = null;
          ws = null;
          emit('ws');
          return;
        }
        const r = await storage.get(storage.wsKey(id));
        if (mine !== seq) return; // a newer call superseded this one
        teamId = id;
        ws = model.sanitizeWorkspace(r[storage.wsKey(id)], id);
        emit('ws');
      },

      get prefs() {
        return prefs;
      },
      get ws() {
        return ws;
      },
      get teamId() {
        return teamId;
      },

      // fn(draft, model) edits a clone. Return false/null to signal "nothing changed".
      mutate(fn) {
        if (!ws) return false;
        const draft = structuredClone(ws);
        let res;
        try {
          res = fn(draft, model);
        } catch (e) {
          report('store.mutate', e);
          return false;
        }
        if (res === false || res === null) return res;
        model.gc(draft);
        ws = draft;
        emit('ws');
        flush();
        return res === undefined ? true : res;
      },

      async setPrefs(patch) {
        const next = model.sanitizePrefs(Object.assign({}, prefs, patch));
        if (JSON.stringify(next) === JSON.stringify(prefs)) return;
        prefs = next;
        emit('prefs');
        try {
          await storage.set({ [C.KEYS.PREFS]: prefs });
        } catch (e) {
          report('store.setPrefs', e);
        }
      },

      subscribe(cb) {
        subs.add(cb);
        return () => subs.delete(cb);
      },

      destroy() {
        if (unsub) unsub();
        unsub = null;
        subs.clear();
      },
    };
  }

  SPX.createStore = createStore;
})(globalThis);
