/* BioBeat Car Hub – כרטיסי נקודות עניין אוטומטיים.
   מקורות מיקום (לפי עדיפות): האפליקציה ברכב (window.__aaLoc / אירוע carlocation),
   navigator.geolocation בדפדפן רגיל, ומצב הדגמה (נסיעה מדומה). */
(function () {
  'use strict';
  var ENTER_M = 200, EXIT_M = 240, SWITCH_GAIN_M = 40, MIN_SHOW_MS = 6000, MAX_ACC_M = 300;
  var P = (window.POI_DATA || []).slice(), ROUTES = window.POI_ROUTES || {};
  var $ = function (id) { return document.getElementById(id); };
  var fix = null, source = null, lastNative = 0, active = null, shownAt = 0, outside = 0;
  var preloaded = {}, sim = null, simX = 1, playingId = null, playingKind = null, playingName = '';
  var pinned = null; // user opened a point that is still far away
  var LOG = [];
  var autoVoice = localStorage.getItem('poiAutoVoice') === '1';

  // ---------- geometry ----------
  var R = 6371000, rad = Math.PI / 180;
  function dist(a, b, c, d) {
    var p1 = a * rad, p2 = c * rad, dp = (c - a) * rad, dl = (d - b) * rad;
    var h = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function bearing(a, b, c, d) {
    var y = Math.sin((d - b) * rad) * Math.cos(c * rad);
    var x = Math.cos(a * rad) * Math.sin(c * rad) - Math.sin(a * rad) * Math.cos(c * rad) * Math.cos((d - b) * rad);
    return (Math.atan2(y, x) / rad + 360) % 360;
  }
  function fmt(m) {
    if (m < 1000) return Math.round(m / 10) * 10 + " מ'";
    return (m < 10000 ? (m / 1000).toFixed(1) : Math.round(m / 1000)) + ' ק"מ';
  }

  // ---------- location input ----------
  var SRC_LABEL = { car: 'GPS הרכב', phone: 'GPS הטלפון', browser: 'GPS', sim: 'הדגמה' };
  function onFix(f, src) {
    if (!f || !isFinite(f.lat) || !isFinite(f.lon)) return;
    if (src !== 'sim' && sim) return;                 // demo overrides real GPS
    if (src === 'browser' && Date.now() - lastNative < 5000) return; // app feed wins
    if (src === 'car' || src === 'phone') lastNative = Date.now();
    // heading from movement when the source has none
    if ((f.heading == null || isNaN(f.heading)) && fix && dist(fix.lat, fix.lon, f.lat, f.lon) > 8)
      f.heading = bearing(fix.lat, fix.lon, f.lat, f.lon);
    else if (f.heading == null && fix) f.heading = fix.heading;
    f.t = Date.now(); f.fixTime = f.time || f.t; fix = f; source = src;
    evaluate();
  }
  // Native app push (Android Auto app calls this with each GPS fix)
  window.__aaLoc = function (f) { onFix({ lat: +f.lat, lon: +f.lon, acc: +f.acc || 0, speed: f.speed, heading: f.heading, time: f.time }, f.src === 'car' ? 'car' : 'phone'); };
  window.addEventListener('carlocation', function (e) { if (e.detail) window.__aaLoc(e.detail); });
  if (window.__carLocation) window.__aaLoc(window.__carLocation);

  var watchId = null;
  function startBrowserGps() {
    if (watchId != null || !navigator.geolocation) return;
    watchId = navigator.geolocation.watchPosition(function (p) {
      onFix({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, speed: p.coords.speed, heading: p.coords.heading, time: p.timestamp }, 'browser');
    }, function (err) {
      if (!fix && !sim) setChip('off', err.code === 1 ? 'אין הרשאת מיקום' : 'אין GPS');
    }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  }
  // In the car app the native feed arrives within ~1s; otherwise use the browser API.
  setTimeout(function () { if (Date.now() - lastNative > 3000) startBrowserGps(); }, 1500);

  // ---------- status / stale feed ----------
  function setChip(cls, text) { var c = $('gps'); c.className = 'chip ' + cls; c.textContent = text; }
  setInterval(function () {
    if (sim) return;
    if (!fix) { if (!window.AACar && !navigator.geolocation) setChip('off', 'אין GPS'); return; }
    var age = (Date.now() - (fix.fixTime || fix.t)) / 1000;
    if (age > 15) setChip('off', 'אין אות GPS (' + Math.round(age) + ' שנ\')');
  }, 3000);

  // ---------- trigger logic ----------
  function evaluate() {
    var f = fix, i, best = null, bestD = 1e12, list = [];
    for (i = 0; i < P.length; i++) {
      var p = P[i], d = dist(f.lat, f.lon, p.lat, p.lon);
      p._d = d;
      if (d < 20000) list.push(p);
      if (d < bestD) { bestD = d; best = p; }
    }
    list.sort(function (a, b) { return a._d - b._d; });
    var spd = f.speed != null && f.speed >= 0 ? ' · ' + Math.round(f.speed * 3.6) + ' קמ"ש' : '';
    var accOk = !(f.acc > MAX_ACC_M);
    if (source === 'sim') setChip('sim', 'הדגמה' + spd);
    else setChip(accOk ? 'ok' : 'off', SRC_LABEL[source] + (f.acc ? ' ±' + Math.round(f.acc) + " מ'" : '') + spd);

    // preload the image of whatever is coming up next
    list.slice(0, 3).forEach(function (p) { if (p._d < 1500 && !preloaded[p.id]) { preloaded[p.id] = 1; new Image().src = p.img; } });

    var now = Date.now();
    if (pinned && active) {
      var dA = dist(f.lat, f.lon, active.lat, active.lon);
      $('cDist').textContent = 'במרחק ' + fmt(dA);
      // arriving at a point ends the preview and follows the live 200 m card
      if (accOk && best && bestD <= ENTER_M) {
        if (best === active) { pinned = null; paintClose(); }
        else if (now - shownAt > MIN_SHOW_MS) showCard(best);
      }
    } else if (active) {
      var dA = dist(f.lat, f.lon, active.lat, active.lon);
      if (dA > EXIT_M) {
        if (++outside >= 2 || dA > EXIT_M * 2) hideCard();      // two readings outside = really left
      } else {
        outside = 0;
        if (best !== active && bestD <= ENTER_M && bestD < dA - SWITCH_GAIN_M && now - shownAt > MIN_SHOW_MS) showCard(best);
        else $('cDist').textContent = 'במרחק ' + fmt(dA);
      }
    } else if (accOk && best && bestD <= ENTER_M) showCard(best);
    if (!active) renderIdle(best, bestD, list);
  }

  function renderIdle(best, d, list) {
    if (!best) return;
    $('nearName').textContent = best.k + ' ' + best.n;
    $('nearDist').textContent = fmt(d);
    $('nearOpen').onclick = function () { openPreview(best); };
    var b = bearing(fix.lat, fix.lon, best.lat, best.lon);
    var rel = fix.heading != null && !isNaN(fix.heading) ? b - fix.heading : b;
    $('arrow').style.transform = 'rotate(' + (rel - 90) + 'deg)';   // ➤ points east by default
    var near5 = 0; list.forEach(function (p) { if (p._d < 5000) near5++; });
    var box = $('nearMore'); box.innerHTML = '';
    list.slice(1, 3).forEach(function (p) {
      var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'nextp';
      btn.innerHTML = '<b></b><span></span>';
      btn.querySelector('b').textContent = p.n;
      btn.querySelector('span').textContent = fmt(p._d);
      btn.onclick = function () { openPreview(p); };
      box.appendChild(btn);
    });
    var n5 = document.createElement('div'); n5.className = 'near5';
    n5.textContent = near5 + ' נקודות ברדיוס 5 ק"מ';
    box.appendChild(n5);
  }

  function showCard(p, opts) {
    var preview = !!(opts && opts.preview);
    pinned = preview ? p : null;
    active = p; shownAt = Date.now(); outside = 0; LOG.push(p.n);
    $('cName').textContent = p.n;
    $('cKind').textContent = p.k;
    $('cText').textContent = p.t;
    $('cDist').textContent = 'במרחק ' + fmt(p._d != null ? p._d : (fix ? dist(fix.lat, fix.lon, p.lat, p.lon) : 0));
    var img = $('cImg');
    img.style.display = ''; img.onerror = function () { img.style.display = 'none'; $('cKind').style.fontSize = '20vh'; };
    $('cKind').style.fontSize = '';
    img.src = p.img;
    $('idle').classList.add('hidden');
    $('card').classList.remove('hidden');
    paintClose();
    updatePlayBtn();
    // auto-read only when the car actually arrives, not when previewing from afar
    if (!preview && autoVoice && playingId !== p.id) speak(p, 'card');
  }
  function openPreview(p) {
    if (!p) return;
    if (p._d == null && fix) p._d = dist(fix.lat, fix.lon, p.lat, p.lon);
    if (!preloaded[p.id]) { preloaded[p.id] = 1; new Image().src = p.img; }
    showCard(p, { preview: true });
  }
  function hideCard() {
    active = null; pinned = null; outside = 0;
    $('card').classList.add('hidden');
    $('idle').classList.remove('hidden');
    paintClose();
    updatePlayBtn();
  }
  function paintClose() {
    var b = $('cardClose');
    if (!b) return;
    b.classList.toggle('hidden', !pinned);
  }
  $('cardClose').onclick = function () { hideCard(); if (fix) evaluate(); };

  // ---------- speech (native car TTS first, Web Speech fallback) ----------
  var webVoice = null;
  function pickVoice() {
    if (!window.speechSynthesis) return;
    var v = speechSynthesis.getVoices() || [];
    webVoice = v.filter(function (x) { return /^(he|iw)/i.test(x.lang); })[0] || null;
  }
  if (window.speechSynthesis) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  function nativeTts() { return window.AACar && typeof AACar.speak === 'function'; }

  window.__aaTtsEvent = function (id, ev) {
    if (ev === 'done' || ev === 'error' || ev === 'nolang') {
      if (String(playingId) === String(id)) { playingId = null; playingKind = null; updatePlayBtn(); }
      if (ev === 'nolang') toast('אין קול עברי בטלפון. התקן "עברית" בהגדרות המרת טקסט לדיבור.');
    }
  };
  function cardText(p, kind) { return p.n + '. ' + (kind === 'story' ? (p.s || p.t) : p.t); }
  function speak(p, kind) {
    stopSpeak();
    playingId = p.id; playingKind = kind; playingName = p.n;
    var text = cardText(p, kind);
    if (nativeTts()) { AACar.speak(text, String(p.id)); updatePlayBtn(); return; }
    if (!window.speechSynthesis) { playingId = null; playingKind = null; toast('אין תמיכה בהקראה במכשיר זה'); return; }
    var parts = text.match(/[^.!?]+[.!?]*/g) || [text], left = parts.length, myId = p.id;
    parts.forEach(function (s) {
      var u = new SpeechSynthesisUtterance(s.trim());
      u.lang = 'he-IL'; if (webVoice) u.voice = webVoice; u.rate = 1;
      u.onend = u.onerror = function () { if (--left <= 0 && playingId === myId) { playingId = null; playingKind = null; updatePlayBtn(); } };
      speechSynthesis.speak(u);
    });
    updatePlayBtn();
  }
  function stopSpeak() {
    if (nativeTts()) { try { AACar.stop(); } catch (e) {} }
    else if (window.speechSynthesis) speechSynthesis.cancel();
    playingId = null; playingKind = null; updatePlayBtn();
  }
  function setPlayState(btn, on, idleLabel) {
    btn.textContent = on ? '■ עצור' : idleLabel;
    btn.classList.toggle('on', !!on);
  }
  function updatePlayBtn() {
    var same = active && playingId === active.id;
    setPlayState($('readBtn'), same && playingKind === 'card', '🔊 הקרא');
    setPlayState($('playBtn'), same && playingKind === 'story', '🔊 השמע סיפור');
    var np = $('nowPlaying');
    if (playingId != null && !same) { $('npName').textContent = '🔊 ' + playingName; np.classList.remove('hidden'); }
    else np.classList.add('hidden');
  }
  function toggleSpeak(kind) {
    if (!active) return;
    if (playingId === active.id && playingKind === kind) stopSpeak();
    else speak(active, kind);
  }
  $('readBtn').onclick = function () { toggleSpeak('card'); };
  $('playBtn').onclick = function () { toggleSpeak('story'); };
  $('npStop').onclick = stopSpeak;
  function paintVoice() { $('voiceBtn').textContent = autoVoice ? '🔈 הקראה' : '🔇 הקראה'; }
  $('voiceBtn').onclick = function () {
    autoVoice = !autoVoice; localStorage.setItem('poiAutoVoice', autoVoice ? '1' : '0'); paintVoice();
    toast(autoVoice ? 'הקראה אוטומטית של כל כרטיס: פועלת' : 'הקראה אוטומטית: כבויה');
  };
  paintVoice();

  var toastT;
  function toast(msg) {
    var t = $('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.style.cssText = 'position:fixed;top:14vh;left:50%;transform:translateX(-50%);background:#1c2433;padding:2vh 4vh;border-radius:3vh;font-size:3.4vh;font-weight:700;z-index:20;max-width:90vw;text-align:center;box-shadow:0 1vh 3vh rgba(0,0,0,.5)'; document.body.appendChild(t); }
    t.textContent = msg; t.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(function () { t.style.display = 'none'; }, 4000);
  }

  // ---------- demo / simulation ----------
  function routeLen(pts) { var L = [0]; for (var i = 1; i < pts.length; i++) L.push(L[i - 1] + dist(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1])); return L; }
  function startSim(key) {
    var r = ROUTES[key]; if (!r) return;
    stopSim(true);
    var L = routeLen(r.pts);
    sim = { key: key, r: r, L: L, pos: 0, last: Date.now() };
    sim.timer = setInterval(function () {
      var now = Date.now(), dt = (now - sim.last) / 1000; sim.last = now;
      var v = r.kmh / 3.6 * simX;
      sim.pos += v * dt;
      if (sim.pos >= L[L.length - 1]) sim.pos = 0;                 // loop the route
      var i = 1; while (i < L.length - 1 && L[i] < sim.pos) i++;
      var a = r.pts[i - 1], b = r.pts[i], seg = (L[i] - L[i - 1]) || 1, t = Math.max(0, Math.min(1, (sim.pos - L[i - 1]) / seg));
      onFix({ lat: a[0] + (b[0] - a[0]) * t, lon: a[1] + (b[1] - a[1]) * t, acc: 5, speed: r.kmh / 3.6, heading: bearing(a[0], a[1], b[0], b[1]) }, 'sim');
    }, 1000);
    paintSim(); toast('הדגמה: ' + r.name);
  }
  function stopSim(quiet) {
    if (!sim) return;
    clearInterval(sim.timer); sim = null; fix = null; hideCard(); paintSim();
    if (!quiet) { setChip('off', 'מחפש GPS…'); startBrowserGps(); toast('חזרה ל-GPS אמיתי'); }
  }
  function paintSim() {
    var box = $('simRoutes'); box.innerHTML = '';
    Object.keys(ROUTES).filter(function (k) { return k !== '__pin'; }).forEach(function (k) {
      var b = document.createElement('button'); b.className = 'btn rt' + (sim && sim.key === k ? ' sel' : '');
      b.textContent = '▶ ' + ROUTES[k].name; b.onclick = function () { startSim(k); $('simPanel').classList.add('hidden'); };
      box.appendChild(b);
    });
    Array.prototype.forEach.call(document.querySelectorAll('.sp1'), function (b) { b.classList.toggle('sel', +b.dataset.x === simX); });
    $('simBtn').textContent = sim ? '🚗 הדגמה פועלת' : '🚗 הדגמה';
  }
  Array.prototype.forEach.call(document.querySelectorAll('.sp1'), function (b) { b.onclick = function () { simX = +b.dataset.x; paintSim(); }; });
  $('simBtn').onclick = function () { paintSim(); $('simPanel').classList.toggle('hidden'); };
  $('simStop').onclick = function () { stopSim(false); $('simPanel').classList.add('hidden'); };
  $('simClose').onclick = function () { $('simPanel').classList.add('hidden'); };

  var qs = new URLSearchParams(location.search);
  if (qs.get('x')) simX = +qs.get('x') || 1;
  if (qs.get('sim')) startSim(qs.get('sim'));
  else if (qs.get('at')) {               // fixed test point: ?at=32.0808,34.7806
    var ll = qs.get('at').split(',').map(Number);
    ROUTES.__pin = { name: 'נקודה קבועה', pts: [ll, ll], kmh: 0 };
    startSim('__pin');
  }
  paintSim();

  // keep the screen on in a normal browser
  try { if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(function () {}); } catch (e) {}
  window.__poi = { count: P.length, log: LOG, openPreview: openPreview, hideCard: hideCard, state: function () { return { fix: fix, source: source, active: active && active.n, pinned: pinned && pinned.n, sim: sim && sim.key }; } };
})();
