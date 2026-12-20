// Accounts and cloud storage on Supabase, over its REST endpoints (no SDK needed).
// Off when js/config.js has no project set; the site then keeps everything in the browser.
(function () {
  const C = window.RB_CONFIG;
  const URL_ = (C.supabaseUrl || '').replace(/\/$/, '');
  const KEY = C.supabaseKey || '';
  const enabled = !!(URL_ && KEY);
  const TOK = 'rb.session';
  const BUCKET = 'tab-files';
  const SITE_URL = location.origin + location.pathname;

  class CloudError extends Error {
    constructor(status, code, message) { super(message); this.status = status; this.code = code; }
  }
  const FRIENDLY = {
    invalid_credentials: 'That email and password don’t match.',
    email_not_confirmed: 'Confirm your email first. We sent you a link.',
    user_already_exists: 'There’s already an account with that email. Sign in instead.',
    weak_password: 'Choose a longer password: at least 8 characters.',
    over_email_send_rate_limit: 'Too many emails sent. Wait a few minutes and try again.',
    over_request_rate_limit: 'Too many attempts. Wait a minute and try again.',
    same_password: 'That’s already your password.',
  };

  const getTok = () => { try { return JSON.parse(localStorage.getItem(TOK)); } catch (e) { return null; } };
  function setTok(d) {
    if (!d) { localStorage.removeItem(TOK); return; }
    const t = {
      access: d.access_token,
      refresh: d.refresh_token,
      exp: d.expires_at || Math.floor(Date.now() / 1000) + (Number(d.expires_in) || 3600),
      user: d.user ? { id: d.user.id, email: d.user.email } : (getTok() || {}).user,
    };
    localStorage.setItem(TOK, JSON.stringify(t));
  }

  async function req(path, { method = 'GET', body, raw, token, auth = true, prefer, headers: extra } = {}) {
    if (auth && token === undefined) await fresh();
    const headers = { apikey: KEY, ...(extra || {}) };
    const tok = token || (auth ? (getTok() || {}).access : null);
    // Publishable keys aren't JWTs: send them as apikey only, and a bearer token only for a signed-in user.
    if (tok) headers.Authorization = `Bearer ${tok}`;
    if (body !== undefined && !raw) headers['Content-Type'] = 'application/json';
    if (prefer) headers.Prefer = prefer;
    let res;
    try {
      res = await fetch(URL_ + path, { method, headers, cache: 'no-store', body: raw || (body === undefined ? undefined : JSON.stringify(body)) });
    } catch (e) { throw new CloudError(0, 'network', 'No connection. Check your internet and try again.'); }
    if (res.ok && headers.Accept === 'application/octet-stream') return res.arrayBuffer();
    const text = await res.text();
    let data = null;
    if (text) { try { data = JSON.parse(text); } catch (e) { data = text; } }
    if (res.ok) return data;
    const d = (data && typeof data === 'object') ? data : {};
    const code = d.error_code || d.code || d.error || '';
    if (FRIENDLY[code]) throw new CloudError(res.status, code, FRIENDLY[code]);
    if (res.status === 401) throw new CloudError(401, 'auth', 'Your session ended. Sign in again.');
    if (res.status >= 500) throw new CloudError(res.status, 'server', 'The server had a problem. Try again in a moment.');
    throw new CloudError(res.status, code || 'error', d.message || d.msg || d.error_description || 'Something went wrong.');
  }

  let refreshing = null;
  async function fresh() {
    const t = getTok();
    if (!t || !t.refresh) return false;
    if (t.exp - 60 > Date.now() / 1000) return true;
    if (!refreshing) {
      refreshing = req('/auth/v1/token?grant_type=refresh_token', { method: 'POST', auth: false, body: { refresh_token: t.refresh } })
        .then((d) => { setTok(d); return true; })
        .catch((e) => {
          if (e.code === 'network' || e.code === 'server') throw e;
          setTok(null);
          return false;
        })
        .finally(() => { refreshing = null; });
    }
    return refreshing;
  }

  const withRedirect = (p) => `${p}${p.includes('?') ? '&' : '?'}redirect_to=${encodeURIComponent(SITE_URL)}`;

  const auth = {
    user: () => (getTok() || {}).user || null,
    async register(email, password) {
      const d = await req(withRedirect('/auth/v1/signup'), { method: 'POST', auth: false, body: { email, password, data: { terms: C.termsVersion, terms_at: new Date().toISOString() } } });
      if (d && d.access_token) { setTok(d); return { signedIn: true }; }
      return { signedIn: false, confirm: true };
    },
    async login(email, password) {
      const d = await req('/auth/v1/token?grant_type=password', { method: 'POST', auth: false, body: { email, password } });
      setTok(d);
      return d.user;
    },
    async logout() {
      try { if (getTok()) await req('/auth/v1/logout?scope=local', { method: 'POST', body: {} }); } catch (e) { /* signed out locally either way */ }
      setTok(null);
    },
    async sendReset(email) {
      await req(withRedirect('/auth/v1/recover'), { method: 'POST', auth: false, body: { email } });
    },
    async setPassword(password) {
      await req('/auth/v1/user', { method: 'PUT', body: { password } });
    },
    googleUrl() {
      return `${URL_}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(SITE_URL)}`;
    },
    // Links in sign-up, reset and Google sign-in emails come back with the session in the URL hash.
    async fromRedirect() {
      const h = new URLSearchParams(location.hash.replace(/^#/, ''));
      if (h.get('error_description')) {
        history.replaceState(null, '', location.pathname);
        return { error: h.get('error_description').replace(/\+/g, ' ') };
      }
      const access = h.get('access_token');
      if (!access) return null;
      const type = h.get('type') || '';
      const user = await req('/auth/v1/user', { token: access, auth: false });
      setTok({ access_token: access, refresh_token: h.get('refresh_token'), expires_at: Number(h.get('expires_at')) || 0, expires_in: Number(h.get('expires_in')) || 3600, user });
      history.replaceState(null, '', location.pathname);
      return { type };
    },
  };

  const listCols = 'id,title,artist,kind,tex,raw,file_ext,youtube,is_public,rights,genre,cover_thumb,palette,created_at,updated_at';
  const tabCols = listCols + ',cover';
  const fromRow = (r) => ({
    id: r.id, title: r.title, artist: r.artist || '', kind: r.kind, tex: r.tex || '', raw: r.raw || '', ext: r.file_ext || '',
    youtube: r.youtube || null, public: !!r.is_public, rights: r.rights || null, genre: r.genre || null,
    created: Date.parse(r.created_at), updated: Date.parse(r.updated_at), cloud: true,
    // Only set when the query asked for them, so saving a list item never clears its cover.
    ...('cover' in r ? { cover: r.cover } : {}),
    ...('cover_thumb' in r ? { coverThumb: r.cover_thumb } : {}),
    ...('palette' in r ? { palette: r.palette } : {}),
  });
  const filePath = (uid, id, ext) => `${uid}/${id}.${ext || 'bin'}`;

  const data = {
    async list() {
      const uid = auth.user().id;
      const rows = await req(`/rest/v1/tabs?select=${listCols}&user_id=eq.${uid}&order=updated_at.desc`);
      return rows.map(fromRow);
    },
    async get(id) {
      const rows = await req(`/rest/v1/tabs?select=${tabCols},user_id&id=eq.${encodeURIComponent(id)}`);
      if (!rows.length) return null;
      const item = fromRow(rows[0]);
      item.mine = !!auth.user() && rows[0].user_id === auth.user().id;
      if (item.kind === 'file') {
        item.bytes = await req(`/storage/v1/object/authenticated/${BUCKET}/${filePath(rows[0].user_id, item.id, item.ext)}`, { headers: { Accept: 'application/octet-stream' } });
      }
      return item;
    },
    async save(item) {
      const uid = auth.user().id;
      const row = {
        title: item.title, artist: item.artist || '', kind: item.kind, tex: item.kind === 'tex' ? item.tex : null, raw: item.kind === 'tex' && item.raw ? item.raw : null,
        file_ext: item.kind === 'file' ? item.ext : null, youtube: item.youtube || null,
        is_public: !!item.public, rights: item.public ? item.rights : null,
      };
      if (item.genre !== undefined) row.genre = item.genre || null;
      if (item.cover !== undefined) row.cover = item.cover || null;
      if (item.coverThumb !== undefined) row.cover_thumb = item.coverThumb || null;
      if (item.palette !== undefined) row.palette = item.palette || null;
      let saved;
      if (item.cloud) {
        [saved] = await req(`/rest/v1/tabs?id=eq.${item.id}`, { method: 'PATCH', body: row, prefer: 'return=representation' });
      } else {
        [saved] = await req('/rest/v1/tabs', { method: 'POST', body: row, prefer: 'return=representation' });
      }
      if (item.kind === 'file' && item.bytes && !item.cloud) {
        await req(`/storage/v1/object/${BUCKET}/${filePath(uid, saved.id, item.ext)}`, {
          method: 'POST', raw: new Blob([item.bytes]), headers: { 'Content-Type': 'application/octet-stream', 'x-upsert': 'true' },
        });
      }
      return fromRow(saved);
    },
    async remove(item) {
      const uid = auth.user().id;
      if (item.kind === 'file') {
        await req(`/storage/v1/object/${BUCKET}`, { method: 'DELETE', body: { prefixes: [filePath(uid, item.id, item.ext)] } });
      }
      await req(`/rest/v1/tabs?id=eq.${item.id}`, { method: 'DELETE' });
    },
    async community(q) {
      let path = `/rest/v1/tabs?select=id,title,artist,rights,genre,cover_thumb,palette,updated_at&is_public=eq.true&order=updated_at.desc&limit=100`;
      if (q) {
        const like = `*${q.replace(/[*,()]/g, ' ').trim()}*`;
        path += `&or=(title.ilike.${encodeURIComponent(like)},artist.ilike.${encodeURIComponent(like)})`;
      }
      return req(path, { auth: !!getTok() });
    },
    async cover(id) {
      const rows = await req(`/rest/v1/tabs?select=cover&id=eq.${encodeURIComponent(id)}`, { auth: !!getTok() });
      return rows.length ? rows[0].cover : null;
    },
    async report(tabId, reason, details, email) {
      await req('/rest/v1/reports', { method: 'POST', body: { tab_id: tabId, reason, details, contact: email || null }, auth: !!getTok() });
    },
    async logPractice(tabId, day, seconds) {
      await req('/rest/v1/rpc/log_practice', { method: 'POST', body: { p_tab: tabId, p_day: day, p_seconds: seconds } });
    },
    async practice() {
      return req('/rest/v1/practice?select=tab_id,day,seconds&order=day.desc&limit=2000');
    },
    async deleteAccount() {
      const uid = auth.user().id;
      const files = await req(`/storage/v1/object/list/${BUCKET}`, { method: 'POST', body: { prefix: uid, limit: 1000 } });
      const paths = (files || []).map((f) => `${uid}/${f.name}`);
      if (paths.length) await req(`/storage/v1/object/${BUCKET}`, { method: 'DELETE', body: { prefixes: paths } });
      await req('/rest/v1/rpc/delete_account', { method: 'POST', body: {} });
      setTok(null);
    },
  };

  window.Cloud = { enabled, auth, data, CloudError };
})();
