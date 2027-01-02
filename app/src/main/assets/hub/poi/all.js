/* BioBeat Car Hub – כל נקודות העניין: רשימה לפי אזור, מיון לפי קרבה, ותצוגת נקודה מלאה. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var P = (window.POI_DATA || []).slice(), BY = {};
  P.forEach(function (p) { BY[p.id] = p; });
  var REG = [['all', 'הכל'], ['hw4', 'כביש 4'], ['ta', 'תל אביב'], ['center', 'מרכז'], ['north', 'צפון'], ['hw5', 'כביש 5'], ['hw6', 'כביש 6'], ['pt2adam', 'הדרך לאדם'], ['binyamin', 'בנימין']];
  var REG_NAME = {}; REG.forEach(function (r) { REG_NAME[r[0]] = r[1]; });
  var inCar = !!window.AACar;
  var st = { reg: localStorage.getItem('poiAllReg') || 'all', near: localStorage.getItem('poiAllNear') !== '0', q: '', cur: null, listY: 0 };

  // ---------- geometry ----------
  var R = 6371000, rad = Math.PI / 180;
  function dist(a, b, c, d) {
    var p1 = a * rad, p2 = c * rad, dp = (c - a) * rad, dl = (d - b) * rad;
    var h = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function fmt(m) {
    if (m < 1000) return Math.round(m / 10) * 10 + " מ'";
    return (m < 10000 ? (m / 1000).toFixed(1) : Math.round(m / 1000)) + ' ק"מ';
  }

  // ---------- location (same feed as the drive screen) ----------
  var fix = null, lastNative = 0, lastSort = 0, nearShown = {};
  var SRC = { car: 'GPS הרכב', phone: 'GPS הטלפון', browser: 'GPS', test: 'נקודת בדיקה' };
  function onFix(f, src) {
    if (!f || !isFinite(+f.lat) || !isFinite(+f.lon)) return;
    if (src === 'browser' && Date.now() - lastNative < 5000) return;
    if (src === 'car' || src === 'phone') lastNative = Date.now();
    var first = !fix;
    fix = { lat: +f.lat, lon: +f.lon, acc: +f.acc || 0, t: Date.now(), src: src };
    chip();
    // re-sort the list at most every 20 s (and never while the user is looking at a point)
    if (first || Date.now() - lastSort > 20000) { if (!st.cur) render(true); else paintDistances(); }
    else paintDistances();
    checkNear();
  }
  window.__aaLoc = function (f) { onFix(f, f && f.src === 'car' ? 'car' : 'phone'); };
  window.addEventListener('carlocation', function (e) { if (e.detail) window.__aaLoc(e.detail); });
  if (window.__carLocation) window.__aaLoc(window.__carLocation);
  setTimeout(function () {
    if (Date.now() - lastNative > 3000 && navigator.geolocation && !fix) navigator.geolocation.watchPosition(function (p) {
      onFix({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }, 'browser');
    }, function () {}, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
  }, 1500);
  function chip() {
    var c = $('gps');
    if (!fix) { c.className = 'chip off'; c.textContent = 'אין GPS'; return; }
    var old = Date.now() - fix.t > 20000;
    c.className = 'chip ' + (old ? 'off' : 'ok'); c.textContent = (old ? 'GPS ישן' : SRC[fix.src] || 'GPS');
  }
  setInterval(chip, 5000);
  function dOf(p) { return fix ? dist(fix.lat, fix.lon, p.lat, p.lon) : null; }

  // ---------- list ----------
  function chips() {
    var box = $('chips'); box.innerHTML = '';
    var cnt = {}; P.forEach(function (p) { cnt[p.r] = (cnt[p.r] || 0) + 1; }); cnt.all = P.length;
    REG.forEach(function (r) {
      if (!cnt[r[0]]) return;
      var b = document.createElement('button'); b.className = 'btn' + (st.reg === r[0] ? ' sel' : '');
      b.innerHTML = '<bdi>' + r[1] + '</bdi><small>' + cnt[r[0]] + '</small>';
      b.onclick = function () { st.reg = r[0]; localStorage.setItem('poiAllReg', st.reg); chips(); render(); window.scrollTo(0, 0); };
      box.appendChild(b);
    });
    var s = document.createElement('button'); s.className = 'btn sort' + (st.near ? ' sel' : '');
    s.textContent = st.near ? '📍 הקרובות קודם' : '🔤 לפי שם';
    s.onclick = function () { st.near = !st.near; localStorage.setItem('poiAllNear', st.near ? '1' : '0'); chips(); render(); };
    box.appendChild(s);
  }
  var tiles = {};
  function tile(p) {
    var b = document.createElement('div'); b.className = 'pt'; b.dataset.id = p.id; b.setAttribute('role', 'button'); b.tabIndex = 0;
    b.innerHTML = '<img loading="lazy" decoding="async" alt=""><div class="sh"></div><div class="k"></div><div class="nm"></div><div class="ds"></div><button type="button" class="spk" aria-label="הקרא">🔊</button>';
    var img = b.firstChild; img.src = p.img.replace(/\/960px-/, '/330px-');
    img.onerror = function () { if (img.src !== p.img) img.src = p.img; else img.style.display = 'none'; };
    b.querySelector('.k').textContent = p.k; b.querySelector('.nm').textContent = p.n;
    b.onclick = function (e) { if (e.target.closest && e.target.closest('.spk')) return; open(p.id, true); };
    b.querySelector('.spk').onclick = function (e) { e.stopPropagation(); toggleSpeak(p, 'card'); };
    return b;
  }
  function list() {
    var q = st.q.trim();
    var L = P.filter(function (p) { return (st.reg === 'all' || p.r === st.reg) && (!q || p.n.indexOf(q) >= 0 || p.t.indexOf(q) >= 0); });
    if (st.near && fix) { L.forEach(function (p) { p._d = dOf(p); }); L.sort(function (a, b) { return a._d - b._d; }); }
    else L.sort(function (a, b) { return a.n.localeCompare(b.n, 'he'); });
    return L;
  }
  var shown = [];
  function render(keepScroll) {
    lastSort = Date.now();
    var g = $('grid'), L = list(); shown = L;
    var frag = document.createDocumentFragment();
    L.forEach(function (p) { var t = tiles[p.id] || (tiles[p.id] = tile(p)); frag.appendChild(t); });
    g.innerHTML = ''; g.appendChild(frag);
    paintDistances();
    var msg = L.length + ' נקודות' + (st.reg !== 'all' ? ' · ' + REG_NAME[st.reg] : '');
    if (st.near && !fix) msg += ' · מיון לפי קרבה יופעל כשיהיה GPS';
    $('count').textContent = msg;
    if (!keepScroll) window.scrollTo(0, 0);
    updatePlay();
  }
  function paintDistances() {
    shown.forEach(function (p) { var t = tiles[p.id]; if (t) t.querySelector('.ds').textContent = fix ? fmt(dOf(p)) : REG_NAME[p.r] || ''; });
    if (st.cur) meta(BY[st.cur]);
  }

  // ---------- detail ----------
  function meta(p) {
    var d = dOf(p), parts = [REG_NAME[p.r] || ''];
    if (d != null) parts.unshift('במרחק ' + fmt(d));
    $('dMeta').textContent = parts.join(' · ');
  }
  function open(id, push) {
    var p = BY[id]; if (!p) return;
    if (!st.cur) st.listY = window.scrollY;
    st.cur = p.id;
    $('listView').classList.add('hidden'); $('detail').classList.remove('hidden');
    $('ttl').textContent = p.k + ' ' + p.n;
    $('dName').textContent = p.n; $('dKind').textContent = p.k; $('dText').textContent = p.t;
    $('dStory').textContent = p.s && p.s !== p.t ? p.s : p.t;
    var img = $('dImg'); img.style.display = ''; img.onerror = function () { img.style.display = 'none'; }; img.src = p.img;
    meta(p); map(p); updatePlay();
    var dest = { lat: p.lat, lon: p.lon, name: p.n };
    var available = window.CarNav.valid(dest) && (!inCar ||
      (window.AACar && (typeof window.AACar.navigateWith === 'function' || typeof window.AACar.navigate === 'function')));
    $('dNavPair').classList.toggle('hidden', !available);
    if (p.u) { $('dSrc').textContent = 'ויקיפדיה'; }
    if (push) history.pushState({ id: p.id }, '', '#p=' + p.id);
    window.scrollTo(0, 0);
    nearShown[p.id] = 1; hideNear();
  }
  function navDest() { var p = BY[st.cur]; return p ? { lat: p.lat, lon: p.lon, name: p.n } : null; }
  window.CarNav.bind($('dNav'), navDest);
  function closeDetail(fromPop) {
    if (!st.cur) { if (!fromPop) location.href = '/poi/'; return; }
    st.cur = null;
    $('detail').classList.add('hidden'); $('listView').classList.remove('hidden');
    $('ttl').textContent = '📋 כל הנקודות';
    if (Date.now() - lastSort > 20000) render(true);
    window.scrollTo(0, st.listY);
    if (!fromPop && location.hash) history.back();
  }
  function step(dir) {
    var i = shown.findIndex(function (p) { return p.id === st.cur; });
    if (i < 0 || !shown.length) return;
    var n = shown[(i + dir + shown.length) % shown.length];
    open(n.id, false); history.replaceState({ id: n.id }, '', '#p=' + n.id);
  }
  window.addEventListener('popstate', function () {
    var m = /#p=(\d+)/.exec(location.hash);
    if (m) open(+m[1], false); else closeDetail(true);
  });
  function map(p) {
    var z = 15, n = Math.pow(2, z);
    var x = (p.lon + 180) / 360 * n, la = p.lat * rad;
    var y = (1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2 * n;
    var x0 = Math.floor(x - 0.5), y0 = Math.floor(y - 0.5), box = $('dTiles'), html = '';
    for (var i = 0; i < 2; i++) for (var j = 0; j < 2; j++)
      html += '<img alt="" src="https://tile.openstreetmap.org/' + z + '/' + (x0 + i) + '/' + (y0 + j) + '.png" style="left:' + i * 256 + 'px;top:' + j * 256 + 'px">';
    box.innerHTML = html;
    var m = $('dMap'), sc = Math.max(m.clientWidth / 300, m.clientHeight / 225, 0.6);
    box.style.transform = 'scale(' + sc.toFixed(3) + ') translate(' + (-(x - x0) * 256).toFixed(1) + 'px,' + (-(y - y0) * 256).toFixed(1) + 'px)';
  }

  // ---------- speech (native car TTS first, Web Speech fallback) ----------
  var playingId = null, playingKind = null, playingName = '', webVoice = null;
  function pickVoice() { var v = speechSynthesis.getVoices() || []; webVoice = v.filter(function (x) { return /^(he|iw)/i.test(x.lang); })[0] || null; }
  if (window.speechSynthesis) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  function nativeTts() { return window.AACar && typeof AACar.speak === 'function'; }
  window.__aaTtsEvent = function (id, ev) {
    if (ev === 'done' || ev === 'error' || ev === 'nolang') {
      if (String(playingId) === String(id)) { playingId = null; playingKind = null; updatePlay(); }
      if (ev === 'nolang') toast('אין קול עברי בטלפון. התקן "עברית" בהגדרות המרת טקסט לדיבור.');
    }
  };
  function cardText(p, kind) { return p.n + '. ' + (kind === 'story' ? (p.s || p.t) : p.t); }
  function speak(p, kind) {
    stopSpeak(); playingId = p.id; playingKind = kind; playingName = p.n;
    var text = cardText(p, kind);
    if (nativeTts()) { AACar.speak(text, String(p.id)); updatePlay(); return; }
    if (!window.speechSynthesis) { playingId = null; playingKind = null; toast('אין תמיכה בהקראה במכשיר זה'); return; }
    var parts = text.match(/[^.!?]+[.!?]*/g) || [text], left = parts.length, my = p.id;
    parts.forEach(function (s) {
      var u = new SpeechSynthesisUtterance(s.trim()); u.lang = 'he-IL'; if (webVoice) u.voice = webVoice;
      u.onend = u.onerror = function () { if (--left <= 0 && playingId === my) { playingId = null; playingKind = null; updatePlay(); } };
      speechSynthesis.speak(u);
    });
    updatePlay();
  }
  function stopSpeak() {
    if (nativeTts()) { try { AACar.stop(); } catch (e) {} } else if (window.speechSynthesis) speechSynthesis.cancel();
    playingId = null; playingKind = null; updatePlay();
  }
  function toggleSpeak(p, kind) {
    if (!p) return;
    if (playingId === p.id && playingKind === kind) stopSpeak();
    else speak(p, kind);
  }
  function setPlayState(btn, on, idleLabel) {
    if (!btn) return;
    btn.textContent = on ? '■ עצור' : idleLabel;
    btn.classList.toggle('on', !!on);
  }
  function updatePlay() {
    var same = st.cur && playingId === st.cur;
    setPlayState($('dPlay'), !!same, '🔊 השמע סיפור');
    Object.keys(tiles).forEach(function (id) {
      var sp = tiles[id].querySelector('.spk'); if (!sp) return;
      var on = String(playingId) === String(id);
      sp.classList.toggle('on', on);
      sp.textContent = on ? '■' : '🔊';
      sp.setAttribute('aria-label', on ? 'עצור הקראה' : 'הקרא');
    });
    var np = $('nowPlaying'), detailOn = !$('detail').classList.contains('hidden');
    if (playingId != null && !(detailOn && same)) { $('npName').textContent = '🔊 ' + playingName; np.classList.remove('hidden'); }
    else np.classList.add('hidden');
  }
  $('dPlay').onclick = function () {
    var p = BY[st.cur]; if (!p) return;
    // any speech of this point (including from a list-tile speaker) stops on a second tap
    if (playingId === p.id) stopSpeak();
    else speak(p, 'story');
  };
  $('npStop').onclick = stopSpeak;

  // ---------- passing a point while browsing: small banner, never takes over ----------
  var nearT;
  function checkNear() {
    if (!fix || Date.now() - fix.t > 20000) return;
    var best = null, bd = 1e9;
    P.forEach(function (p) { var d = dist(fix.lat, fix.lon, p.lat, p.lon); if (d < bd) { bd = d; best = p; } });
    if (!best || bd > 200 || nearShown[best.id] || best.id === st.cur) return;
    nearShown[best.id] = 1;
    var n = $('near'); n.textContent = '📍 אתה ליד: ' + best.n + ' · הקש לצפייה';
    n.onclick = function () { open(best.id, true); };
    n.classList.remove('hidden'); clearTimeout(nearT); nearT = setTimeout(hideNear, 12000);
  }
  function hideNear() { $('near').classList.add('hidden'); }
  var toastT;
  function toast(msg) { var n = $('near'); n.textContent = msg; n.onclick = hideNear; n.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(hideNear, 4000); }

  // ---------- wiring ----------
  $('backBtn').onclick = function () { closeDetail(false); };
  $('dBack2').onclick = function () { closeDetail(false); };
  $('dPrev').onclick = function () { step(-1); };
  $('dNext').onclick = function () { step(1); };
  if (inCar) document.querySelector('.searchrow').classList.add('hidden');
  $('search').oninput = function () { st.q = this.value; render(); };

  var qs = new URLSearchParams(location.search);
  if (qs.get('reg') && REG_NAME[qs.get('reg')]) st.reg = qs.get('reg');
  chips(); render();
  if (qs.get('at')) { var ll = qs.get('at').split(',').map(Number); lastNative = Date.now(); onFix({ lat: ll[0], lon: ll[1], acc: 5 }, 'test'); }
  var m = /#p=(\d+)/.exec(location.hash) || (qs.get('id') && [0, qs.get('id')]);
  if (m && BY[+m[1]]) { history.replaceState(null, '', location.pathname + location.search); history.pushState({ id: +m[1] }, '', '#p=' + m[1]); open(+m[1], false); }
  window.__all = { st: st, open: open, close: closeDetail, onFix: onFix };
})();
