// One place the app reads and writes tabs and practice time.
// Signed out: IndexedDB in this browser. Signed in: the Supabase project, with practice time queued locally until it's sent.
(function () {
  const DB_NAME = 'riffbook';
  let dbp = null;
  function idb() {
    if (!dbp) {
      dbp = new Promise((resolve, reject) => {
        const r = indexedDB.open(DB_NAME, 1);
        r.onupgradeneeded = () => {
          const db = r.result;
          db.createObjectStore('tabs', { keyPath: 'id' });
          db.createObjectStore('practice', { keyPath: 'key' });
        };
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
    }
    return dbp;
  }
  async function tx(store, mode, fn) {
    const db = await idb();
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      let out;
      Promise.resolve(fn(s)).then((v) => { out = v; });
      t.oncomplete = () => resolve(out);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('Storage was blocked.'));
    });
  }
  const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

  const uid = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const coverCache = new Map();
  const signedIn = () => Cloud.enabled && !!Cloud.auth.user();
  const starter = () => [...(window.RB_STARTER || []), ...(window.RB_LESSONS || []).map((l) => ({ ...l, lesson: true }))]
    .map((s) => ({ ...s, kind: 'tex', starter: true, public: true, note: s.note || s.summary || '' }));

  const local = {
    list: () => tx('tabs', 'readonly', (s) => reqP(s.getAll())).then((all) => all.map(({ bytes, ...meta }) => meta).sort((a, b) => b.updated - a.updated)),
    get: (id) => tx('tabs', 'readonly', (s) => reqP(s.get(id))),
    put: (item) => tx('tabs', 'readwrite', (s) => reqP(s.put(item))),
    del: (id) => tx('tabs', 'readwrite', (s) => reqP(s.delete(id))),
    count: () => tx('tabs', 'readonly', (s) => reqP(s.count())),
  };

  // Practice time: always written locally first, keyed by account (or "guest"), then sent when signed in.
  const who = () => (signedIn() ? Cloud.auth.user().id : 'guest');
  async function logPractice(tabId, seconds) {
    seconds = Math.round(seconds);
    if (seconds < 1) return;
    const day = today();
    const key = `${who()}|${tabId}|${day}`;
    await tx('practice', 'readwrite', async (s) => {
      const cur = (await reqP(s.get(key))) || { key, who: who(), tabId, day, seconds: 0, unsent: 0 };
      cur.seconds += seconds;
      cur.unsent = (cur.unsent || 0) + (who() === 'guest' ? 0 : seconds);
      return reqP(s.put(cur));
    });
    flushPractice();
  }
  let flushing = false;
  async function flushPractice() {
    if (!signedIn() || flushing) return;
    flushing = true;
    try {
      const me = who();
      const rows = await tx('practice', 'readonly', (s) => reqP(s.getAll()));
      for (const r of rows.filter((x) => x.who === me && x.unsent > 0)) {
        await Cloud.data.logPractice(r.tabId, r.day, r.unsent);
        await tx('practice', 'readwrite', async (s) => {
          const cur = await reqP(s.get(r.key));
          if (cur) { cur.unsent = Math.max(0, cur.unsent - r.unsent); await reqP(s.put(cur)); }
        });
      }
    } catch (e) { /* offline: try again next time */ } finally { flushing = false; }
  }
  async function practiceRows() {
    const me = who();
    const rows = (await tx('practice', 'readonly', (s) => reqP(s.getAll()))).filter((r) => r.who === me);
    if (!signedIn()) return rows;
    try {
      const remote = await Cloud.data.practice();
      const map = new Map(remote.map((r) => [`${r.tab_id}|${r.day}`, { tabId: r.tab_id, day: r.day, seconds: r.seconds }]));
      for (const r of rows) {
        const k = `${r.tabId}|${r.day}`;
        const m = map.get(k);
        // Remote already has everything that was sent; add what is still waiting.
        if (m) m.seconds += r.unsent || 0; else map.set(k, { tabId: r.tabId, day: r.day, seconds: r.seconds });
      }
      return [...map.values()];
    } catch (e) { return rows; }
  }
  async function stats() {
    const rows = await practiceRows();
    const byDay = new Map();
    const byTab = new Map();
    for (const r of rows) {
      byDay.set(r.day, (byDay.get(r.day) || 0) + r.seconds);
      byTab.set(r.tabId, (byTab.get(r.tabId) || 0) + r.seconds);
    }
    const d = new Date();
    const key = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    let week = 0;
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const x = new Date(d); x.setDate(d.getDate() - i);
      const s = byDay.get(key(x)) || 0;
      week += s;
      days.push({ day: key(x), seconds: s });
    }
    // Streak: consecutive days with at least a minute, counting today only if already practised.
    let streak = 0;
    const x = new Date(d);
    if ((byDay.get(key(x)) || 0) < 60) x.setDate(x.getDate() - 1);
    while ((byDay.get(key(x)) || 0) >= 60) { streak++; x.setDate(x.getDate() - 1); }
    return { week, streak, days, byTab };
  }

  const Store = {
    signedIn,
    starter,
    async list() {
      return signedIn() ? Cloud.data.list() : local.list();
    },
    async get(id) {
      const s = starter().find((x) => x.id === id);
      if (s) return s;
      if (signedIn()) return Cloud.data.get(id);
      const item = await local.get(id);
      if (item) return item;
      if (Cloud.enabled) return Cloud.data.get(id); // a public tab opened while signed out
      return null;
    },
    // The full-size cover for one tab (lists only carry a small thumbnail).
    async cover(id) {
      if (coverCache.has(id)) return coverCache.get(id);
      let c = null;
      try {
        if (signedIn()) c = await Cloud.data.cover(id);
        else { const it = await local.get(id); c = it && it.cover; }
      } catch (e) { c = null; }
      coverCache.set(id, c || null);
      return c || null;
    },
    async save(item) {
      coverCache.delete(item.id);
      const now = Date.now();
      if (signedIn()) return Cloud.data.save({ ...item, updated: now });
      const out = { ...item, id: item.id || uid(), created: item.created || now, updated: now, public: false };
      await local.put(out);
      return out;
    },
    async remove(item) {
      if (signedIn()) return Cloud.data.remove(item);
      return local.del(item.id);
    },
    guestCount: () => local.count(),
    // Copies this browser's tabs into the signed-in account, then removes the local copies.
    async moveGuestTabs(onProgress) {
      const metas = await local.list();
      let done = 0;
      for (const m of metas) {
        const full = await local.get(m.id);
        await Cloud.data.save({ ...full, cloud: false, public: false });
        await local.del(m.id);
        onProgress && onProgress(++done, metas.length);
      }
      return done;
    },
    // Everything in the account (or this browser) as one JSON file: tabs with their files, and practice time.
    async exportAll() {
      const b64 = (buf) => {
        const bytes = new Uint8Array(buf);
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        return btoa(bin);
      };
      const metas = await Store.list();
      const tabs = [];
      for (const m of metas) {
        const full = await Store.get(m.id);
        const { bytes, ...rest } = full || m;
        tabs.push(bytes ? { ...rest, fileBase64: b64(bytes) } : rest);
      }
      const practice = (await practiceRows()).map((r) => ({ tab: r.tabId, day: r.day, seconds: r.seconds }));
      return { exported: new Date().toISOString(), account: signedIn() ? Cloud.auth.user().email : null, tabs, practice };
    },
    logPractice,
    flushPractice,
    stats,
  };
  window.Store = Store;
})();
