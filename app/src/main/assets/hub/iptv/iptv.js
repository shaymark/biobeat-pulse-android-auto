/* Car Hub – IPTV: נגן שידורים חיים פתוחים (HLS) עם קטגוריות, מועדפים, מסך מלא ונעילת נסיעה */
(function () {
  'use strict';
  var LOCK_KMH = 30, UNLOCK_KMH = 25, UNLOCK_HOLD_MS = 6000, FRESH_MS = 10000;
  var SL = window.CarHubSpeedLock || { enabled: function () { return true; }, onChange: function () {} };
  var CATS = window.CARHUB_IPTV_CATEGORIES || [];
  var BUILTIN = window.CARHUB_IPTV_CHANNELS || [];
  var CHANNELS = BUILTIN.slice();
  var MINE = { id: 'mine', ic: '📋', name: 'הרשימה שלי' };
  CATS = CATS.filter(function (c) { return c.id !== 'fav' && c.id !== 'mine'; }).concat([MINE, { id: 'fav', ic: '⭐', name: 'מועדפים' }]);

  // ---------- user's own channels & playlists (localStorage only, never sent anywhere) ----------
  var ULS = 'bb_iptv_user_v1';
  var U = (function () {
    try {
      var o = JSON.parse(localStorage.getItem(ULS) || '{}');
      return { singles: Array.isArray(o.singles) ? o.singles : [], lists: Array.isArray(o.lists) ? o.lists : [] };
    } catch (e) { return { singles: [], lists: [] }; }
  })();
  function saveU() { try { localStorage.setItem(ULS, JSON.stringify(U)); return true; } catch (e) { return false; } }
  function hashId(s) { var h = 5381; s = String(s); for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); }
  function customCh(name, url, desc, badge) {
    return { id: 'u_' + hashId(url), cat: 'mine', name: name || url, desc: desc || '', badge: badge || '📋', color: '#475569', url: url, custom: true };
  }
  function rebuildChannels() {
    var out = BUILTIN.slice(), seen = {};
    U.singles.forEach(function (s) { if (s && s.url && !seen[s.url]) { seen[s.url] = 1; out.push(customCh(s.name, s.url, s.desc, '📺')); } });
    U.lists.forEach(function (L) {
      (L && Array.isArray(L.channels) ? L.channels : []).forEach(function (c) {
        if (c && c.url && !seen[c.url]) { seen[c.url] = 1; var ch = customCh(c.name, c.url, c.group || L.name || '', '📋'); ch.listId = L.id; out.push(ch); }
      });
    });
    CHANNELS = out;
  }
  rebuildChannels();

  function isHttpUrl(u) { return /^https?:\/\/[^\s]+$/i.test(String(u || '').trim()); }
  // Parse an M3U playlist: #EXTINF lines (name after the last comma outside quotes, optional group-title) + the following URL line.
  function parseM3U(text, base) {
    var lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/);
    var out = [], pend = null;
    function attr(line, key) { var m = line.match(new RegExp(key + '="([^"]*)"', 'i')); return m ? m[1].trim() : ''; }
    function nameOf(line) {
      var q = false;
      for (var i = 0; i < line.length; i++) { var ch = line.charAt(i); if (ch === '"') q = !q; else if (ch === ',' && !q) return line.slice(i + 1).trim(); }
      return '';
    }
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i].trim();
      if (!l) continue;
      if (/^#EXTINF:/i.test(l)) { pend = { name: nameOf(l), group: attr(l, 'group-title') }; continue; }
      if (l.charAt(0) === '#') continue;
      if (!pend) continue;
      var url = l;
      if (!/^https?:\/\//i.test(url)) { try { url = base ? new URL(url, base).href : ''; } catch (e) { url = ''; } }
      if (/^https?:\/\//i.test(url)) out.push({ name: pend.name || url, group: pend.group, url: url });
      pend = null;
    }
    var seen = {}, dedup = [];
    out.forEach(function (c) { if (!seen[c.url]) { seen[c.url] = 1; dedup.push(c); } });
    return dedup;
  }
  var $ = function (id) { return document.getElementById(id); };
  var Q = new URLSearchParams(location.search);
  var sim = Q.get('sim'); if (sim && !/^(stop|fast)$/.test(sim)) sim = 'stop';

  var LS = 'bb_iptv_v1';
  var S = (function () {
    try {
      var o = JSON.parse(localStorage.getItem(LS) || '{}');
      return { cat: o.cat || 'israel', lastId: o.lastId || '', favs: Array.isArray(o.favs) ? o.favs : [] };
    } catch (e) { return { cat: 'israel', lastId: '', favs: [] }; }
  })();
  function saveS() { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) {} }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  var vid = $('vid');
  var hls = null, cur = null, retries = 0, fsOn = false, hudTimer = null;
  var locked = false, belowSince = null;

  function isFav(id) { return S.favs.indexOf(id) !== -1; }
  function toggleFav(id) {
    if (!id) return;
    var i = S.favs.indexOf(id);
    if (i === -1) S.favs.push(id); else S.favs.splice(i, 1);
    saveS();
    renderCats();
    renderList(true);
    syncFavBtn();
  }
  function byId(id) {
    for (var i = 0; i < CHANNELS.length; i++) if (CHANNELS[i].id === id) return CHANNELS[i];
    return null;
  }
  function listForCat(catId) {
    if (catId === 'fav') return CHANNELS.filter(function (c) { return isFav(c.id); });
    if (catId === 'mine') return CHANNELS.filter(function (c) { return c.cat === 'mine'; });
    return CHANNELS.filter(function (c) { return c.cat === catId; });
  }

  // ---------- offline banner ----------
  function syncOffline() { $('offNote').classList.toggle('hidden', navigator.onLine !== false); }
  window.addEventListener('online', syncOffline);
  window.addEventListener('offline', syncOffline);
  syncOffline();

  // ---------- speed lock (exact same convention as /youtube/) ----------
  var kmh = null, rawKmh = null, lastFresh = 0, lastTime = null, prevFix = null, lastNative = 0;
  function hav(a1, o1, a2, o2) {
    var R = 6371000, r = Math.PI / 180, dA = (a2 - a1) * r, dO = (o2 - o1) * r;
    var h = Math.sin(dA / 2) * Math.sin(dA / 2) + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin(dO / 2) * Math.sin(dO / 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function feed(v) {
    v = Math.max(0, Math.min(250, v)); if (v < 2) v = 0;
    rawKmh = v;
    kmh = kmh == null ? v : (v >= (kmh || 0) ? v * 0.7 + kmh * 0.3 : v * 0.45 + kmh * 0.55);
    lastFresh = Date.now();
    evalLock();
  }
  function onFix(f, from) {
    if (!f || !isFinite(+f.lat) || !isFinite(+f.lon) || sim) return;
    if (from === 'browser' && Date.now() - lastNative < 5000) return;
    if (from === 'car' || from === 'phone') lastNative = Date.now();
    if (f.stale || (f.time && f.time === lastTime)) return;
    lastTime = f.time || null;
    var now = Date.now(), v = null;
    if (f.speed != null && isFinite(+f.speed) && +f.speed >= 0) v = +f.speed * 3.6;
    else if (prevFix && (+f.acc || 0) < 60) {
      var dt = (now - prevFix.t) / 1000;
      if (dt >= 0.8 && dt < 15) v = hav(prevFix.lat, prevFix.lon, +f.lat, +f.lon) / dt * 3.6;
    }
    prevFix = { lat: +f.lat, lon: +f.lon, t: now };
    if (v != null) feed(v);
  }
  window.__aaLoc = function (f) { onFix(f, f && f.src === 'car' ? 'car' : 'phone'); };
  window.addEventListener('carlocation', function (e) { if (e.detail) window.__aaLoc(e.detail); });
  if (window.__carLocation) window.__aaLoc(window.__carLocation);
  setTimeout(function () {
    if (Date.now() - lastNative > 3000 && !sim && navigator.geolocation) {
      try {
        navigator.geolocation.watchPosition(function (p) {
          onFix({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, speed: p.coords.speed, time: p.timestamp }, 'browser');
        }, function () {}, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
      } catch (e) {}
    }
  }, 1500);

  function fresh() { return sim || Date.now() - lastFresh < FRESH_MS; }
  function setChip(cls, t) {
    if (!SL.enabled()) t += ' · 🔓 ללא נעילה';
    var c = $('spd');
    if (c.className !== 'chip ' + cls) c.className = 'chip ' + cls;
    if (c.textContent !== t) c.textContent = t;
  }
  function paintChip() {
    if (sim) { setChip('sim', 'הדגמה · ' + Math.round(sim === 'fast' ? 62 : 0) + ' קמ"ש'); return; }
    if (kmh == null) { setChip('', 'מהירות לא ידועה'); return; }
    if (!fresh()) { setChip(locked ? 'lock' : '', locked ? 'נעול · אין אות GPS' : 'אין אות GPS'); return; }
    setChip(locked ? 'lock' : 'ok', Math.round(kmh) + ' קמ"ש' + (locked ? ' · נעול' : ''));
  }
  function applyLock() {
    document.body.classList.toggle('locked', locked);
    if (locked && fsOn) setFs(false, 'lock');
    if (locked) closeAdd();
    $('cover').classList.toggle('hidden', !(locked && cur));
    $('lockMsg').classList.toggle('hidden', !(locked && !cur));
    $('shell').classList.toggle('hidden', locked && !cur);
  }
  function evalLock() {
    if (!SL.enabled()) { if (locked) { locked = false; belowSince = null; applyLock(); } paintChip(); return; }
    var now = Date.now(), was = locked;
    if (kmh != null) {
      var hi = Math.max(kmh, rawKmh || 0);
      if (hi > LOCK_KMH) { locked = true; belowSince = null; }
      else if (locked && fresh()) {
        if (kmh <= UNLOCK_KMH) { locked = false; belowSince = null; }
        else { if (belowSince == null) belowSince = now; if (now - belowSince >= UNLOCK_HOLD_MS) { locked = false; belowSince = null; } }
      }
    }
    if (locked !== was) applyLock();
    paintChip();
  }
  function simSync() {
    var want = sim === 'fast' && SL.enabled();
    if (want !== locked) { locked = want; applyLock(); }
    paintChip();
  }
  setInterval(function () { if (!sim) evalLock(); else simSync(); }, 1000);
  SL.onChange(function () { if (!sim) evalLock(); else simSync(); });
  if (sim) simSync(); else paintChip();

  // ---------- rendering ----------
  function renderCats() {
    var html = CATS.map(function (c) {
      var count = listForCat(c.id).length;
      var on = S.cat === c.id;
      return '<button class="catbtn' + (on ? ' on' : '') + '" type="button" role="tab" aria-selected="' + (on ? 'true' : 'false') + '" data-cat="' + esc(c.id) + '">' +
        '<span>' + c.ic + '</span><span>' + esc(c.name) + '</span>' +
        ((c.id === 'fav' || c.id === 'mine') && count ? '<small>(' + count + ')</small>' : '') +
      '</button>';
    }).join('');
    $('cats').innerHTML = html;
  }

  function renderList(keepScroll) {
    var L = $('chList'), top = keepScroll ? L.scrollTop : 0;
    var items = listForCat(S.cat);
    $('addBtn').classList.toggle('hidden', S.cat !== 'mine');
    if (!items.length) {
      L.innerHTML = S.cat === 'mine'
        ? '<div class="emptyfav">עדיין אין כאן ערוצים.<br>לחץ על «➕ הוסף» כדי להוסיף ערוץ או לייבא רשימת M3U.<br><button class="btn primary" type="button" data-openadd="1" style="margin-top:10px">➕ הוסף ערוצים או רשימה</button></div>'
        : '<div class="emptyfav">עדיין אין ערוצים במועדפים.<br>לחץ על ☆ ליד כל ערוץ כדי לשמור אותו כאן.</div>';
    } else {
      L.innerHTML = items.map(function (ch) {
        var isNow = cur && cur.id === ch.id;
        var fav = isFav(ch.id);
        var del = (S.cat === 'mine' && ch.custom && !ch.listId) ? '<button class="chdel" type="button" data-delch="' + esc(ch.id) + '" aria-label="מחק ערוץ">🗑️</button>' : '';
        return '<div class="chitem' + (isNow ? ' now' : '') + '" role="button" tabindex="0" data-ch="' + esc(ch.id) + '">' +
          '<div class="chbadge" style="background:' + esc(ch.color || '#2563eb') + '">' + esc(ch.badge || 'TV') + '</div>' +
          '<div class="chinfo"><b>' + esc(ch.name) + '</b><span>' + esc(ch.desc || '') + '</span></div>' +
          '<button class="chstar' + (fav ? ' on' : '') + '" type="button" data-fav="' + esc(ch.id) + '" aria-label="מועדף">' + (fav ? '★' : '☆') + '</button>' +
          del +
        '</div>';
      }).join('');
    }
    L.scrollTop = top;
    syncListNav();
  }

  // ---------- list scrolling helpers ----------
  function syncListNav() {
    var L = $('chList'), items = L.querySelectorAll('.chitem');
    var canScroll = L.scrollHeight > L.clientHeight + 2;
    $('listUp').disabled = !canScroll || L.scrollTop <= 1;
    $('listDown').disabled = !canScroll || L.scrollTop + L.clientHeight >= L.scrollHeight - 1;
    var total = items.length, txt = '';
    if (total) {
      var lr = L.getBoundingClientRect(), first = 0, last = 0;
      for (var i = 0; i < items.length; i++) {
        var r = items[i].getBoundingClientRect();
        if (r.bottom > lr.top + 4 && r.top < lr.bottom - 4) { if (!first) first = i + 1; last = i + 1; }
      }
      txt = total + ' ערוצים' + (canScroll && first ? ' · מוצגים ' + first + '–' + last : '');
    }
    if ($('listPos').textContent !== txt) $('listPos').textContent = txt;
  }
  function pageList(dir) {
    var L = $('chList');
    L.scrollBy({ top: dir * Math.max(80, L.clientHeight * 0.8), behavior: 'smooth' });
    setTimeout(syncListNav, 350);
  }
  $('chList').addEventListener('scroll', syncListNav, { passive: true });
  window.addEventListener('resize', syncListNav);
  $('listUp').addEventListener('click', function () { pageList(-1); });
  $('listDown').addEventListener('click', function () { pageList(1); });

  // Car screen: Android Auto reports drags without a finger position, so the app replays every drag from the
  // screen centre (over the video here). A page that defines AAInput.steer gets the raw drag deltas instead,
  // and we scroll the channel list (or the add panel) with them.
  window.AAInput = {
    steer: function (dx, dy) {
      dy = +dy || 0;
      var m = $('addModal');
      if (m && !m.classList.contains('hidden')) { $('mBody').scrollTop -= dy; return; }
      if (locked) return;
      $('chList').scrollTop -= dy;
      syncListNav();
    },
    end: function () {}
  };

  function syncFavBtn() {
    var btn = $('favBtn');
    if (!cur) { btn.textContent = '☆'; btn.classList.remove('star-on'); return; }
    var on = isFav(cur.id);
    btn.textContent = on ? '★' : '☆';
    btn.classList.toggle('star-on', on);
  }

  function syncPlayBtn() {
    $('playBtn').textContent = (!vid.paused && !vid.ended) ? '⏸' : '▶';
    $('muteBtn').textContent = vid.muted ? '🔇' : '🔊';
  }

  function syncResumeBtn() {
    var last = S.lastId ? byId(S.lastId) : null;
    var b = $('resumeBtn');
    if (last && !cur) {
      b.textContent = '▶ המשך לצפות: ' + last.name;
      b.classList.remove('hidden');
    } else {
      b.classList.add('hidden');
    }
  }

  // ---------- playback ----------
  function destroyHls() {
    if (hls) { try { hls.destroy(); } catch (e) {} hls = null; }
  }
  function showState(st, msg) {
    $('idleBox').classList.toggle('hidden', st !== 'idle');
    $('pload').classList.toggle('hidden', st !== 'loading');
    $('perr').classList.toggle('hidden', st !== 'error');
    if (st === 'loading' && msg) $('ploadTxt').textContent = msg;
    if (st === 'error' && msg) $('perrTxt').textContent = msg;
  }

  function playChannel(ch) {
    if (!ch) return;
    cur = ch;
    retries = 0;
    S.lastId = ch.id;
    saveS();
    $('wTitle').textContent = ch.name;
    $('wDesc').textContent = ch.desc || '';
    $('nowPillTxt').textContent = ch.name;
    $('nowPill').classList.remove('hidden');
    $('fsName').textContent = '🔴 ' + ch.name;
    syncFavBtn();
    renderList(true);
    applyLock();
    showState('loading', 'טוען את ' + ch.name + '…');
    startStream(ch);
  }

  function startStream(ch) {
    destroyHls();
    try { vid.pause(); vid.removeAttribute('src'); vid.load(); } catch (e) {}
    var url = ch.url;

    if (window.Hls && window.Hls.isSupported()) {
      hls = new window.Hls({
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 30,
        maxBufferLength: 30,
        manifestLoadingTimeOut: 12000,
        levelLoadingTimeOut: 12000,
        fragLoadingTimeOut: 15000
      });
      hls.loadSource(url);
      hls.attachMedia(vid);
      hls.on(window.Hls.Events.MANIFEST_PARSED, function () {
        var p = vid.play();
        if (p && p.catch) p.catch(function () {
          vid.muted = true;
          syncPlayBtn();
          vid.play().catch(function () {});
        });
      });
      hls.on(window.Hls.Events.ERROR, function (_ev, data) {
        if (!data || !data.fatal) return;
        if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR && retries < 2) {
          retries++;
          hls.startLoad();
          return;
        }
        if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR && retries < 2) {
          retries++;
          hls.recoverMediaError();
          return;
        }
        destroyHls();
        showState('error', 'לא ניתן לטעון את ' + ch.name);
      });
    } else if (vid.canPlayType('application/vnd.apple.mpegurl')) {
      vid.src = url;
      vid.play().catch(function () {});
    } else {
      showState('error', 'הדפדפן לא תומך בשידורי HLS');
    }
  }

  vid.addEventListener('playing', function () { showState('playing'); syncPlayBtn(); });
  vid.addEventListener('waiting', function () { if (cur) showState('loading', 'טוען…'); });
  vid.addEventListener('pause', syncPlayBtn);
  vid.addEventListener('volumechange', syncPlayBtn);
  vid.addEventListener('error', function () { if (cur && !hls) showState('error', 'לא ניתן לטעון את ' + cur.name); });

  function stepChannel(dir) {
    var list = listForCat(S.cat);
    if (!list.length) list = CHANNELS;
    if (!list.length) return;
    var idx = -1;
    if (cur) for (var i = 0; i < list.length; i++) if (list[i].id === cur.id) { idx = i; break; }
    var next = list[(idx + dir + list.length) % list.length];
    playChannel(next);
  }

  // ---------- fullscreen (CarHubFS + in-page) ----------
  function showHud() {
    if (!fsOn) return;
    var h = $('fsHud');
    h.classList.remove('hidden', 'fade');
    clearTimeout(hudTimer);
    hudTimer = setTimeout(function () { if (fsOn) h.classList.add('fade'); }, 3500);
  }
  function setFs(on, src) {
    if (on && locked) return;
    fsOn = !!on;
    document.body.classList.toggle('fs', fsOn);
    $('fsHud').classList.toggle('hidden', !fsOn);
    if (fsOn) showHud();
    if (src !== 'native' && window.CarHubFS) {
      try { window.CarHubFS.request(fsOn); } catch (e) {}
    }
  }
  if (window.CarHubFS && typeof window.CarHubFS.register === 'function') {
    window.CarHubFS.register({
      enter: function (src) { setFs(true, src || 'native'); },
      exit: function (src) { setFs(false, src || 'native'); }
    });
  }

  // ---------- events ----------
  $('homeBtn').addEventListener('click', function () {
    if (fsOn) { setFs(false); return; }
    location.href = '/';
  });
  $('cats').addEventListener('click', function (e) {
    var b = e.target.closest('[data-cat]');
    if (!b) return;
    S.cat = b.getAttribute('data-cat');
    saveS();
    renderCats();
    renderList();
  });
  $('chList').addEventListener('click', function (e) {
    if (e.target.closest('[data-openadd]')) { openAdd(); return; }
    var del = e.target.closest('[data-delch]');
    if (del) { e.stopPropagation(); deleteSingle(del.getAttribute('data-delch')); return; }
    var star = e.target.closest('[data-fav]');
    if (star) { e.stopPropagation(); toggleFav(star.getAttribute('data-fav')); return; }
    var row = e.target.closest('[data-ch]');
    if (!row) return;
    var ch = byId(row.getAttribute('data-ch'));
    if (ch) playChannel(ch);
  });
  $('resumeBtn').addEventListener('click', function () {
    var ch = byId(S.lastId);
    if (ch) {
      if (S.cat !== 'fav' && ch.cat !== S.cat) { S.cat = ch.cat; renderCats(); }
      playChannel(ch);
    }
  });
  $('prevBtn').addEventListener('click', function () { stepChannel(-1); });
  $('nextBtn').addEventListener('click', function () { stepChannel(1); });
  $('playBtn').addEventListener('click', function () {
    if (!cur) {
      var list = listForCat(S.cat);
      if (list.length) playChannel(list[0]);
      return;
    }
    if (vid.paused) vid.play().catch(function () {}); else vid.pause();
  });
  $('muteBtn').addEventListener('click', function () { vid.muted = !vid.muted; syncPlayBtn(); });
  $('favBtn').addEventListener('click', function () { if (cur) toggleFav(cur.id); });
  $('fsBtn').addEventListener('click', function () { setFs(!fsOn); });
  $('fsExit').addEventListener('click', function () { setFs(false); });
  $('fsPrev').addEventListener('click', function (e) { e.stopPropagation(); stepChannel(-1); showHud(); });
  $('fsNext').addEventListener('click', function (e) { e.stopPropagation(); stepChannel(1); showHud(); });
  $('pbox').addEventListener('click', function () { if (fsOn) showHud(); });
  $('retryBtn').addEventListener('click', function () { if (cur) playChannel(cur); });
  $('errNextBtn').addEventListener('click', function () { stepChannel(1); });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && fsOn) setFs(false);
  });

  // ---------- add / manage panel ----------
  var addOpen = false, mtab = 'url';
  function msg(text, kind) {
    var m = $('addMsg');
    m.textContent = text || '';
    m.className = 'mmsg' + (kind ? ' ' + kind : '') + (text ? '' : ' hidden');
  }
  function setTab(t) {
    mtab = t;
    Array.prototype.forEach.call(document.querySelectorAll('.mtab'), function (b) { b.classList.toggle('on', b.getAttribute('data-mtab') === t); });
    Array.prototype.forEach.call(document.querySelectorAll('.mpane'), function (p) { p.classList.toggle('hidden', p.getAttribute('data-mpane') !== t); });
  }
  function renderSaved() {
    var h = '';
    if (U.lists.length) {
      h += '<div class="mlbl">רשימות שמורות</div>' + U.lists.map(function (L) {
        return '<div class="srow" data-list="' + esc(L.id) + '"><div class="sinfo"><b>📋 ' + esc(L.name) + '</b><span>' + (L.channels ? L.channels.length : 0) + ' ערוצים' + (L.url ? ' · ' + esc(L.url) : ' · הודבק כטקסט') + '</span></div>' +
          (L.url ? '<button class="btn" type="button" data-refresh="' + esc(L.id) + '">↻ רענן</button>' : '') +
          '<button class="btn" type="button" data-dellist="' + esc(L.id) + '">🗑️ מחק רשימה</button></div>';
      }).join('');
    }
    $('plSaved').innerHTML = h;
    $('oneSaved').innerHTML = U.singles.length ? '<div class="mlbl">ערוצים שהוספת</div>' + U.singles.map(function (s) {
      return '<div class="srow"><div class="sinfo"><b>📺 ' + esc(s.name) + '</b><span>' + esc(s.url) + '</span></div><button class="btn" type="button" data-delurl="' + esc(s.url) + '">🗑️ מחק</button></div>';
    }).join('') : '';
  }
  function afterUserChange() {
    rebuildChannels();
    if (cur && !byId(cur.id)) { cur = null; destroyHls(); try { vid.pause(); vid.removeAttribute('src'); vid.load(); } catch (e) {} showState('idle'); $('nowPill').classList.add('hidden'); $('wTitle').textContent = 'לא נבחר ערוץ'; $('wDesc').textContent = 'בחר קטגוריה וערוץ מהרשימה'; }
    renderCats(); renderList(true); syncFavBtn(); syncResumeBtn(); renderSaved();
  }
  function openAdd() {
    if (locked) return;
    addOpen = true;
    msg('');
    renderSaved();
    $('addModal').classList.remove('hidden');
  }
  function closeAdd() {
    if (!addOpen) return;
    addOpen = false;
    $('addModal').classList.add('hidden');
  }
  function newListId() { return 'l_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function showMine() { S.cat = 'mine'; saveS(); }

  function importUrl() {
    var url = $('plUrl').value.trim();
    if (!isHttpUrl(url)) { msg('צריך להזין קישור שמתחיל ב־http:// או https://', 'bad'); return; }
    var btn = $('plImport'); btn.disabled = true;
    msg('טוען את הרשימה…');
    fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text().then(function (t) { return { t: t, final: r.url || url }; });
    }).then(function (res) {
      var chans = parseM3U(res.t, res.final);
      if (!chans.length) { msg('לא נמצאו ערוצים ברשימה הזו. ודא שזה קובץ M3U עם שורות #EXTINF.', 'bad'); return; }
      var name = $('plName').value.trim();
      if (!name) { try { name = new URL(url).hostname; } catch (e) { name = 'רשימה מיובאת'; } }
      var existing = null;
      U.lists.forEach(function (L) { if (L.url === url) existing = L; });
      if (existing) { existing.channels = chans; existing.name = $('plName').value.trim() || existing.name; }
      else U.lists.push({ id: newListId(), name: name, url: url, channels: chans });
      if (!saveU()) { msg('אין מספיק מקום לשמירה במכשיר. נסה רשימה קטנה יותר.', 'bad'); return; }
      $('plUrl').value = ''; $('plName').value = '';
      showMine(); afterUserChange();
      msg('נוספו ' + chans.length + ' ערוצים מהרשימה «' + name + '»', 'good');
    }).catch(function (e) {
      msg('לא הצלחתי לטעון את הקישור (' + (e && e.message ? e.message : 'שגיאת רשת') + '). ייתכן שהאתר חוסם גישה מדפדפן – אפשר להדביק את תוכן הרשימה בלשונית «📋 הדבקת M3U».', 'bad');
    }).then(function () { btn.disabled = false; });
  }
  function importText() {
    var t = $('plText').value;
    var chans = parseM3U(t, '');
    if (!chans.length) { msg('לא נמצאו ערוצים בטקסט. צריך פורמט M3U: שורת #EXTINF עם שם הערוץ, ומתחתיה קישור.', 'bad'); return; }
    var name = $('plTextName').value.trim() || 'רשימה שהודבקה';
    U.lists.push({ id: newListId(), name: name, url: '', channels: chans });
    if (!saveU()) { U.lists.pop(); msg('אין מספיק מקום לשמירה במכשיר. נסה רשימה קטנה יותר.', 'bad'); return; }
    $('plText').value = ''; $('plTextName').value = '';
    showMine(); afterUserChange();
    msg('נוספו ' + chans.length + ' ערוצים מהרשימה «' + name + '»', 'good');
  }
  function addOne() {
    var name = $('oneName').value.trim(), url = $('oneUrl').value.trim(), desc = $('oneDesc').value.trim();
    if (!isHttpUrl(url)) { msg('צריך להזין קישור שידור שמתחיל ב־http:// או https://', 'bad'); return; }
    if (!name) name = 'ערוץ שלי';
    var dup = U.singles.some(function (s) { return s.url === url; }) || BUILTIN.some(function (c) { return c.url === url; });
    if (dup) { msg('הערוץ הזה כבר קיים ברשימה', 'bad'); return; }
    U.singles.push({ name: name, url: url, desc: desc });
    if (!saveU()) { U.singles.pop(); msg('אין מספיק מקום לשמירה במכשיר', 'bad'); return; }
    $('oneName').value = ''; $('oneUrl').value = ''; $('oneDesc').value = '';
    showMine(); afterUserChange();
    msg('הערוץ «' + name + '» נוסף ל«הרשימה שלי»', 'good');
  }
  function deleteSingle(id) {
    var ch = byId(id);
    if (!ch || !ch.custom || ch.listId) return;
    U.singles = U.singles.filter(function (s) { return s.url !== ch.url; });
    S.favs = S.favs.filter(function (f) { return f !== id; });
    saveU(); saveS(); afterUserChange();
  }
  function refreshList(id) {
    var L = null; U.lists.forEach(function (x) { if (x.id === id) L = x; });
    if (!L || !L.url) return;
    msg('מרענן את «' + L.name + '»…');
    fetch(L.url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text().then(function (t) { return { t: t, final: r.url || L.url }; });
    }).then(function (res) {
      var chans = parseM3U(res.t, res.final);
      if (!chans.length) { msg('הרענון לא החזיר ערוצים – הרשימה הקודמת נשמרה', 'bad'); return; }
      L.channels = chans; saveU(); afterUserChange();
      msg('«' + L.name + '» רועננה: ' + chans.length + ' ערוצים', 'good');
    }).catch(function (e) { msg('הרענון נכשל (' + (e && e.message ? e.message : 'שגיאת רשת') + ') – הרשימה הקודמת נשמרה', 'bad'); });
  }
  function deleteList(id) {
    var L = null; U.lists.forEach(function (x) { if (x.id === id) L = x; });
    if (!L) return;
    U.lists = U.lists.filter(function (x) { return x.id !== id; });
    saveU(); afterUserChange();
    S.favs = S.favs.filter(function (f) { return !!byId(f); }); saveS();
    renderCats(); renderList(true);
    msg('הרשימה «' + L.name + '» נמחקה', 'good');
  }

  $('addBtn').addEventListener('click', openAdd);
  $('addClose').addEventListener('click', closeAdd);
  $('addModal').addEventListener('click', function (e) {
    if (e.target === $('addModal')) { closeAdd(); return; }
    var tb = e.target.closest('[data-mtab]'); if (tb) { setTab(tb.getAttribute('data-mtab')); msg(''); return; }
    var rf = e.target.closest('[data-refresh]'); if (rf) { refreshList(rf.getAttribute('data-refresh')); return; }
    var dl = e.target.closest('[data-dellist]'); if (dl) { deleteList(dl.getAttribute('data-dellist')); return; }
    var du = e.target.closest('[data-delurl]');
    if (du) { var u = du.getAttribute('data-delurl'); U.singles = U.singles.filter(function (s) { return s.url !== u; }); saveU(); afterUserChange(); msg('הערוץ נמחק', 'good'); }
  });
  $('plImport').addEventListener('click', importUrl);
  $('plTextImport').addEventListener('click', importText);
  $('oneAdd').addEventListener('click', addOne);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && addOpen) closeAdd(); });

  // ---------- init ----------
  if (!CATS.some(function (c) { return c.id === S.cat; })) S.cat = 'israel';
  renderCats();
  renderList();
  syncResumeBtn();
  syncPlayBtn();

  var qCh = Q.get('ch');
  if (qCh) {
    var target = byId(qCh);
    if (target) {
      S.cat = target.cat;
      renderCats();
      playChannel(target);
    }
  }
})();
