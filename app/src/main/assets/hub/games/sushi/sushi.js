/* BioBeat Car Hub – סושי על השולחן.
   ציור ב-canvas (עד מאות חתיכות). נגיעה אוכלת חתיכות ברדיוס.
   מצב פיזור: הקשה על השולחן מוסיפה סושי לפני תחילת האכילה.
   תמונה מותאמת נשמרת במכשיר בלבד (IndexedDB), ולא נשלחת לשום מקום. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var LS_CLOTH = 'sushi-cloth', LS_DIFF = 'sushi-diff', LS_BRUSH = 'sushi-brush';
  var MAX_PIECES = 400, SPRITE = 128;
  var DIFFS = [
    { n: 8, label: '8' },
    { n: 16, label: '16' },
    { n: 24, label: '24' },
    { n: 50, label: '50' },
    { n: 100, label: '100' },
    { n: 200, label: '200' },
    { n: 300, label: '300' }
  ];
  var PATS = [
    { id: 'picnic', name: 'משבצות' },
    { id: 'seigaiha', name: 'גלים יפניים' },
    { id: 'wood', name: 'עץ' },
    { id: 'bamboo', name: 'במבוק' },
    { id: 'asanoha', name: 'עלה קנבוס' },
    { id: 'navy', name: 'כחול כהה' },
    { id: 'crimson', name: 'אדום יין' },
    { id: 'cream', name: 'קרם' },
    { id: 'forest', name: 'ירוק יער' }
  ];

  var clothId = localStorage.getItem(LS_CLOTH) || 'picnic';
  var diff = +localStorage.getItem(LS_DIFF) || 16;
  if (DIFFS.every(function (d) { return d.n !== diff; })) diff = 16;
  var brush = +localStorage.getItem(LS_BRUSH) || 15;
  if ([1, 5, 15].indexOf(brush) < 0) brush = 15;
  var customUrl = null, customBlob = null;
  var total = 0, left = 0, startedAt = 0, tick = null, won = false;
  var audioCtx = null;
  var mode = 'eat'; /* eat | scatter */
  var pieces = []; /* {x,y,rot,size,kind,eaten,eatT} centers */
  var undoStack = [];
  var sprites = [];
  var canvas, ctx, dpr = 1, viewW = 0, viewH = 0, anim = 0, crumbs = [];
  var lastSize = 72;

  function svg(inner) {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 100" width="128" height="110">' + inner + '</svg>';
  }
  function sh(cx, cy, rx, ry) {
    return '<ellipse cx="' + cx + '" cy="' + cy + '" rx="' + rx + '" ry="' + ry + '" fill="rgba(0,0,0,.28)"/>';
  }
  function rice(cx, cy, rx, ry) {
    var g = sh(cx, cy + ry + 6, rx * .92, 5);
    g += '<ellipse cx="' + cx + '" cy="' + (cy + 3) + '" rx="' + rx + '" ry="' + ry + '" fill="#e2d3b0"/>';
    g += '<ellipse cx="' + cx + '" cy="' + cy + '" rx="' + rx + '" ry="' + ry + '" fill="#f7f1e4"/>';
    var i, a, x, y;
    for (i = 0; i < 8; i++) {
      a = i * 0.8;
      x = cx + Math.cos(a) * rx * 0.45;
      y = cy + Math.sin(a * 1.4) * ry * 0.4;
      g += '<ellipse cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" rx="5" ry="3" fill="#fff" opacity=".45"/>';
    }
    return g;
  }
  function fatLines(color) {
    return '<path d="M36 40 Q60 48 84 40" fill="none" stroke="' + color + '" stroke-width="1.6" stroke-linecap="round"/>' +
      '<path d="M40 47 Q60 53 80 47" fill="none" stroke="' + color + '" stroke-width="1.2" stroke-linecap="round" opacity=".8"/>';
  }
  function nigiri(top, fat, name) {
    return { name: name, html: svg(rice(60, 62, 40, 20) + '<path d="M22 50 C28 30 92 30 98 50 C92 62 28 62 22 50Z" fill="' + top + '"/>' + fatLines(fat)) };
  }
  function shrimp() {
    return { name: 'ניגירי שרימפס', html: svg(
      rice(60, 66, 38, 18) +
      '<path d="M24 52 C30 34 70 28 88 40 C100 48 104 62 92 66 C78 54 40 50 28 58 C24 60 22 56 24 52Z" fill="#f09070"/>' +
      '<path d="M28 50 C36 38 68 34 86 44" fill="none" stroke="#ffd0b8" stroke-width="2" stroke-linecap="round"/>' +
      '<path d="M92 66 C100 70 108 64 110 56 C106 60 100 62 96 60" fill="#e87858"/>' +
      '<path d="M50 44 C54 40 62 40 66 46" fill="none" stroke="#6a2a20" stroke-width="1.1" opacity=".5"/>'
    ) };
  }
  function tamago() {
    return { name: 'ניגירי טמאגו', html: svg(
      rice(60, 66, 38, 18) +
      '<rect x="26" y="34" width="68" height="32" rx="6" fill="#e8b83a"/>' +
      '<rect x="26" y="34" width="68" height="11" rx="6" fill="#ffe58a"/>' +
      '<rect x="26" y="42" width="68" height="8" fill="#f0c84a"/>' +
      '<rect x="26" y="55" width="68" height="11" rx="6" fill="#d4a020"/>' +
      '<path d="M26 46 H94" stroke="#fff3c0" stroke-width="1.4" opacity=".7"/>' +
      '<path d="M26 54 H94" stroke="#fff3c0" stroke-width="1.2" opacity=".5"/>' +
      '<rect x="54" y="32" width="12" height="38" rx="1.5" fill="#1a1a18"/>'
    ) };
  }
  function maki(center, name, extra) {
    return { name: name, html: svg(
      sh(60, 86, 28, 6) +
      '<circle cx="60" cy="52" r="32" fill="#1b1d16"/>' +
      '<circle cx="60" cy="52" r="27" fill="#f4eee0"/>' +
      '<circle cx="60" cy="52" r="11" fill="' + center + '"/>' +
      (extra || '') +
      '<circle cx="60" cy="52" r="32" fill="none" stroke="#0e100c" stroke-width="2.2"/>'
    ) };
  }
  function california() {
    return { name: 'רול קליפורניה', html: svg(
      sh(60, 88, 30, 6) +
      '<circle cx="60" cy="52" r="33" fill="#f3c9a0"/>' +
      '<circle cx="60" cy="52" r="33" fill="none" stroke="#d8a878" stroke-width="4"/>' +
      '<circle cx="60" cy="52" r="24" fill="#f4eee0"/>' +
      '<circle cx="52" cy="50" r="8" fill="#e06b8a"/>' +
      '<circle cx="66" cy="54" r="8" fill="#6db36a"/>' +
      '<circle cx="60" cy="44" r="5" fill="#f28b50"/>'
    ) };
  }
  function sashimi(c1, c2, name) {
    return { name: name, html: svg(
      sh(60, 86, 40, 7) +
      '<path d="M18 58 C24 36 70 30 96 48 C90 64 30 72 18 58Z" fill="' + c1 + '"/>' +
      '<path d="M22 64 C30 44 78 38 100 56 C92 72 32 78 22 64Z" fill="' + c2 + '" opacity=".95"/>' +
      '<path d="M28 46 Q58 54 86 44" fill="none" stroke="#fff" stroke-width="1.4" opacity=".35"/>' +
      '<path d="M34 58 Q62 64 90 56" fill="none" stroke="#fff" stroke-width="1.2" opacity=".3"/>' +
      '<ellipse cx="22" cy="70" rx="8" ry="5" fill="#3a7a3a" opacity=".85"/>'
    ) };
  }
  function gunkan() {
    var roe = '', i, a, r, x, y;
    for (i = 0; i < 14; i++) {
      a = i * 2.2;
      r = 8 + (i % 4) * 3.2;
      x = 60 + Math.cos(a) * r;
      y = 40 + Math.sin(a) * r * 0.7;
      roe += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="5.2" fill="' + (i % 2 ? '#ff6a2a' : '#ff8a3a') + '" stroke="#c44018" stroke-width=".6"/>';
      roe += '<circle cx="' + (x - 1.4).toFixed(1) + '" cy="' + (y - 1.2).toFixed(1) + '" r="1.4" fill="#fff" opacity=".45"/>';
    }
    return { name: 'גונקן איקרה', html: svg(
      rice(60, 70, 28, 16) +
      '<rect x="30" y="36" width="60" height="38" rx="4" fill="#1b1d16"/>' +
      '<ellipse cx="60" cy="40" rx="26" ry="16" fill="#3a1208"/>' + roe
    ) };
  }
  function onigiri() {
    return { name: 'אוניגירי', html: svg(
      sh(60, 90, 32, 6) +
      '<path d="M60 14 C86 18 100 70 88 86 C78 96 42 96 32 86 C20 70 34 18 60 14Z" fill="#f7f1e4"/>' +
      '<path d="M60 18 C82 22 94 66 84 82 C76 90 44 90 36 82 C24 66 38 22 60 18Z" fill="#fff" opacity=".25"/>' +
      '<path d="M42 62 H78 V92 C78 96 42 96 42 92Z" fill="#1b1d16"/>' +
      '<circle cx="60" cy="48" r="6" fill="#1a1a18"/>'
    ) };
  }
  function unagi() {
    return { name: 'ניגירי אונגי', html: svg(
      rice(60, 66, 40, 20) +
      '<path d="M20 48 C28 30 92 30 100 48 C94 62 26 62 20 48Z" fill="#4a2a14"/>' +
      '<path d="M24 46 C32 34 88 34 96 46 C90 56 30 56 24 46Z" fill="#6b3a18"/>' +
      '<path d="M30 42 Q60 50 90 42" fill="none" stroke="#d4a020" stroke-width="2.2" stroke-linecap="round"/>' +
      '<path d="M34 50 Q60 56 86 50" fill="none" stroke="#d4a020" stroke-width="1.5" opacity=".8"/>'
    ) };
  }

  var MENU = [
    nigiri('#ff7a45', '#ffd0b8', 'ניגירי סלמון'),
    nigiri('#c4302b', '#f0a8a0', 'ניגירי טונה'),
    nigiri('#f2a0b4', '#ffe0e8', 'ניגירי טונה שומנונית'),
    shrimp(), tamago(), unagi(),
    maki('#c4302b', 'מאקי טונה'),
    maki('#6db36a', 'מאקי מלפפון'),
    maki('#f0c84a', 'מאקי ביצה', '<circle cx="60" cy="52" r="5" fill="#f7f1e4"/>'),
    california(),
    sashimi('#ff7a45', '#ff8d5c', 'סשימי סלמון'),
    sashimi('#b01e24', '#d03a36', 'סשימי טונה'),
    gunkan(), onigiri()
  ];

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function fmt(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    return Math.floor(s / 60) + ':' + pad(s % 60);
  }
  function fmtHe(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    if (s < 1) return 'פחות משנייה';
    if (s < 60) return s + ' שניות';
    var m = Math.floor(s / 60), r = s % 60;
    if (!r) return m + ' דקות';
    return m + ':' + pad(r) + ' דקות';
  }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function pickI() { return Math.floor(Math.random() * MENU.length); }

  function bakeSprites(done) {
    var leftN = MENU.length;
    MENU.forEach(function (item, i) {
      var img = new Image();
      img.onload = function () {
        var c = document.createElement('canvas');
        c.width = SPRITE;
        c.height = Math.round(SPRITE * 0.86);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        sprites[i] = c;
        if (--leftN === 0) done();
      };
      img.onerror = function () { sprites[i] = null; if (--leftN === 0) done(); };
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(item.html);
    });
  }

  function applyCloth() {
    var el = $('cloth');
    el.className = '';
    el.style.backgroundImage = '';
    if (clothId === 'custom' && customUrl) {
      el.className = 'pat-custom';
      el.style.backgroundImage = 'url("' + customUrl + '")';
    } else {
      if (clothId === 'custom') clothId = 'picnic';
      el.className = 'pat-' + clothId;
    }
    highlightPat();
    $('clearBtn').classList.toggle('hidden', !customUrl);
    syncCustomTile();
  }
  function syncCustomTile() {
    var box = $('patterns');
    if (!box) return;
    var old = box.querySelector('.pbtn[data-id="custom"]');
    if (customUrl && !old) addPatBtn(box, 'custom', 'התמונה שלי', 'pat-custom', customUrl);
    else if (customUrl && old) {
      var sw = old.querySelector('.psw');
      if (sw) sw.style.backgroundImage = 'url("' + customUrl + '")';
    } else if (!customUrl && old && old.parentNode) old.parentNode.removeChild(old);
    highlightPat();
  }
  function highlightPat() {
    var btns = document.querySelectorAll('#patterns .pbtn');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('sel', btns[i].dataset.id === clothId);
    }
  }

  function openDb() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('no idb')); return; }
      var req = indexedDB.open('sushi-table', 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function idbGet(key) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var q = db.transaction('kv', 'readonly').objectStore('kv').get(key);
        q.onsuccess = function () { resolve(q.result || null); };
        q.onerror = function () { reject(q.error); };
      });
    });
  }
  function idbSet(key, val) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var q = db.transaction('kv', 'readwrite').objectStore('kv').put(val, key);
        q.onsuccess = function () { resolve(); };
        q.onerror = function () { reject(q.error); };
      });
    });
  }
  function idbDel(key) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var q = db.transaction('kv', 'readwrite').objectStore('kv').delete(key);
        q.onsuccess = function () { resolve(); };
        q.onerror = function () { reject(q.error); };
      });
    });
  }

  function showMsg(text, ok) {
    var el = $('pickMsg');
    if (!text) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false;
    el.textContent = text;
    el.className = 'msg' + (ok ? ' ok' : '');
  }
  function isImageFile(f) {
    if (!f) return false;
    if (f.type && /^image\//i.test(f.type)) return true;
    return /\.(jpe?g|png|gif|webp|heic|heif|bmp|avif)$/i.test(f.name || '');
  }
  function decodeImage(file, ok, fail) {
    var used = false;
    function fromUrl() {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { ok(img, function () { URL.revokeObjectURL(url); }); };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        fail('לא ניתן לקרוא את התמונה. אם זה HEIC, נסו לשמור כ-JPG או PNG.');
      };
      img.src = url;
    }
    if (window.createImageBitmap) {
      used = true;
      createImageBitmap(file).then(function (bmp) {
        ok(bmp, function () { if (bmp.close) bmp.close(); });
      }).catch(function () { fromUrl(); });
    }
    if (!used) fromUrl();
  }
  function resizeToBlob(src, cb, fail) {
    try {
      var w = src.naturalWidth || src.width, h = src.naturalHeight || src.height;
      if (!w || !h) { fail('הקובץ אינו תמונה תקינה.'); return; }
      var max = 1600, scale = Math.min(1, max / Math.max(w, h));
      var c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * scale));
      c.height = Math.max(1, Math.round(h * scale));
      var g = c.getContext('2d');
      g.fillStyle = '#222';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(src, 0, 0, c.width, c.height);
      c.toBlob(function (blob) {
        if (!blob) fail('לא הצלחנו לשמור את התמונה.');
        else cb(blob);
      }, 'image/jpeg', 0.86);
    } catch (e) {
      fail('התמונה גדולה או בפורמט שאינו נתמך. נסו JPG או PNG.');
    }
  }
  function useCustomBlob(blob) {
    if (customUrl) URL.revokeObjectURL(customUrl);
    customBlob = blob;
    customUrl = URL.createObjectURL(blob);
    clothId = 'custom';
    localStorage.setItem(LS_CLOTH, 'custom');
    applyCloth();
  }
  function loadCustom() {
    return idbGet('customCloth').then(function (blob) {
      if (blob) useCustomBlob(blob);
    }).catch(function () {});
  }

  function ensureAudio() {
    if (!audioCtx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }
  function eatSound() {
    var ctxA = ensureAudio();
    if (!ctxA) return;
    var t = ctxA.currentTime, i, n = 2 * ctxA.sampleRate * 0.09 | 0;
    var buf = ctxA.createBuffer(1, n, ctxA.sampleRate);
    var d = buf.getChannelData(0);
    for (i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2);
    var src = ctxA.createBufferSource();
    src.buffer = buf;
    var bp = ctxA.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 0.8;
    var g = ctxA.createGain();
    g.gain.setValueAtTime(0.55, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    src.connect(bp); bp.connect(g); g.connect(ctxA.destination);
    src.start(t);
    var osc = ctxA.createOscillator();
    var g2 = ctxA.createGain();
    osc.type = 'sine'; osc.frequency.setValueAtTime(180, t);
    osc.frequency.exponentialRampToValueAtTime(70, t + 0.1);
    g2.gain.setValueAtTime(0.2, t);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    osc.connect(g2); g2.connect(ctxA.destination);
    osc.start(t); osc.stop(t + 0.12);
  }

  function sizeCanvas() {
    canvas = $('board');
    if (!canvas) return false;
    var r = canvas.getBoundingClientRect();
    viewW = r.width; viewH = r.height;
    if (viewW < 20 || viewH < 20) return false;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    var pw = Math.round(viewW * dpr), ph = Math.round(viewH * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw; canvas.height = ph;
    }
    ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return true;
  }

  function pieceSizeFor(n, w, h) {
    /* Big pieces; stacking/overlap is expected, especially at high counts. */
    if (n < 1) n = 1;
    var size = Math.sqrt((w * h * 1.35) / n);
    var minS = n >= 200 ? 48 : n >= 100 ? 56 : n >= 50 ? 64 : 80;
    var maxS = Math.min(w, h) * (n <= 8 ? 0.38 : n <= 16 ? 0.32 : n <= 24 ? 0.28 : 0.24);
    size = Math.max(minS, Math.min(size, maxS));
    return size;
  }

  function paintHud() {
    if (mode === 'scatter') {
      $('count').textContent = pieces.length + ' חתיכות';
      $('time').textContent = 'פיזור';
    } else {
      $('count').textContent = (total - left) + ' מתוך ' + total;
      if (!startedAt) $('time').textContent = '0:00';
    }
  }
  function startClock() {
    if (startedAt) return;
    startedAt = Date.now();
    tick = setInterval(function () {
      if (!won && mode === 'eat') $('time').textContent = fmt(Date.now() - startedAt);
    }, 200);
  }
  function stopClock() {
    if (tick) { clearInterval(tick); tick = null; }
  }

  function makePiece(x, y, size, kind) {
    return {
      x: x, y: y,
      rot: rnd(-26, 26) * Math.PI / 180,
      size: size,
      kind: kind == null ? pickI() : kind,
      eaten: false,
      eatT: 0
    };
  }

  function placeAuto() {
    if (!sizeCanvas()) return;
    var n = diff, w = viewW, h = viewH;
    var size = pieceSizeFor(n, w, h);
    lastSize = size;
    var cols = Math.max(1, Math.round(Math.sqrt(n * (w / h))));
    var rows = Math.ceil(n / cols);
    while (cols * rows < n) cols++;
    var cellW = w / cols, cellH = h / rows;
    if (n >= 50) size = Math.max(size, Math.min(cellW * 1.25, cellH * 1.25, Math.min(w, h) * 0.2));
    lastSize = size;
    var cells = [], i, j, tmp;
    for (i = 0; i < rows; i++) for (j = 0; j < cols; j++) cells.push([j, i]);
    for (i = cells.length - 1; i > 0; i--) {
      j = Math.floor(Math.random() * (i + 1));
      tmp = cells[i]; cells[i] = cells[j]; cells[j] = tmp;
    }
    pieces = [];
    for (i = 0; i < n; i++) {
      var jitter = n >= 50 ? 0.35 : 0.5;
      var x = (cells[i][0] + 0.5) * cellW + rnd(-cellW * jitter, cellW * jitter);
      var y = (cells[i][1] + 0.5) * cellH + rnd(-cellH * jitter, cellH * jitter);
      x = Math.max(size * 0.35, Math.min(w - size * 0.35, x));
      y = Math.max(size * 0.35, Math.min(h - size * 0.35, y));
      pieces.push(makePiece(x, y, size, null));
    }
    undoStack = [];
    resetRound();
    paint();
  }

  function resetRound() {
    won = false; startedAt = 0;
    stopClock();
    crumbs = [];
    var i, alive = 0;
    for (i = 0; i < pieces.length; i++) {
      pieces[i].eaten = false;
      pieces[i].eatT = 0;
      alive++;
    }
    total = alive; left = alive;
    $('win').classList.add('hidden');
    paintHud();
    if (mode === 'eat') $('time').textContent = '0:00';
  }

  function setMode(next) {
    mode = next;
    document.documentElement.classList.toggle('scatter', next === 'scatter');
    document.body.classList.toggle('scatter', next === 'scatter');
    $('scatterBar').classList.toggle('hidden', next !== 'scatter');
    $('againTop').textContent = next === 'scatter' ? 'התחל לאכול' : 'שוב';
    paintHud();
    sizeCanvas();
    paint();
  }

  function addBrush(x, y) {
    if (!sizeCanvas()) return;
    var nNow = pieces.length;
    var room = MAX_PIECES - nNow;
    if (room <= 0) { showCap(); return; }
    var count = Math.min(brush, room);
    var size = lastSize || pieceSizeFor(16, viewW, viewH);
    /* Keep pieces large while scattering; they may stack. */
    size = Math.max(size, pieceSizeFor(16, viewW, viewH));
    lastSize = size;
    var added = [], i, px, py, spread;
    spread = size * (count === 1 ? 0 : count <= 5 ? 1.1 : 1.8);
    for (i = 0; i < count; i++) {
      if (count === 1) { px = x; py = y; }
      else {
        var a = rnd(0, Math.PI * 2), r = Math.sqrt(Math.random()) * spread;
        px = x + Math.cos(a) * r;
        py = y + Math.sin(a) * r;
      }
      px = Math.max(size * 0.3, Math.min(viewW - size * 0.3, px));
      py = Math.max(size * 0.3, Math.min(viewH - size * 0.3, py));
      var p = makePiece(px, py, size, null);
      pieces.push(p);
      added.push(p);
    }
    undoStack.push(added);
    if (pieces.length >= MAX_PIECES) showCap();
    resetRound();
    paint();
  }
  function showCap() {
    $('scatterHint').textContent = 'הגעת למקסימום (' + MAX_PIECES + ')';
  }
  function undoPlace() {
    var last = undoStack.pop();
    if (!last || !last.length) return;
    var i, j;
    for (i = 0; i < last.length; i++) {
      j = pieces.indexOf(last[i]);
      if (j >= 0) pieces.splice(j, 1);
    }
    $('scatterHint').textContent = 'נגעו בשולחן כדי להוסיף סושי';
    resetRound();
    paint();
  }
  function wipeAll() {
    pieces = [];
    undoStack = [];
    lastSize = pieceSizeFor(16, viewW || 800, viewH || 400);
    $('scatterHint').textContent = 'נגעו בשולחן כדי להוסיף סושי';
    resetRound();
    paint();
  }

  function paint() {
    if (!ctx && !sizeCanvas()) return;
    ctx.clearRect(0, 0, viewW, viewH);
    var i, p, spr, sc, alpha, now = performance.now();
    for (i = 0; i < pieces.length; i++) {
      p = pieces[i];
      spr = sprites[p.kind];
      sc = 1; alpha = 1;
      if (p.eaten) {
        var k = Math.min(1, (now - p.eatT) / 380);
        sc = k < 0.35 ? 1 + k * 0.5 : 1.18 * (1 - (k - 0.35) / 0.65) * 0.85 + 0.15 * (1 - (k - 0.35) / 0.65);
        if (k >= 0.35) sc = 1.18 * (1 - (k - 0.35) / 0.65);
        if (sc < 0.12) sc = 0.12;
        alpha = 1 - k;
        if (k >= 1) continue;
      }
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot + (p.eaten ? 0.4 : 0));
      ctx.globalAlpha = alpha;
      ctx.scale(sc, sc);
      var hw = p.size / 2, hh = p.size * 0.43;
      if (spr) ctx.drawImage(spr, -hw, -hh, p.size, p.size * 0.86);
      else {
        ctx.fillStyle = '#f7f1e4';
        ctx.beginPath(); ctx.ellipse(0, 0, hw * 0.8, hh * 0.8, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
    for (i = crumbs.length - 1; i >= 0; i--) {
      var c = crumbs[i];
      var t = (now - c.t) / 500;
      if (t >= 1) { crumbs.splice(i, 1); continue; }
      ctx.globalAlpha = 1 - t;
      ctx.fillStyle = c.col;
      ctx.beginPath();
      ctx.arc(c.x + c.dx * t, c.y + c.dy * t, c.r * (1 - t * 0.7), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }
  function needAnim() {
    var i;
    for (i = 0; i < pieces.length; i++) if (pieces[i].eaten && performance.now() - pieces[i].eatT < 400) return true;
    return crumbs.length > 0;
  }
  function tickAnim() {
    anim = 0;
    paint();
    if (needAnim()) anim = requestAnimationFrame(tickAnim);
  }
  function kickAnim() {
    if (!anim) anim = requestAnimationFrame(tickAnim);
  }

  function canvasXY(ev) {
    var r = canvas.getBoundingClientRect();
    var src = ev.changedTouches && ev.changedTouches[0] ? ev.changedTouches[0] : ev;
    return { x: src.clientX - r.left, y: src.clientY - r.top };
  }

  function hitPiece(p, x, y) {
    /* Axis-aligned test in the piece's rotated local space (sprite box). */
    var dx = x - p.x, dy = y - p.y, c = Math.cos(-p.rot), s = Math.sin(-p.rot);
    var lx = dx * c - dy * s, ly = dx * s + dy * c;
    return Math.abs(lx) <= p.size * 0.5 && Math.abs(ly) <= p.size * 0.43;
  }
  function eatAt(x, y) {
    if (won) return;
    var i, p, hit = null, now = performance.now();
    for (i = pieces.length - 1; i >= 0; i--) {
      p = pieces[i];
      if (p.eaten) continue;
      if (hitPiece(p, x, y)) { hit = p; break; }
    }
    if (!hit) return;
    hit.eaten = true;
    hit.eatT = now;
    left--;
    startClock();
    ensureAudio();
    eatSound();
    try { if (navigator.vibrate) navigator.vibrate(18); } catch (e) {}
    var k;
    for (k = 0; k < 6; k++) {
      crumbs.push({
        x: x, y: y, t: now,
        dx: rnd(-30, 30), dy: rnd(-36, 12),
        r: rnd(2, 4.5),
        col: k % 2 ? '#f7f1e4' : '#e07a4a'
      });
    }
    paintHud();
    kickAnim();
    if (left <= 0) setTimeout(win, 420);
  }

  function win() {
    if (won) return;
    won = true;
    stopClock();
    var ms = startedAt ? Date.now() - startedAt : 0;
    $('time').textContent = fmt(ms);
    $('winTime').textContent = fmtHe(ms);
    $('win').classList.remove('hidden');
  }

  function onBoard(ev) {
    ev.preventDefault();
    var pt = canvasXY(ev);
    if (mode === 'scatter') addBrush(pt.x, pt.y);
    else eatAt(pt.x, pt.y);
  }

  function startEating() {
    closeSettingsUi();
    setMode('eat');
    var i, alive = 0;
    for (i = 0; i < pieces.length; i++) {
      pieces[i].eaten = false;
      pieces[i].eatT = 0;
      alive++;
    }
    total = alive; left = alive;
    won = false; startedAt = 0;
    stopClock();
    $('win').classList.add('hidden');
    paintHud();
    $('time').textContent = '0:00';
    requestAnimationFrame(function () { sizeCanvas(); paint(); });
  }

  function restart() {
    if (mode === 'scatter') { startEating(); return; }
    closeSettingsUi();
    setMode('eat');
    placeAuto();
  }

  function addPatBtn(box, id, name, className, bg) {
    var b = document.createElement('button'), sw, sp;
    b.type = 'button';
    b.className = 'pbtn';
    b.dataset.id = id;
    sw = document.createElement('div');
    sw.className = 'psw ' + className;
    if (bg) sw.style.backgroundImage = 'url("' + bg + '")';
    b.appendChild(sw);
    sp = document.createElement('span');
    sp.textContent = name;
    b.appendChild(sp);
    b.onclick = function () {
      clothId = id;
      localStorage.setItem(LS_CLOTH, id);
      applyCloth();
    };
    box.appendChild(b);
    return b;
  }
  function buildSettings() {
    var box = $('patterns'), i, p, b;
    box.innerHTML = '';
    for (i = 0; i < PATS.length; i++) {
      p = PATS[i];
      addPatBtn(box, p.id, p.name, 'pat-' + p.id, null);
    }
    if (customUrl) addPatBtn(box, 'custom', 'התמונה שלי', 'pat-custom', customUrl);
    var diffs = $('diffs');
    diffs.innerHTML = '';
    for (i = 0; i < DIFFS.length; i++) {
      b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn' + (DIFFS[i].n === diff ? ' sel' : '');
      b.dataset.n = String(DIFFS[i].n);
      b.textContent = DIFFS[i].label;
      b.onclick = (function (n) {
        return function () {
          diff = n;
          localStorage.setItem(LS_DIFF, String(n));
          var all = diffs.querySelectorAll('.btn');
          for (var k = 0; k < all.length; k++) all[k].classList.toggle('sel', +all[k].dataset.n === n);
        };
      })(DIFFS[i].n);
      diffs.appendChild(b);
    }
  }

  function openSettings() {
    document.documentElement.classList.add('set');
    document.body.classList.add('set');
    $('settings').classList.remove('hidden');
    $('win').classList.add('hidden');
    highlightPat();
  }
  function closeSettingsUi() {
    document.documentElement.classList.remove('set');
    document.body.classList.remove('set');
    $('settings').classList.add('hidden');
    applyCloth();
  }

  function enterScatter() {
    closeSettingsUi();
    setMode('scatter');
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        sizeCanvas();
        pieces = [];
        undoStack = [];
        lastSize = pieceSizeFor(16, viewW || 800, viewH || 400);
        $('scatterHint').textContent = 'נגעו בשולחן כדי להוסיף סושי';
        resetRound();
        paint();
      });
    });
  }

  $('setBtn').onclick = openSettings;
  $('closeSet').onclick = function () {
    closeSettingsUi();
    setMode('eat');
    requestAnimationFrame(function () { requestAnimationFrame(function () { placeAuto(); }); });
  };
  $('scatterBtn').onclick = enterScatter;
  $('againTop').onclick = restart;
  $('againWin').onclick = restart;
  $('startEat').onclick = startEating;
  $('undoBtn').onclick = undoPlace;
  $('wipeBtn').onclick = wipeAll;

  var brushBtns = document.querySelectorAll('#brushes .btn');
  function paintBrush() {
    for (var i = 0; i < brushBtns.length; i++) {
      brushBtns[i].classList.toggle('sel', +brushBtns[i].dataset.brush === brush);
    }
  }
  for (var bi = 0; bi < brushBtns.length; bi++) {
    brushBtns[bi].onclick = (function (n) {
      return function () {
        brush = n;
        localStorage.setItem(LS_BRUSH, String(n));
        paintBrush();
      };
    })(+brushBtns[bi].dataset.brush);
  }
  paintBrush();

  $('file').addEventListener('change', function () {
    var f = $('file').files && $('file').files[0];
    $('file').value = '';
    if (!f) return;
    if (!isImageFile(f)) { showMsg('נא לבחור קובץ תמונה (JPG, PNG, WebP או דומה).'); return; }
    showMsg('טוען תמונה…', true);
    decodeImage(f, function (img, release) {
      resizeToBlob(img, function (blob) {
        if (release) release();
        useCustomBlob(blob);
        idbSet('customCloth', blob).then(function () {
          showMsg('התמונה נשמרה במכשיר בלבד.', true);
        }).catch(function () {
          showMsg('התמונה מוצגת עכשיו, אך לא נשמרה לאחסון המכשיר.', false);
        });
      }, function (err) { if (release) release(); showMsg(err); });
    }, function (err) { showMsg(err); });
  });
  $('clearBtn').onclick = function () {
    if (customUrl) URL.revokeObjectURL(customUrl);
    customUrl = null; customBlob = null;
    clothId = 'picnic';
    localStorage.setItem(LS_CLOTH, 'picnic');
    idbDel('customCloth').catch(function () {});
    applyCloth();
    showMsg('התמונה הוסרה. חזרנו למפת המשבצות.', true);
  };

  canvas = $('board');
  var lastTouchAt = 0;
  canvas.addEventListener('touchend', function (e) {
    if (!(e.changedTouches && e.changedTouches.length)) return;
    lastTouchAt = Date.now();
    e.preventDefault();
    onBoard(e);
  }, { passive: false });
  canvas.addEventListener('click', function (e) {
    if (Date.now() - lastTouchAt < 700) return; /* already handled by touchend */
    onBoard(e);
  });

  window.addEventListener('resize', function () {
    if (document.body.classList.contains('set')) return;
    sizeCanvas();
    if (mode === 'eat' && left === total && !startedAt && pieces.length && !won) {
      /* keep current layout; just repaint at new size (positions are in css pixels) */
    }
    paint();
  });

  buildSettings();
  applyCloth();
  bakeSprites(function () {
    loadCustom().then(function () {
      applyCloth();
      sizeCanvas();
      placeAuto();
    }).catch(function () {
      sizeCanvas();
      placeAuto();
    });
  });
})();
