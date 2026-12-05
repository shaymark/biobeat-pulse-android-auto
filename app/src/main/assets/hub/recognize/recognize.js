/* BioBeat Car Hub – «מה מתנגן?»: זיהוי שיר מהרדיו דרך המיקרופון של הטלפון (בסגנון Shazam).
   אפליקציה 2.9+: AACar.micAccess() -> {"mic":bool,"asked":bool,"ver":"2.9","sdk":N}; AACar.requestMicAccess() (מסך בטלפון + דיאלוג אנדרואיד);
   AACar.recordClip(sec) מקליט WAV מונו מהמיקרופון ומחזיר דרך window.__aaMicClip(r) + אירוע 'micclip' (detail=r):
   r = {ok:true, wav:<base64>, sampleRate, seconds} | {ok:false, error:'permission'|'busy'|'silent'|'fail'|'cancelled'};
   מד עוצמה: window.__aaMicLevel({level:0..1}) + אירוע 'miclevel'. AACar.cancelClip() מבטל.
   בדפדפן רגיל (בלי AACar): getUserMedia + הקלטה ב-16kHz.
   השרת: POST /api/recognize (גוף audio/wav גולמי, כותרת X-BB:1) -> AudD.
   הדגמה: ?sim=1 (תוצאה מדומה) | nf | perm | old | net | cfg | rate | web  ; &auto=1 מתחיל לבד ; &fast=1 האזנה קצרה. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var Q = new URLSearchParams(location.search);
  var SIM = Q.get('sim'), AUTO = Q.get('auto') === '1';
  var CLIP_S = SIM && Q.get('fast') === '1' ? 3 : 10;
  var LS = 'bb_recog_v1', SS = 'bb_recog_last';
  var B = window.AACar;
  var state = 'idle', timers = [], clipStart = 0, lastRes = null;

  // ---------- helpers ----------
  function clearTimers() { timers.forEach(function (t) { clearTimeout(t); clearInterval(t); }); timers = []; }
  function later(fn, ms) { var t = setTimeout(fn, ms); timers.push(t); return t; }
  function every(fn, ms) { var t = setInterval(fn, ms); timers.push(t); return t; }
  function setState(s) {
    state = s;
    document.body.classList.toggle('listen', s === 'listen');
    document.body.classList.toggle('busy', s === 'busy');
    $('meter').classList.toggle('hidden', s !== 'listen');
    $('main').classList.toggle('hidden', s === 'result' || s === 'msg');
    $('result').classList.toggle('hidden', s !== 'result');
    $('msg').classList.toggle('hidden', s !== 'msg');
    renderHist();
    window.scrollTo(0, 0);
  }
  function big(ic, txt, sub) { $('bigIc').textContent = ic; $('bigTxt').textContent = txt; $('bigSub').textContent = sub || ''; }
  function idle() {
    clearTimers(); setLevel(0); big('📻', 'זהה שיר', 'מקליט כ-10 שניות מהרדיו'); $('sub').textContent = 'מזהה שיר מהרדיו דרך המיקרופון';
    setState('idle');
  }
  function msg(ic, title, text, btns) {
    clearTimers(); setLevel(0); $('sub').textContent = 'מזהה שיר מהרדיו דרך המיקרופון';
    $('mIc').textContent = ic; $('mTitle').textContent = title; $('mText').textContent = text || '';
    var bx = $('mBtns'); bx.innerHTML = '';
    (btns || []).forEach(function (b) {
      var el = document.createElement('button');
      el.type = 'button'; el.className = 'btn' + (b.alt ? ' alt' : ''); el.textContent = b.label;
      el.addEventListener('click', b.fn); bx.appendChild(el);
    });
    setState('msg');
  }
  var AGAIN = { label: '🔄 נסה שוב', fn: function () { idle(); start(); } };
  var BACK = { label: 'חזרה', alt: true, fn: idle };

  // ---------- level meter ----------
  var bars = [];
  (function () { var m = $('meter'); for (var i = 0; i < 23; i++) { var b = document.createElement('i'); m.appendChild(b); bars.push(b); } })();
  var lvHist = [];
  function setLevel(l) {
    l = Math.max(0, Math.min(1, +l || 0));
    document.body.style.setProperty('--lv', (1 + l * 0.09).toFixed(3));
    lvHist.push(l); if (lvHist.length > bars.length) lvHist.shift();
    for (var i = 0; i < bars.length; i++) {
      var v = lvHist[lvHist.length - bars.length + i] || 0;
      bars[i].style.height = (12 + v * 88).toFixed(0) + '%';
    }
  }
  window.__aaMicLevel = function (r) { if (state === 'listen') setLevel(r && typeof r === 'object' ? r.level : r); };
  window.addEventListener('miclevel', function (e) { window.__aaMicLevel(e.detail); });

  // ---------- history ----------
  function loadHist() { try { var a = JSON.parse(localStorage.getItem(LS) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function saveHist(a) { try { localStorage.setItem(LS, JSON.stringify(a.slice(0, 30))); } catch (e) {} }
  function addHist(s) {
    var a = loadHist();
    if (a[0] && a[0].title === s.title && a[0].artist === s.artist) a.shift();
    a.unshift({ title: s.title, artist: s.artist, album: s.album || '', year: s.year || '', cover: s.cover && s.cover.indexOf('data:') !== 0 ? s.cover : '', at: Date.now() });
    saveHist(a);
  }
  function ago(t) {
    var d = Math.max(0, (Date.now() - t) / 1000);
    if (d < 90) return 'עכשיו';
    if (d < 3600) return 'לפני ' + Math.round(d / 60) + ' דק׳';
    if (d < 86400) return 'לפני ' + Math.round(d / 3600) + ' שע׳';
    return new Date(t).toLocaleDateString('he-IL', { day: 'numeric', month: 'short' });
  }
  function renderHist() {
    var a = loadHist(), box = $('hlist');
    $('hist').classList.toggle('hidden', !a.length || state === 'listen' || state === 'busy');
    box.innerHTML = '';
    a.forEach(function (h) {
      var r = document.createElement('button'); r.type = 'button'; r.className = 'hrow';
      var cv = document.createElement('div'); cv.className = 'hcv'; cv.textContent = '🎵';
      if (h.cover) { var im = document.createElement('img'); im.alt = ''; im.src = h.cover; im.onerror = function () { im.remove(); }; cv.appendChild(im); }
      var mid = document.createElement('div'); mid.className = 'hmid';
      var t = document.createElement('b'); t.textContent = h.title;
      var s = document.createElement('span'); s.textContent = h.artist + (h.album ? ' · ' + h.album : '');
      mid.appendChild(t); mid.appendChild(s);
      var w = document.createElement('div'); w.className = 'hwhen'; w.textContent = ago(h.at);
      r.appendChild(cv); r.appendChild(mid); r.appendChild(w);
      r.addEventListener('click', function () { showResult({ title: h.title, artist: h.artist, album: h.album, year: h.year, cover: h.cover, timecode: null }, false); });
      box.appendChild(r);
    });
  }
  $('clrBtn').addEventListener('click', function () { saveHist([]); renderHist(); });

  // ---------- result ----------
  var shown = null, shownFresh = false;
  function showResult(s, fresh) {
    clearTimers(); setLevel(0);
    shown = s; shownFresh = !!fresh;
    $('rTitle').textContent = s.title; $('rArtist').textContent = s.artist || '';
    $('rAlbum').textContent = [s.album, s.year].filter(Boolean).join(' · ');
    $('rTag').textContent = fresh ? '✔ זוהה!' : '🕘 מההיסטוריה';
    var cv = document.querySelector('#result .cover'), im = $('cvImg');
    cv.classList.remove('has'); im.removeAttribute('src');
    if (s.cover) { im.onload = function () { cv.classList.add('has'); }; im.onerror = function () { cv.classList.remove('has'); }; im.src = s.cover; }
    $('sub').textContent = s.title;
    setState('result');
    if (fresh) { try { sessionStorage.setItem(SS, JSON.stringify({ s: s, clipStart: clipStart, at: Date.now() })); } catch (e) {} }
  }
  function enc(x) { return encodeURIComponent(x); }
  $('karBtn').addEventListener('click', function () {
    if (!shown) return;
    var u = '/karaoke/?title=' + enc(shown.title) + '&artist=' + enc(shown.artist || '') + '&from=recognize';
    // שיר שזוהה עכשיו ושעדיין מתנגן ברדיו: מתחילים את המילים מהמקום שזוהה (+ הזמן שעבר מאז תחילת ההקלטה)
    if (shownFresh && shown.timecode != null && clipStart && Date.now() - clipStart < 8 * 60e3)
      u += '&t=' + (shown.timecode + (Date.now() - clipStart) / 1000).toFixed(1);
    location.href = u;
  });
  $('ytBtn').addEventListener('click', function () {
    if (shown) location.href = '/youtube/?q=' + enc(shown.title + ' ' + (shown.artist || ''));
  });
  $('againBtn').addEventListener('click', function () { idle(); start(); });
  $('homeBtn').addEventListener('click', function () { cancelNative(); location.href = '/'; });

  // ---------- recording ----------
  function cancelNative() { try { if (B && B.cancelClip) B.cancelClip(); } catch (e) {} }
  var capCb = null;
  function onClip(r) { if (capCb) { var f = capCb; capCb = null; f(r); } }
  window.__aaMicClip = onClip;
  window.addEventListener('micclip', function (e) { onClip(e.detail); });

  function b64ToBlob(b64) {
    var bin = atob(b64), n = bin.length, u = new Uint8Array(n);
    for (var i = 0; i < n; i++) u[i] = bin.charCodeAt(i);
    return new Blob([u], { type: 'audio/wav' });
  }
  function wavBlob(f32, rate) {
    var n = f32.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    function s(o, t) { for (var i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); }
    s(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); s(8, 'WAVE'); s(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    s(36, 'data'); v.setUint32(40, n * 2, true);
    for (var i = 0; i < n; i++) { var x = Math.max(-1, Math.min(1, f32[i])); v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true); }
    return new Blob([buf], { type: 'audio/wav' });
  }

  function listenUi() {
    big('🎙️', 'מקשיב… ' + CLIP_S, 'קרבו את הטלפון לרמקול');
    $('sub').textContent = 'מקשיב לרדיו…';
    setState('listen');
    var t0 = Date.now();
    every(function () {
      var left = Math.max(0, Math.ceil(CLIP_S - (Date.now() - t0) / 1000));
      $('bigTxt').textContent = 'מקשיב… ' + left;
    }, 250);
  }
  function busyUi() { clearTimers(); setLevel(0); big('🔍', 'מזהה…', 'מחפש את השיר'); $('sub').textContent = 'מזהה…'; setState('busy'); }

  var offMsg = false;
  window.addEventListener('online', function () { if (offMsg && state === 'msg') { offMsg = false; idle(); } });
  function start() {
    if (state === 'listen' || state === 'busy') return;
    if (SIM) return startSim();
    if (navigator.onLine === false) { offMsg = true; return msg('📡', 'אין חיבור לאינטרנט', 'זיהוי שירים צריך אינטרנט. הזיהוי יחזור לעבוד כשהחיבור יחזור.', [AGAIN, BACK]); }
    if (B && typeof B.recordClip === 'function') return startNative();
    if (B) return msg('⬆️', 'צריך לעדכן את האפליקציה', 'זיהוי שירים דורש את BioBeat Pulse בגרסה 2.9 ומעלה.\nהתקינו את הגרסה החדשה ופתחו שוב את המסך.', [BACK]);
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia && (window.AudioContext || window.webkitAudioContext)) return startWeb();
    msg('📱', 'הזיהוי עובד בתוך האפליקציה', 'פתחו את המסך הזה באפליקציית BioBeat Pulse (בטלפון או ברכב),\nאו בדפדפן שמאפשר גישה למיקרופון.', [{ label: '▶ הדגמה', fn: function () { location.href = '/recognize/?sim=1&auto=1'; } }]);
  }
  $('bigBtn').addEventListener('click', function () {
    if (state === 'listen') { cancelNative(); capCb = null; webStop(); idle(); return; }
    if (state === 'idle') start();
  });

  function permCard() {
    var polls = 0;
    msg('🎙️', 'צריך הרשאת מיקרופון',
      'כדי להקשיב לרדיו, אנדרואיד דורש לאשר פעם אחת ל-BioBeat Pulse גישה למיקרופון.\nהמסך נפתח בטלפון – אשרו שם «בזמן השימוש באפליקציה». עדיף לעשות את זה כשהרכב עומד.',
      [{ label: '⚙️ פתח בטלפון', fn: function () { try { B.requestMicAccess(); } catch (e) {} } },
       { label: 'בדוק שוב', alt: true, fn: function () { if (micOk()) { idle(); start(); } } }]);
    try { B.requestMicAccess(); } catch (e) {}
    every(function () {
      if (state !== 'msg') return;
      if (micOk()) { idle(); $('sub').textContent = 'האישור התקבל ✔ – לחצו «זהה שיר»'; return; }
      if (++polls > 120) clearTimers();
    }, 1500);
  }
  function micOk() { try { return !!JSON.parse(B.micAccess()).mic; } catch (e) { return false; } }

  function startNative() {
    if (!micOk()) return permCard();
    clipStart = Date.now();
    listenUi();
    capCb = function (r) {
      clearTimers();
      if (!r || !r.ok) {
        var er = r && r.error;
        if (er === 'cancelled') return idle();
        if (er === 'permission') return permCard();
        if (er === 'busy') return msg('⏳', 'ההקלטה כבר רצה', 'המתינו כמה שניות ונסו שוב.', [AGAIN, BACK]);
        if (er === 'silent') return msg('🔇', 'המיקרופון לא קלט קול', 'ייתכן שאפליקציה אחרת משתמשת במיקרופון, או שהוא חסום.\nנסו שוב.', [AGAIN, BACK]);
        return msg('⚠️', 'ההקלטה נכשלה', 'משהו השתבש בהקלטה מהמיקרופון. נסו שוב.', [AGAIN, BACK]);
      }
      send(b64ToBlob(r.wav));
    };
    var ok = false;
    try { B.recordClip(CLIP_S); ok = true; } catch (e) {}
    if (!ok) { capCb = null; return msg('⚠️', 'ההקלטה נכשלה', 'לא הצלחתי להפעיל את המיקרופון. נסו שוב.', [AGAIN, BACK]); }
    later(function () { if (capCb) { capCb = null; cancelNative(); msg('⚠️', 'ההקלטה נכשלה', 'לא התקבל שמע מהמיקרופון. נסו שוב.', [AGAIN, BACK]); } }, (CLIP_S + 12) * 1000);
  }

  // דפדפן רגיל (בלי האפליקציה)
  var web = null;
  function webStop() { if (!web) return; try { web.proc.disconnect(); web.ctx.close(); web.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} web = null; }
  function startWeb() {
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }).then(function (stream) {
      var AC = window.AudioContext || window.webkitAudioContext, ctx = new AC();
      var src = ctx.createMediaStreamSource(stream), proc = ctx.createScriptProcessor(4096, 1, 1);
      var chunks = [], total = 0, need = Math.round(CLIP_S * ctx.sampleRate);
      web = { stream: stream, ctx: ctx, proc: proc };
      clipStart = Date.now();
      proc.onaudioprocess = function (e) {
        if (!web) return;
        var d = e.inputBuffer.getChannelData(0), c = new Float32Array(d); chunks.push(c); total += c.length;
        var s = 0; for (var i = 0; i < c.length; i += 8) s += c[i] * c[i];
        setLevel(Math.min(1, Math.sqrt(s / (c.length / 8)) * 4));
        if (total >= need) {
          var all = new Float32Array(total), o = 0; chunks.forEach(function (x) { all.set(x, o); o += x.length; });
          var ratio = ctx.sampleRate / 16000, n = Math.floor(all.length / ratio), out = new Float32Array(n);
          for (var k = 0; k < n; k++) { var a = Math.floor(k * ratio), b = Math.max(a + 1, Math.floor((k + 1) * ratio)), sum = 0; for (var j = a; j < b; j++) sum += all[j]; out[k] = sum / (b - a); }
          webStop(); busyUi(); send(wavBlob(out, 16000));
        }
      };
      src.connect(proc); proc.connect(ctx.destination);
      listenUi();
    }, function () {
      msg('🎙️', 'אין הרשאה למיקרופון', 'הדפדפן לא קיבל אישור להשתמש במיקרופון.\nאשרו את ההרשאה בשורת הכתובת ונסו שוב.', [AGAIN, BACK]);
    });
  }

  // ---------- server ----------
  function send(blob) {
    busyUi();
    var ctl = window.AbortController ? new AbortController() : null;
    var to = setTimeout(function () { if (ctl) ctl.abort(); }, 30000);
    fetch('/api/recognize', { method: 'POST', headers: { 'Content-Type': 'audio/wav', 'X-BB': '1' }, body: blob, signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'service' }; }).then(function (j) { j.status = r.status; return j; }); })
      .then(function (j) { clearTimeout(to); result(j); }, function () { clearTimeout(to); msg('📡', 'אין חיבור לאינטרנט', 'בדקו את החיבור של הטלפון ונסו שוב.', [AGAIN, BACK]); });
  }
  function result(j) {
    if (j && j.ok && j.found && j.song) { addHist(j.song); return showResult(j.song, true); }
    if (j && j.ok) return notFound();
    var e = j && j.error;
    if (e === 'not_configured') return msg('🛠️', 'שירות הזיהוי עדיין לא מוגדר', 'חסר מפתח לשירות הזיהוי (AudD) בשרת.\nברגע שיוגדר, הכפתור יתחיל לעבוד.', [BACK]);
    if (e === 'quota') return msg('🚫', 'מכסת הזיהוי נגמרה', 'השירות החינמי הגיע למגבלה. נסו שוב מאוחר יותר.', [BACK]);
    if (e === 'rate') return msg('⏳', 'יותר מדי ניסיונות', 'המתינו כדקה ונסו שוב.', [AGAIN, BACK]);
    if (e === 'too_small') return msg('🔇', 'ההקלטה קצרה או שקטה מדי', 'קרבו את הטלפון לרמקול ונסו שוב.', [AGAIN, BACK]);
    msg('⚠️', 'שירות הזיהוי לא זמין כרגע', 'משהו השתבש בשרת הזיהוי. נסו שוב עוד רגע.', [AGAIN, BACK]);
  }
  function notFound() {
    msg('🙊', 'לא הצלחתי לזהות את השיר', 'נסו שוב: קרבו את הטלפון לרמקול,\nוחכו לרגע שבו יש מוזיקה ולא דיבור או פרסומת.', [AGAIN, BACK]);
  }

  // ---------- הדגמה ----------
  var SIMCOVER = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff7a45"/><stop offset=".55" stop-color="#d6246e"/><stop offset="1" stop-color="#40197a"/></linearGradient></defs><rect width="600" height="600" fill="url(#g)"/><circle cx="300" cy="300" r="190" fill="#00000030"/><circle cx="300" cy="300" r="40" fill="#ffffffcc"/><text x="300" y="560" font-size="58" fill="#fff" text-anchor="middle" font-family="sans-serif" font-weight="700">עומר אדם</text></svg>');
  function startSim() {
    clipStart = Date.now();
    var k = SIM;
    if (k === 'old') return msg('⬆️', 'צריך לעדכן את האפליקציה', 'זיהוי שירים דורש את BioBeat Pulse בגרסה 2.9 ומעלה.\nהתקינו את הגרסה החדשה ופתחו שוב את המסך.', [BACK]);
    if (k === 'perm') return msg('🎙️', 'צריך הרשאת מיקרופון', 'כדי להקשיב לרדיו, אנדרואיד דורש לאשר פעם אחת ל-BioBeat Pulse גישה למיקרופון.\nהמסך נפתח בטלפון – אשרו שם «בזמן השימוש באפליקציה». עדיף לעשות את זה כשהרכב עומד.',
      [{ label: '⚙️ פתח בטלפון', fn: function () {} }, { label: 'בדוק שוב', alt: true, fn: function () {} }]);
    if (k === 'web') return msg('📱', 'הזיהוי עובד בתוך האפליקציה', 'פתחו את המסך הזה באפליקציית BioBeat Pulse (בטלפון או ברכב),\nאו בדפדפן שמאפשר גישה למיקרופון.', []);
    listenUi();
    var t0 = Date.now();
    every(function () { var x = (Date.now() - t0) / 1000; setLevel(Math.max(0, 0.45 + 0.35 * Math.sin(x * 7) + 0.2 * Math.sin(x * 17.3))); }, 90);
    later(function () {
      busyUi();
      later(function () {
        if (k === 'net') return msg('📡', 'אין חיבור לאינטרנט', 'בדקו את החיבור של הטלפון ונסו שוב.', [AGAIN, BACK]);
        if (k === 'cfg') return result({ ok: false, error: 'not_configured' });
        if (k === 'rate') return result({ ok: false, error: 'rate' });
        if (k === 'nf') return notFound();
        var s = { title: 'שני משוגעים', artist: 'עומר אדם', album: 'עומר', year: '2022', cover: SIMCOVER, timecode: 75 };
        addHist(s); showResult(s, true);
      }, 1400);
    }, CLIP_S * 1000);
  }

  // ---------- init ----------
  function init() {
    renderHist();
    if (!SIM && B && typeof B.recordClip !== 'function') $('bigSub').textContent = 'דורש גרסת אפליקציה 2.9';
    var restored = false;
    if (!AUTO && !SIM) {
      try {   // חזרה מהקריוקי / היוטיוב: מציגים שוב את השיר האחרון
        var l = JSON.parse(sessionStorage.getItem(SS) || 'null');
        if (l && l.s && Date.now() - l.at < 15 * 60e3) { clipStart = l.clipStart || 0; showResult(l.s, true); restored = true; }
      } catch (e) {}
    }
    if (!restored) setState('idle');
    if (AUTO) later(start, 400);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.__recognize = { start: start, state: function () { return state; }, result: result };
})();
