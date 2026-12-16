/* 🌈 ויזואלייזר (2.35) – ויזואליזציה חיה למוזיקה, 4 סגנונות, שני מקורות צליל.
   מקורות:
   - «מוזיקה בטלפון» (media): רק באפליקציה 2.35+. ה-WebView לא יכול לשמוע אפליקציות אחרות, לכן האפליקציה קוראת את פלט הצליל
     של הטלפון (android.media.audiofx.Visualizer על session 0) ושולחת פריימים: window.__aaViz(freqB64, waveB64, rate, src).
   - «מיקרופון» (mic): באפליקציה 2.35+ – מיקרופון נייטיב (בלי מצב שיחה, כדי לא להשתיק את המוזיקה ברכב);
     בדפדפן / גרסה ישנה – getUserMedia + Web Audio AnalyserNode.
   שני המקורות מגיעים לאותו צינור: bytes של ספקטרום (0..255, dB) + צורת גל (128 = שקט) -> 64 פסים לוגריתמיים + גל מנורמל.
   גשר: AACar.vizStart('media'|'mic') -> {ok,error?}; vizStop(); vizPing() כל 1.5 ש׳; vizState(); vizAskMic(); אירועי מצב: window.__aaVizSt({st,src,error}).
   נשמר במכשיר: carhub.vizStyle (bars|wave|radial|particles), carhub.vizSrc (media|mic). */
