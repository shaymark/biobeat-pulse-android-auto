/* גאדג'טים של סוכן – אפקטים וצלילים על המסך בלבד */
(function () {
  var ac = null, charge = 100, fxTimer = null, toastTimer = null, raf = 0, last = 0;
  var PLATES = ['00-007-00', '07-007-07', '86-007-86', '18-018-18', '12-001-07', '13-013-13', '88-888-88', '11-007-11', '777-77-77', '08-007-08'];
  var plateI = 0;

  var G = [
    { id: 'plate', ic: '🪪', name: 'לוחית', full: 'החלפת לוחית רישוי', cost: 12, cd: 3500, cls: 'g1' },
    { id: 'spikes', ic: '📌', name: 'נעצים', full: 'זריקת נעצים', cost: 18, cd: 4500, cls: 'g2' },
    { id: 'missiles', ic: '🚀', name: 'טילים', full: 'שיגור טילים', cost: 28, cd: 6000, cls: 'g3' },
    { id: 'nitro', ic: '🔥', name: 'חנקן', full: 'גז חנקן', cost: 22, cd: 5000, cls: 'g4' },
    { id: 'oil', ic: '🛢️', name: 'שמן', full: 'כתם שמן', cost: 16, cd: 4500, cls: 'g5' },
    { id: 'smoke', ic: '💨', name: 'עשן', full: 'מסך עשן', cost: 16, cd: 4500, cls: 'g6' },
    { id: 'eject', ic: '💺', name: 'מפלט', full: 'כיסא מפלט', cost: 30, cd: 7000, cls: 'g7' },
    { id: 'wings', ic: '🪽', name: 'כנפיים', full: 'כנפי רקטה', cost: 30, cd: 7000, cls: 'g8' },
    { id: 'cloak', ic: '👻', name: 'היעלמות', full: 'גלימת היעלמות', cost: 24, cd: 6000, cls: 'g9' },
    { id: 'jammer', ic: '📡', name: 'שיבוש', full: 'שיבוש מכ״ם', cost: 18, cd: 5000, cls: 'g10' },
    { id: 'guns', ic: '🔫', name: 'מקלעים', full: 'מקלעים מהפנסים', cost: 22, cd: 5000, cls: 'g11' },
    { id: 'hook', ic: '🪝', name: 'גרירה', full: 'וו תפיסה', cost: 20, cd: 5500, cls: 'g12' },
    { id: 'sub', ic: '🌊', name: 'צוללת', full: 'מצב צוללת', cost: 28, cd: 7000, cls: 'g13' },
    { id: 'shield', ic: '🛡️', name: 'מגן', full: 'מגן אנרגיה', cost: 20, cd: 5000, cls: 'g14' },
    { id: 'siren', ic: '🚓', name: 'סירנה', full: 'סירנת משטרה', cost: 10, cd: 4500, cls: 'g15' },
    { id: 'laser', ic: '⚡', name: 'לייזר', full: 'תותח לייזר', cost: 22, cd: 5000, cls: 'g16' }
  ];
  var readyAt = {};

  function $(id) { return document.getElementById(id); }
  function ensureAudio() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!ac) { try { ac = new AC(); } catch (e) { return null; } }
    if (ac.state === 'suspended') ac.resume();
    return ac;
  }

  function envGain(c, t0, dur, vol, a, z) {
    var g = c.createGain();
    a = a || 0.02; z = z || 0.08;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + a);
    g.gain.setValueAtTime(vol, t0 + Math.max(a, dur - z));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    return g;
  }
  function tone(type, freq, end, dur, vol) {
    var c = ensureAudio(); if (!c) return;
    var t0 = c.currentTime, o = c.createOscillator(), g = envGain(c, t0, dur, vol || 0.18);
    o.type = type || 'sawtooth';
    o.frequency.setValueAtTime(freq, t0);
    if (end && end !== freq) o.frequency.exponentialRampToValueAtTime(Math.max(20, end), t0 + dur);
    o.connect(g); g.connect(c.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }
  function noise(dur, vol, type, freq) {
    var c = ensureAudio(); if (!c) return;
    var t0 = c.currentTime, n = Math.floor(c.sampleRate * dur), buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0), i;
    for (i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    var src = c.createBufferSource(); src.buffer = buf;
    var f = c.createBiquadFilter(); f.type = type || 'lowpass'; f.frequency.value = freq || 1200;
    var g = envGain(c, t0, dur, vol || 0.2, 0.01, 0.12);
    src.connect(f); f.connect(g); g.connect(c.destination);
    src.start(t0); src.stop(t0 + dur + 0.02);
  }
  function beep(freqs, gap, dur, vol, type) {
    for (var i = 0; i < freqs.length; i++) (function (f, k) {
      setTimeout(function () { tone(type || 'square', f, f, dur || 0.09, vol || 0.12); }, k * (gap || 90));
    })(freqs[i], i);
  }

  var snd = {
    plate: function () { noise(0.12, 0.12, 'bandpass', 1800); tone('square', 420, 180, 0.18, 0.1); setTimeout(function () { tone('square', 280, 220, 0.1, 0.08); }, 200); },
    spikes: function () { noise(0.28, 0.28, 'highpass', 2500); tone('square', 160, 70, 0.2, 0.12); setTimeout(function () { noise(0.12, 0.16, 'highpass', 3200); }, 180); },
    missiles: function () { noise(0.35, 0.22, 'lowpass', 600); tone('sawtooth', 240, 70, 0.5, 0.16); setTimeout(function () { tone('sawtooth', 280, 60, 0.45, 0.14); }, 140);
      setTimeout(function () { noise(0.45, 0.35, 'lowpass', 400); tone('sine', 90, 40, 0.4, 0.22); }, 900); },
    nitro: function () { noise(1.6, 0.28, 'lowpass', 900); tone('sawtooth', 80, 140, 1.4, 0.16); tone('sine', 50, 70, 1.4, 0.12); },
    oil: function () { noise(0.5, 0.2, 'lowpass', 400); tone('sine', 120, 50, 0.5, 0.1); },
    smoke: function () { noise(1.8, 0.2, 'lowpass', 500); tone('sine', 90, 60, 1.2, 0.06); },
    eject: function () { tone('square', 200, 800, 0.35, 0.14); noise(0.25, 0.18, 'bandpass', 1500); setTimeout(function () { tone('triangle', 500, 300, 0.6, 0.1); }, 400); },
    wings: function () { noise(0.4, 0.2, 'lowpass', 700); tone('sawtooth', 90, 180, 1.2, 0.14); tone('sine', 40, 70, 1.4, 0.1); },
    cloak: function () { tone('sine', 760, 220, 1.1, 0.1); tone('triangle', 480, 160, 1.1, 0.08); },
    jammer: function () { var i; for (i = 0; i < 8; i++) (function (k) { setTimeout(function () { tone('square', 400 + (k % 2 ? 500 : 0), 400 + (k % 2 ? 80 : 600), 0.12, 0.07); }, k * 140); })(i); noise(1.3, 0.08, 'bandpass', 2000); },
    guns: function () { var i; for (i = 0; i < 14; i++) (function (k) { setTimeout(function () { noise(0.06, 0.22, 'highpass', 1800); tone('square', 180, 70, 0.05, 0.08); }, k * 90); })(i); },
    hook: function () { noise(0.15, 0.14, 'bandpass', 2000); tone('triangle', 700, 180, 0.45, 0.12); setTimeout(function () { tone('square', 140, 80, 0.2, 0.1); noise(0.12, 0.12, 'lowpass', 800); }, 500); },
    sub: function () { tone('sine', 80, 60, 1.4, 0.12); setTimeout(function () { tone('sine', 680, 680, 0.15, 0.1); }, 500); setTimeout(function () { tone('sine', 680, 680, 0.15, 0.08); }, 900); noise(1.6, 0.08, 'lowpass', 300); },
    shield: function () { tone('sine', 320, 520, 0.35, 0.12); tone('triangle', 200, 360, 0.8, 0.1); noise(0.3, 0.08, 'bandpass', 1200); },
    siren: function () {
      if (window.BBPolice && typeof window.BBPolice.play === 'function') { window.BBPolice.play(); return; }
      var c = ensureAudio(); if (!c) return;
      var t0 = c.currentTime, o = c.createOscillator(), g = envGain(c, t0, 3.6, 0.2, 0.05, 0.15);
      o.type = 'sawtooth'; o.frequency.setValueAtTime(680, t0);
      var t = t0, i;
      for (i = 0; i < 3; i++) { o.frequency.linearRampToValueAtTime(1480, t + 0.55); o.frequency.linearRampToValueAtTime(680, t + 1.1); t += 1.1; }
      o.connect(g); g.connect(c.destination); o.start(t0); o.stop(t0 + 3.7);
    },
    laser: function () { tone('sawtooth', 1400, 280, 0.7, 0.14); tone('square', 900, 200, 0.7, 0.08); noise(0.2, 0.1, 'bandpass', 3000); }
  };

  function setChargeUi() {
    var fill = $('cfill'), pct = $('cpct'), wrap = fill && fill.parentNode && fill.parentNode.parentNode;
    if (fill) fill.style.transform = 'scaleX(' + (charge / 100) + ')';
    if (pct) pct.textContent = Math.round(charge) + '%';
    if (wrap) wrap.classList.toggle('low', charge < 20);
  }
  function toast(msg) {
    var el = $('spyToast');
    if (!el) { el = document.createElement('div'); el.id = 'spyToast'; el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = msg; el.classList.remove('hidden');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { el.classList.add('hidden'); }, 1400);
  }
  function banner(text, on) {
    var b = $('banner');
    if (!b) return;
    if (!on) { b.classList.add('hidden'); return; }
    b.textContent = text; b.classList.remove('hidden');
  }
  function clearFx() {
    var stage = $('stage'), fx = $('fx'), car = $('car');
    if (window.BBPolice && window.BBPolice.isOn && window.BBPolice.isOn()) window.BBPolice.stop();
    if (stage) stage.className = 'stage';
    if (fx) fx.innerHTML = '';
    if (car) { car.style.opacity = ''; car.style.filter = ''; }
    banner('', false);
    var btns = document.querySelectorAll('.gbtn.on');
    for (var i = 0; i < btns.length; i++) btns[i].classList.remove('on');
  }
  function bits(html, dur) {
    var fx = $('fx'); if (!fx) return;
    fx.insertAdjacentHTML('beforeend', html);
    if (dur) setTimeout(function () { /* leftover nodes cleared by clearFx or next play */ }, dur);
  }

  var fx = {
    plate: function () {
      var el = $('plate'), num = $('pnum');
      plateI = (plateI + 1 + Math.floor(Math.random() * (PLATES.length - 1))) % PLATES.length;
      if (el) el.classList.add('flip');
      setTimeout(function () { if (num) num.textContent = PLATES[plateI]; if (el) el.classList.remove('flip'); }, 260);
    },
    spikes: function () { bits('<div class="spike a"></div><div class="spike b"></div>', 1800); },
    missiles: function () {
      bits('<div class="missile l"></div><div class="missile r"></div>', 1200);
      setTimeout(function () { bits('<div class="boom"></div>', 800); }, 950);
    },
    nitro: function () {
      $('stage').classList.add('nitro');
      bits('<div class="fire l"></div><div class="fire r"></div>', 2000);
    },
    oil: function () { bits('<div class="slick"></div>', 2200); },
    smoke: function () { $('stage').classList.add('smoke'); bits('<div class="puff"></div><div class="puff b"></div><div class="puff c"></div>', 2500); },
    eject: function () { bits('<div class="eject">👤</div><div class="para" style="left:48%">🪂</div>', 2300); },
    wings: function () { $('stage').classList.add('fly'); bits('<div class="cloud" style="left:20%"></div><div class="cloud" style="left:60%;top:16%"></div><div class="fire l"></div><div class="fire r"></div>', 2600); },
    cloak: function () { $('stage').classList.add('cloak'); },
    jammer: function () { $('stage').classList.add('jam'); bits('<div class="sweep"></div>', 2200); },
    guns: function () {
      var g = document.querySelector('.guns'); if (g) g.style.opacity = '1';
      bits('<div class="muzzle l"></div><div class="muzzle r"></div><div class="tracer l"></div><div class="tracer r"></div>', 1600);
      setTimeout(function () { if (g) g.style.opacity = ''; }, 1600);
    },
    hook: function () { bits('<div class="hook"></div>', 1400); },
    sub: function () {
      $('stage').classList.add('sub');
      var h = '', i;
      for (i = 0; i < 10; i++) h += '<div class="bubble" style="left:' + (18 + Math.random() * 64) + '%;animation-delay:' + (Math.random() * 0.8) + 's;animation-duration:' + (2 + Math.random()) + 's"></div>';
      bits(h, 2800);
    },
    shield: function () { $('stage').classList.add('shield'); bits('<div class="dome"></div>', 2200); },
    siren: function () { $('stage').classList.add('siren'); },
    laser: function () { bits('<div class="laser"></div>', 1000); }
  };

  function play(id) {
    var g = null, i;
    for (i = 0; i < G.length; i++) if (G[i].id === id) g = G[i];
    if (!g) return false;
    var now = Date.now();
    if (charge < g.cost) { toast('המטען נמוך · המתינו רגע'); beep([160, 120], 100, 0.1, 0.1); return false; }
    if ((readyAt[id] || 0) > now) { toast('הגאדג׳ט בטעינה'); beep([180], 0, 0.08, 0.08); return false; }
    charge = Math.max(0, charge - g.cost);
    readyAt[id] = now + g.cd;
    setChargeUi();
    ensureAudio();
    clearTimeout(fxTimer);
    clearFx();
    var btn = document.querySelector('.gbtn[data-id="' + id + '"]');
    if (btn) btn.classList.add('on');
    banner('◉ ' + g.full, true);
    if (fx[id]) fx[id]();
    if (snd[id]) snd[id]();
    fxTimer = setTimeout(function () { fxTimer = null; clearFx(); }, Math.max(1800, Math.min(g.cd - 200, 3800)));
    return true;
  }

  function tick(ts) {
    if (!last) last = ts;
    var dt = Math.min(0.1, (ts - last) / 1000); last = ts;
    if (charge < 100) { charge = Math.min(100, charge + 7 * dt); setChargeUi(); }
    var now = Date.now(), i, b, left;
    for (i = 0; i < G.length; i++) {
      b = document.querySelector('.gbtn[data-id="' + G[i].id + '"]');
      if (!b) continue;
      left = (readyAt[G[i].id] || 0) - now;
      if (left > 0) { b.classList.add('cd'); b.style.setProperty('--cd', (100 * left / G[i].cd) + '%'); }
      else if (b.classList.contains('cd')) { b.classList.remove('cd'); b.style.removeProperty('--cd'); }
    }
    raf = requestAnimationFrame(tick);
  }

  function build() {
    var grid = $('grid'); if (!grid) return;
    var h = '', i, g;
    for (i = 0; i < G.length; i++) {
      g = G[i];
      h += '<button type="button" class="gbtn ' + g.cls + '" data-id="' + g.id + '" data-an="spy_' + g.id + '" aria-label="' + g.full + '"><span class="ic">' + g.ic + '</span><b>' + g.name + '</b></button>';
    }
    grid.innerHTML = h;
    grid.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('.gbtn') : null;
      if (!b) return;
      play(b.getAttribute('data-id'));
    });
  }

  function unlock() { ensureAudio(); }
  function onFirst() {
    unlock();
    document.removeEventListener('pointerdown', onFirst, true);
    document.removeEventListener('touchstart', onFirst, true);
    document.removeEventListener('click', onFirst, true);
  }

  function init() {
    build();
    setChargeUi();
    var home = $('homeBtn');
    if (home) home.addEventListener('click', function () { location.href = '/'; });
    document.addEventListener('pointerdown', onFirst, true);
    document.addEventListener('touchstart', onFirst, true);
    document.addEventListener('click', onFirst, true);
    raf = requestAnimationFrame(tick);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.__spy = { play: play, G: G, setCharge: function (n) { charge = Math.max(0, Math.min(100, n)); setChargeUi(); }, getCharge: function () { return charge; }, reset: function () { charge = 100; readyAt = {}; setChargeUi(); }, plates: PLATES };
})();
