/* Car Hub – דפדפן: הקלדת כתובת (מקלדת על המסך או מקלדת רגילה), «⭐ אתרים שמורים» ו«🕒 אחרונים» ב-localStorage בלבד.
   פתיחת אתר = ניווט ישיר של ה-WebView (location.href): אפליקציית Car Hub משאירה כל ניווט http(s) בתוך אותו WebView
   (shouldOverrideUrlLoading), וכפתור הבית 🏠 בסרגל של אנדרואיד אוטו מחזיר תמיד ל-Car Hub. iframe לא מתאים כי רוב האתרים
   (Google, Ynet, Mako...) חוסמים הטמעה עם X-Frame-Options / CSP frame-ancestors.
   נעילת נסיעה: אותה מוסכמה כמו /youtube/ ו-/iptv/ (מעל 30 קמ"ש נועל; שחרור ב-<=25 או אחרי 6 שנ' בין 25–30). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var Q = new URLSearchParams(location.search);
  var LOCK_KMH = 30, UNLOCK_KMH = 25, UNLOCK_HOLD_MS = 6000, FRESH_MS = 10000;
  var SL = window.CarHubSpeedLock || { enabled: function () { return true; }, onChange: function () {} };
  var BMK = 'carhub.browser.bookmarks', HSK = 'carhub.browser.history', HIST_MAX = 30;
  var sim = Q.get('sim'); if (sim && !/^(stop|fast)$/.test(sim)) sim = 'stop';
  var locked = false, belowSince = null;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function load(k) { try { var a = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(a) ? a.filter(function (x) { return x && typeof x.url === 'string'; }) : []; } catch (e) { return []; } }
  function store(k, a) { try { localStorage.setItem(k, JSON.stringify(a)); return true; } catch (e) { return false; } }
  var bm = load(BMK), hist = load(HSK);
  var tab = 'bm';

  // ---------- URL handling ----------
  function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return u; } }
  function pretty(u) { return String(u).replace(/^https?:\/\//, '').replace(/\/$/, ''); }
  /** מחזיר כתובת http(s) תקינה, או חיפוש Google לטקסט שאינו כתובת, או null. */
  function normalize(raw) {
    var s = String(raw || '').trim();
    if (!s) return null;
    if (/^(javascript|data|file|intent|content|about|blob):/i.test(s)) return null;
    if (/^https?:\/\//i.test(s)) { try { var u = new URL(s); return u.hostname ? u.href : null; } catch (e) { return null; } }
    if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^localhost:/i.test(s)) return null;
    var looksUrl = !/\s/.test(s) && (/^[^\/]+\.[^\/]{2,}/.test(s) || /^localhost(:\d+)?(\/|$)/i.test(s) || /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/|$)/.test(s));
    if (looksUrl) { try { var v = new URL('https://' + s); return v.hostname ? v.href : null; } catch (e) { return null; } }
    return 'https://www.google.com/search?q=' + encodeURIComponent(s);
  }
  function isSearch(u) { return /^https:\/\/www\.google\.com\/search\?/.test(u); }

  var msgT = null;
  function msg(t, ok) {
    var m = $('msg'); m.textContent = t; m.classList.toggle('ok', !!ok); m.classList.remove('hidden');
    clearTimeout(msgT); msgT = setTimeout(function () { m.classList.add('hidden'); }, 4000);
  }

  function openUrl(raw, label) {
    if (locked) return;
    var u = normalize(raw);
    if (!u) { msg('הכתובת לא תקינה. אפשר להקליד רק כתובות אתרים (http/https)'); return; }
    hist = hist.filter(function (h) { return h.url !== u; });
    hist.unshift({ url: u, name: label || (isSearch(u) ? '🔍 ' + decodeURIComponent(u.split('q=')[1] || '') : hostOf(u)), t: Date.now() });
    if (hist.length > HIST_MAX) hist = hist.slice(0, HIST_MAX);
    store(HSK, hist);
    location.href = u;
  }

  // ---------- rendering ----------
  var QUICK = [
    { name: 'Google', url: 'https://www.google.com/' }, { name: 'ויקיפדיה', url: 'https://he.wikipedia.org/' },
    { name: 'ynet', url: 'https://www.ynet.co.il/' }, { name: 'וואלה', url: 'https://www.walla.co.il/' },
    { name: 'mako', url: 'https://www.mako.co.il/' }, { name: 'מזג האוויר', url: 'https://www.ims.gov.il/' }
  ];
  function itemHtml(x, i, kind) {
    var letter = (x.name || hostOf(x.url)).replace(/^🔍\s*/, '').trim().charAt(0).toUpperCase() || '🌐';
    return '<div class="item" data-kind="' + kind + '" data-i="' + i + '">' +
      '<button class="open" type="button" data-act="open"><span class="fav">' + esc(kind === 'hist' ? '🕒' : letter) + '</span>' +
      '<span class="tx"><span class="nm">' + esc(x.name || hostOf(x.url)) + '</span><span class="ur">' + esc(pretty(x.url)) + '</span></span></button>' +
      (kind === 'bm' ? '<button class="ib" type="button" data-act="edit" aria-label="עריכה">✏️</button>'
                     : '<button class="ib" type="button" data-act="save" aria-label="שמור לאתרים שמורים">⭐</button><button class="ib" type="button" data-act="del" aria-label="מחק מהאחרונים">✕</button>') +
      '</div>';
  }
  function render() {
    $('tabBm').classList.toggle('on', tab === 'bm'); $('tabHist').classList.toggle('on', tab === 'hist');
    var h = '';
    if (tab === 'bm') {
      if (bm.length) h = bm.map(function (x, i) { return itemHtml(x, i, 'bm'); }).join('');
      else {
        h = '<div class="empty"><b>עדיין אין אתרים שמורים</b>הקלד כתובת למעלה ולחץ «⭐ שמור», או התחל מאחד מאלה:</div>' +
          '<div class="quick">' + QUICK.map(function (q, i) { return '<button type="button" data-quick="' + i + '">' + esc(q.name) + '</button>'; }).join('') + '</div>';
      }
    } else {
      h = hist.length ? hist.map(function (x, i) { return itemHtml(x, i, 'hist'); }).join('') +
        '<div class="quick"><button type="button" id="clearHist">🗑️ נקה את האחרונים</button></div>'
        : '<div class="empty"><b>אין עדיין אתרים אחרונים</b>כל אתר שתפתח יופיע כאן</div>';
    }
    $('list').innerHTML = h;
  }
  function syncClr() { $('clrBtn').classList.toggle('hidden', !$('urlIn').value); }

  // ---------- bookmarks edit ----------
  var editing = -1;   // -1 = new
  function openEdit(i, presetUrl) {
    if (locked) return;
    editing = i;
    var x = i >= 0 ? bm[i] : null;
    $('editTitle').textContent = x ? '✏️ עריכת אתר שמור' : '⭐ שמירת אתר';
    $('bmUrl').value = x ? x.url : (presetUrl || '');
    $('bmName').value = x ? (x.name || '') : (presetUrl ? hostOf(normalize(presetUrl) || presetUrl) : '');
    $('editDel').classList.toggle('hidden', !x);
    $('editMsg').classList.add('hidden');
    $('editModal').classList.remove('hidden');
  }
  function closeEdit() { $('editModal').classList.add('hidden'); }
  function editErr(t) { $('editMsg').textContent = t; $('editMsg').classList.remove('hidden'); }
  function saveEdit() {
    var u = normalize($('bmUrl').value);
    if (!u) { editErr('צריך להקליד כתובת תקינה'); return; }
    var n = $('bmName').value.trim() || hostOf(u);
    var dup = bm.findIndex(function (b) { return b.url === u; });
    if (editing >= 0) { bm[editing] = { name: n, url: u }; if (dup >= 0 && dup !== editing) bm.splice(dup, 1); }
    else if (dup >= 0) bm[dup] = { name: n, url: u };
    else bm.push({ name: n, url: u });
    store(BMK, bm); closeEdit(); tab = 'bm'; render(); msg('האתר נשמר ⭐', true);
  }

  // ---------- on-screen keyboard (car screen delivers clicks only) ----------
  // כל השורות dir=ltr: בפריסה העברית האותיות מסודרות משמאל לימין כמו במקלדת אמיתית (ק…פ, ש…ף, ז…ץ).
  var KB = {
    en: [['1','2','3','4','5','6','7','8','9','0'], ['q','w','e','r','t','y','u','i','o','p'], ['a','s','d','f','g','h','j','k','l'], ['z','x','c','v','b','n','m','-','_']],
    he: [['1','2','3','4','5','6','7','8','9','0'], ['ק','ר','א','ט','ו','ן','ם','פ'], ['ש','ד','ג','כ','ע','י','ח','ל','ך','ף'], ['ז','ס','ב','ה','נ','מ','צ','ת','ץ']]
  };
  var URLX = ['https://', 'www.', '.com', '.co.il', '.org', '.net', '/', '.', ':', '?', '=', '&'];
  var NAMEX = [' ', '.', '-'];
  var kbFor = null, kbLang = 'en', kbText = '';
  function isNameField() { return kbFor === 'bmName'; }
  function buildKeys() {
    var rows = KB[kbLang], h = '';
    rows.forEach(function (r, ri) {
      h += '<div class="krow" dir="ltr">' + r.map(function (k) { return '<button class="k' + (ri === 0 ? ' num' : '') + '" type="button" data-k="' + esc(k) + '">' + esc(k) + '</button>'; }).join('') + '</div>';
    });
    h += '<div class="krow" dir="ltr"><button class="k fn" type="button" data-fn="lang">' + (kbLang === 'he' ? 'EN' : 'עב') + ' 🌐</button>' +
      (isNameField() ? '<button class="k sp" type="button" data-fn="space">רווח</button>' : '') +
      '<button class="k fn" type="button" data-fn="del">⌫</button>' +
      '<button class="k fn" type="button" data-fn="clear">נקה</button>' +
      '<button class="k go" type="button" data-fn="go">' + (kbFor === 'urlIn' ? 'פתח ▶' : '✓ אישור') + '</button></div>';
    $('keys').innerHTML = h;
    var ex = isNameField() ? NAMEX : URLX;
    $('kExtra').innerHTML = ex.map(function (k) { return '<button class="k" type="button" data-k="' + esc(k) + '">' + (k === ' ' ? 'רווח' : esc(k)) + '</button>'; }).join('');
  }
  function paintKb() {
    var he = /[\u0590-\u05FF]/.test(kbText);
    $('kTxt').textContent = kbText; $('kField').classList.toggle('he', he && isNameField());
    $('kField').setAttribute('dir', he && isNameField() ? 'rtl' : 'ltr');
  }
  function openKb(forId) {
    if (locked) return;
    kbFor = forId; kbText = $(forId).value || '';
    kbLang = isNameField() ? 'he' : 'en';
    try { $(forId).blur(); } catch (e) {}
    buildKeys(); paintKb();
    $('kGo').textContent = forId === 'urlIn' ? 'פתח ▶' : '✓ אישור';
    $('kbd').classList.remove('hidden');
  }
  function closeKb(commit) {
    if (kbFor && commit) { $(kbFor).value = kbText; if (kbFor === 'urlIn') syncClr(); }
    kbFor = null; $('kbd').classList.add('hidden');
  }
  function kbGo() {
    var f = kbFor, t = kbText;
    closeKb(true);
    if (f === 'urlIn') openUrl(t);
  }
  $('kbd').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.id === 'kClose') { closeKb(false); return; }
    if (b.id === 'kGo') { kbGo(); return; }
    if (b.hasAttribute('data-k')) { if (kbText.length < 400) kbText += b.getAttribute('data-k'); paintKb(); return; }
    var fn = b.getAttribute('data-fn');
    if (fn === 'lang') { kbLang = kbLang === 'he' ? 'en' : 'he'; buildKeys(); }
    else if (fn === 'space') { kbText += ' '; paintKb(); }
    else if (fn === 'del') { kbText = kbText.slice(0, -1); paintKb(); }
    else if (fn === 'clear') { kbText = ''; paintKb(); }
    else if (fn === 'go') kbGo();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && kbFor) closeKb(false);
  });

  // ---------- events ----------
  $('homeBtn').addEventListener('click', function () { location.href = '/'; });
  $('addrForm').addEventListener('submit', function (e) { e.preventDefault(); openUrl($('urlIn').value); });
  $('urlIn').addEventListener('input', syncClr);
  $('clrBtn').addEventListener('click', function () { $('urlIn').value = ''; syncClr(); });
  $('kbdBtn').addEventListener('click', function () { openKb('urlIn'); });
  // במסך הרכב אין מקלדת מערכת: לחיצה על שדה הכתובת פותחת את המקלדת שעל המסך
  var inCar = false; try { inCar = !!(window.AACar); } catch (e) {}
  if (inCar) $('urlIn').addEventListener('click', function () { openKb('urlIn'); });
  document.querySelectorAll('[data-kbfor]').forEach(function (b) { b.addEventListener('click', function () { openKb(b.getAttribute('data-kbfor')); }); });
  if (inCar) ['bmName', 'bmUrl'].forEach(function (id) { $(id).addEventListener('click', function () { openKb(id); }); });
  $('saveBtn').addEventListener('click', function () {
    var v = $('urlIn').value.trim();
    if (v && !normalize(v)) { msg('הכתובת לא תקינה'); return; }
    openEdit(-1, v ? normalize(v) : '');
  });
  $('editClose').addEventListener('click', closeEdit);
  $('editSave').addEventListener('click', saveEdit);
  $('editDel').addEventListener('click', function () {
    if (editing >= 0) { bm.splice(editing, 1); store(BMK, bm); }
    closeEdit(); render();
  });
  $('editModal').addEventListener('click', function (e) { if (e.target === $('editModal')) closeEdit(); });
  document.querySelector('.tabs').addEventListener('click', function (e) {
    var t = e.target.closest('[data-tab]'); if (t) { tab = t.getAttribute('data-tab'); render(); }
  });
  $('list').addEventListener('click', function (e) {
    var q = e.target.closest('[data-quick]');
    if (q) { openUrl(QUICK[+q.getAttribute('data-quick')].url, QUICK[+q.getAttribute('data-quick')].name); return; }
    if (e.target.closest('#clearHist')) { hist = []; store(HSK, hist); render(); return; }
    var b = e.target.closest('[data-act]'); if (!b) return;
    var it = b.closest('.item'), kind = it.getAttribute('data-kind'), i = +it.getAttribute('data-i');
    var arr = kind === 'bm' ? bm : hist, x = arr[i]; if (!x) return;
    var act = b.getAttribute('data-act');
    if (act === 'open') openUrl(x.url, x.name);
    else if (act === 'edit') openEdit(i);
    else if (act === 'del') { hist.splice(i, 1); store(HSK, hist); render(); }
    else if (act === 'save') openEdit(-1, x.url);
  });
  function pageList(d) { var l = $('list'); l.scrollTop += d * Math.max(60, l.clientHeight * 0.8); }
  $('listUp').addEventListener('click', function () { pageList(-1); });
  $('listDown').addEventListener('click', function () { pageList(1); });
  // מסך הרכב: גרירה מדווחת בלי מיקום אצבע ולכן מוזרקת ממרכז המסך; מקבלים את הדלתא הגולמית
  window.AAInput = {
    steer: function (dx, dy) {
      dy = +dy || 0;
      if (kbFor) return;
      if (!$('editModal').classList.contains('hidden')) { $('mBody').scrollTop -= dy; return; }
      if (locked) return;
      $('list').scrollTop -= dy;
    },
    end: function () {}
  };
  // חזרה מדף חיצוני עם כפתור «אחורה» משחזרת את הדף מהמטמון – מרעננים את הרשימות
  window.addEventListener('pageshow', function () { bm = load(BMK); hist = load(HSK); render(); syncClr(); });

  // ---------- speed lock (same convention as /youtube/ and /iptv/) ----------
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
    $('lockMsg').classList.toggle('hidden', !locked);
    $('wrap').classList.toggle('hidden', locked);
    if (locked) { closeKb(false); closeEdit(); }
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

  render(); syncClr();
  window.CarHubBrowser = { normalize: normalize, bookmarks: function () { return bm.slice(); }, history: function () { return hist.slice(); } };

  // ---------- 2.36: «🛡️ חוסם פרסומות» toggle pill ----------
  (function () {
    var btn = $('abBtn'); if (!btn) return;
    var B = window.AACar;
    var hasNative = !!(B && typeof B.adBlockEnabled === 'function' && typeof B.setAdBlockEnabled === 'function');
    function getCount() {
      if (!hasNative || typeof B.adBlockCount !== 'function') return 0;
      try { return Number(B.adBlockCount()) || 0; } catch (e) { return 0; }
    }
    function paint() {
      if (!hasNative) {
        btn.className = 'abpill na';
        btn.setAttribute('aria-checked', 'false');
        btn.textContent = '🛡️ 2.36+';
        btn.title = 'חוסם פרסומות מובנה דורש Car Hub גרסה 2.36 ומעלה';
        return;
      }
      var on = false;
      try { on = !!B.adBlockEnabled(); } catch (e) {}
      var cnt = getCount();
      btn.className = 'abpill ' + (on ? 'on' : 'off');
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
      btn.textContent = on
        ? (cnt > 0 ? '🛡️ חוסם: פעיל (' + cnt + ')' : '🛡️ חוסם: פעיל')
        : '🛡️ חוסם: כבוי';
      btn.title = on ? 'לחץ לכיבוי חוסם הפרסומות' : 'לחץ להפעלת חוסם הפרסומות';
    }
    btn.addEventListener('click', function () {
      if (!hasNative) {
        showMsg('חוסם הפרסומות המובנה דורש Car Hub גרסה 2.36 ומעלה (להורדה מדף ההורדות)', false);
        return;
      }
      var cur = false;
      try { cur = !!B.adBlockEnabled(); } catch (e) {}
      try { B.setAdBlockEnabled(!cur); } catch (e) {}
      paint();
      showMsg(!cur ? '🛡️ חוסם הפרסומות הופעל' : '🛡️ חוסם הפרסומות כובה', true);
    });
    paint();
    if (hasNative) setInterval(paint, 3000);
  })();
})();