(function () {
  'use strict';
  var STYLES = ['bars', 'wave', 'radial', 'particles'];
  var K_STYLE = 'carhub.vizStyle', K_SRC = 'carhub.vizSrc';
  var NB = 64, NW = 256;
  var A = window.AACar;
  var hasNative = !!(A && typeof A.vizStart === 'function');
  var inApp = !!A;

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  var style = lsGet(K_STYLE); if (STYLES.indexOf(style) < 0) style = 'bars';
  var src = lsGet(K_SRC); if (src !== 'media' && src !== 'mic') src = hasNative ? 'media' : 'mic';

  // ---------- DOM ----------
  var cv = document.getElementById('cv'), g = cv.getContext('2d', { alpha: false });
  var msgEl = document.getElementById('msg'), msgT = document.getElementById('msgT'), msgB = document.getElementById('msgBtns');
  var tagEl = document.getElementById('srcTag');
  var W = 0, H = 0, DPR = 1;
  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 1.5);
    W = Math.max(1, Math.round(innerWidth * DPR)); H = Math.max(1, Math.round(innerHeight * DPR));
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; g.fillStyle = '#05060c'; g.fillRect(0, 0, W, H); }
  }
  addEventListener('resize', resize); resize();

  function showMsg(text, btns, sub) {
    msgT.innerHTML = '';
    msgT.appendChild(document.createTextNode(text));
    if (sub) { var s = document.createElement('small'); s.textContent = sub; msgT.appendChild(s); }
    msgB.innerHTML = '';
    (btns || []).forEach(function (b) {
      var e = document.createElement('button'); e.className = 'btn'; e.textContent = b[0];
      e.addEventListener('click', function (ev) { ev.stopPropagation(); b[1](); }); msgB.appendChild(e);
    });
    msgEl.classList.remove('hidden'); wake();
  }
  function hideMsg() { msgEl.classList.add('hidden'); }
  var msgKind = '';
  function setMsg(kind, text, btns, sub) { msgKind = kind; showMsg(text, btns, sub); }
  function clearMsg(kind) { if (!kind || msgKind === kind) { msgKind = ''; hideMsg(); } }

  // ---------- data pipeline ----------
  var raw = new Float32Array(NB), agc = 0.3, bandT = new Float32Array(NB), band = new Float32Array(NB), peak = new Float32Array(NB);
  var waveT = new Float32Array(NW), wave = new Float32Array(NW);
  var energy = 0, bass = 0, bassAvg = 0.15, beat = 0, lastBeat = 0, waveGain = 1;
  var lastFrame = 0, gotFrames = 0, quietSince = 0;
  var edges = null, edgesKey = '';
  function bandEdges(n, rate) {
    var key = n + ':' + rate; if (key === edgesKey) return edges;
    var ny = rate / 2, lo = 40, hi = Math.min(16000, ny * 0.95), e = new Int32Array(NB + 1);
    for (var i = 0; i <= NB; i++) {
      var f = lo * Math.pow(hi / lo, i / NB);
      e[i] = Math.min(n - 1, Math.max(1, Math.round(f / ny * n)));
    }
    for (var j = 1; j <= NB; j++) if (e[j] <= e[j - 1]) e[j] = Math.min(n, e[j - 1] + 1);
    edges = e; edgesKey = key; return e;
  }
  function ingest(fb, nb, rate, wb, nw) {
    var e = bandEdges(nb, rate), sum = 0, fmax = 0;
    for (var i = 0; i < NB; i++) {
      var a = e[i], b = Math.max(a + 1, e[i + 1]), m = 0;
      for (var k = a; k < b && k < nb; k++) if (fb[k] > m) m = fb[k];
      var v = Math.pow(m / 255, 1.5) * (0.8 + 0.45 * i / NB);   // קונטרסט + הגבהה קלה לגבוהים
      raw[i] = v; if (v > fmax) fmax = v;
    }
    // AGC: כל טלפון/מיקרופון נותן עוצמה אחרת – מנרמלים לשיא האחרון (דעיכה של כמה שניות), עם רצפה כדי שרעש שקט לא יתנפח
    var nowT = performance.now(), dts = lastFrame ? Math.min(0.5, (nowT - lastFrame) / 1000) : 0.05;
    agc = Math.max(fmax, agc * Math.pow(0.88, dts), 0.12);
    for (var i2 = 0; i2 < NB; i2++) { bandT[i2] = Math.min(1, raw[i2] / agc * 0.95); sum += bandT[i2]; }
    var pk = 0.02;
    for (var j = 0; j < NW; j++) { var s = (wb[Math.floor(j * nw / NW)] - 128) / 128; waveT[j] = s; if (Math.abs(s) > pk) pk = Math.abs(s); }
    waveGain += ((0.85 / pk) - waveGain) * (0.85 / pk < waveGain ? 0.5 : 0.04);   // AGC לגל: שקט -> מוגדל, רועש -> מוקטן מהר
    waveGain = Math.min(waveGain, 12);
    lastFrame = performance.now(); gotFrames++;
    var en = fmax;
    if (en > 0.02) { quietSince = 0; clearMsg('quiet'); } else if (!quietSince) quietSince = lastFrame;
  }
  function b64(s) { var bin = atob(s), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  window.__aaViz = function (f, w, rate, s) {
    if (!running || s !== src || mode !== 'native') return;
    try { var fb = b64(f), wb = b64(w); ingest(fb, fb.length, rate || 44100, wb, wb.length); } catch (e) {}
  };

  // ---------- sources ----------
  var running = false, mode = '', pingT = 0, permPoll = 0, ac = null, an = null, stream = null, fbuf = null, wbuf = null;
  function stopAll() {
    running = false; mode = ''; agc = 0.3;
    clearInterval(pingT); clearInterval(permPoll); pingT = permPoll = 0;
    if (hasNative) try { A.vizStop(); } catch (e) {}
    if (stream) { try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} stream = null; }
    if (ac) { try { ac.close(); } catch (e) {} ac = null; an = null; }
    gotFrames = 0; quietSince = 0;
  }
  function start() {
    stopAll(); clearMsg();
    tag();
    if (src === 'media') {
      if (hasNative) return nativeStart('media');
      if (inApp) return setMsg('old', 'מצב «מוזיקה בטלפון» דורש את גרסה 2.35 של האפליקציה.',
        [['🎙️ עבור למיקרופון', function () { setSrc('mic'); }], ['📱 לעדכון', openSite]], 'הכפתור «לעדכון» פותח את דף ההורדה בטלפון');
      return setMsg('web', 'מצב «מוזיקה בטלפון» עובד רק באפליקציית Car Hub באנדרואיד.',
        [['🎙️ עבור למיקרופון', function () { setSrc('mic'); }]]);
    }
    if (hasNative) return nativeStart('mic');
    webMic();
  }
  function openSite() {
    try { if (A && typeof A.openOnPhone === 'function') { A.openOnPhone('https://car-hub-il.vercel.app/download/'); return; } } catch (e) {}
    location.href = '/download/';
  }
  function nativeStart(s) {
    var r = {};
    try { r = JSON.parse(A.vizStart(s) || '{}'); } catch (e) { r = { ok: false, error: 'fail' }; }
    if (!r.ok) {
      if (r.error === 'permission') {
        setMsg('perm', s === 'media' ? 'כדי לקרוא את המוזיקה שמתנגנת בטלפון צריך הרשאת מיקרופון (אנדרואיד דורש אותה גם לזה).' : 'צריך הרשאת מיקרופון.',
          [['🎙️ אשר בטלפון', function () { try { A.vizAskMic(); } catch (e) {} setMsg('perm', 'אשרו את ההרשאה במסך הטלפון…'); }]]);
        clearInterval(permPoll);
        permPoll = setInterval(function () {
          try { if (JSON.parse(A.vizState() || '{}').mic) { clearInterval(permPoll); permPoll = 0; start(); } } catch (e) {}
        }, 1500);
        return;
      }
      return setMsg('err', 'לא הצלחנו להפעיל את הצליל.', [['נסה שוב', start]]);
    }
    running = true; mode = 'native';
    pingT = setInterval(function () { try { A.vizPing(); } catch (e) {} }, 1500);
  }
  window.__aaVizSt = function (j) {
    if (!j || j.src && j.src !== src) return;
    if (j.st === 'err') {
      running = false; mode = ''; clearInterval(pingT);
      if (j.error === 'unavailable') setMsg('err', 'הטלפון לא מאפשר לקרוא את המוזיקה שמתנגנת.', [['🎙️ עבור למיקרופון', function () { setSrc('mic'); }], ['נסה שוב', start]], 'במצב מיקרופון הוויזואלייזר שומע את הרמקולים של הרכב');
      else if (j.error === 'mic-busy') setMsg('err', 'המיקרופון תפוס כרגע באפליקציה אחרת.', [['נסה שוב', start]]);
      else setMsg('err', 'לא הצלחנו להפעיל את הצליל.', [['נסה שוב', start]]);
    }
  };
  function webMic() {
    var md = navigator.mediaDevices;
    if (!md || !md.getUserMedia || !(window.AudioContext || window.webkitAudioContext)) return setMsg('err', 'המכשיר הזה לא תומך במיקרופון בדף.');
    setMsg('wait', 'מבקש גישה למיקרופון…');
    md.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }).then(function (s) {
      if (src !== 'mic') { s.getTracks().forEach(function (t) { t.stop(); }); return; }
      stream = s;
      var AC = window.AudioContext || window.webkitAudioContext;
      ac = new AC();
      an = ac.createAnalyser(); an.fftSize = 2048; an.smoothingTimeConstant = 0.6; an.minDecibels = -90; an.maxDecibels = -20;
      ac.createMediaStreamSource(s).connect(an);   // לא מחובר ליציאה – רק מנתחים
      if (ac.state === 'suspended') ac.resume().catch(function () {});
      fbuf = new Uint8Array(an.frequencyBinCount); wbuf = new Uint8Array(an.fftSize);
      running = true; mode = 'web'; clearMsg('wait');
      if (inApp && !hasNative) setMsg('oldmic', 'בגרסה הזו של האפליקציה המיקרופון עלול להנמיך את המוזיקה ברכב.', [['המשך', function () { clearMsg(); }], ['📱 לעדכון', openSite]], 'בגרסה 2.35 זה לא קורה');
    }).catch(function (e) {
      var n = e && e.name;
      setMsg('err', n === 'NotAllowedError' || n === 'SecurityError' ? 'לא ניתנה הרשאה למיקרופון.' : 'לא נמצא מיקרופון זמין.', [['נסה שוב', start]]);
    });
  }
  function pullWeb() {
    if (mode !== 'web' || !an) return;
    an.getByteFrequencyData(fbuf); an.getByteTimeDomainData(wbuf);
    ingest(fbuf, fbuf.length, ac.sampleRate, wbuf, wbuf.length);
  }

  // ---------- UI ----------
  function tag() { tagEl.textContent = src === 'media' ? '🎵 מוזיקה מהטלפון' : '🎙️ מיקרופון'; }
  function paintUi() {
    document.querySelectorAll('[data-src]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-src') === src); });
    document.querySelectorAll('[data-style]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-style') === style); });
  }
  function setStyle(s) { if (STYLES.indexOf(s) < 0) return; style = s; lsSet(K_STYLE, s); paintUi(); parts.length = 0; wake(); }
  function setSrc(s) { if (s !== 'media' && s !== 'mic') return; src = s; lsSet(K_SRC, s); paintUi(); start(); wake(); }
  document.querySelectorAll('[data-src]').forEach(function (b) { b.addEventListener('click', function (e) { e.stopPropagation(); setSrc(b.getAttribute('data-src')); }); });
  document.querySelectorAll('[data-style]').forEach(function (b) { b.addEventListener('click', function (e) { e.stopPropagation(); setStyle(b.getAttribute('data-style')); }); });
  document.getElementById('home').addEventListener('click', function () { stopAll(); location.href = '/'; });
  var fsOn = false;
  document.getElementById('fsBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    fsOn = window.CarHubFS ? CarHubFS.request(!CarHubFS.isOn()) && CarHubFS.isOn() : false;
    document.body.classList.add('idle');
  });
  if (window.CarHubFS) CarHubFS.register({ enter: function () { document.body.classList.add('idle'); }, exit: function () { wake(); } });
  var idleT = 0;
  function wake() {
    document.body.classList.remove('idle'); clearTimeout(idleT);
    idleT = setTimeout(function () { if (msgEl.classList.contains('hidden')) document.body.classList.add('idle'); else wake(); }, 5000);
  }
  cv.addEventListener('click', function () { if (document.body.classList.contains('idle')) wake(); else { clearTimeout(idleT); document.body.classList.add('idle'); } });
  document.addEventListener('visibilitychange', function () { if (document.hidden) stopAll(); else start(); });
  addEventListener('pagehide', stopAll);

  // ---------- rendering ----------
  var hue = 200, t0 = performance.now(), lastT = t0, parts = [], rings = [];
  function smooth(dt) {
    var now = performance.now();
    var stale = !running || now - lastFrame > 600;
    var up = Math.min(1, dt * 22), down = Math.min(1, dt * (mode === 'web' ? 9 : 6));
    var sum = 0;
    for (var i = 0; i < NB; i++) {
      var tg = stale ? 0 : bandT[i];
      // «נשימה» עדינה כשאין צליל, כדי שהמסך לא יהיה מת
      var idle = 0.035 + 0.025 * Math.sin(now / 900 + i * 0.35);
      tg = Math.max(tg, idle);
      band[i] += (tg - band[i]) * (tg > band[i] ? up : down);
      peak[i] = Math.max(band[i], peak[i] - dt * 0.35);
      sum += band[i];
    }
    var wk = Math.min(1, dt * 18);
    for (var j = 0; j < NW; j++) {
      var wt = stale ? Math.sin(j / NW * Math.PI * 4 + now / 500) * 0.04 : Math.max(-1, Math.min(1, waveT[j] * waveGain));
      wave[j] += (wt - wave[j]) * wk;
    }
    energy = sum / NB;
    bass = (band[0] + band[1] + band[2] + band[3] + band[4] + band[5]) / 6;
    bassAvg += (bass - bassAvg) * Math.min(1, dt * 1.5);
    beat = Math.max(0, beat - dt * 3);
    if (bass > bassAvg * 1.3 && bass > 0.22 && now - lastBeat > 260) { beat = 1; lastBeat = now; onBeat(); }
    if (running && quietSince && now - quietSince > 6000 && !msgKind) {
      setMsg('quiet', src === 'media' ? 'לא מגיע צליל מהמוזיקה בטלפון.' : 'שקט מסביב… הגבירו את המוזיקה.',
        src === 'media' ? [['🎙️ עבור למיקרופון', function () { setSrc('mic'); }]] : null,
        src === 'media' ? 'הפעילו שיר. אם הוא מתנגן ועדיין שקט – יש טלפונים שלא מאפשרים לקרוא צליל שיוצא לרכב; אז מצב מיקרופון יעבוד.' : '');
    }
  }
  function onBeat() {
    if (style === 'radial' || style === 'particles') rings.push({ r: 0, a: 1 });
    if (style === 'particles') for (var i = 0; i < 26; i++) spawn(1.8);
  }
  function col(h, s, l, a) { return 'hsla(' + (h % 360) + ',' + s + '%,' + l + '%,' + a + ')'; }
  function fade(a) { g.globalCompositeOperation = 'source-over'; g.fillStyle = 'rgba(5,6,12,' + a + ')'; g.fillRect(0, 0, W, H); }
  function glowBg() {
    var r = Math.max(W, H) * (0.45 + bass * 0.35);
    var gr = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, r);
    gr.addColorStop(0, col(hue + 40, 80, 18 + beat * 10, 0.55)); gr.addColorStop(1, 'rgba(5,6,12,0)');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
  }

  function drawBars() {
    fade(1); glowBg();
    var n = 48, cx = W / 2, mid = H * 0.56, gap = W / (n * 2) * 0.22, bw = W / (n * 2) - gap, maxH = H * 0.44;
    g.globalCompositeOperation = 'lighter';
    for (var i = 0; i < n; i++) {
      var bi = Math.floor(i * NB / n), v = band[bi], pv = peak[bi];
      var h = Math.max(2 * DPR, v * maxH), hh = hue + i * 4.5;
      var xs = [cx + i * (bw + gap) + gap / 2, cx - (i + 1) * (bw + gap) + gap / 2];
      for (var s = 0; s < 2; s++) {
        var x = xs[s];
        g.fillStyle = col(hh, 95, 48 + v * 22, 0.9); g.fillRect(x, mid - h, bw, h);
        g.fillStyle = col(hh, 95, 55, 0.22); g.fillRect(x, mid + 3 * DPR, bw, h * 0.55);   // השתקפות
        g.fillStyle = col(hh + 30, 100, 80, 0.95); g.fillRect(x, mid - pv * maxH - 5 * DPR, bw, 3 * DPR);   // כובע שיא
      }
    }
    g.fillStyle = col(hue, 90, 70, 0.35 + energy); g.fillRect(0, mid, W, 1.5 * DPR);
  }

  function wavePath(amp, yc, phase, mirror) {
    g.beginPath();
    for (var j = 0; j < NW; j++) {
      var x = j / (NW - 1) * W, v = wave[(j + phase) % NW] * (mirror ? -1 : 1);
      var env = Math.sin(j / (NW - 1) * Math.PI);   // קצוות רגועים
      var y = yc + v * amp * (0.35 + 0.65 * env);
      if (j) g.lineTo(x, y); else g.moveTo(x, y);
    }
  }
  function drawWave() {
    fade(0.28);
    // «הרים» של הספקטרום בתחתית
    var gr = g.createLinearGradient(0, H, 0, H * 0.5);
    gr.addColorStop(0, col(hue + 60, 85, 38, 0.32)); gr.addColorStop(1, col(hue + 120, 90, 45, 0));
    g.fillStyle = gr; g.beginPath(); g.moveTo(0, H);
    for (var i = 0; i < NB; i++) {
      var x = i / (NB - 1) * W, y = H - band[i] * H * 0.42 - 2;
      g.lineTo(x, y);
    }
    g.lineTo(W, H); g.closePath(); g.fill();
    g.globalCompositeOperation = 'lighter';
    var yc = H * 0.5, amp = H * 0.32;
    g.lineJoin = 'round';
    g.lineWidth = 9 * DPR; g.strokeStyle = col(hue, 100, 55, 0.16); wavePath(amp, yc, 0); g.stroke();
    g.lineWidth = 3.2 * DPR; g.strokeStyle = col(hue, 100, 65, 0.95); wavePath(amp, yc, 0); g.stroke();
    g.lineWidth = 2 * DPR; g.strokeStyle = col(hue + 120, 100, 62, 0.55); wavePath(amp * 0.7, yc, 20, true); g.stroke();
    g.lineWidth = 1.5 * DPR; g.strokeStyle = col(hue + 240, 100, 70, 0.4); wavePath(amp * 1.15, yc, 45); g.stroke();
  }

  function drawRadial(now) {
    fade(0.35); glowBg();
    g.globalCompositeOperation = 'lighter';
    var cx = W / 2, cy = H / 2, m = Math.min(W, H), R0 = m * (0.17 + bass * 0.06 + beat * 0.02), RM = m * 0.3;
    var rot = now / 6000, n = NB * 2;
    g.lineCap = 'round'; g.lineWidth = Math.max(2, m * 0.008);
    for (var i = 0; i < n; i++) {
      var bi = i < NB ? i : n - 1 - i, v = band[bi];
      var a = rot + i / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), r2 = R0 + 4 * DPR + v * RM;
      g.strokeStyle = col(hue + i * 360 / n, 95, 50 + v * 25, 0.9);
      g.beginPath(); g.moveTo(cx + c * R0, cy + s * R0); g.lineTo(cx + c * r2, cy + s * r2); g.stroke();
    }
    // טבעת גל
    g.lineWidth = 2.2 * DPR; g.strokeStyle = col(hue + 180, 100, 70, 0.75); g.beginPath();
    for (var j = 0; j <= NW; j++) {
      var aa = -rot * 1.5 + j / NW * Math.PI * 2, rr = R0 * 0.82 + wave[j % NW] * R0 * 0.22;
      var x = cx + Math.cos(aa) * rr, y = cy + Math.sin(aa) * rr;
      if (j) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.stroke();
    var gr = g.createRadialGradient(cx, cy, 0, cx, cy, R0 * 0.75);
    gr.addColorStop(0, col(hue + 200, 100, 75, 0.35 + beat * 0.4)); gr.addColorStop(1, col(hue + 200, 100, 50, 0));
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R0 * 0.75, 0, Math.PI * 2); g.fill();
    drawRings(cx, cy, R0, m);
  }
  function drawRings(cx, cy, R0, m) {
    for (var k = rings.length - 1; k >= 0; k--) {
      var q = rings[k]; q.r += m * 0.012; q.a -= 0.025;
      if (q.a <= 0) { rings.splice(k, 1); continue; }
      g.lineWidth = 3 * DPR * q.a; g.strokeStyle = col(hue + 90, 100, 70, q.a * 0.6);
      g.beginPath(); g.arc(cx, cy, R0 + q.r, 0, Math.PI * 2); g.stroke();
    }
    if (rings.length > 8) rings.splice(0, rings.length - 8);
  }

  var MAXP = 360;
  function spawn(boost) {
    if (parts.length >= MAXP) return;
    var a = Math.random() * Math.PI * 2, bi = Math.floor(Math.random() * NB), m = Math.min(W, H);
    var sp = (0.4 + Math.random() * 1.2 + energy * 3) * (boost || 1) * m * 0.004;
    parts.push({ x: W / 2 + Math.cos(a) * m * 0.05, y: H / 2 + Math.sin(a) * m * 0.05, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      life: 1, h: hue + bi * 4, s: (1.5 + Math.random() * 2.5 + band[bi] * 4) * DPR });
  }
  function drawParticles() {
    fade(0.22);
    g.globalCompositeOperation = 'lighter';
    var cx = W / 2, cy = H / 2, m = Math.min(W, H);
    var want = Math.floor(energy * 14 + (running ? 1 : 0.3));
    for (var i = 0; i < want; i++) spawn(1);
    var swirl = 0.012 + energy * 0.02;
    for (var k = parts.length - 1; k >= 0; k--) {
      var p = parts[k];
      var dx = p.x - cx, dy = p.y - cy;
      p.vx += -dy * swirl * 0.01; p.vy += dx * swirl * 0.01;   // מערבולת קלה
      p.vx *= 1.004 + energy * 0.01; p.vy *= 1.004 + energy * 0.01;
      p.x += p.vx; p.y += p.vy; p.life -= 0.009;
      if (p.life <= 0 || p.x < -20 || p.x > W + 20 || p.y < -20 || p.y > H + 20) { parts.splice(k, 1); continue; }
      g.fillStyle = col(p.h, 100, 62, p.life * 0.9);
      var sz = p.s * (0.6 + p.life * 0.6);
      g.fillRect(p.x - sz / 2, p.y - sz / 2, sz, sz);
    }
    var R = m * (0.06 + bass * 0.1 + beat * 0.04);
    var gr = g.createRadialGradient(cx, cy, 0, cx, cy, R * 2.2);
    gr.addColorStop(0, col(hue + 30, 100, 80, 0.75)); gr.addColorStop(0.4, col(hue + 60, 100, 55, 0.35)); gr.addColorStop(1, col(hue, 100, 40, 0));
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R * 2.2, 0, Math.PI * 2); g.fill();
    drawRings(cx, cy, R, m);
  }

  var frameN = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    if (document.hidden) return;
    var dt = Math.min(0.1, (now - lastT) / 1000); lastT = now; frameN++;
    resize();
    pullWeb();
    smooth(dt);
    hue = (hue + dt * (10 + energy * 40)) % 360;
    g.save();
    if (style === 'bars') drawBars(); else if (style === 'wave') drawWave(); else if (style === 'radial') drawRadial(now); else drawParticles();
    g.restore();
  }

  paintUi(); tag(); wake(); start();
  requestAnimationFrame(loop);

  window.__viz = {
    state: function () { return { style: style, src: src, running: running, mode: mode, frames: gotFrames, energy: +energy.toFixed(3), beat: beat > 0, parts: parts.length, msg: msgEl.classList.contains('hidden') ? '' : msgT.textContent, native: hasNative, fps: frameN }; },
    setStyle: setStyle, setSrc: setSrc
  };
})();
