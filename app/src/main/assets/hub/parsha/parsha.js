/* «פרשת השבוע» – הפרשה של השבת הקרובה לפי לוח השנה העברי, לוח ארץ ישראל.
   מקור השם והמועד: Hebcal (https://www.hebcal.com/leyning?cfg=json&i=on, ללא מפתח; CORS פתוח).
   אם אין רשת: המטמון האחרון (localStorage carhub.parsha.v1), ואם אין גם הוא — חישוב מקומי מלא (calc.js).
   התקציר והטווח נשלפים מהנתונים המשולבים באפליקציה (parsha-data.js). הקראה דרך /common/speech.js (כמו POI).
   הדגמה/בדיקות: ?date=YYYY-MM-DD מחליף את "היום", ?offline=1 מדלג על הרשת. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var H = window.CarHubHCal, D = window.CarHubParshaData, C = window.CarHubParshaCalc;
  var CACHE_KEY = 'carhub.parsha.v1', API = 'https://www.hebcal.com/leyning?cfg=json&i=on';
  var q = new URLSearchParams(location.search);
  var offline = q.get('offline') === '1';
  var byNum = {}; D.PARSHIOT.forEach(function (p) { byNum[p.n] = p; });

  function today() {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(q.get('date') || '');
    if (m) return H.rdFromDate(+m[1], +m[2], +m[3]);
    var d = new Date(); return H.rdFromDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }
  var baseRD = C.upcomingShabbat(today()), offset = 0, token = 0, cur = null;

  function readCache() { try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function writeCache(iso, item) {
    var c = readCache(); c[iso] = item;
    var keys = Object.keys(c).sort(); while (keys.length > 8) delete c[keys.shift()];
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)); } catch (e) {}
  }
  function codeStr(n) { return Array.isArray(n) ? n.join('-') : (n == null ? 0 : String(n)); }
  function fetchHebcal(iso) {   // -> item minimal or null
    if (offline || !window.fetch) return Promise.resolve(null);
    var ctl = window.AbortController ? new AbortController() : null, to = setTimeout(function () { if (ctl) ctl.abort(); }, 5000);
    return fetch(API + '&start=' + iso + '&end=' + iso, ctl ? { signal: ctl.signal } : {}).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      clearTimeout(to);
      var its = (j && j.items) || [];
      var sh = its.filter(function (x) { return x.type === 'shabbat'; })[0];
      if (sh) return { kind: 'parsha', code: codeStr(sh.parshaNum), nameHe: sh.name && sh.name.he, hdate: sh.hdate };
      var hol = its.filter(function (x) { return x.date === iso && x.type === 'holiday'; })[0];
      if (hol) return { kind: 'holiday', holidayHe: hol.name && hol.name.he, hdate: hol.hdate };
      return null;
    }).catch(function () { clearTimeout(to); return null; });
  }

  function partsFor(code) { return String(code).split('-').map(Number).map(function (n) { return byNum[n]; }).filter(Boolean); }
  function dispName(code, nameHe) { return nameHe || C.titleOf(code); }
  // "בראשית 41:1–44:17" – the numbers must stay left-to-right inside the RTL line
  function rangeHtml(r) {
    return String(r || '').split(/ – /).map(function (seg) {
      var i = seg.lastIndexOf(' '); if (i < 0) return esc(seg);
      return esc(seg.slice(0, i)) + ' <bdi dir="ltr">' + esc(seg.slice(i + 1)) + '</bdi>';
    }).join(' – ');
  }
  function fmtGreg(g) { return g.d + '.' + g.m + '.' + g.y; }

  function build(rd, net, src) {
    var loc = C.forShabbat(rd), out = { loc: loc, source: src, mismatch: false };
    if (net && net.kind === 'parsha') {
      out.mismatch = String(net.code) !== String(loc.code);
      out.code = net.code; out.title = dispName(net.code, net.nameHe); out.parts = partsFor(net.code); out.range = loc.range;
      if (out.mismatch) out.range = (D.COMBINED[net.code] || byNum[+net.code] || {}).r || '';
      out.holiday = false;
    } else if (net && net.kind === 'holiday') {
      out.holiday = net.holidayHe || loc.holiday; out.code = 0; out.title = ''; out.parts = [];
    } else {
      out.code = loc.code; out.title = loc.title; out.parts = loc.parts; out.range = loc.range; out.holiday = loc.holiday;
    }
    if (out.holiday) { out.nextTitle = loc.nextTitle; out.nextParts = loc.nextParts; }
    return out;
  }

  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
  function render(v) {
    cur = v; var loc = v.loc, g = loc.greg;
    var rel = offset === 0 ? (baseRD === today() ? 'פרשת השבוע — היום שבת' : 'פרשת השבוע — השבת הקרובה') : (offset < 0 ? 'שבת שעברה' : 'שבת עתידית');
    $('kick').textContent = rel;
    var cards = '';
    if (v.holiday) {
      $('ttl').textContent = v.holiday;
      $('rng').textContent = 'אין השבוע פרשה רגילה — הקריאה היא של החג.';
      cards += '<div class="card hol"><h2>' + esc(v.holiday) + '</h2><p>בשבת זו קוראים בתורה מענייני החג ולא את פרשת השבוע הרגילה.' + (v.nextTitle ? ' הפרשה הבאה: <b>' + esc(v.nextTitle) + '</b>.' : '') + '</p></div>';
      (v.nextParts || []).forEach(function (p) { cards += '<div class="card"><h2>הפרשה הבאה: ' + esc(p.nk) + ' · ' + rangeHtml(p.r) + '</h2><p>' + esc(p.s) + '</p></div>'; });
    } else {
      $('ttl').textContent = 'פרשת ' + v.title;
      $('rng').innerHTML = v.range ? 'קריאה בתורה: ' + rangeHtml(v.range) : '';
      v.parts.forEach(function (p) {
        cards += '<div class="card"><h2>' + (v.parts.length > 1 ? 'פרשת ' + esc(p.nk) + ' · ' : 'תקציר · ') + rangeHtml(p.r) + '</h2><p>' + esc(p.s) + '</p></div>';
      });
    }
    $('dates').textContent = 'שבת ' + loc.hebrew + ' · ' + fmtGreg(g);
    $('cards').innerHTML = cards;
    $('src').textContent = (v.source === 'hebcal' ? 'שם הפרשה והתאריך: Hebcal (hebcal.com, לוח ארץ ישראל)'
      : v.source === 'cache' ? 'שם הפרשה: Hebcal (נשמר במכשיר, ללא חיבור כרגע)' : 'שם הפרשה: חישוב מקומי של הלוח העברי (לוח ארץ ישראל), ללא חיבור')
      + ' · התקציר נכתב לאפליקציה ואינו תחליף ללימוד הפרשה';
    $('nowBtn').disabled = offset === 0;
    paintPlay();
  }

  function speechText(v) {
    var t;
    if (v.holiday) { t = 'שבת חג. ' + v.holiday + '. אין השבוע פרשה רגילה.' + (v.nextTitle ? ' הפרשה הבאה: ' + v.nextTitle + '. ' + (v.nextParts || []).map(function (p) { return p.s; }).join(' ') : ''); }
    else if (v.parts.length > 1) t = 'פרשת ' + v.title.replace(/־/g, ' ו') + '. ' + v.parts.map(function (p) { return 'פרשת ' + p.nk + ': ' + p.s; }).join(' ');
    else t = 'פרשת ' + v.title + '. ' + (v.parts[0] ? v.parts[0].s : '');
    return t;
  }

  function load() {
    var my = ++token, rd = baseRD + 7 * offset, loc = C.forShabbat(rd), c = readCache()[loc.iso];
    var first = build(rd, c || null, c ? 'cache' : 'local'); render(first);          // תצוגה מיידית: מטמון או חישוב
    fetchHebcal(loc.iso).then(function (net) {
      if (my !== token) return;
      if (net) { writeCache(loc.iso, net); render(build(rd, net, 'hebcal')); }
    });
  }

  function paintPlay() {
    var on = CarHubSpeech.playing() === 'parsha';
    $('readBtn').textContent = on ? '■ עצור' : '🔊 הקרא';
    $('readBtn').classList.toggle('on', on);
  }
  var toastT;
  function toast(m) { var t = $('toast'); t.textContent = m; t.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(function () { t.classList.add('hidden'); }, 4000); }

  $('readBtn').addEventListener('click', function () {
    if (CarHubSpeech.playing() === 'parsha') { CarHubSpeech.stop(); return; }
    if (!cur || !CarHubSpeech.speak(speechText(cur), 'parsha')) toast('אין תמיכה בהקראה במכשיר זה');
  });
  function go(n) { CarHubSpeech.stop(); offset = n; load(); }
  $('prevBtn').addEventListener('click', function () { go(offset - 1); });
  $('nextBtn').addEventListener('click', function () { go(offset + 1); });
  $('nowBtn').addEventListener('click', function () { go(0); });
  $('homeBtn').addEventListener('click', function () { CarHubSpeech.stop(); location.href = '/yahadut/'; });
  CarHubSpeech.onChange(paintPlay);
  window.addEventListener('pagehide', function () { CarHubSpeech.stop(); });
  var prev = window.__aaTtsEvent;
  window.__aaTtsEvent = function (id, ev) { if (typeof prev === 'function') prev(id, ev); if (ev === 'nolang') toast('אין קול עברי בטלפון. התקן "עברית" בהגדרות המרת טקסט לדיבור.'); };

  load();
  window.__parsha = { cur: function () { return cur; }, offset: function () { return offset; }, speechText: function () { return cur ? speechText(cur) : ''; } };
})();
