/* BioBeat Car Hub – שעון 10 ק"מ: כמה זמן ייקח לעבור 10 ק"מ במהירות הנוכחית.
   מקורות מהירות (לפי עדיפות): האפליקציה ברכב (window.__aaLoc / אירוע carlocation),
   navigator.geolocation בדפדפן רגיל, ומצב הדגמה (?sim=90 / ?sim=drive). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var STOP_KMH = 2.5, GO_KMH = 3.5, STALE_MS = 9000, TAU = 1.3;
  var R = 6371000, rad = Math.PI / 180;
  function dist(a, b, c, d) {
    var p1 = a * rad, p2 = c * rad, dp = (c - a) * rad, dl = (d - b) * rad;
    var h = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  // ---------------- speed input ----------------
  var S = { kmh: 0, has: false, stopped: true, last: 0, src: null, prev: null, tripM: 0, moveS: 0, acc: 0 };
  var lastNative = 0, sim = null;
  var SRC_LABEL = { car: 'GPS הרכב', phone: 'GPS הטלפון', browser: 'GPS', sim: 'הדגמה' };

  function feed(rawKmh, src, now) {
    var dt = S.last ? Math.min(5, (now - S.last) / 1000) : 0;
    if (!S.has) S.kmh = rawKmh;
    else S.kmh += (rawKmh - S.kmh) * (1 - Math.exp(-dt / TAU));
    if (S.kmh < 0.05) S.kmh = 0;
    if (S.stopped && S.kmh > GO_KMH) S.stopped = false; else if (!S.stopped && S.kmh < STOP_KMH) S.stopped = true;
    if (!S.stopped && dt > 0) S.moveS += dt;
    S.has = true; S.last = now; S.src = src;
  }
  function onFix(f, src) {
    if (!f) return;
    var now = Date.now();
    if (src !== 'sim' && sim) return;                                   // demo overrides real GPS
    if (src === 'browser' && now - lastNative < 5000) return;           // app feed wins
    if (src === 'car' || src === 'phone') lastNative = now;
    var lat = +f.lat, lon = +f.lon, okPos = isFinite(lat) && isFinite(lon), acc = +f.acc || 0;
    var t = +f.time || now, raw = null, p = S.prev;
    if (f.speed != null && isFinite(+f.speed) && +f.speed >= 0) raw = +f.speed * 3.6;
    if (okPos && p) {
      var d = dist(p.lat, p.lon, lat, lon), dts = (t - p.t) / 1000;
      if (dts > 0.4 && dts < 30) {
        var noisy = acc > 40 || p.acc > 40;
        if (raw == null && !noisy && d < 90 * dts) raw = d / dts * 3.6;   // no speed field: from successive fixes
        if (!noisy && d < 90 * dts && (raw == null || raw > GO_KMH)) S.tripM += d;
      }
    }
    if (okPos) S.prev = { lat: lat, lon: lon, t: t, acc: acc };
    S.acc = acc;
    if (raw == null) { if (!S.has) return; raw = S.kmh; }
    feed(raw, src, now);
  }
  window.__aaLoc = function (f) { onFix(f, f && f.src === 'car' ? 'car' : 'phone'); };
  window.addEventListener('carlocation', function (e) { if (e.detail) window.__aaLoc(e.detail); });
  if (window.__carLocation) window.__aaLoc(window.__carLocation);

  var watchId = null;
  function startBrowserGps() {
    if (watchId != null || !navigator.geolocation || sim) return;
    watchId = navigator.geolocation.watchPosition(function (p) {
      onFix({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, speed: p.coords.speed, time: p.timestamp }, 'browser');
    }, function (err) { if (!S.has && !sim) setChip('off', err.code === 1 ? 'אין הרשאת מיקום' : 'אין GPS'); },
    { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
  }
  setTimeout(function () { if (Date.now() - lastNative > 3000) startBrowserGps(); }, 1500);

  function setChip(cls, text) { var c = $('gps'); if (c.className !== 'chip ' + cls) c.className = 'chip ' + cls; if (c.textContent !== text) c.textContent = text; }

  // ---------------- dial geometry ----------------
  // Needle position u in [0..1]: 0 = standing (∞), 0.07 = 60 min (10 km/h), 1 = 4 min (150 km/h). Log scale on time.
  var A0 = 135 * rad, SWEEP = 270 * rad, U60 = 0.07, LN = Math.log(15);
  function uOfMin(m) {
    if (!isFinite(m)) return 0;
    if (m >= 60) return U60 * 60 / m;
    return Math.min(1.015, U60 + (1 - U60) * Math.log(60 / m) / LN);
  }
  var ang = function (u) { return A0 + SWEEP * u; };
  var MAJOR = [60, 40, 30, 20, 15, 12, 10, 8, 6, 5, 4];
  var MINOR = [50, 45, 35, 25, 22, 18, 17, 16, 14, 13, 11, 9, 7, 5.5, 4.5];
  var KMH = [10, 20, 30, 50, 60, 80, 100, 120, 150];
  var BANDS = [[Infinity, 30, '#e5484d'], [30, 15, '#f5a623'], [15, 5, '#2fbf71'], [5, 4, '#e5484d']];

  var cv = $('dial'), ctx = cv.getContext('2d'), face = document.createElement('canvas'), fctx = face.getContext('2d'), size = 0, dpr = 1;
  function resize() {
    var r = cv.getBoundingClientRect(); dpr = Math.min(2, window.devicePixelRatio || 1);
    var s = Math.max(50, Math.round(Math.min(r.width, r.height) * dpr));
    if (s === size) return;
    size = s; cv.width = cv.height = face.width = face.height = s; drawFace();
  }
  function drawFace() {
    var c = fctx, s = size, cx = s / 2, cy = s / 2, R0 = s * 0.49;
    c.clearRect(0, 0, s, s);
    // outer metallic bezel
    var g = c.createLinearGradient(0, 0, s, s);
    g.addColorStop(0, '#c9d2e0'); g.addColorStop(0.25, '#5d6676'); g.addColorStop(0.5, '#e8edf5'); g.addColorStop(0.75, '#4a5262'); g.addColorStop(1, '#aeb7c6');
    c.beginPath(); c.arc(cx, cy, R0, 0, 7); c.fillStyle = g; c.fill();
    c.beginPath(); c.arc(cx, cy, R0 * 0.955, 0, 7); c.fillStyle = '#05070b'; c.fill();
    // dial face
    var fg = c.createRadialGradient(cx, cy * 0.8, R0 * 0.05, cx, cy, R0 * 0.94);
    fg.addColorStop(0, '#1d2740'); fg.addColorStop(0.65, '#0f1526'); fg.addColorStop(1, '#070a12');
    c.beginPath(); c.arc(cx, cy, R0 * 0.94, 0, 7); c.fillStyle = fg; c.fill();
    // subtle radial brushed texture
    c.save(); c.globalAlpha = 0.05; c.strokeStyle = '#9fb4ff';
    for (var k = 0; k < 180; k++) { var a = k / 180 * Math.PI * 2; c.beginPath(); c.moveTo(cx + Math.cos(a) * R0 * 0.2, cy + Math.sin(a) * R0 * 0.2); c.lineTo(cx + Math.cos(a) * R0 * 0.93, cy + Math.sin(a) * R0 * 0.93); c.lineWidth = s * 0.0015; c.stroke(); }
    c.restore();
    var RT = R0 * 0.86; // tick radius
    // coloured bands
    BANDS.forEach(function (b) {
      c.beginPath(); c.arc(cx, cy, RT - s * 0.012, ang(uOfMin(b[0])), ang(uOfMin(b[1]))); c.strokeStyle = b[2]; c.globalAlpha = 0.85;
      c.lineWidth = s * 0.016; c.stroke(); c.globalAlpha = 1;
    });
    // main arc line
    c.beginPath(); c.arc(cx, cy, RT, A0, A0 + SWEEP); c.strokeStyle = 'rgba(230,236,245,.55)'; c.lineWidth = s * 0.004; c.stroke();
    function tick(u, len, w, col) {
      var a = ang(u), x = Math.cos(a), y = Math.sin(a);
      c.beginPath(); c.moveTo(cx + x * RT, cy + y * RT); c.lineTo(cx + x * (RT - len), cy + y * (RT - len));
      c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'round'; c.stroke();
    }
    MINOR.forEach(function (m) { tick(uOfMin(m), s * 0.03, s * 0.0055, 'rgba(220,228,240,.6)'); });
    for (var i = 1; i < 6; i++) tick(U60 * i / 6 + 0.0001, s * 0.02, s * 0.004, 'rgba(220,228,240,.35)');
    tick(0, s * 0.055, s * 0.011, '#ffb4a8');
    MAJOR.forEach(function (m) { tick(uOfMin(m), s * 0.055, s * 0.011, '#f4f6fb'); });
    // labels (minutes)
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#f4f6fb';
    c.font = '800 ' + Math.round(s * 0.062) + 'px system-ui,Segoe UI,Roboto,Arial';
    var RL = RT - s * 0.105;
    MAJOR.forEach(function (m) { var a = ang(uOfMin(m)); c.fillText(String(m), cx + Math.cos(a) * RL, cy + Math.sin(a) * RL); });
    c.fillStyle = '#ffb4a8'; c.font = '800 ' + Math.round(s * 0.075) + 'px system-ui,Segoe UI,Roboto,Arial';
    c.fillText('∞', cx + Math.cos(A0) * RL, cy + Math.sin(A0) * RL);
    // inner km/h scale
    var RK = R0 * 0.5;
    c.beginPath(); c.arc(cx, cy, RK + s * 0.03, ang(uOfMin(60)), A0 + SWEEP); c.strokeStyle = 'rgba(127,178,255,.35)'; c.lineWidth = s * 0.003; c.stroke();
    c.font = '700 ' + Math.round(s * 0.034) + 'px system-ui,Segoe UI,Roboto,Arial'; c.fillStyle = 'rgba(127,178,255,.9)';
    KMH.forEach(function (v) {
      var a = ang(uOfMin(600 / v)), x = Math.cos(a), y = Math.sin(a);
      c.beginPath(); c.moveTo(cx + x * (RK + s * 0.03), cy + y * (RK + s * 0.03)); c.lineTo(cx + x * (RK + s * 0.05), cy + y * (RK + s * 0.05));
      c.strokeStyle = 'rgba(127,178,255,.8)'; c.lineWidth = s * 0.004; c.stroke();
      c.fillText(String(v), cx + x * RK, cy + y * RK);
    });
    // captions
    c.fillStyle = 'rgba(232,236,243,.8)'; c.font = '700 ' + Math.round(s * 0.04) + 'px system-ui,Segoe UI,Roboto,Arial';
    c.fillText('דקות ל-10 ק"מ', cx, cy - R0 * 0.3);
    c.fillStyle = 'rgba(127,178,255,.75)'; c.font = '600 ' + Math.round(s * 0.028) + 'px system-ui,Segoe UI,Roboto,Arial';
    c.fillText('בפנים: קמ"ש', cx, cy - R0 * 0.2);
    c.fillStyle = 'rgba(232,236,243,.35)'; c.font = '800 ' + Math.round(s * 0.026) + 'px system-ui,Segoe UI,Roboto,Arial';
    c.fillText('CAR HUB', cx, cy + R0 * 0.5);
  }
  function drawNeedle(u, digital, stopped) {
    var s = size, cx = s / 2, cy = s / 2, R0 = s * 0.49, a = ang(u);
    ctx.clearRect(0, 0, s, s); ctx.drawImage(face, 0, 0);
    // digital window
    ctx.save();
    var w = s * 0.32, h = s * 0.1, x = cx - w / 2, y = cy + R0 * 0.16;
    ctx.fillStyle = '#04060a'; ctx.strokeStyle = 'rgba(127,178,255,.25)'; ctx.lineWidth = s * 0.004;
    ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, h * 0.25); else ctx.rect(x, y, w, h); ctx.fill(); ctx.stroke();
    ctx.fillStyle = stopped ? '#ffb4a8' : '#8fe3ff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '800 ' + Math.round(s * 0.068) + 'px ui-monospace,Menlo,Consolas,monospace';
    ctx.shadowColor = stopped ? 'rgba(255,120,100,.6)' : 'rgba(80,200,255,.7)'; ctx.shadowBlur = s * 0.02;
    ctx.fillText(digital, cx - s * 0.03, y + h / 2 + s * 0.003);
    ctx.shadowBlur = 0; ctx.fillStyle = 'rgba(143,227,255,.7)'; ctx.font = '700 ' + Math.round(s * 0.03) + 'px system-ui,Segoe UI,Roboto,Arial';
    ctx.fillText('קמ"ש', cx + w * 0.36, y + h / 2 + s * 0.004);
    ctx.restore();
    // needle
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(a);
    ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = s * 0.02; ctx.shadowOffsetX = s * 0.006; ctx.shadowOffsetY = s * 0.01;
    var L = R0 * 0.84, B = s * 0.022;
    var ng = ctx.createLinearGradient(0, -B, 0, B); ng.addColorStop(0, '#ff7a45'); ng.addColorStop(0.5, '#ff3b2f'); ng.addColorStop(1, '#b3140c');
    ctx.beginPath(); ctx.moveTo(-R0 * 0.16, -B * 0.7); ctx.lineTo(L, -B * 0.12); ctx.lineTo(L + s * 0.01, 0); ctx.lineTo(L, B * 0.12); ctx.lineTo(-R0 * 0.16, B * 0.7); ctx.closePath();
    ctx.fillStyle = ng; ctx.fill();
    ctx.shadowColor = 'rgba(255,70,40,.55)'; ctx.shadowBlur = s * 0.025; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
    ctx.beginPath(); ctx.moveTo(R0 * 0.3, -B * 0.08); ctx.lineTo(L, 0); ctx.lineTo(R0 * 0.3, B * 0.08); ctx.fillStyle = 'rgba(255,220,200,.8)'; ctx.fill();
    ctx.restore();
    // hub cap
    var hg = ctx.createRadialGradient(cx - s * 0.012, cy - s * 0.014, s * 0.004, cx, cy, s * 0.06);
    hg.addColorStop(0, '#f2f5fa'); hg.addColorStop(0.35, '#7b8494'); hg.addColorStop(1, '#1a1f29');
    ctx.beginPath(); ctx.arc(cx, cy, s * 0.055, 0, 7); ctx.fillStyle = hg; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, s * 0.018, 0, 7); ctx.fillStyle = '#ff3b2f'; ctx.fill();
    // glass highlight
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R0 * 0.94, 0, 7); ctx.clip();
    var gl = ctx.createRadialGradient(cx - R0 * 0.25, cy - R0 * 0.95, R0 * 0.1, cx - R0 * 0.1, cy - R0 * 0.55, R0 * 1.05);
    gl.addColorStop(0, 'rgba(255,255,255,.12)'); gl.addColorStop(0.55, 'rgba(255,255,255,.035)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gl; ctx.fillRect(cx - R0, cy - R0, 2 * R0, 2 * R0); ctx.restore();
  }

  // ---------------- numbers ----------------
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function fmtT(sec) {
    sec = Math.round(sec);
    var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    return h ? h + ':' + two(m) + ':' + two(s) : m + ':' + two(s);
  }
  function clock(d) { return two(d.getHours()) + ':' + two(d.getMinutes()); }
  var shown = {};
  function setText(id, v) { if (shown[id] !== v) { shown[id] = v; $(id).textContent = v; } }

  // ---------------- main loop: smooth needle ----------------
  var u = 0, uv = 0, lastT = performance.now(), textT = 0;
  function frame(now) {
    var dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
    var fresh = S.has && Date.now() - S.last < STALE_MS;
    var kmh = fresh ? S.kmh : 0, stopped = !fresh || S.stopped;
    var mins = stopped ? Infinity : 600 / kmh, target = uOfMin(mins);
    // slightly under-damped spring = real gauge feel
    var k = 38, c = 2 * Math.sqrt(k) * 0.78;
    uv += (k * (target - u) - c * uv) * dt; u += uv * dt;
    if (u < -0.01) { u = -0.01; uv = 0; }
    if (size) drawNeedle(u, !fresh ? '--' : String(Math.round(stopped ? 0 : kmh)), stopped);
    if (now - textT > 250) { textT = now; paint(fresh, kmh, stopped); }
    requestAnimationFrame(frame);
  }
  function paint(fresh, kmh, stopped) {
    var big = $('tBig');
    if (!S.has) { setText('tBig', '—'); setText('tSub', 'ממתין למהירות…'); setText('spd', '—'); setText('eta', '—'); big.classList.remove('stop'); }
    else if (!fresh) { setText('tBig', '—'); setText('tSub', 'אין אות GPS'); setText('spd', '—'); setText('eta', '—'); big.classList.remove('stop'); }
    else if (stopped) { setText('tBig', '∞'); setText('tSub', 'עומד · אין התקדמות'); setText('spd', '0'); setText('eta', '—'); big.classList.add('stop'); }
    else {
      var sec = 36000 / kmh;
      setText('tBig', fmtT(sec)); big.classList.remove('stop');
      setText('tSub', sec < 3600 ? 'כ-' + Math.round(sec / 60) + ' דקות · ' + (kmh >= 110 ? 'מהיר' : kmh >= 70 ? 'כביש מהיר' : kmh >= 30 ? 'עירוני' : 'זחילה') : 'יותר משעה · זחילה');
      setText('spd', String(Math.round(kmh)));
      setText('eta', clock(new Date(Date.now() + sec * 1000)));
    }
    setText('trip', (S.tripM / 1000).toFixed(1));
    var avgKmh = S.moveS > 20 ? (S.tripM / 1000) / (S.moveS / 3600) : 0;
    setText('avg', S.tripM > 200 && avgKmh > 1 ? fmtT(36000 / avgKmh) : '—');
    if (sim) setChip('sim', 'הדגמה · ' + Math.round(sim.v) + ' קמ"ש');
    else if (!S.has) { if (!window.AACar && !navigator.geolocation) setChip('off', 'אין GPS'); }
    else if (!fresh) setChip('off', 'אין אות GPS');
    else setChip(S.acc > 60 ? 'off' : 'ok', SRC_LABEL[S.src] + (S.acc ? ' ±' + Math.round(S.acc) + " מ'" : ''));
  }

  // ---------------- demo / simulation ----------------
  var PRESETS = [0, 30, 50, 90, 110, 130];
  var DRIVE = [[0, 4], [50, 14], [0, 6], [60, 12], [90, 10], [110, 16], [130, 8], [80, 10], [20, 8], [0, 5]];
  function startSim(v, drive) {
    if (!sim) {
      sim = { v: 0, target: 0, drive: false, step: 0, stepT: 0, last: Date.now() };
      S.has = false; S.prev = null; S.last = 0;
      sim.timer = setInterval(simTick, 200);
    }
    sim.drive = !!drive;
    if (drive) { sim.step = 0; sim.stepT = 0; } else sim.target = Math.max(0, Math.min(160, v));
    paintSim();
  }
  function simTick() {
    var now = Date.now(), dt = (now - sim.last) / 1000; sim.last = now;
    if (sim.drive) {
      sim.stepT += dt;
      var st = DRIVE[sim.step];
      if (sim.stepT > st[1] && Math.abs(sim.v - st[0]) < 2) { sim.step = (sim.step + 1) % DRIVE.length; sim.stepT = 0; }
      sim.target = DRIVE[sim.step][0];
    }
    var acc = (sim.target > sim.v ? 9 : 14) * dt;   // km/h per second
    sim.v += Math.max(-acc, Math.min(acc, sim.target - sim.v));
    var jitter = sim.v > 5 ? (Math.random() - 0.5) * 0.8 : 0;
    S.tripM += sim.v / 3.6 * dt;
    onFix({ speed: Math.max(0, sim.v + jitter) / 3.6, acc: 4 }, 'sim');
    paintSimVal();
  }
  function stopSim() {
    if (!sim) return;
    clearInterval(sim.timer); sim = null; S.has = false; S.prev = null; S.last = 0; S.stopped = true;
    paintSim(); setChip('off', 'מחפש GPS…'); startBrowserGps();
  }
  function paintSimVal() { if (sim) { $('simVal').textContent = Math.round(sim.target) + ' קמ"ש'; if (!sim.drive) $('slider').value = Math.round(sim.target); } }
  function paintSim() {
    Array.prototype.forEach.call(document.querySelectorAll('.pre'), function (b) { b.classList.toggle('sel', !!sim && !sim.drive && +b.dataset.v === sim.target); });
    $('drive').classList.toggle('sel', !!(sim && sim.drive));
    $('simBtn').textContent = sim ? '🚗 הדגמה פועלת' : '🚗 הדגמה';
    paintSimVal();
  }
  PRESETS.forEach(function (v) {
    var b = document.createElement('button'); b.className = 'btn pre'; b.dataset.v = v; b.textContent = v ? v + '' : 'עצירה';
    b.onclick = function () { startSim(v); }; $('presets').appendChild(b);
  });
  $('minus').onclick = function () { startSim((sim && !sim.drive ? sim.target : Math.round(sim ? sim.v : 0)) - 10); };
  $('plus').onclick = function () { startSim((sim && !sim.drive ? sim.target : Math.round(sim ? sim.v : 0)) + 10); };
  $('slider').oninput = function () { startSim(+this.value); };
  $('drive').onclick = function () { startSim(0, true); $('simPanel').classList.add('hidden'); };
  $('simStop').onclick = function () { stopSim(); $('simPanel').classList.add('hidden'); };
  $('simClose').onclick = function () { $('simPanel').classList.add('hidden'); };
  $('simBtn').onclick = function () { $('simPanel').classList.toggle('hidden'); };

  var q = new URLSearchParams(location.search), qs = q.get('sim');
  if (qs != null) {
    if (qs === 'drive') startSim(0, true);
    else { startSim(+qs || 0); if (sim) { sim.v = sim.target; } }
  }
  window.__ten = { S: S, get u() { return u; }, uOfMin: uOfMin, sim: function (v) { startSim(v); }, feed: function (f, src) { onFix(f, src || 'phone'); } };

  window.addEventListener('resize', resize);
  resize();
  requestAnimationFrame(frame);
})();
