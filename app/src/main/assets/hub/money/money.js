/* BioBeat Car Hub – «כמה כסף חסכת»: מונה חי של כסף שנחסך בנסיעה איטית יותר ממהירות השוואה.
   מיקום ומהירות: האפליקציה ברכב (window.__aaLoc / אירוע carlocation / __carLocation, כולל speed במ'/ש'),
   navigator.geolocation בדפדפן, או הדגמה (?sim=speed / ?sim=hw6, ?x=מכפיל זמן).
   מודל: חיסכון = ק"מ × (צריכה במהירות ההשוואה − צריכה במהירות הנוכחית) × מחיר. רק בין סף המהירות (חשמלי 15, היברידי 20, בנזין 30 קמ"ש) למהירות ההשוואה. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var LS = 'bb_money_v1';

  // ---------- consumption curves (speed km/h -> per 100 km) ----------
  var CURVES = {
    // EV: lowest around 20–30 km/h (drag ~v², no idle losses); slight rise only when crawling (HVAC/12V load over more time per km)
    ev:     { unit: 'קוט"ש', pts: [[0,13],[10,11.5],[15,10.6],[20,10.2],[30,10.3],[40,10.8],[50,11.5],[60,12.4],[70,13.4],[80,14.4],[90,15.5],[100,17],[110,19],[120,21.8],[130,25],[140,28.5],[160,36]] },
    hybrid: { unit: 'ליטר',  pts: [[0,5.2],[10,4.4],[20,3.8],[30,3.6],[40,3.6],[50,3.7],[70,4],[80,4.3],[90,4.7],[100,5.2],[110,5.8],[120,6.5],[130,7.3],[140,8.2],[160,10.2]] },
    // gas: idle burn (~0.8 L/h) dominates at a crawl, so L/100 km shoots up below 20 km/h
    gas:    { unit: 'ליטר',  pts: [[0,30],[5,22],[10,14],[15,10.5],[20,8.8],[30,7.4],[50,6.3],[70,5.8],[80,5.8],[90,6],[100,6.7],[110,7.5],[120,8.5],[130,9.8],[140,11.2],[160,14.5]] }
  };
  function cons(type, v) {
    var p = CURVES[type].pts;
    if (v <= p[0][0]) return p[0][1];
    for (var i = 1; i < p.length; i++) if (v <= p[i][0]) {
      var a = p[i - 1], b = p[i], f = (v - a[0]) / (b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * f;
    }
    var l = p[p.length - 1], m = p[p.length - 2];
    return l[1] + (l[1] - m[1]) / (l[0] - m[0]) * (v - l[0]);
  }

  // ---------- settings & persistent stats ----------
  var DEF = { type: 'ev', charge: 'home', kwh: { home: 0.64, fast: 2.75, custom: 1.2 }, fuel: 7.61, bat: 60, ref: 120, sound: 1, voice: 0 };
  var HOME_LOSS = 1.10;            // ~10% charging loss between the home meter and the battery
  var MIN_BY = { ev: 15, hybrid: 20, gas: 20 }, CRAWL_MIN = 3, CRAWL_MAX = 20, GOOD_V = 90, STREAK_BREAK_MS = 5000, RESUME_MS = 20 * 60 * 1000;
  var S = load();
  function load() {
    var d = {};
    try { d = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) {}
    var cfg = Object.assign({}, DEF, d.cfg || {});
    cfg.kwh = Object.assign({}, DEF.kwh, (d.cfg && d.cfg.kwh) || {});
    return {
      cfg: cfg,
      life: +d.life || 0, best: +d.best || 0, bestStreak: +d.bestStreak || 0,
      sess: d.sess && Date.now() - (d.sess.last || 0) < RESUME_MS ? d.sess : newSess(+d.best || 0)
    };
  }
  function newSess(best) { return { money: 0, km: 0, saved: 0, streakMs: 0, last: Date.now(), beatBest: false, bestAtStart: best || 0 }; }
  function save() { try { localStorage.setItem(LS, JSON.stringify({ cfg: S.cfg, life: S.life, best: S.best, bestStreak: S.bestStreak, sess: S.sess })); } catch (e) {} }
  if (S.sess.bestAtStart == null) S.sess.bestAtStart = S.best;

  function minV() { return MIN_BY[S.cfg.type] || 30; }
  // gas crawl (3–20 km/h): compare with the engine's efficient band (lowest L/100 km between 50 and 90)
  function effCons() { var m = 1e9; for (var k = 50; k <= 90; k += 5) m = Math.min(m, cons(S.cfg.type, k)); return m; }
  function crawlLoss(v) { return S.cfg.type === 'gas' && v >= CRAWL_MIN && v < CRAWL_MAX; }
  function lossRateAt(v) { return v * (cons('gas', v) - effCons()) / 100 * unitPrice(); }   // ₪ per hour wasted
  function unitPrice() {
    var c = S.cfg;
    if (c.type !== 'ev') return c.fuel;
    return c.charge === 'home' ? c.kwh.home * HOME_LOSS : c.kwh[c.charge];
  }
  // ₪ per hour saved (positive) or overspent (negative) vs the reference speed
  function rateAt(v) {
    var c = S.cfg;
    return v * (cons(c.type, c.ref) - cons(c.type, v)) / 100 * unitPrice();
  }

  // ---------- speed input ----------
  var qs = new URLSearchParams(location.search);
  var sim = qs.get('sim'); if (sim && !/^(speed|hw6|crawl)$/.test(sim)) sim = 'speed';
  var X = Math.max(1, Math.min(60, +qs.get('x') || (sim ? 10 : 1)));
  var v = 0, lastFresh = 0, src = null, lastNative = 0, prev = null, lastTime = null;

  function onFix(f, from) {
    if (!f || !isFinite(+f.lat) || !isFinite(+f.lon)) return;
    if (sim && from !== 'sim') return;
    if (from === 'browser' && Date.now() - lastNative < 5000) return;
    if (from === 'car' || from === 'phone') lastNative = Date.now();
    // the app re-sends the last fix every 2.5 s when nothing new arrived: same timestamp = not a new reading
    if (f.stale || (f.time && f.time === lastTime && from !== 'sim')) { paintChip(); return; }
    lastTime = f.time || null;
    var now = Date.now(), kmh = null;
    if (f.speed != null && isFinite(+f.speed) && +f.speed >= 0) kmh = +f.speed * 3.6;
    else if (prev && (+f.acc || 0) < 60) {
      var dt = (now - prev.t) / 1000;
      if (dt >= 0.8 && dt < 15) kmh = hav(prev.lat, prev.lon, +f.lat, +f.lon) / dt * 3.6;
    }
    prev = { lat: +f.lat, lon: +f.lon, t: now };
    if (kmh != null) {
      if (kmh < 3) kmh = 0;
      kmh = Math.min(kmh, 220);
      v = (from === 'sim' || f.speed != null) ? v * 0.35 + kmh * 0.65 : v * 0.6 + kmh * 0.4;   // light smoothing
      lastFresh = now;
    }
    src = from; paintChip();
  }
  function hav(a1, o1, a2, o2) {
    var R = 6371000, r = Math.PI / 180, dA = (a2 - a1) * r, dO = (o2 - o1) * r;
    var h = Math.sin(dA / 2) * Math.sin(dA / 2) + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin(dO / 2) * Math.sin(dO / 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  window.__aaLoc = function (f) { onFix(f, f && f.src === 'car' ? 'car' : 'phone'); };
  window.addEventListener('carlocation', function (e) { if (e.detail) window.__aaLoc(e.detail); });
  if (window.__carLocation) window.__aaLoc(window.__carLocation);
  var watchId = null;
  function startBrowserGps() {
    if (watchId != null || !navigator.geolocation || sim) return;
    watchId = navigator.geolocation.watchPosition(function (p) {
      onFix({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, speed: p.coords.speed, time: p.timestamp }, 'browser');
    }, function (err) { if (!src && !sim) setChip('off', err.code === 1 ? 'אין הרשאת מיקום' : 'אין GPS'); },
    { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
  }
  setTimeout(function () { if (Date.now() - lastNative > 3000 && !sim) startBrowserGps(); }, 1500);

  function setChip(cls, text) { var c = $('gps'); if (c.className !== 'chip ' + cls) c.className = 'chip ' + cls; if (c.textContent !== text) c.textContent = text; }
  function fresh() { return sim || Date.now() - lastFresh < 5000; }
  function paintChip() {
    if (sim) setChip('sim', 'הדגמה ×' + X);
    else if (!src) setChip('off', 'מחפש GPS…');
    else if (!fresh()) setChip('off', 'אין אות GPS');
    else setChip('ok', src === 'car' ? 'GPS רכב' : src === 'phone' ? 'GPS טלפון' : 'GPS');
  }

  // ---------- simulation ----------
  var SIMS = {
    speed: [[88,20],[80,14],[60,10],[10,14],[30,6],[110,10],[130,14],[120,10],[100,10],[90,22],[125,8],[85,24]],
    crawl: [[10,30],[40,10]],
    hw6:   [[88,40],[84,30],[118,20],[124,10],[90,45],[70,12],[40,8],[100,10],[95,40]]
  };
  var simT0 = 0, simLat = 31.9, simLon = 34.9, simV = 80;
  function simTarget(t) {
    var prof = SIMS[sim], total = 0, i;
    for (i = 0; i < prof.length; i++) total += prof[i][1];
    t = t % total;
    for (i = 0; i < prof.length; i++) { if (t < prof[i][1]) return prof[i][0]; t -= prof[i][1]; }
    return prof[0][0];
  }
  function simStep(dt) {
    var tgt = simTarget((Date.now() - simT0) / 1000) + (Math.random() - 0.5) * 2;
    var acc = 10 * dt;   // km/h per second of wall time, quick enough to read at a glance
    simV += Math.max(-acc, Math.min(acc, tgt - simV)); if (simV < 0) simV = 0;
    simLat += simV / 3.6 * dt * X / 111000;
    onFix({ lat: simLat, lon: simLon, speed: simV / 3.6, acc: 5, time: Date.now() }, 'sim');
  }
  function setSim(on) {
    sim = on ? (sim || 'speed') : null; simT0 = Date.now(); simV = Math.max(v, 80);
    X = on ? Math.max(X, 10) : 1;
    $('simBtn').classList.toggle('on', !!sim);
    var u = new URL(location.href);
    if (sim) { u.searchParams.set('sim', sim); } else { u.searchParams.delete('sim'); u.searchParams.delete('x'); v = 0; }
    history.replaceState(null, '', u.pathname + u.search);
    if (!sim) startBrowserGps();
    paintChip();
  }

  // ---------- audio / voice ----------
  var ac = null;
  function actx() {
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } }
    if (ac.state === 'suspended') ac.resume();
    return ac;
  }
  document.addEventListener('click', function () { actx(); }, { capture: true });
  function tone(c, f, t0, dur, vol, type) {
    var o = c.createOscillator(), g = c.createGain();
    o.type = type || 'triangle'; o.frequency.setValueAtTime(f, t0);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(c.destination); o.start(t0); o.stop(t0 + dur + 0.05);
  }
  function kaching() {
    if (!S.cfg.sound) return; var c = actx(); if (!c) return; var t = c.currentTime;
    tone(c, 1568, t, 0.12, 0.25, 'square'); tone(c, 2093, t + 0.09, 0.5, 0.3, 'triangle'); tone(c, 2637, t + 0.18, 0.6, 0.18, 'sine');
  }
  function tink() { if (!S.cfg.sound) return; var c = actx(); if (!c) return; tone(c, 2349, c.currentTime, 0.18, 0.08, 'sine'); }
  function fanfare() {
    if (!S.cfg.sound) return; var c = actx(); if (!c) return; var t = c.currentTime;
    [1047, 1319, 1568, 2093].forEach(function (f, i) { tone(c, f, t + i * 0.11, 0.35, 0.22, 'triangle'); });
  }
  function sadTone(soft) {
    if (!S.cfg.sound) return; var c = actx(); if (!c) return; var t = c.currentTime;
    if (soft) { tone(c, 330, t, 0.25, 0.07, 'sine'); return; }
    tone(c, 392, t, 0.25, 0.18, 'sawtooth'); tone(c, 330, t + 0.22, 0.25, 0.18, 'sawtooth'); tone(c, 262, t + 0.44, 0.5, 0.18, 'sawtooth');
  }
  var webVoice = null;
  function pickVoice() { var vs = speechSynthesis.getVoices(); webVoice = vs.filter(function (x) { return /^he|iw/i.test(x.lang); })[0] || null; }
  if (window.speechSynthesis) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  function say(text) {
    if (!S.cfg.voice) return;
    if (window.AACar && typeof AACar.speak === 'function') { try { AACar.speak(text, 'money'); } catch (e) {} return; }
    if (!window.speechSynthesis) return;
    var u = new SpeechSynthesisUtterance(text); u.lang = 'he-IL'; if (webVoice) u.voice = webVoice;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }
  window.__aaTtsEvent = window.__aaTtsEvent || function () {};

  // ---------- coin pile ----------
  var cv = $('pile'), g2 = cv.getContext('2d'), coinBorn = {}, coinGone = [], W = 0, H = 0, DPR = 1;
  function sizeCanvas() {
    DPR = window.devicePixelRatio || 1; var r = cv.getBoundingClientRect();
    W = r.width; H = r.height; cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  }
  var ROWS = [10, 9, 8, 7, 6, 5, 4];   // 49 coins, then they turn into a ₪50 note
  function drawPile(now) {
    if (!W) return;
    g2.setTransform(DPR, 0, 0, DPR, 0, 0); g2.clearRect(0, 0, W, H);
    var m = Math.max(0, S.sess.money), notes = Math.floor(m / 50), coins = Math.floor(m) - notes * 50;
    var R = Math.min(W / 22, H / 11.5), base = H - R * 0.9;
    // notes: a fanned stack behind the coins
    var nShow = Math.min(notes, 12);
    for (var n = 0; n < nShow; n++) {
      var nw = Math.min(W * 0.7, R * 13), nh = nw * 0.5;
      var nx = W / 2 - nw / 2 + (n % 2 ? 1 : -1) * n * R * 0.25, ny = base - nh - R * 3.2 - n * R * 0.45;
      g2.save(); g2.translate(nx + nw / 2, ny + nh / 2); g2.rotate((n % 3 - 1) * 0.06);
      g2.fillStyle = '#2f9e5a'; roundRect(-nw / 2, -nh / 2, nw, nh, R * 0.5); g2.fill();
      g2.strokeStyle = '#bff5cf'; g2.lineWidth = Math.max(2, R * 0.12); g2.stroke();
      g2.fillStyle = '#e9ffef'; g2.font = '900 ' + Math.round(nh * 0.42) + 'px system-ui'; g2.textAlign = 'center'; g2.textBaseline = 'middle';
      g2.fillText('₪50', 0, 0); g2.restore();
    }
    if (notes > nShow) { g2.fillStyle = '#bff5cf'; g2.font = '800 ' + Math.round(R * 1.4) + 'px system-ui'; g2.textAlign = 'center'; g2.fillText('×' + notes, W / 2, R * 1.6); }
    // coins: a heap, newest coins drop in from above
    var k = 0;
    for (var row = 0; row < ROWS.length && k < coins; row++) {
      var cnt = ROWS[row], y = base - row * R * 1.55, x0 = W / 2 - (cnt - 1) * R * 1.05;
      for (var i = 0; i < cnt && k < coins; i++, k++) {
        var x = x0 + i * R * 2.1, born = coinBorn[k], yy = y;
        if (born) { var p = Math.min(1, (now - born) / 550); yy = -R * 2 + (y + R * 2) * easeOutBounce(p); if (p >= 1) delete coinBorn[k]; }
        coin(x, yy, R);
      }
    }
    // eaten coins: turn red, shrink and fly off
    coinGone = coinGone.filter(function (g) { return now - g.t < 800; });
    coinGone.forEach(function (g) {
      var p = (now - g.t) / 800, pos = coinPos(g.k, R, base);
      g2.save(); g2.globalAlpha = 1 - p; g2.translate(pos[0] + p * R * 3, pos[1] - p * R * 6); g2.scale(1 - p * 0.6, 1 - p * 0.6);
      coin(0, 0, R); g2.globalCompositeOperation = 'source-atop'; g2.fillStyle = 'rgba(230,40,60,' + (0.3 + p * 0.5) + ')';
      g2.beginPath(); g2.ellipse(0, 0, R * 1.1, R * 0.8, 0, 0, Math.PI * 2); g2.fill(); g2.restore();
    });
    if (S.sess.money < 0) { g2.globalAlpha = 0.5; g2.fillStyle = '#ff6b7d'; g2.font = '900 ' + Math.round(R * 2.2) + 'px system-ui'; g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.fillText('🐌', W / 2, base - R * 2); g2.globalAlpha = 1; }
    if (!coins && !notes) {
      g2.globalAlpha = 0.25; coin(W / 2, base, R); g2.globalAlpha = 1;
    }
  }
  function coinPos(k, R, base) {
    for (var row = 0; row < ROWS.length; row++) { if (k < ROWS[row]) break; k -= ROWS[row]; }
    var cnt = ROWS[Math.min(row, ROWS.length - 1)];
    return [W / 2 - (cnt - 1) * R * 1.05 + k * R * 2.1, base - row * R * 1.55];
  }
  function roundRect(x, y, w, h, r) { g2.beginPath(); g2.moveTo(x + r, y); g2.arcTo(x + w, y, x + w, y + h, r); g2.arcTo(x + w, y + h, x, y + h, r); g2.arcTo(x, y + h, x, y, r); g2.arcTo(x, y, x + w, y, r); g2.closePath(); }
  function coin(x, y, R) {
    g2.fillStyle = '#9a6a00'; g2.beginPath(); g2.ellipse(x, y + R * 0.18, R, R * 0.62, 0, 0, Math.PI * 2); g2.fill();
    var gr = g2.createLinearGradient(x - R, y - R, x + R, y + R); gr.addColorStop(0, '#fff2a0'); gr.addColorStop(0.5, '#ffcc33'); gr.addColorStop(1, '#d99a00');
    g2.fillStyle = gr; g2.beginPath(); g2.ellipse(x, y, R, R * 0.62, 0, 0, Math.PI * 2); g2.fill();
    g2.strokeStyle = 'rgba(140,90,0,.7)'; g2.lineWidth = Math.max(1, R * 0.08); g2.stroke();
    g2.fillStyle = '#9a6a00'; g2.font = '900 ' + Math.round(R * 0.8) + 'px system-ui'; g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.fillText('₪', x, y + R * 0.04);
  }
  function easeOutBounce(t) { var n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75; if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375; return n * (t -= 2.625 / d) * t + 0.984375; }

  function pop(text, small) {
    var d = document.createElement('div'); d.className = 'pop' + (small === true ? ' small' : small ? ' ' + small : ''); d.textContent = text;
    $('popWrap').appendChild(d); setTimeout(function () { d.remove(); }, 1700);
  }
  function bigPop(text, bad) {
    pop(text, bad ? 'loss' : false);
    var n = $('num'); n.classList.remove('bump'); void n.offsetWidth; n.classList.add('bump');
    var st = $('stage'); st.classList.remove('flash'); void st.offsetWidth; st.classList.add('flash');
  }

  // ---------- game loop ----------
  var overMs = 0, lastTick = Date.now(), lastSave = 0;
  var LINES = ['חסכת עוד חמישה שקלים, יפה!', 'יש! עוד חמישה שקלים בכיס.', 'קופה! עוד חמישה שקלים.', 'כל הכבוד, ממשיכים ככה.'];
  function tick() {
    var now = Date.now(), dtw = Math.min(1, (now - lastTick) / 1000); lastTick = now;
    if (sim) simStep(dtw);
    var dt = dtw * X, s = S.sess, cur = fresh() ? v : 0, c = S.cfg;
    var before = s.money, rate = 0, losing = false;
    if (crawlLoss(cur)) {
      var lr = lossRateAt(cur), kmc = cur * dt / 3600, loss = lr * dt / 3600;
      s.money -= loss; S.life = Math.max(0, S.life - loss);
      s.wasted = (s.wasted || 0) + kmc * (cons('gas', cur) - effCons()) / 100;
      rate = -lr; losing = true; s.last = now;
    } else if (cur >= minV() && cur < c.ref) {
      rate = rateAt(cur);
      if (rate > 0) {
        var km = cur * dt / 3600, gain = rate * dt / 3600;
        s.money += gain; S.life += gain; s.km += km;
        s.saved += km * (cons(c.type, c.ref) - cons(c.type, cur)) / 100;   // kWh or litres
      }
      s.last = now;
    } else if (cur >= c.ref) { rate = rateAt(cur); s.last = now; }
    // streak: moving between the type's floor (EV 15 / hybrid 20 / gas 30) and 90 builds it, more than 5 s above 90 breaks it, stopping pauses it
    if (cur > GOOD_V) { overMs += dt * 1000; if (overMs > STREAK_BREAK_MS && s.streakMs > 0) { if (s.streakMs >= 60000) pop('🔥 הרצף נשבר', true); s.streakMs = 0; } }
    else { overMs = 0; if (cur >= minV()) {
      var m0 = Math.floor(s.streakMs / 60000); s.streakMs += dt * 1000; var m1 = Math.floor(s.streakMs / 60000);
      if (m1 > m0 && m1 % 5 === 0) { pop('🔥 ' + m1 + " דק'", true); tink(); }
      if (s.streakMs > S.bestStreak) S.bestStreak = s.streakMs;
    } }
    // thresholds (down): a crawling gas car eats coins
    if (Math.floor(s.money) < Math.floor(before)) {
      var gone = Math.floor(before); if (gone >= 1) coinGone.push({ k: (gone - 1) % 50, t: now });
      if (Math.floor(s.money / 5) < Math.floor(before / 5)) { bigPop('−₪5', true); sadTone(); say('זחילה שורפת דלק. חמישה שקלים הלכו.'); }
      else { pop('−₪1', 'small loss'); sadTone(true); }
    }
    // thresholds (up)
    if (Math.floor(s.money) > Math.floor(before)) {
      var k = Math.floor(s.money) % 50; coinBorn[(k + 49) % 50] = now;
      if (Math.floor(s.money / 5) > Math.floor(before / 5)) {
        var five = Math.floor(s.money / 5) * 5;
        bigPop('+₪5'); kaching();
        say(five % 25 === 0 ? 'חסכת ' + five + ' שקלים בנסיעה הזו!' : LINES[Math.floor(Math.random() * LINES.length)]);
      } else { pop('+₪1', true); tink(); }
    }
    if (s.money > S.best) {
      if (!s.beatBest && s.bestAtStart >= 1) { s.beatBest = true; bigPop('🏆 שיא חדש!'); fanfare(); say('שיא חדש!'); }
      S.best = s.money;
    }
    paint(cur, rate, losing);
    if (now - lastSave > 3000) { lastSave = now; save(); }
  }

  function money(x, d) { return (x < 0 ? '−₪' : '₪') + Math.abs(x).toFixed(d == null ? 2 : d); }
  function shortMoney(x) { return x >= 1000 ? '₪' + Math.round(x).toLocaleString('en-US') : x >= 100 ? '₪' + Math.round(x) : '₪' + x.toFixed(1); }
  function L(t) { return '\u2066' + t + '\u2069'; }   // keep "+₪4.1" in LTR order inside Hebrew text
  var lastPaint = {};
  function txt(id, t) { if (lastPaint[id] !== t) { lastPaint[id] = t; $(id).textContent = t; } }
  function paint(cur, rate, losing) {
    var s = S.sess, c = S.cfg;
    txt('num', money(s.money)); $('num').classList.toggle('loss', !!losing || s.money < 0);
    var st, cls;
    if (!fresh() && !sim) { st = src ? 'אין אות GPS' : 'מחפש GPS…'; cls = 'idle'; }
    else if (losing) { st = '🐌 זחילה · שורף דלק'; cls = 'bad'; }
    else if (cur < minV() || (cur < GOOD_V && rate <= 0.005)) { st = cur < 3 ? 'עומד · המונה ממתין' : 'נסיעה איטית · אין חיסכון'; cls = 'idle'; }
    else if (cur <= GOOD_V) { st = '💚 חוסך!'; cls = 'save'; }
    else if (cur < c.ref) { st = c.type === 'gas' ? 'אל תעבור 90 · חוסך פחות' : 'מתחת ל־90 = יותר כסף'; cls = c.type === 'gas' ? 'warn' : 'ok'; }
    else { st = 'מעל ' + c.ref + ' · מפסיד'; cls = 'bad'; }
    var e = $('state'); if (e.className !== 'state ' + cls) e.className = 'state ' + cls; txt('state', st);
    var rEl = $('rate');
    if (losing) { txt('rate', L('−' + money(-rate, 1)) + ' לשעה'); rEl.classList.add('neg'); }
    else if (rate > 0.005 && cur >= minV()) { txt('rate', L('+' + money(rate, 1)) + ' לשעה'); rEl.classList.remove('neg'); }
    else if (rate < -0.005 && cur >= c.ref) { txt('rate', L('−' + money(-rate, 1)) + ' לשעה'); rEl.classList.add('neg'); }
    else { txt('rate', L('+₪0') + ' לשעה'); rEl.classList.remove('neg'); }
    txt('spd', (fresh() || sim ? Math.round(cur) : '—') + ' קמ"ש');
    var ev = $('ev');
    if (c.type === 'ev') {
      ev.classList.remove('hidden');
      var pct = s.saved / c.bat * 100, rangeKm = s.saved / cons('ev', GOOD_V) * 100;
      txt('ev', '🔋 ' + L('+' + pct.toFixed(1) + '%') + ' סוללה · ' + L('+' + Math.round(rangeKm)) + ' ק"מ טווח');
    } else if (c.type === 'hybrid' || c.type === 'gas') {
      ev.classList.remove('hidden'); txt('ev', '⛽ ' + s.saved.toFixed(2) + ' ליטר נחסכו' + (s.wasted > 0.005 ? ' · 🐌 ' + s.wasted.toFixed(2) + ' נשרפו בזחילה' : ''));
    }
    var mins = Math.floor(s.streakMs / 60000);
    txt('streak', String(mins)); $('streak').parentNode.classList.toggle('hot', mins >= 5);
    txt('best', shortMoney(S.best)); txt('life', shortMoney(S.life));
    drawPile(Date.now());
  }

  // ---------- screens ----------
  function show(id) {
    ['game', 'settings', 'info'].forEach(function (x) { $(x).classList.toggle('hidden', x !== id); });
    window.scrollTo(0, 0);
    if (id === 'game') { setTimeout(function () { sizeCanvas(); drawPile(Date.now()); }, 30); }
    if (id === 'settings') paintSettings();
    if (id === 'info') paintInfo();
  }
  $('homeBtn').onclick = function () { save(); location.href = '/'; };
  $('setBtn').onclick = function () { show($('settings').classList.contains('hidden') ? 'settings' : 'game'); };
  $('infoBtn').onclick = function () { show($('info').classList.contains('hidden') ? 'info' : 'game'); };
  $('setDone').onclick = $('infoDone').onclick = function () { save(); show('game'); };
  $('simBtn').onclick = function () { setSim(!sim); };
  var newArm = 0;
  $('newBtn').onclick = function () {
    if (Date.now() - newArm > 3000) { newArm = Date.now(); this.textContent = 'לחץ שוב לאישור'; var b = this; setTimeout(function () { b.textContent = '↺ נסיעה חדשה'; }, 3000); return; }
    newArm = 0; this.textContent = '↺ נסיעה חדשה';
    S.sess = newSess(S.best); coinBorn = {}; save(); toast('נסיעה חדשה התחילה');
  };

  function segBind(id, get, set) {
    var el = $(id);
    el.addEventListener('click', function (e) { var b = e.target.closest('button[data-v]'); if (!b) return; set(b.dataset.v); save(); paintSettings(); });
    el._get = get;
  }
  segBind('segType', function () { return S.cfg.type; }, function (x) { S.cfg.type = x; });
  segBind('segCharge', function () { return S.cfg.charge; }, function (x) { S.cfg.charge = x; });
  segBind('segRef', function () { return String(S.cfg.ref); }, function (x) { S.cfg.ref = +x; });
  segBind('segSound', function () { return String(S.cfg.sound); }, function (x) { S.cfg.sound = +x; if (+x) kaching(); });
  segBind('segVoice', function () { return String(S.cfg.voice); }, function (x) { S.cfg.voice = +x; if (+x) say('חסכת חמישה שקלים, יפה!'); });
  function stepBind(id, fn) { $(id).addEventListener('click', function (e) { var b = e.target.closest('button[data-d]'); if (!b) return; fn(+b.dataset.d); save(); paintSettings(); }); }
  stepBind('rowKwh', function (d) { var k = S.cfg.charge; S.cfg.kwh[k] = Math.max(0.05, Math.min(5, Math.round((S.cfg.kwh[k] + d) * 100) / 100)); });
  stepBind('rowFuel', function (d) { S.cfg.fuel = Math.max(3, Math.min(15, Math.round((S.cfg.fuel + d) * 100) / 100)); });
  stepBind('rowBat', function (d) { S.cfg.bat = Math.max(20, Math.min(120, S.cfg.bat + d)); });
  $('resetPrices').onclick = function () { S.cfg.kwh = Object.assign({}, DEF.kwh); S.cfg.fuel = DEF.fuel; save(); paintSettings(); toast('המחירים חזרו לברירת המחדל'); };
  var resetArm = 0;
  $('resetAll').onclick = function () {
    if (Date.now() - resetArm > 3000) { resetArm = Date.now(); toast('לחץ שוב כדי לאפס שיאים וסה"כ'); return; }
    S.best = 0; S.life = 0; S.bestStreak = 0; S.sess = newSess(0); coinBorn = {}; save(); toast('השיאים והסה"כ אופסו');
  };
  function paintSettings() {
    ['segType', 'segCharge', 'segRef', 'segSound', 'segVoice'].forEach(function (id) {
      var cur = $(id)._get(); $(id).querySelectorAll('button[data-v]').forEach(function (b) { b.classList.toggle('on', b.dataset.v === cur); });
    });
    var ev = S.cfg.type === 'ev';
    ['rowCharge', 'rowKwh', 'rowBat'].forEach(function (id) { $(id).classList.toggle('hidden', !ev); });
    $('rowFuel').classList.toggle('hidden', ev);
    $('kwhVal').textContent = '₪' + S.cfg.kwh[S.cfg.charge].toFixed(2);
    $('batVal').textContent = S.cfg.bat + ' kWh';
    $('fuelVal').textContent = '₪' + S.cfg.fuel.toFixed(2);
  }
  function paintInfo() {
    var c = S.cfg, u = CURVES[c.type].unit;
    $('iRef').textContent = $('iRef2').textContent = c.ref;
    $('iType').textContent = c.type === 'ev'
      ? 'חשמלי: ההתנגדות של האוויר גדלה בריבוע המהירות, ובחשמלי אין הפסדי מנוע בסרק, לכן הצריכה ממשיכה לרדת עד כ־20–30 קמ"ש. גם נסיעה איטית בעיר חוסכת, והחיסכון נספר כבר מ־15 קמ"ש. בזחילה ממש הצריכה עולה מעט בגלל המזגן והמערכות. ' +
        (c.charge === 'home' ? 'בטעינה ביתית נוספים כ־10% הפסדי טעינה למחיר.' : '')
      : c.type === 'hybrid'
        ? 'היברידי: בעיר ובמהירות בינונית המנוע החשמלי והבלימה המתחדשת עושים חלק מהעבודה, ולכן הצריכה נמוכה כבר מ־20 קמ"ש. בכביש מהיר המנוע בעיקר נלחם ברוח.'
        : 'בנזין: מעל 90 הצריכה קופצת בגלל התנגדות האוויר. מתחת ל־90 העקומה כמעט שטוחה, כי המנוע פחות יעיל בסל"ד נמוך. בזחילה, 3–20 קמ"ש, המנוע שורף דלק כמעט כמו בסרק, ולכן המונה יורד: ההפסד מחושב מול הצריכה היעילה ביותר של המנוע (בין 50 ל־90 קמ"ש). המסר: לא לעבור 90, ולא לזחול.';
    var sp = c.type === 'gas' ? [5, 10, 15, 30, 50, 90, 110, 120, 130] : [20, 30, 40, 70, 90, 110, 120, 130];
    $('iFloor').textContent = c.type === 'gas'
      ? 'החיסכון נספר מ־20 קמ"ש ועד מהירות ההשוואה. בזחילה, 3–20 קמ"ש, המונה יורד ומטבעות נאכלים. בעצירה מלאה המונה ממתין. מעל מהירות ההשוואה המונה לא יורד, אבל הרצף נשבר.'
      : 'החיסכון נספר מ־' + minV() + ' קמ"ש ועד מהירות ההשוואה. מתחת לזה ובעצירה המונה ממתין. מעל מהירות ההשוואה המונה לא יורד, אבל הרצף נשבר.';
    var h = '<tr><th>קמ"ש</th>' + sp.map(function (s) { return '<th>' + s + '</th>'; }).join('') + '</tr>';
    h += '<tr><th>' + u + '/100 ק"מ</th>' + sp.map(function (s) { return '<td' + (s === GOOD_V ? ' class="hl"' : '') + '>' + cons(c.type, s).toFixed(1) + '</td>'; }).join('') + '</tr>';
    function cell(sp, perHour) {
      var x;
      if (crawlLoss(sp)) x = -(cons('gas', sp) - effCons()) * unitPrice() * (perHour ? sp / 100 : 1);
      else if (sp < minV()) x = 0;
      else { x = (cons(c.type, c.ref) - cons(c.type, sp)) * unitPrice() * (perHour ? sp / 100 : 1); if (sp < c.ref && x < 0) x = 0; }
      var cls = sp === GOOD_V ? ' class="hl"' : x < -0.05 ? ' class="neg"' : '';
      return '<td dir="ltr"' + cls + '>' + (x > 0.05 ? '+' + x.toFixed(1) : x < -0.05 ? '−' + (-x).toFixed(1) : '0') + '</td>';
    }
    h += '<tr><th>₪ ל־100 ק"מ</th>' + sp.map(function (x) { return cell(x, false); }).join('') + '</tr>';
    h += '<tr><th>₪ לשעה</th>' + sp.map(function (x) { return cell(x, true); }).join('') + '</tr>';
    $('curve').innerHTML = h;
    $('iPrices').textContent = 'מחירי ברירת מחדל: בנזין 95 בשירות עצמי ₪7.61 לליטר (משרד האנרגיה, דצמבר 2026). חשמל ביתי ₪0.64 לקוט"ש (תעריף ביתי של רשות החשמל, יולי 2026). טעינה ציבורית מהירה כ־₪2.75 לקוט"ש. אפשר לשנות בהגדרות.';
  }
  var toastT = null;
  function toast(t) { var e = $('toast'); e.textContent = t; e.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(function () { e.classList.add('hidden'); }, 2600); }

  window.addEventListener('resize', function () { sizeCanvas(); });
  document.addEventListener('visibilitychange', function () { if (document.hidden) save(); });
  window.addEventListener('pagehide', save);
  if (sim) { $('simBtn').classList.add('on'); simT0 = Date.now(); }
  sizeCanvas(); paintChip(); paint(0, 0);
  setInterval(tick, 200);
  setInterval(paintChip, 2000);
  window.__money = { S: S, cons: cons, rateAt: rateAt, setSpeed: function (k) { v = k; lastFresh = Date.now(); src = src || 'test'; } };
})();
