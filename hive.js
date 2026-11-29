/* Shared Hive module: responsive high-DPI canvas, top-100 leaderboards,
   right-corner top-scorer panel, friend challenges, notifications.
   Loaded by every game page after config.js + cloud.js. */
(function () {
  'use strict';

  function lsGet(k, fb) { try { var v = localStorage.getItem(k); return v === null ? fb : JSON.parse(v); } catch (e) { return fb; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  // Directory of this copy of the site ("/" on a root host, "/repo/" on GitHub Pages)
  var BASE_DIR = (function () {
    var p = location.pathname, i = p.lastIndexOf('/');
    return i >= 0 ? p.slice(0, i + 1) : '/';
  })();
  function pageUrl(file) { return location.origin + BASE_DIR + file; }

  var FILES = {
    'flappy.html': { id: 'flappy', name: 'Flappy Dragon', color: '#4ecdc4' },
    'runner3d.html': { id: 'runner3d', name: 'Meshkat Runner 3D', color: '#a78bfa' },
    'stack.html': { id: 'stack', name: 'Neon Stack', color: '#4ecdc4' },
    'shadowduel.html': { id: 'shadowduel', name: 'Shadow Duel', color: '#ff6b9d' },
    'cave.html': { id: 'caveexplorer', name: 'Cave Explorer', color: '#ffd93d' },
    'blaster.html': { id: 'voidblaster', name: 'Void Blaster', color: '#4ecdc4' },
    'zombie.html': { id: 'zombieoutbreak', name: 'Zombie Outbreak', color: '#ff6b9d' },
    'racer.html': { id: 'skyracer', name: 'Sky Racer', color: '#ffd93d' },
    'candy.html': { id: 'candyrush', name: 'Candy Rush', color: '#ff6b9d' },
    'simplewar.html': { id: 'simplewar', name: 'Simple War', color: '#7dffb0' },
    'moto3d.html': { id: 'moto3d', name: 'Moto 3D', color: '#ff6b9d' },
    'archery.html': { id: 'archery', name: 'Archery', color: '#ffd93d' },
    'chess.html': { id: 'chess', name: 'Chess', color: '#e9ecf8' },
    'checkers.html': { id: 'checkers', name: 'Checkers', color: '#ffd93d' }
  };
  var file = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
  var GAME = FILES[file];
  if (!GAME) return;

  var API = window.MESH_LB_API || '';
  function profile() {
    var p = lsGet('meshkat.profile', {});
    return { name: (p && p.name ? p.name : 'Player'), avatar: (p && p.avatar) || '🐉' };
  }
  function cloud() {
    return (window.MESH_CLOUD && window.MESH_CLOUD.ready) ? window.MESH_CLOUD : null;
  }
  function loggedIn() { var c = cloud(); return !!(c && c.isLoggedIn && c.isLoggedIn()); }

  /* ---------------- invite capture ---------------- */
  (function captureInvite() {
    try {
      var code = new URLSearchParams(location.search).get('invite');
      if (code) localStorage.setItem('meshkat.invite', String(code).toUpperCase());
    } catch (e) {}
  })();
  window.addEventListener('mesh-invite', function (ev) {
    var d = (ev && ev.detail) || {};
    if (d.result === 'accepted') toast('🤝 Invite accepted — you are now friends!');
    else if (d.result === 'pending') toast('📨 Friend request sent to your inviter');
  });

  /* ---------------- canvas ---------------- */
  function setupCanvas() {
    if (GAME.id === 'runner3d' || GAME.id === 'moto3d' || GAME.id === 'archery') return;
    var cv = document.querySelector('canvas');
    if (!cv) return;
    var scheduled = null;

    function viewportH() {
      return (window.visualViewport && window.visualViewport.height) || window.innerHeight;
    }

    var guarded = null;
    function guardCtx() {
      var ctx = cv.getContext('2d');
      if (!ctx) return null;
      if (ctx.__hiveGuard) return ctx;

      var origSet = ctx.setTransform.bind(ctx);
      var sx = 1, sy = 1;

      ctx.__hiveSetScale = function (a, b) { sx = a; sy = b; origSet(sx, 0, 0, sy, 0, 0); };
      ctx.setTransform = function (a, b, c, d, e, f) {
        if (a === 1 && b === 0 && c === 0 && d === 1 && e === 0 && f === 0) {
          return origSet(sx, 0, 0, sy, 0, 0);
        }
        return origSet(sx * a, sx * b, sy * c, sy * d, sx * e, sy * f);
      };
      ctx.resetTransform = function () { origSet(sx, 0, 0, sy, 0, 0); };
      ctx.__hiveGuard = true;
      guarded = ctx;
      return ctx;
    }

    function apply() {
      var vw = window.innerWidth, vh = viewportH();
      var phone = vw < 720;
      var padX = phone ? 0 : 10, padY = phone ? 0 : 10;

      // Leave room for the right-hand panel on wide screens
      var panelW = vw >= 1100 ? 236 : 0;
      var availW = Math.max(240, vw - padX * 2 - panelW);
      var availH = Math.max(320, vh - padY * 2);
      var s = Math.min(availW / 400, availH / 600);
      var w = Math.round(400 * s), h = Math.round(600 * s);

      cv.style.setProperty('width', w + 'px', 'important');
      cv.style.setProperty('height', h + 'px', 'important');
      cv.style.setProperty('max-width', 'none', 'important');
      cv.style.setProperty('max-height', 'none', 'important');
      cv.style.setProperty('image-rendering', 'auto', 'important');
      cv.style.setProperty('box-shadow',
        '0 0 0 1px rgba(255,255,255,.07), 0 26px 90px rgba(0,0,0,.72), 0 0 120px rgba(78,205,196,.10)',
        'important');

      var p = cv.parentElement;
      while (p && p !== document.body) {
        var tr = window.getComputedStyle(p).transform;
        if (tr && tr !== 'none') p.style.setProperty('transform', 'none', 'important');
        p = p.parentElement;
      }
      if (panelW) document.body.style.setProperty('padding-right', panelW + 'px', 'important');
      else document.body.style.removeProperty('padding-right');

      var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      var bw = Math.round(w * dpr), bh = Math.round(h * dpr);
      var CAP = 2400;
      if (bw > CAP) { var k = CAP / bw; bw = CAP; bh = Math.round(bh * k); }

      var ctx = guardCtx();
      if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
      if (ctx && ctx.__hiveSetScale) {
        ctx.__hiveSetScale(bw / 400, bh / 600);
        ctx.imageSmoothingEnabled = true;
      }
    }

    document.body.classList.add('hive-body');
    apply();
    setTimeout(apply, 130);
    setTimeout(apply, 650);
    setTimeout(apply, 1400);
    window.addEventListener('resize', function () { clearTimeout(scheduled); scheduled = setTimeout(apply, 170); });
    window.addEventListener('orientationchange', function () { clearTimeout(scheduled); scheduled = setTimeout(apply, 420); });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', function () {
        clearTimeout(scheduled); scheduled = setTimeout(apply, 170);
      });
    }
  }

  /* ---------------- leaderboard ---------------- */
  var LB_KEY = 'meshkat.lb.' + GAME.id;
  function getLB() {
    var l = lsGet(LB_KEY, []);
    return Object.prototype.toString.call(l) === '[object Array]' ? l : [];
  }
  function bestLocal() { var l = getLB(); return l.length ? l[0].s : 0; }
  function addScore(name, score, meta) {
    var list = getLB();
    list.push({ n: name, s: Math.floor(score), t: Date.now(), m: meta || '' });
    list.sort(function (a, b) { return b.s - a.s; });
    list = list.slice(0, 100);
    lsSet(LB_KEY, list);
    return list;
  }
  function submitRemote(entry) {
    if (!API) return;
    try {
      fetch(API.replace(/\/+$/, '') + '/submit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(entry)
      }).catch(function () {});
    } catch (e) {}
  }

  /* ---------------- challenge ---------------- */
  var qs = new URLSearchParams(location.search);
  var chalName = qs.get('ch') || '';
  var chalScore = parseInt(qs.get('cs') || '0', 10) || 0;
  var challengeOpen = chalName && chalScore > 0;

  function challengeUrl(score) {
    var p = profile();
    return location.origin + location.pathname +
      '?ch=' + encodeURIComponent(p.name) + '&cs=' + Math.floor(score);
  }
  function inviteUrl() {
    var c = cloud();
    if (!c || !c.isLoggedIn()) return pageUrl('account.html');
    var prof = window.__hiveProfile;
    if (prof && prof.invite_code) {
      return pageUrl('account.html') + '?invite=' + encodeURIComponent(prof.invite_code);
    }
    return pageUrl('account.html');
  }

  /* ---------------- css ---------------- */
  var css = ''
    + 'body.hive-body{background-image:radial-gradient(ellipse at 50% 40%,rgba(78,205,196,.11),transparent 62%),'
    + 'radial-gradient(ellipse at 50% 106%,rgba(255,107,157,.09),transparent 60%),'
    + 'radial-gradient(ellipse at 92% 18%,rgba(167,139,250,.08),transparent 55%);'
    + 'background-attachment:fixed;background-repeat:no-repeat;}'
    + '.hive-tab{position:fixed;left:96px;top:14px;z-index:9001;'
    + 'width:34px;height:34px;padding:0;border:1px solid rgba(255,255,255,.18);'
    + 'border-radius:10px;cursor:pointer;display:flex;align-items:center;justify-content:center;'
    + 'background:rgba(10,10,24,.8);color:#dfe6ff;backdrop-filter:blur(10px);'
    + 'font:900 15px/1 "Segoe UI Black","Arial Black","Segoe UI",system-ui,sans-serif;'
    + 'box-shadow:0 6px 20px rgba(0,0,0,.45);transition:background .15s,border-color .15s;}'
    + '.hive-tab:hover{background:rgba(22,22,48,.94);border-color:#4ecdc4;}'
    + '.hive-tab.tab-right{left:auto;right:14px;}'
    + '.hive-menu.mright{left:auto;right:10px;}'
    + '.hive-tab .dot{position:absolute;top:-4px;right:-4px;width:9px;height:9px;border-radius:50%;'
    + 'background:#ff6b9d;box-shadow:0 0 8px #ff6b9d;display:none;}'
    + '.hive-tab.alert .dot{display:block;}'
    + '.hive-menu{position:fixed;left:10px;top:56px;z-index:9000;display:none;'
    + 'flex-direction:column;gap:6px;padding:10px;border-radius:16px;max-height:calc(100vh - 80px);'
    + 'overflow-y:auto;background:rgba(9,9,22,.96);border:1px solid rgba(255,255,255,.14);'
    + 'backdrop-filter:blur(14px);box-shadow:0 22px 60px rgba(0,0,0,.62);}'
    + '.hive-menu.on{display:flex;}'
    + '.hive-menu .hive-btn{width:100%;min-width:154px;justify-content:flex-start;}'
    + '.hive-msep{height:1px;background:rgba(255,255,255,.1);margin:3px 2px;}'
    + '.hive-btn{display:flex;align-items:center;gap:7px;padding:9px 12px;border-radius:10px;cursor:pointer;'
    + 'background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.14);color:#fff;position:relative;'
    + 'font:800 12px/1.15 "Segoe UI Black","Arial Black","Segoe UI",system-ui,sans-serif;'
    + 'backdrop-filter:blur(9px);text-decoration:none;letter-spacing:.2px;'
    + 'transition:border-color .15s,background .15s,transform .15s;white-space:nowrap;}'
    + '.hive-btn:hover{border-color:#4ecdc4;background:rgba(78,205,196,.1);transform:translateY(-1px);}'
    + '.hive-btn.gold{border-color:rgba(255,217,61,.45);color:#ffd93d;}'
    + '.hive-btn.pink{border-color:rgba(255,107,157,.45);color:#ff9dc0;}'
    + '.hive-btn .badge{position:absolute;top:-5px;right:-5px;min-width:16px;height:16px;padding:0 4px;'
    + 'border-radius:8px;background:#ff6b9d;color:#24000f;font:900 10px/16px "Segoe UI",sans-serif;text-align:center;}'
    + '.hive-btn .badge.hide{display:none;}'

    /* top-scorer panel */
    + '.hive-panel{position:fixed;right:12px;top:50%;transform:translateY(-50%);width:212px;z-index:8900;'
    + 'background:rgba(9,9,22,.88);border:1px solid rgba(255,255,255,.12);border-radius:15px;'
    + 'padding:12px;backdrop-filter:blur(10px);box-shadow:0 18px 50px rgba(0,0,0,.5);'
    + 'font-family:"Segoe UI",system-ui,sans-serif;color:#e9ecf8;}'
    + '.hive-panel.hide{display:none;}'
    + '.hp-head{display:flex;align-items:center;justify-content:space-between;font-size:10px;letter-spacing:1.3px;'
    + 'color:#8b93b5;font-weight:800;margin-bottom:9px;}'
    + '.hp-x{display:none;cursor:pointer;font-size:14px;color:#8b93b5;}'
    + '.hp-row{display:grid;grid-template-columns:20px 1fr auto;gap:6px;align-items:center;'
    + 'font-size:11.5px;padding:5px 0;border-bottom:1px solid rgba(255,255,255,.05);}'
    + '.hp-row:last-child{border-bottom:none;}'
    + '.hp-row .r{color:#6f7899;font-weight:800;}'
    + '.hp-row .n{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}'
    + '.hp-row .v{font-weight:900;color:#4ecdc4;}'
    + '.hp-row.me .n{color:#7dffd0;}'
    + '.hp-empty{font-size:11px;color:#6f7899;padding:10px 0;text-align:center;}'
    + '.hp-cta{width:100%;margin-top:10px;padding:10px;border:none;border-radius:10px;cursor:pointer;'    + 'background:linear-gradient(115deg,#ffd93d,#ff9a3d);color:#241700;font:900 11.5px "Segoe UI",sans-serif;'
    + 'letter-spacing:.3px;}'
    + '.hp-cta:hover{filter:brightness(1.08);}'
    + '.hp-foot{margin-top:8px;text-align:center;font-size:10.5px;}'
    + '.hp-foot a{color:#4ecdc4;text-decoration:none;}'

    /* modal + toast */
    + '.hive-overlay{position:fixed;inset:0;z-index:9500;display:none;align-items:flex-start;justify-content:center;'
    + 'padding:24px 14px 40px;overflow-y:auto;background:rgba(6,6,14,.9);backdrop-filter:blur(9px);}'
    + '.hive-overlay.on{display:flex;}'
    + '.hive-card{width:100%;max-width:460px;margin:auto;background:#14142a;border:1px solid rgba(255,255,255,.13);'
    + 'border-radius:18px;padding:20px;font-family:"Segoe UI",system-ui,sans-serif;color:#e9ecf8;}'
    + '.hive-card h2{margin:0 0 4px;font-size:19px;letter-spacing:-.3px;}'
    + '.hive-card .sub{color:#8b93b5;font-size:12px;margin-bottom:14px;}'
    + '.hive-tbl{max-height:52vh;overflow-y:auto;border-radius:10px;border:1px solid rgba(255,255,255,.08);}'
    + '.hive-row{display:grid;grid-template-columns:42px 1fr 74px;gap:8px;padding:9px 12px;font-size:12.5px;'
    + 'border-bottom:1px solid rgba(255,255,255,.05);align-items:center;}'
    + '.hive-row.head{color:#6f7899;font-size:10px;text-transform:uppercase;letter-spacing:1.2px;'
    + 'background:rgba(0,0,0,.25);position:sticky;top:0;}'
    + '.hive-row.me{background:rgba(78,205,196,.12);color:#fff;}'
    + '.hive-row .r{font-weight:900;color:#4ecdc4;}'
    + '.hive-row .s{font-weight:900;text-align:right;}'
    + '.hive-empty{padding:34px 12px;text-align:center;color:#6f7899;font-size:12.5px;}'
    + '.hive-actions{display:flex;gap:9px;margin-top:15px;flex-wrap:wrap;}'
    + '.hive-a{flex:1;min-width:130px;padding:12px;border:none;border-radius:11px;cursor:pointer;'
    + 'font:800 13px "Segoe UI",system-ui,sans-serif;}'
    + '.hive-a.p{background:linear-gradient(115deg,#4ecdc4,#7dd3fc);color:#04171a;}'
    + '.hive-a.g{background:linear-gradient(115deg,#ffd93d,#ff9a3d);color:#241700;}'
    + '.hive-a.o{background:transparent;border:1px solid rgba(255,255,255,.18);color:#c8cde8;}'
    + '.hive-toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%) translateY(20px);z-index:9600;'
    + 'background:#4ecdc4;color:#04171a;font:800 12.5px "Segoe UI",system-ui,sans-serif;padding:11px 18px;'
    + 'border-radius:11px;opacity:0;transition:all .28s;pointer-events:none;max-width:90vw;text-align:center;}'
    + '.hive-toast.on{opacity:1;transform:translateX(-50%) translateY(0);}'
    + '.hive-note{font-size:11px;color:#6f7899;margin-top:10px;line-height:1.5;}'
    + '.alert-item{display:flex;gap:10px;padding:11px 0;border-bottom:1px solid rgba(255,255,255,.06);font-size:12.5px;}'
    + '.alert-item:last-child{border-bottom:none;}'
    + '.alert-item .ai{font-size:17px;}'
    + '.alert-item .at{font-weight:700;}'
    + '.alert-item .ab{color:#8b93b5;font-size:11.5px;margin-top:2px;}'
    + '.alert-btns{display:flex;gap:6px;margin-top:7px;}'
    + '.alert-btns button{padding:6px 11px;border-radius:8px;border:none;cursor:pointer;'
    + 'font:800 11px "Segoe UI",sans-serif;}'
    + '.ab-ok{background:#4ecdc4;color:#04171a;}'
    + '.ab-no{background:rgba(255,255,255,.1);color:#c8cde8;}'

    /* bold in-game typography — LastWar style heavy labels */
    + 'body.hive-body .brand,body.hive-body .brand-sub,body.hive-body .screen h1,body.hive-body .screen h2,'
    + 'body.hive-body .screen h3,body.hive-body .stat .v,body.hive-body .stat .l,body.hive-body .play-btn,'
    + 'body.hive-body .btn-ghost,body.hive-body .chip,body.hive-body .card h3{'
    + 'font-family:"Segoe UI Black","Arial Black","Segoe UI",system-ui,sans-serif!important;'
    + 'font-weight:900!important;letter-spacing:.02em;}'
    + 'body.hive-body .brand-sub,body.hive-body .stat .l,body.hive-body .card h3{letter-spacing:.06em;}'
    + 'body.hive-body .stat .v{line-height:1.05;}'
    + 'body.hive-body .card h3{margin-bottom:12px;}'
    + 'body.hive-body .screen .panel>*+*{margin-top:12px;}'

    /* responsive */
    + '@media(max-width:1099px){.hive-panel{top:auto;bottom:132px;right:10px;transform:none;display:none;}'
    + '.hive-panel.on{display:block;}'
    + '.hive-panel .hp-x{display:block;}}'
    + '@media(max-width:600px){.hive-menu{left:8px;top:52px;}'
    + '.hive-menu .hive-btn{min-width:150px;padding:10px 12px;font-size:12px;}'
    + '.hive-tab{left:96px;top:12px;width:32px;height:32px;font-size:14px;}}'
    + '@media(min-width:1900px){.hive-panel{width:250px;} .hive-panel .hp-row{font-size:13px;}}';

  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  /* ---------------- banner ---------------- */
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  if (challengeOpen) {
    var banner = document.createElement('div');
    banner.className = 'hive-banner';
    banner.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:9200;padding:10px 44px 10px 16px;'
      + 'background:linear-gradient(100deg,#3a1140,#1b2b4a);border-bottom:1px solid rgba(255,107,157,.5);'
      + 'color:#ffe9f3;font:600 13px/1.5 "Segoe UI",sans-serif;text-align:center';
    banner.innerHTML = '⚔️ <b>' + esc(chalName) + '</b> challenged you — beat <b>'
      + chalScore.toLocaleString() + '</b> in ' + GAME.name + '!'
      + '<span style="position:absolute;right:12px;top:9px;cursor:pointer;opacity:.7;font-size:16px">✕</span>';
    banner.querySelector('span').onclick = function () { banner.remove(); };
    document.body.appendChild(banner);
  }

  /* ---------------- toast ---------------- */
  var toastEl = document.createElement('div');
  toastEl.className = 'hive-toast';
  document.body.appendChild(toastEl);
  var toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('on'); }, 2600);
  }

  /* ---------------- right-hand panel ---------------- */
  var panel = document.createElement('div');
  panel.className = 'hive-panel' + (window.innerWidth >= 1100 ? '' : ' hide');
  panel.id = 'hivePanel';
  panel.innerHTML =
    '<div class="hp-head"><span>🏆 TOP PLAYERS</span><span class="hp-x" id="hpX">✕</span></div>' +
    '<div class="hp-tag" id="hpTag" style="font-size:9px;letter-spacing:1.3px;color:#4ecdc4;' +
    'font-weight:800;margin:-5px 0 8px">THIS DEVICE</div>' +
    '<div id="hpList"></div>' +
    '<button class="hp-cta" id="hpCta">Can you beat this?</button>' +
    '<div class="hp-foot"><a href="#" id="hpInvite">＋ Invite a friend</a></div>';
  document.body.appendChild(panel);

  function rowsFromLocal(n) {
    return getLB().slice(0, n).map(function (e, i) {
      return { rank: i + 1, name: e.n, score: e.s };
    });
  }

  function paintPanel(rows, isGlobal) {
    var name = profile().name;
    var html = '';
    if (!rows || !rows.length) {
      html = '<div class="hp-empty">No scores yet.<br>Set the first one.</div>';
    } else {
      rows.slice(0, 5).forEach(function (r) {
        var me = r.name === name;
        html += '<div class="hp-row' + (me ? ' me' : '') + '">' +
          '<span class="r">' + r.rank + '</span>' +
          '<span class="n">' + esc(r.name) + '</span>' +
          '<span class="v">' + Number(r.score).toLocaleString() + '</span></div>';
      });
    }
    document.getElementById('hpList').innerHTML = html;
    var tag = document.getElementById('hpTag');
    if (tag) tag.textContent = isGlobal ? 'GLOBAL · ALL PLAYERS' : 'THIS DEVICE';
  }

  function renderPanel() {
    var c = cloud();
    if (c && c.ready) {
      c.topScores(GAME.id, 5).then(function (rows) {
        if (rows && rows.length) paintPanel(rows, true);
        else paintPanel(rowsFromLocal(5), false);
      }).catch(function () { paintPanel(rowsFromLocal(5), false); });
    } else {
      paintPanel(rowsFromLocal(5), false);
    }
  }

  document.getElementById('hpCta').onclick = function () {
    var b = bestLocal();
    if (!b) { toast('Play a run first — then challenge friends with your score'); return; }
    shareChallenge(b);
  };
  document.getElementById('hpX').onclick = function () { panel.classList.remove('on'); };
  document.getElementById('hpInvite').onclick = function (e) {
    e.preventDefault();
    var c = cloud();
    if (c && c.isLoggedIn()) {
      if (window.__hiveProfile && window.__hiveProfile.invite_code) {
        copyText('Join me on Meshkat\'s Gaming World: ' + inviteUrl()).then(function (ok) {
          toast(ok ? 'Invite link copied — send it to a friend!' : inviteUrl());
        });
      } else {
        window.location.href = 'account.html?invite=me';
      }
    } else {
      window.location.href = 'account.html';
    }
  };

  /* ---------------- collapsed menu tab ---------------- */
  var menu = document.createElement('div');
  menu.className = 'hive-menu';
  menu.id = 'hiveMenu';
  menu.innerHTML =
    '<a class="hive-btn" href="index.html">🏠 Home</a>' +
    '<button class="hive-btn gold" id="hiveLbBtn">🏆 Top 100</button>' +
    '<button class="hive-btn" id="hivePanelBtn">📊 Scores</button>' +
    '<a class="hive-btn" href="chat.html">💬 Chat</a>' +
    '<a class="hive-btn" href="account.html">👥 Friends</a>' +
    '<button class="hive-btn pink" id="hiveAlertsBtn">🔔 Alerts<span class="badge hide" id="hiveBadge">0</span></button>' +
    '<div class="hive-msep"></div>' +
    '<a class="hive-btn gold" href="pro.html">⭐ Go PRO</a>' +
    '<a class="hive-btn" href="settings.html">⚙️ Settings</a>' +
    '<a class="hive-btn" href="contact.html">✉️ Contact</a>' +
    '<a class="hive-btn" id="hiveAuthBtn" href="account.html">Sign in</a>';
  document.body.appendChild(menu);

  var tab = document.createElement('button');
  tab.className = 'hive-tab';
  tab.id = 'hiveTab';
  tab.type = 'button';
  tab.setAttribute('aria-label', 'Open game menu');
  tab.innerHTML = '<span class="ic">☰</span><span class="dot"></span>';
  document.body.appendChild(tab);
  var tabIcon = tab.querySelector('.ic');

  // Sit right next to the "← Hive" chip when the page has one; otherwise the
  // page title owns the top-left corner, so the tab moves to the top-right.
  function layoutTab() {
    var hasRightChip = !!(document.getElementById('chipR') || document.getElementById('chipRight'));
    var leftChip = null;
    if (hasRightChip) {
      var list = document.querySelectorAll('.chip');
      for (var i = 0; i < list.length; i++) {
        var r = list[i].getBoundingClientRect();
        if (r.width < 10 || r.top > 90 || r.left > 140) continue;
        if (!leftChip || r.left < leftChip.left) leftChip = r;
      }
    }
    if (leftChip) {
      var l = Math.round(leftChip.right + 8), t = Math.round(leftChip.top);
      tab.style.left = l + 'px';
      tab.style.top = t + 'px';
      tab.classList.remove('tab-right');
      menu.style.left = Math.max(8, l - 6) + 'px';
      menu.style.top = (t + 44) + 'px';
      menu.style.right = 'auto';
    } else {
      tab.style.left = '';
      tab.style.top = '';
      tab.classList.add('tab-right');
      menu.style.left = 'auto';
      menu.style.right = '10px';
      menu.style.top = '52px';
    }
  }
  layoutTab();
  setTimeout(layoutTab, 300);
  setTimeout(layoutTab, 1200);
  window.addEventListener('resize', function () { setTimeout(layoutTab, 120); });

  function setMenu(open) {
    menu.classList.toggle('on', open);
    tab.classList.toggle('active', open);
    tabIcon.textContent = open ? '✕' : '☰';
  }
  tab.onclick = function (e) {
    e.stopPropagation();
    setMenu(!menu.classList.contains('on'));
  };
  // tapping the game (or anywhere outside) puts the menu away again
  document.addEventListener('pointerdown', function (e) {
    if (!menu.classList.contains('on')) return;
    if (menu.contains(e.target) || tab.contains(e.target)) return;
    setMenu(false);
  }, true);
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && menu.classList.contains('on')) setMenu(false);
  });

  document.getElementById('hiveLbBtn').onclick = function () { setMenu(false); showLeaderboard(); };
  document.getElementById('hivePanelBtn').onclick = function () { setMenu(false); showScoresPanel(); };
  document.getElementById('hiveAlertsBtn').onclick = function () { setMenu(false); renderAlerts(); };

  function showScoresPanel() {
    if (window.innerWidth >= 1100) { panel.classList.toggle('hide'); }
    else { panel.classList.toggle('on'); }
  }

  /* ---------------- overlay ---------------- */
  var overlay = document.createElement('div');
  overlay.className = 'hive-overlay';
  overlay.id = 'hiveOverlay';
  overlay.innerHTML = '<div class="hive-card" id="hiveCard"></div>';
  document.body.appendChild(overlay);
  var card = overlay.querySelector('#hiveCard');

  overlay.addEventListener('click', function (e) { if (e.target === overlay) closeOverlay(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && overlay.classList.contains('on')) {
      closeOverlay(); e.stopPropagation(); e.preventDefault();
    }
  }, true);

  function openOverlay(html) { card.innerHTML = html; overlay.classList.add('on'); }
  function closeOverlay() { overlay.classList.remove('on'); }

  /* ---------------- leaderboard modal ---------------- */
  function paintBoard(rows, isGlobal, highlightTs) {
    var me = profile().name;
    var body = '';
    if (!rows || !rows.length) {
      body = '<div class="hive-empty">No scores yet.<br>Play a run to claim rank #1.</div>';
    } else {
      body = '<div class="hive-row head"><span>#</span><span>Player</span><span style="text-align:right">Score</span></div>';
      rows.forEach(function (r) {
        var mine = r.name === me;
        body += '<div class="hive-row' + (mine ? ' me' : '') + '">' +
          '<span class="r">' + r.rank + '</span>' +
          '<span>' + esc(r.name) + '</span>' +
          '<span class="s">' + Number(r.score).toLocaleString() + '</span></div>';
      });
    }
    openOverlay(
      '<h2>🏆 ' + GAME.name + ' — Top 100</h2>' +
      '<div class="sub">' + (isGlobal ? 'Global ranking · all players' : 'Saved on this device only') + '</div>' +
      '<div class="hive-tbl">' + body + '</div>' +
      '<div class="hive-actions">' +
      '<button class="hive-a g" id="hiveChalFromLb">Can you beat this?</button>' +
      '<button class="hive-a o" id="hiveCloseLb">Close</button></div>' +
      '<div class="hive-note">' + (isGlobal
        ? 'Scores are submitted when signed in. Invite a friend and the challenge opens with your name on it.'
        : 'Sign in to enter the global leaderboard.') + '</div>'
    );
    card.querySelector('#hiveCloseLb').onclick = closeOverlay;
    card.querySelector('#hiveChalFromLb').onclick = function () {
      var b = bestLocal();
      if (!b) { toast('Play a run first, then challenge friends'); return; }
      shareChallenge(b);
    };
  }

  function showLeaderboard(highlightTs) {
    openOverlay(
      '<h2>🏆 ' + GAME.name + ' — Top 100</h2>' +
      '<div class="sub">Loading ranking…</div>'
    );
    var c = cloud();
    if (c && c.ready) {
      c.topScores(GAME.id, 100).then(function (rows) {
        if (rows && rows.length) paintBoard(rows, true, highlightTs);
        else paintBoard(rowsFromLocal(100), false, highlightTs);
      }).catch(function () { paintBoard(rowsFromLocal(100), false, highlightTs); });
    } else {
      paintBoard(rowsFromLocal(100), false, highlightTs);
    }
  }
  function showLeaderboardOld(highlightTs) {
    var list = getLB();
    var rows = '';
    if (!list.length) {
      rows = '<div class="hive-empty">No scores on this device yet.<br>Play a run to claim rank #1.</div>';
    } else {
      rows = '<div class="hive-row head"><span>#</span><span>Player</span><span style="text-align:right">Score</span></div>';
      for (var i = 0; i < list.length; i++) {
        var e = list[i];
        var me = highlightTs && e.t === highlightTs;
        rows += '<div class="hive-row' + (me ? ' me' : '') + '">' +
          '<span class="r">' + (i + 1) + '</span>' +
          '<span>' + esc(e.n) + (e.m ? ' <span style="color:#6f7899">· ' + esc(e.m) + '</span>' : '') + '</span>' +
          '<span class="s">' + e.s.toLocaleString() + '</span></div>';
      }
    }
    openOverlay(
      '<h2>🏆 ' + GAME.name + ' — Top 100</h2>' +
      '<div class="sub">Saved on this device · your personal hall of fame</div>' +
      '<div class="hive-tbl">' + rows + '</div>' +
      '<div class="hive-actions">' +
      '<button class="hive-a g" id="hiveChalFromLb">Can you beat this?</button>' +
      '<button class="hive-a o" id="hiveCloseLb">Close</button></div>' +
      '<div class="hive-note">Invite a friend with your score and the challenge opens with your name on it.</div>'
    );
    card.querySelector('#hiveCloseLb').onclick = closeOverlay;
    card.querySelector('#hiveChalFromLb').onclick = function () {
      var b = bestLocal();
      if (!b) { toast('Play a run first, then challenge friends'); return; }
      shareChallenge(b);
    };
  }

  /* ---------------- share ---------------- */
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return false; });
    }
    try {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      var ok = document.execCommand('copy'); ta.remove();
      return Promise.resolve(ok);
    } catch (e) { return Promise.resolve(false); }
  }

  function shareChallenge(score) {
    var url = challengeUrl(score);
    var text = 'I scored ' + Math.floor(score).toLocaleString() + ' on ' + GAME.name +
      '. Can you beat this?';
    if (navigator.share) {
      navigator.share({ title: GAME.name + ' challenge', text: text, url: url })
        .catch(function () {
          copyText(text + ' ' + url).then(function (ok) { if (ok) toast('Challenge link copied!'); });
        });
      return;
    }
    copyText(text + ' ' + url).then(function (ok) {
      if (ok) toast('Challenge link copied — send it to a friend!');
      else openOverlay(
        '<h2>🔗 Your challenge link</h2><div class="sub">Copy this and send it to a friend</div>' +
        '<div style="background:rgba(0,0,0,.3);border:1px solid rgba(255,255,255,.1);border-radius:10px;'
        + 'padding:12px;font:11.5px monospace;word-break:break-all;color:#9fe8ff">' + esc(url) + '</div>' +
        '<div class="hive-actions"><button class="hive-a o" id="hiveCloseLb">Close</button></div>'
      );
    });
  }

  /* ---------------- notifications ---------------- */
  var alertsCache = [];
  function setBadge(n) {
    var b = document.getElementById('hiveBadge');
    var t = document.getElementById('hiveTab');
    if (t) t.classList.toggle('alert', n > 0);
    if (!b) return;
    if (n > 0) { b.textContent = n > 9 ? '9+' : n; b.classList.remove('hide'); }
    else b.classList.add('hide');
  }

  var ANNOUNCEMENTS = [
    { icon: '🍬', title: 'Candy Rush is live', body: 'New match-3 with combos and bombs.' },
    { icon: '⚔️', title: 'Challenge links', body: 'Tap "Can you beat this?" to send your score.' }
  ];

  function renderAlerts() {
    var html = '';
    if (!loggedIn()) {
      html = '<div class="hive-empty">Sign in to get friend requests, invites and messages.</div>';
    } else {
      var pending = alertsCache.filter(function (a) { return a.type === 'request'; });
      if (pending.length) {
        html += '<div class="sub" style="margin:0 0 6px">FRIEND REQUESTS</div>';
        pending.forEach(function (a) {
          html += '<div class="alert-item"><span class="ai">🤝</span><div style="flex:1">' +
            '<div class="at">' + esc(a.name) + ' wants to be friends</div>' +
            '<div class="ab">Accept to start chatting</div>' +
            '<div class="alert-btns"><button class="ab-ok" data-accept="' + a.id + '">Accept</button>' +
            '<button class="ab-no" data-decline="' + a.id + '">Decline</button></div></div></div>';
        });
      }
      html += '<div class="sub" style="margin:12px 0 6px">FROM THE HIVE</div>';
      ANNOUNCEMENTS.forEach(function (a) {
        html += '<div class="alert-item"><span class="ai">' + a.icon + '</span><div>' +
          '<div class="at">' + a.title + '</div><div class="ab">' + a.body + '</div></div></div>';
      });
    }
    openOverlay(
      '<h2>🔔 Notifications</h2><div class="sub">Friend requests and news</div>' + html +
      '<div class="hive-actions"><button class="hive-a o" id="hiveCloseAl">Close</button></div>'
    );
    card.querySelector('#hiveCloseAl').onclick = closeOverlay;

    card.querySelectorAll('[data-accept]').forEach(function (b) {
      b.onclick = function () {
        var c = cloud(); if (!c) return;
        b.disabled = true;
        c.respondFriend(parseInt(b.dataset.accept, 10), true).then(function () {
          toast('Friend added'); refreshAlerts(); closeOverlay();
        }).catch(function (e) { toast(e.message); b.disabled = false; });
      };
    });
    card.querySelectorAll('[data-decline]').forEach(function (b) {
      b.onclick = function () {
        var c = cloud(); if (!c) return;
        b.disabled = true;
        c.respondFriend(parseInt(b.dataset.decline, 10), false).then(function () {
          toast('Request declined'); refreshAlerts(); closeOverlay();
        }).catch(function (e) { toast(e.message); b.disabled = false; });
      };
    });
  }

  var alertsTimer = null;
  function refreshAlerts() {
    var c = cloud();
    if (!c || !c.isLoggedIn()) { alertsCache = []; setBadge(0); return Promise.resolve(); }
    return c.listFriends().then(function (rows) {
      alertsCache = (rows || []).filter(function (f) {
        return f.status === 'pending' && f.incoming;
      }).map(function (f) {
        return { type: 'request', id: f.id, name: f.profile.username };
      });
      setBadge(alertsCache.length);
    }).catch(function () {});
  }

  document.getElementById('hiveAlertsBtn').onclick = function () { renderAlerts(); };

  /* ---------------- auth state ---------------- */
  function updateAuthUi() {
    var btn = document.getElementById('hiveAuthBtn');
    if (!btn) return;
    if (loggedIn()) {
      var p = window.__hiveProfile;
      btn.textContent = p ? '@' + p.username : 'Account';
      btn.href = 'account.html';
    } else {
      btn.textContent = 'Sign in';
      btn.href = 'account.html';
    }
  }

  (function initCloud() {
    var c = cloud();
    if (!c) return;
    if (c.isLoggedIn && c.isLoggedIn()) {
      c.myProfile().then(function (p) {
        window.__hiveProfile = p;
        updateAuthUi();
        renderPanel();
      }).catch(function () {});
      if (c.beginRun) c.beginRun(GAME.id);
      refreshAlerts();
      alertsTimer = setInterval(refreshAlerts, 15000);
    }
    if (c.onChange) {
      c.onChange(function () {
        updateAuthUi();
        if (loggedIn()) { if (c.beginRun) c.beginRun(GAME.id); refreshAlerts(); } else { setBadge(0); }
      });
    }
  })();

  /* ---------------- record watcher ---------------- */
  var lastTs = 0;
  (function initTs() {
    var recs = lsGet('meshkat.records', []);
    if (Object.prototype.toString.call(recs) !== '[object Array]') return;
    for (var i = 0; i < recs.length; i++) {
      if (recs[i] && recs[i].game === GAME.id && (recs[i].ts || 0) > lastTs) lastTs = recs[i].ts || 0;
    }
  })();

  function onNewScore(rec) {
    var p = profile();
    var list = addScore(p.name, rec.score, rec.mapName || '');
    submitRemote({ game: GAME.id, name: p.name, score: rec.score, map: rec.mapName || '', ts: rec.ts });

    var c2 = cloud();
    if (c2 && c2.ready) {
      c2.submitScore(GAME.id, rec.score, rec.mapName || '').then(function () {
        setTimeout(renderPanel, 700);
      });
    }

    var rank = 1;
    for (var i = 0; i < list.length; i++) {
      if (list[i].t === rec.ts && list[i].s === rec.score) { rank = i + 1; break; }
    }
    renderPanel();

    if (challengeOpen) {
      var won = rec.score > chalScore;
      var diff = Math.abs(rec.score - chalScore);
      openOverlay(
        '<h2>' + (won ? '🏅 You beat ' + esc(chalName) + '!' : '😤 So close') + '</h2>' +
        '<div class="sub">Challenge from ' + esc(chalName) + '</div>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:16px 0;">' +
        '<div style="background:rgba(255,255,255,.05);border-radius:12px;padding:14px;text-align:center;">' +
        '<div style="font-size:26px;font-weight:900;color:#4ecdc4">' + rec.score.toLocaleString() + '</div>' +
        '<div style="font-size:10px;color:#8b93b5;letter-spacing:1px">YOUR SCORE</div></div>' +
        '<div style="background:rgba(255,255,255,.05);border-radius:12px;padding:14px;text-align:center;">' +
        '<div style="font-size:26px;font-weight:900;color:#ff6b9d">' + chalScore.toLocaleString() + '</div>' +
        '<div style="font-size:10px;color:#8b93b5;letter-spacing:1px">' + esc(chalName).toUpperCase() + '</div></div></div>' +
        '<div style="text-align:center;font-size:13px;color:' + (won ? '#7dffd0' : '#ffd93d') + ';margin-bottom:4px;">' +
        (won ? 'You won by ' + diff.toLocaleString() + ' points — send it back!' : 'You need ' + diff.toLocaleString() + ' more points to win.') +
        '</div><div class="hive-actions">' +
        '<button class="hive-a g" id="hiveBack">🔗 Send my score back</button>' +
        '<button class="hive-a o" id="hiveCloseCh">Keep playing</button></div>'
      );
      card.querySelector('#hiveBack').onclick = function () { shareChallenge(rec.score); };
      card.querySelector('#hiveCloseCh').onclick = closeOverlay;
    } else if (rank <= 3) {
      toast('🏆 New #' + rank + ' on your ' + GAME.name + ' leaderboard!');
    } else {
      toast('Score saved — rank #' + rank + ' of ' + list.length);
    }
  }

  setInterval(function () {
    var recs = lsGet('meshkat.records', []);
    if (Object.prototype.toString.call(recs) !== '[object Array]') return;
    var newest = null;
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i];
      if (!r || r.game !== GAME.id) continue;
      var ts = r.ts || 0;
      if (ts > lastTs) { lastTs = ts; if (!newest || ts > (newest.ts || 0)) newest = r; }
    }
    if (newest) onNewScore(newest);
  }, 900);

  /* ---------------- profile chip fallback ---------------- */
  function paintStaticProfile() {
    var el = document.getElementById('pname');
    if (el) {
      var p = profile();
      if (p.name && p.name !== 'Player') el.textContent = p.name;
    }
  }

  /* ---------------- boot ---------------- */
  setupCanvas();
  renderPanel();
  paintStaticProfile();
  updateAuthUi();

  window.MeshHive = {
    game: GAME,
    leaderboard: getLB,
    share: shareChallenge,
    best: bestLocal,
    panel: renderPanel,
    refreshAlerts: refreshAlerts
  };
})();
