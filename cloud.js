/* ============================================================
   Meshkat's Gaming World — cloud client
   Tiny Supabase client (Auth REST + PostgREST + RPC).
   No SDK, no build step, ~10 KB. Works with row-level security.

   Load order on a page:
     <script src="config.js"></script>
     <script src="cloud.js"></script>
   ============================================================ */
(function () {
  'use strict';

  var cfg = window.MESH_SUPABASE || {};
  var BASE = String(cfg.url || '').replace(/\/+$/, '');
  var KEY = String(cfg.anonKey || '');
  var READY = !!(BASE && KEY);
  var SKEY = 'meshkat.session';
  var listeners = [];

  // Directory this copy of the site lives in. "/" on a root host,
  // "/Meshkat-Games/" on a GitHub Pages project site — so generated links
  // (invites, challenge pages) keep working on both.
  var BASE_DIR = (function () {
    var p = location.pathname;
    var i = p.lastIndexOf('/');
    return i >= 0 ? p.slice(0, i + 1) : '/';
  })();

  function pageUrl(file) { return location.origin + BASE_DIR + file; }

  /* ---------- session storage ---------- */
  function getSession() {
    try { return JSON.parse(localStorage.getItem(SKEY) || 'null'); } catch (e) { return null; }
  }
  function setSession(s) {
    if (s) localStorage.setItem(SKEY, JSON.stringify(s));
    else localStorage.removeItem(SKEY);
    listeners.forEach(function (fn) { try { fn(s); } catch (e) {} });
  }
  function userId() {
    var s = getSession();
    if (!s || !s.access_token) return null;
    try {
      var p = s.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      var j = JSON.parse(decodeURIComponent(escape(atob(p))));
      return j.sub || null;
    } catch (e) { return null; }
  }

  /* ---------- invite links ---------- */
  var INV_KEY = 'meshkat.invite';

  function captureInvite() {
    try {
      var c = new URLSearchParams(location.search).get('invite');
      if (c) localStorage.setItem(INV_KEY, String(c).toUpperCase().trim());
    } catch (e) {}
  }
  captureInvite();

  function pendingInvite() {
    try { return localStorage.getItem(INV_KEY) || ''; } catch (e) { return ''; }
  }

  function inviteLink(prof) {
    var code = (prof && prof.invite_code) ? prof.invite_code : '';
    return pageUrl('account.html') + (code ? '?invite=' + encodeURIComponent(code) : '');
  }

  // Runs after sign-in / sign-up so an invited player is connected automatically.
  function applyPendingInvite() {
    var code = pendingInvite();
    if (!code || !userId()) return Promise.resolve(null);
    if (localStorage.getItem(INV_KEY + '.done') === code) return Promise.resolve(null);
    return rpc('add_friend_by_code', { p_code: code }).then(function (res) {
      localStorage.setItem(INV_KEY + '.done', code);
      try {
        window.dispatchEvent(new CustomEvent('mesh-invite', { detail: { result: res, code: code } }));
      } catch (e) {}
      return res;
    }).catch(function () { return null; });
  }

  /* ---------- group invite links ---------- */
  var GINV_KEY = 'meshkat.groupinvite';

  function captureGroupInvite() {
    try {
      var c = new URLSearchParams(location.search).get('group');
      if (c) localStorage.setItem(GINV_KEY, String(c).toUpperCase().trim());
    } catch (e) {}
  }
  captureGroupInvite();

  function pendingGroup() {
    try { return localStorage.getItem(GINV_KEY) || ''; } catch (e) { return ''; }
  }

  function applyPendingGroup() {
    var code = pendingGroup();
    if (!code || !userId()) return Promise.resolve(null);
    if (localStorage.getItem(GINV_KEY + '.done') === code) return Promise.resolve(null);
    return rpc('join_group_by_code', { p_code: code }).then(function (res) {
      localStorage.setItem(GINV_KEY + '.done', code);
      try {
        window.dispatchEvent(new CustomEvent('mesh-group-join', { detail: res }));
      } catch (e) {}
      return res;
    }).catch(function () { return null; });
  }

  /* ---------- token refresh ---------- */
  var refreshing = null;
  function ensureSession() {
    var s = getSession();
    if (!s || !s.refresh_token) return Promise.resolve(null);
    if (s.expires_at && Date.now() < s.expires_at - 60000) return Promise.resolve(s);
    if (refreshing) return refreshing;

    refreshing = fetch(BASE + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { 'apikey': KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: s.refresh_token })
    }).then(function (r) {
      if (!r.ok) throw new Error('session expired');
      return r.json();
    }).then(function (d) {
      var ns = {
        access_token: d.access_token,
        refresh_token: d.refresh_token,
        expires_at: Date.now() + (d.expires_in || 3600) * 1000,
        user: d.user
      };
      setSession(ns);
      refreshing = null;
      return ns;
    }).catch(function () {
      setSession(null);
      refreshing = null;
      return null;
    });
    return refreshing;
  }

  /* ---------- low-level calls ---------- */
  function authPost(path, body) {
    return fetch(BASE + path, {
      method: 'POST',
      headers: { 'apikey': KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.text().then(function (txt) {
        var data = {};
        try { data = txt ? JSON.parse(txt) : {}; } catch (e) {}
        if (!r.ok) {
          throw new Error(data.msg || data.message || data.error_description || data.error || ('HTTP ' + r.status));
        }
        return data;
      });
    });
  }

  function mapError(raw) {
    var t = String(raw || '');
    var perm = t.match(/permission denied for (?:table|relation)\s+"?([a-zA-Z0-9_]+)"?/i);
    if (perm) {
      return 'Database permission missing on "' + perm[1] + '". In Supabase → SQL Editor, run the ' +
        '"10. Table grants" section of supabase-schema.sql (or re-run the whole file).';
    }
    if (/row-level security/i.test(t)) {
      return 'Blocked by row-level security: this row belongs to another user.';
    }
    if (/email not confirmed/i.test(t)) {
      return 'Email not confirmed. Open the confirmation link, or turn off Authentication → Providers → Email → Confirm email.';
    }
    if (/invalid api key|no api key/i.test(t)) {
      return 'Invalid API key in config.js — copy the anon / publishable key again.';
    }
    if (/jwt expired|invalid jwt/i.test(t)) {
      return 'Session expired — please sign in again.';
    }
    return t;
  }

  function rest(path, opt) {
    opt = opt || {};
    return ensureSession().then(function (s) {
      var headers = { 'apikey': KEY, 'Content-Type': 'application/json' };
      if (s && s.access_token) headers['Authorization'] = 'Bearer ' + s.access_token;
      if (opt.prefer) headers['Prefer'] = opt.prefer;
      return fetch(BASE + '/rest/v1' + path, {
        method: opt.method || 'GET',
        headers: headers,
        body: opt.body ? JSON.stringify(opt.body) : undefined
      });
    }).then(function (r) {
      return r.text().then(function (txt) {
        var data = null;
        try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = txt; }
        if (!r.ok) {
          var m = (data && (data.message || data.hint || data.details)) || ('HTTP ' + r.status);
          throw new Error(mapError(m));
        }
        return data;
      });
    });
  }

  function rpc(fn, args) {
    return rest('/rpc/' + fn, { method: 'POST', body: args || {} });
  }

  function q(v) { return encodeURIComponent(v); }

  /* ---------- auth ---------- */
  function signUp(email, password, username) {
    return authPost('/auth/v1/signup', {
      email: email,
      password: password,
      data: { username: username, avatar: '🐉' }
    }).then(function (d) {
      if (d.access_token) {
        setSession({
          access_token: d.access_token,
          refresh_token: d.refresh_token,
          expires_at: Date.now() + (d.expires_in || 3600) * 1000,
          user: d.user
        });
        applyPendingInvite();
        applyPendingGroup();
        return { needsConfirm: false };
      }
      return { needsConfirm: true };
    });
  }

  function signIn(email, password) {
    return authPost('/auth/v1/token?grant_type=password', { email: email, password: password })
      .then(function (d) {
        setSession({
          access_token: d.access_token,
          refresh_token: d.refresh_token,
          expires_at: Date.now() + (d.expires_in || 3600) * 1000,
          user: d.user
        });
        applyPendingInvite();
        applyPendingGroup();
        return d.user;
      });
  }

  function signOut() {
    var s = getSession();
    if (s && s.access_token) {
      fetch(BASE + '/auth/v1/logout', {
        method: 'POST',
        headers: { 'apikey': KEY, 'Authorization': 'Bearer ' + s.access_token }
      }).catch(function () {});
    }
    setSession(null);
  }

  /* ---------- profile ---------- */
  function myProfile() {
    var uid = userId();
    if (!uid) return Promise.resolve(null);
    return rest('/profiles?select=*&id=eq.' + q(uid)).then(function (rows) {
      var p = rows && rows[0] ? rows[0] : null;
      if (p) cachePro(!!p.is_pro);
      return p;
    });
  }

  function updateProfile(patch) {
    var uid = userId();
    return rest('/profiles?id=eq.' + q(uid), {
      method: 'PATCH', body: patch, prefer: 'return=representation'
    });
  }

  function profilesByIds(ids) {
    if (!ids || !ids.length) return Promise.resolve([]);
    var uniq = ids.filter(function (v, i, a) { return a.indexOf(v) === i; });
    return rest('/public_profiles?select=*&id=in.(' + uniq.map(q).join(',') + ')');
  }

  /* ---------- friends ---------- */
  function peekCode(code) { return rpc('peek_code', { p_code: code }); }
  function addFriendByCode(code) { return rpc('add_friend_by_code', { p_code: code }); }
  function respondFriend(id, accept) { return rpc('respond_friend', { p_id: id, p_accept: !!accept }); }
  function removeFriend(otherId) { return rpc('remove_friend', { p_other: otherId }); }

  function listFriends() {
    var uid = userId();
    if (!uid) return Promise.resolve([]);
    return rest('/friendships?select=*&or=(requester.eq.' + q(uid) + ',addressee.eq.' + q(uid) + ')&order=created_at.desc')
      .then(function (rows) {
        rows = rows || [];
        var others = rows.map(function (r) { return r.requester === uid ? r.addressee : r.requester; });
        return profilesByIds(others).then(function (profs) {
          var map = {};
          (profs || []).forEach(function (p) { map[p.id] = p; });
          return rows.map(function (r) {
            var other = r.requester === uid ? r.addressee : r.requester;
            return {
              id: r.id,
              status: r.status,
              incoming: r.addressee === uid,
              other: other,
              profile: map[other] || { id: other, username: 'Unknown', avatar: '❓' }
            };
          });
        });
      });
  }

  /* ---------- groups ---------- */
  function listGroups() {
    var uid = userId();
    if (!uid) return Promise.resolve([]);
    return rest('/group_members?select=group_id&user_id=eq.' + q(uid)).then(function (rows) {
      var ids = (rows || []).map(function (r) { return r.group_id; });
      if (!ids.length) return [];
      return rest('/groups?select=*&id=in.(' + ids.map(q).join(',') + ')&order=created_at.desc');
    });
  }
  function createGroup(name) { return rpc('create_group', { p_name: name }); }
  function joinGroup(code) { return rpc('join_group_by_code', { p_code: code }); }
  function groupMembers(gid) {
    return rest('/group_members?select=user_id,role&group_id=eq.' + q(gid)).then(function (rows) {
      rows = rows || [];
      var roleOf = {};
      rows.forEach(function (r) { roleOf[r.user_id] = r.role || 4; });
      return profilesByIds(rows.map(function (r) { return r.user_id; })).then(function (profs) {
        return (profs || []).map(function (p) {
          return { id: p.id, username: p.username, avatar: p.avatar, role: roleOf[p.id] || 4 };
        }).sort(function (a, b) { return b.role - a.role; });
      });
    });
  }
  function setGroupRole(gid, uid, role) {
    return rpc('set_group_role', { p_group: gid, p_user: uid, p_role: role });
  }
  function kickMember(gid, uid) {
    return rpc('kick_group_member', { p_group: gid, p_user: uid });
  }
  function peekGroupCode(code) {
    return rpc('peek_group_code', { p_code: code });
  }
  function groupInviteLink(code) {
    return pageUrl('chat.html') + '?group=' + encodeURIComponent(code || '');
  }

  /* ---------- messages ---------- */
  function sendDM(to, body) {
    return rest('/dm_messages', {
      method: 'POST',
      body: { sender: userId(), recipient: to, body: body },
      prefer: 'return=minimal'
    });
  }
  function listDM(friendId, afterId) {
    var me = userId();
    var or = '(and(sender.eq.' + me + ',recipient.eq.' + friendId + '),and(sender.eq.' + friendId + ',recipient.eq.' + me + '))';
    var path = '/dm_messages?select=*&or=' + q(or) + '&order=id.asc&limit=200';
    if (afterId) path += '&id=gt.' + afterId;
    return rest(path);
  }
  function sendGroupMessage(gid, body) {
    return rest('/group_messages', {
      method: 'POST',
      body: { group_id: gid, sender: userId(), body: body },
      prefer: 'return=minimal'
    });
  }
  function listGroupMessages(gid, afterId) {
    var path = '/group_messages?select=*&group_id=eq.' + q(gid) + '&order=id.asc&limit=200';
    if (afterId) path += '&id=gt.' + afterId;
    return rest(path);
  }

  /* ---------- global leaderboard (server-validated) ---------- */
  // The server opens a timed "run"; a score is only accepted against that run,
  // so the browser cannot invent a duration or a score that is too big for the
  // time actually spent playing.
  var RUNS = {};
  function beginRun(game) {
    if (!userId()) return Promise.resolve(null);
    return rpc('begin_run', { p_game: game }).then(function (res) {
      if (res && res.status === 'ok' && res.run) { RUNS[game] = res.run; return res.run; }
      return null;
    }).catch(function () { return null; });
  }

  function submitScore(game, score, map) {
    if (!userId()) return Promise.resolve(null);
    if (!(score > 0)) return Promise.resolve(null);
    function post(run) {
      return rpc('submit_score', {
        p_game: game, p_score: Math.floor(score), p_map: map || '', p_run: run
      }).catch(function () { return null; });
    }
    var run = RUNS[game];
    if (run) return post(run);
    return beginRun(game).then(function (r) { return r ? post(r) : null; });
  }

  function topScores(game, limit) {
    return rpc('top_scores', { p_game: game, p_limit: limit || 100 })
      .catch(function () { return []; });
  }

  /* ---------- PRO / billing ---------- */
  var BILLING = (window.MESH_BILLING && window.MESH_BILLING.checkoutUrl) || '';

  function isPro() {
    var cached = lsPro();
    if (cached !== null) return cached;
    return false;
  }
  function lsPro() {
    try {
      var v = localStorage.getItem('meshkat.isPro');
      return v === null ? null : v === '1';
    } catch (e) { return null; }
  }
  function cachePro(flag) {
    try { localStorage.setItem('meshkat.isPro', flag ? '1' : '0'); } catch (e) {}
  }

  function startCheckout(plan) {
    if (!BILLING) {
      return Promise.reject(new Error(
        'Checkout is not connected yet. Deploy the stripe-checkout function and set MESH_BILLING.checkoutUrl in config.js.'));
    }
    var s = getSession();
    if (!s) return Promise.reject(new Error('Please sign in first.'));
    return fetch(BILLING, {
      method: 'POST',
      headers: {
        'apikey': KEY,
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + s.access_token
      },
      body: JSON.stringify({ plan: plan, origin: location.origin })
    }).then(function (r) {
      return r.text().then(function (t) {
        var d = {};
        try { d = t ? JSON.parse(t) : {}; } catch (e) {}
        if (!r.ok) throw new Error(d.error || d.message || ('Checkout failed (HTTP ' + r.status + ')'));
        if (!d.url) throw new Error('Checkout did not return a URL.');
        return d.url;
      });
    }).then(function (url) {
      location.href = url;
      return url;
    });
  }

  /* ---------- support / feedback ---------- */
  function sendSupport(payload) {
    return rest('/support_messages', {
      method: 'POST',
      body: payload,
      prefer: 'return=minimal'
    });
  }

  function listSupport(limit) {
    return rest('/support_messages?select=*&order=created_at.desc&limit=' + (limit || 100));
  }

  function replySupport(id, reply, status) {
    return rest('/support_messages?id=eq.' + q(id), {
      method: 'PATCH',
      body: { reply: reply, status: status || 'replied' },
      prefer: 'return=minimal'
    });
  }

  /* ---------- diagnostics ---------- */
  function probe() {
    if (!READY) return Promise.resolve({ ok: false, reason: 'config', message: 'config.js is empty' });
    return fetch(BASE + '/rest/v1/profiles?select=id&limit=1', {
      headers: { 'apikey': KEY }
    }).then(function (r) {
      return r.text().then(function (txt) {
        var d = null;
        try { d = JSON.parse(txt); } catch (e) {}
        if (r.ok) return { ok: true, reason: 'schema_ok', status: r.status };
        var msg = (d && (d.message || d.hint)) || txt.slice(0, 160) || ('HTTP ' + r.status);
        var missing = /does not exist|schema cache|PGRST205|42P01/i.test(msg);
        // "permission denied for table profiles" means the table EXISTS and
        // anonymous access is correctly blocked — that is a healthy result.
        var denied = /permission denied/i.test(msg);
        return {
          ok: denied,
          exists: !missing,
          status: r.status,
          reason: missing ? 'schema_missing' : denied ? 'schema_denied' : 'auth_error',
          message: msg
        };
      });
    }).catch(function (e) {
      return { ok: false, reason: 'network', message: e.message };
    });
  }

  /* ---------- per-table self test (signed in) ---------- */
  function selfTest() {
    if (!userId()) return Promise.resolve({ ok: false, reason: 'signed_out', rows: [] });
    var paths = [
      ['profiles', '/profiles?select=id&limit=1'],
      ['friendships', '/friendships?select=id&limit=1'],
      ['groups', '/groups?select=id&limit=1'],
      ['group_members', '/group_members?select=group_id&limit=1'],
      ['dm_messages', '/dm_messages?select=id&limit=1'],
      ['group_messages', '/group_messages?select=id&limit=1'],
      ['public_profiles', '/public_profiles?select=id&limit=1']
    ];
    return Promise.all(paths.map(function (p) {
      return rest(p[1]).then(function () {
        return { table: p[0], ok: true, message: '' };
      }).catch(function (e) {
        return { table: p[0], ok: false, message: e.message };
      });
    })).then(function (rows) {
      return { ok: rows.every(function (r) { return r.ok; }), reason: 'done', rows: rows };
    });
  }

  /* ---------- notifications (unread + friend requests) ---------- */
  var NOTIF_KEY = 'meshkat.notif';

  function notifState() {
    try { return JSON.parse(localStorage.getItem(NOTIF_KEY) || 'null') || { dm: 0, gm: 0, seeded: false }; }
    catch (e) { return { dm: 0, gm: 0, seeded: false }; }
  }
  function saveNotif(s) { try { localStorage.setItem(NOTIF_KEY, JSON.stringify(s)); } catch (e) {} }

  function seedNotifications() {
    var st = notifState();
    if (st.seeded) return Promise.resolve(st);
    var uid = userId();
    if (!uid) return Promise.resolve(st);
    return rest('/dm_messages?select=id&or=(sender.eq.' + uid + ',recipient.eq.' + uid + ')&order=id.desc&limit=1')
      .then(function (r) {
        st.dm = (r && r[0]) ? r[0].id : 0;
        return listGroups();
      })
      .then(function (groups) {
        var ids = (groups || []).map(function (g) { return g.id; });
        if (!ids.length) { st.gm = 0; return null; }
        return rest('/group_messages?select=id&group_id=in.(' + ids.map(q).join(',') + ')&order=id.desc&limit=1')
          .then(function (r) { st.gm = (r && r[0]) ? r[0].id : 0; });
      })
      .then(function () { st.seeded = true; saveNotif(st); return st; })
      .catch(function () { return st; });
  }

  function loadNotifications() {
    var uid = userId();
    if (!uid) return Promise.resolve({ requests: [], unreadDM: 0, unreadGroup: 0, total: 0 });
    var st = notifState();
    var out = { requests: [], unreadDM: 0, unreadGroup: 0, total: 0 };

    return rest('/friendships?select=id,requester,created_at&addressee=eq.' + q(uid) + '&status=eq.pending')
      .then(function (rows) {
        out.requests = rows || [];
        return rest('/dm_messages?select=id&recipient=eq.' + q(uid) + '&id=gt.' + (st.dm || 0) + '&limit=100');
      })
      .then(function (rows) {
        out.unreadDM = (rows || []).length;
        return listGroups();
      })
      .then(function (groups) {
        var ids = (groups || []).map(function (g) { return g.id; });
        if (!ids.length) { out.unreadGroup = 0; return []; }
        return rest('/group_messages?select=id&group_id=in.(' + ids.map(q).join(',') +
          ')&id=gt.' + (st.gm || 0) + '&limit=100');
      })
      .then(function (rows) {
        out.unreadGroup = (rows || []).length;
        out.total = out.requests.length + out.unreadDM + out.unreadGroup;
        return out;
      })
      .catch(function () {
        out.total = out.requests.length + out.unreadDM + out.unreadGroup;
        return out;
      });
  }

  function markNotificationsSeen() {
    var st = notifState();
    var uid = userId();
    if (!uid) return Promise.resolve();
    return rest('/dm_messages?select=id&recipient=eq.' + q(uid) + '&order=id.desc&limit=1')
      .then(function (r) {
        if (r && r[0]) st.dm = Math.max(st.dm || 0, r[0].id);
        return listGroups();
      })
      .then(function (groups) {
        var ids = (groups || []).map(function (g) { return g.id; });
        if (!ids.length) return null;
        return rest('/group_messages?select=id&group_id=in.(' + ids.map(q).join(',') +
          ')&order=id.desc&limit=1')
          .then(function (r) { if (r && r[0]) st.gm = Math.max(st.gm || 0, r[0].id); });
      })
      .then(function () { saveNotif(st); })
      .catch(function () {});
  }

  /* ---------- realtime (best effort, polling is the fallback) ---------- */
  var rtSocket = null;
  function startRealtime(onChange) {
    if (!READY || !userId() || rtSocket) return;
    try {
      var s = getSession();
      if (!s) return;
      var wsUrl = BASE.replace(/^http/, 'ws') + '/realtime/v1/websocket?apikey=' +
        encodeURIComponent(KEY) + '&vsn=1.0.0';
      var ws = new WebSocket(wsUrl);
      var ref = 0;
      var hb = null;

      ws.onopen = function () {
        ['friendships', 'dm_messages', 'group_messages'].forEach(function (t) {
          ws.send(JSON.stringify({
            topic: 'realtime:public:' + t,
            event: 'phx_join',
            payload: {
              config: { postgres_changes: [{ event: 'INSERT', schema: 'public', table: t }] },
              access_token: s.access_token
            },
            ref: String(++ref)
          }));
        });
        hb = setInterval(function () {
          if (ws.readyState === 1) {
            ws.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(++ref) }));
          }
        }, 25000);
      };
      ws.onmessage = function (ev) {
        try {
          var m = JSON.parse(ev.data);
          if (m.event === 'postgres_changes') onChange();
        } catch (e) {}
      };
      ws.onclose = function () { if (hb) clearInterval(hb); rtSocket = null; };
      rtSocket = ws;
    } catch (e) {}
  }

  /* ---------- bell widget ---------- */
  var notifyTimer = null;
  var lastTotal = 0;
  var notifEls = null;

  function mountNotify() {
    if (!window.MESH_NOTIFY || !READY) return;
    if (document.getElementById('meshBell')) return;

    var css = ''
      + '#meshBell{position:fixed;top:14px;right:14px;z-index:9300;width:42px;height:42px;border-radius:12px;'
      + 'background:rgba(10,10,24,.86);border:1px solid rgba(255,255,255,.16);cursor:pointer;'
      + 'font-size:18px;display:grid;place-items:center;backdrop-filter:blur(9px);color:#fff}'
      + '#meshBell:hover{border-color:#4ecdc4}'
      + '#meshBellBadge{position:absolute;top:-5px;right:-5px;min-width:17px;height:17px;padding:0 4px;'
      + 'border-radius:9px;background:#ff6b9d;color:#24000f;font:900 10px/17px "Segoe UI",sans-serif;'
      + 'text-align:center;display:none}'
      + '#meshNotify{position:fixed;top:64px;right:14px;width:300px;max-height:60vh;overflow-y:auto;'
      + 'z-index:9300;background:#12122a;border:1px solid rgba(255,255,255,.14);border-radius:15px;'
      + 'padding:14px;display:none;box-shadow:0 22px 60px rgba(0,0,0,.6);'
      + 'font:13px "Segoe UI",system-ui,sans-serif;color:#e9ecf8}'
      + '#meshNotify.on{display:block}'
      + '.mn-h{font-size:10px;letter-spacing:1.3px;color:#7d84a8;font-weight:800;margin:0 0 7px}'
      + '.mn-row{display:flex;gap:9px;align-items:flex-start;padding:9px 0;border-bottom:1px solid rgba(255,255,255,.06)}'
      + '.mn-row:last-child{border-bottom:none}'
      + '.mn-t{font-weight:700;font-size:12.5px}'
      + '.mn-s{color:#8b93b5;font-size:11px;margin-top:2px}'
      + '.mn-btns{display:flex;gap:6px;margin-top:6px}'
      + '.mn-btns button{border:none;border-radius:7px;padding:5px 10px;cursor:pointer;font:800 10.5px "Segoe UI",sans-serif}'
      + '.mn-ok{background:#4ecdc4;color:#04171a}'
      + '.mn-no{background:rgba(255,255,255,.1);color:#c8cde8}'
      + '.mn-link{display:block;margin-top:8px;text-align:center;text-decoration:none;color:#04171a;'
      + 'background:linear-gradient(115deg,#ffd93d,#ff9a3d);padding:9px;border-radius:9px;font-weight:900;font-size:12px}'
      + '.mn-empty{color:#6f7899;font-size:12px;padding:16px 0;text-align:center}'
      + '.mesh-toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%) translateY(16px);z-index:9600;'
      + 'background:#4ecdc4;color:#04171a;font:800 12.5px "Segoe UI",sans-serif;padding:11px 18px;'
      + 'border-radius:11px;opacity:0;transition:all .25s;pointer-events:none}'
      + '.mesh-toast.on{opacity:1;transform:translateX(-50%) translateY(0)}';

    var st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);

    var btn = document.createElement('button');
    btn.id = 'meshBell';
    btn.innerHTML = '🔔<span id="meshBellBadge">0</span>';
    if (/(^|\/)index\.html$|(^|\/)$/.test(location.pathname)) btn.style.top = '82px';
    document.body.appendChild(btn);

    var panelEl = document.createElement('div');
    panelEl.id = 'meshNotify';
    document.body.appendChild(panelEl);

    var toastEl = document.createElement('div');
    toastEl.className = 'mesh-toast';
    document.body.appendChild(toastEl);
    var toastTimer = null;
    function toast(msg) {
      toastEl.textContent = msg;
      toastEl.classList.add('on');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { toastEl.classList.remove('on'); }, 2800);
    }

    notifEls = { btn: btn, badge: document.getElementById('meshBellBadge'), panel: panelEl, toast: toast };

    function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }

    function render(data) {
      var html = '';
      if (!data.total) {
        html = '<div class="mn-empty">Nothing new right now.<br>Friend requests and messages appear here.</div>';
      } else {
        if (data.requests.length) {
          html += '<div class="mn-h">FRIEND REQUESTS</div>';
          data.requests.forEach(function (r) {
            html += '<div class="mn-row"><span>🤝</span><div style="flex:1">' +
              '<div class="mn-t">Someone wants to be friends</div>' +
              '<div class="mn-s">Accept to start chatting</div>' +
              '<div class="mn-btns"><button class="mn-ok" data-acc="' + r.id + '">Accept</button>' +
              '<button class="mn-no" data-dec="' + r.id + '">Decline</button></div></div></div>';
          });
        }
        if (data.unreadDM + data.unreadGroup > 0) {
          html += '<div class="mn-h" style="margin-top:10px">NEW MESSAGES</div>';
          if (data.unreadDM) html += '<div class="mn-row"><span>💬</span><div><div class="mn-t">' +
            data.unreadDM + ' new direct message' + (data.unreadDM > 1 ? 's' : '') + '</div></div></div>';
          if (data.unreadGroup) html += '<div class="mn-row"><span>👥</span><div><div class="mn-t">' +
            data.unreadGroup + ' new group message' + (data.unreadGroup > 1 ? 's' : '') + '</div></div></div>';
          html += '<a class="mn-link" href="chat.html">Open chat →</a>';
        }
      }
      panelEl.innerHTML = html;

      panelEl.querySelectorAll('[data-acc]').forEach(function (b) {
        b.onclick = function () {
          b.disabled = true;
          respondFriend(parseInt(b.dataset.acc, 10), true).then(refresh).catch(function (e) { toast(e.message); });
        };
      });
      panelEl.querySelectorAll('[data-dec]').forEach(function (b) {
        b.onclick = function () {
          b.disabled = true;
          respondFriend(parseInt(b.dataset.dec, 10), false).then(refresh).catch(function (e) { toast(e.message); });
        };
      });
    }

    function refresh(announce) {
      if (!userId()) {
        document.getElementById('meshBellBadge').style.display = 'none';
        btn.style.display = 'none';
        lastTotal = 0;
        return Promise.resolve();
      }
      btn.style.display = 'grid';
      var prep = notifState().seeded ? Promise.resolve() : seedNotifications();
      return prep.then(loadNotifications).then(function (data) {
        var badge = document.getElementById('meshBellBadge');
        if (data.total > 0) {
          badge.textContent = data.total > 9 ? '9+' : data.total;
          badge.style.display = 'block';
        } else {
          badge.style.display = 'none';
        }
        if (announce && data.total > lastTotal) {
          var msg = data.requests.length ? '🔔 New friend request' :
            (data.unreadDM ? '💬 New message' : '👥 New group message');
          toast(msg);
        }
        lastTotal = data.total;
        if (panelEl.classList.contains('on')) render(data);
        return data;
      });
    }

    btn.onclick = function () {
      if (!userId()) { location.href = 'account.html'; return; }
      if (panelEl.classList.contains('on')) { panelEl.classList.remove('on'); return; }
      panelEl.classList.add('on');
      refresh().then(function (data) { if (data) render(data); });
    };

    document.addEventListener('click', function (e) {
      if (!panelEl.contains(e.target) && e.target !== btn && !btn.contains(e.target)) {
        panelEl.classList.remove('on');
      }
    });

    refresh();
    startRealtime(function () { setTimeout(refresh, 250); });
    notifyTimer = setInterval(function () { refresh(true); }, 8000);

    if (/chat\.html$/i.test(location.pathname)) {
      setTimeout(function () { markNotificationsSeen().then(refresh); }, 1800);
    }

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) refresh();
    });
  }

  window.MESH_NOTIFY_API = {
    refresh: function () { return notifEls ? loadNotifications() : Promise.resolve(null); },
    markSeen: markNotificationsSeen,
    mount: mountNotify
  };

  /* ---------- exports ---------- */
  if (getSession()) setTimeout(function () { applyPendingInvite(); applyPendingGroup(); }, 400);

  window.MESH_CLOUD = {
    ready: READY,
    base: BASE,
    probe: probe,
    selfTest: selfTest,
    pendingInvite: pendingInvite,
    applyPendingInvite: applyPendingInvite,
    inviteLink: inviteLink,
    submitScore: submitScore,
    beginRun: beginRun,
    topScores: topScores,
    setGroupRole: setGroupRole,
    kickMember: kickMember,
    peekGroupCode: peekGroupCode,
    groupInviteLink: groupInviteLink,
    pendingGroup: pendingGroup,
    applyPendingGroup: applyPendingGroup,
    loadNotifications: loadNotifications,
    markNotificationsSeen: markNotificationsSeen,
    sendSupport: sendSupport,
    listSupport: listSupport,
    replySupport: replySupport,
    isPro: isPro,
    startCheckout: startCheckout,
    billingReady: function () { return !!BILLING; },
    onChange: function (fn) { listeners.push(fn); },
    session: getSession,
    userId: userId,
    isLoggedIn: function () { return !!userId(); },
    signUp: signUp,
    signIn: signIn,
    signOut: signOut,
    myProfile: myProfile,
    updateProfile: updateProfile,
    profilesByIds: profilesByIds,
    peekCode: peekCode,
    addFriendByCode: addFriendByCode,
    respondFriend: respondFriend,
    removeFriend: removeFriend,
    listFriends: listFriends,
    listGroups: listGroups,
    createGroup: createGroup,
    joinGroup: joinGroup,
    groupMembers: groupMembers,
    sendDM: sendDM,
    listDM: listDM,
    sendGroupMessage: sendGroupMessage,
    listGroupMessages: listGroupMessages
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountNotify);
  } else {
    mountNotify();
  }
})();
