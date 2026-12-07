/* «זמנים» — זמני היום, הדלקת נרות והבדלה.
   מקור: Hebcal (https://www.hebcal.com/zmanim ו-/shabbat, ללא מפתח, CORS פתוח) לפי מיקום הרכב (carlocation) — ואם אין, אשקלון (geonameid 295620).
   אין רשת: המטמון של אותו יום/מקום, ואחריו חישוב מקומי (אלגוריתם NOAA, zcalc.js) עם סימון «חישוב מקומי (משוער)».
   הקראה דרך /common/speech.js. ?date=YYYY-MM-DD / ?now=... / ?lat=&lon= / ?offline=1 לבדיקות. */
(function () {
  'use strict';
  var Y = window.CarHubYH, $ = Y.$, H = window.CarHubHCal, Z = window.CarHubZCalc, S = window.CarHubSpeech, SR = window.CarHubShabbatRem;
  var ROWS = [
    ['alotHaShachar', 'alot', 'עלות השחר'], ['misheyakir', 'misheyakir', 'משיכיר (טלית ותפילין)'], ['sunrise', 'sunrise', 'הנץ החמה'],
    ['sofZmanShmaMGA', 'sofShmaMga', 'סוף זמן ק״ש (מג״א)'], ['sofZmanShma', 'sofShmaGra', 'סוף זמן ק״ש (גר״א)'], ['sofZmanTfilla', 'sofTfilla', 'סוף זמן תפילה (גר״א)'],
    ['chatzot', 'chatzot', 'חצות היום'], ['minchaGedola', 'minchaGedola', 'מנחה גדולה'], ['minchaKetana', 'minchaKetana', 'מנחה קטנה'],
    ['plagHaMincha', 'plag', 'פלג המנחה'], ['sunset', 'sunset', 'שקיעה'], ['tzeit85deg', 'tzeit', 'צאת הכוכבים']
  ];
  var off = 0, data = null, shab = null, token = 0;
  function baseDate() {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(Y.q.get('date') || '');
    var n = Y.now(); if (m) return new Date(+m[1], +m[2] - 1, +m[3], n.getHours(), n.getMinutes());
    return n;
  }
  function dayDate() { var b = baseDate(), d = new Date(b.getFullYear(), b.getMonth(), b.getDate() + off, 12, 0, 0); return d; }
  function isoOf(d) { return d.getFullYear() + '-' + Y.pad(d.getMonth() + 1) + '-' + Y.pad(d.getDate()); }
  function locKey(L) { return L.lat.toFixed(2) + ',' + L.lon.toFixed(2); }

  function getTimes(d, L) {   // -> Promise {t:{key:Date}, src}
    var iso = isoOf(d), ck = 'z:' + iso + '|' + locKey(L);
    var geo = L.src === 'default' ? 'geonameid=' + L.geonameid : 'latitude=' + L.lat.toFixed(3) + '&longitude=' + L.lon.toFixed(3) + '&tzid=' + encodeURIComponent(L.tz);
    return Y.fetchJson('https://www.hebcal.com/zmanim?cfg=json&' + geo + '&date=' + iso, 6000).then(function (j) {
      if (j && j.times && j.times.sunset) {
        var t = {}; ROWS.forEach(function (r) { if (j.times[r[0]]) t[r[1]] = j.times[r[0]]; });
        Y.cacheSet(ck, t, 60);
        return { t: conv(t), src: 'hebcal' };
      }
      var c = Y.cacheGet(ck);
      if (c) return { t: conv(c), src: 'cache' };
      var z = Z.zmanim(d.getFullYear(), d.getMonth() + 1, d.getDate(), L.lat, L.lon), out = {};
      ROWS.forEach(function (r) { if (z[r[1]]) out[r[1]] = z[r[1]]; });
      return { t: out, src: 'local' };
    });
  }
  function conv(t) { var o = {}; Object.keys(t).forEach(function (k) { o[k] = new Date(t[k]); }); return o; }

  function srcLabel(s) { return s === 'hebcal' ? 'מקור: Hebcal (hebcal.com)' : s === 'cache' ? 'מקור: Hebcal — נשמר במכשיר (אין רשת)' : 'חישוב מקומי (משוער, עד כדקה–שתיים) — אין רשת'; }
  function fmt(d, L, floor) { return Y.fmtTime(d, L.tz, floor); }

  function render() {
    var L = Y.getLoc(), d = dayDate(), my = ++token, rd = H.rdFromDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
    $('kick').textContent = off === 0 ? 'זמני היום' : 'זמנים ליום';
    var wd = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'][d.getDay()];
    $('ttl').textContent = 'יום ' + wd + ' · ' + H.hebrewDateOfRD(rd);
    $('sub').textContent = d.toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric' }) + ' · ' + L.label;
    $('rows').innerHTML = '<div class="zrow"><span>טוען…</span></div>';
    getTimes(d, L).then(function (r) {
      if (my !== token) return;
      data = { d: d, L: L, r: r };
      var n = Y.now(), isToday = isoOf(d) === isoOf(n), nextKey = null;
      if (isToday) { for (var i = 0; i < ROWS.length; i++) { var t = r.t[ROWS[i][1]]; if (t && +t > +n) { nextKey = ROWS[i][1]; break; } } }
      $('rows').innerHTML = ROWS.filter(function (x) { return r.t[x[1]]; }).map(function (x) {
        var t = r.t[x[1]], past = isToday && +t <= +n;
        return '<div class="zrow' + (x[1] === nextKey ? ' hl' : '') + (past ? ' past' : '') + '" data-k="' + x[1] + '"><span>' + x[2] + (x[1] === nextKey ? '<span class="tag">הבא</span>' : '') + '</span><span class="zt">' + fmt(t, L) + '</span></div>';
      }).join('');
      $('src').textContent = srcLabel(r.src) + (r.src === 'local' ? '' : '') + ' · מיקום: ' + L.label;
    });
    paintShabbat(L);
  }
  function paintShabbat(L) {
    SR.upcoming(Y.now(), L).then(function (r) {
      shab = r ? { r: r, L: L } : null;
      if (!r) { $('shRows').innerHTML = '<div class="zrow"><span>לא נמצא</span></div>'; return; }
      var n = Y.now(), inRest = +n >= +r.candle;
      var wd = new Date(r.iso + 'T12:00:00').toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });
      $('shTitle').textContent = '🕯️ ' + r.label;
      $('shRows').innerHTML = '<div class="zrow ' + (inRest ? 'past' : 'hl') + '"><span>הדלקת נרות · ' + wd + '</span><span class="zt">' + fmt(r.candle, L, true) + '</span></div>' +
        (r.havdalah ? '<div class="zrow"><span>הבדלה / צאת שבת</span><span class="zt">' + fmt(r.havdalah, L) + '</span></div>' : '') +
        '<div class="sub">' + (r.src === 'hebcal' ? 'Hebcal' : r.src === 'cache' ? 'Hebcal (נשמר במכשיר)' : 'חישוב מקומי (משוער)') + '</div>';
    });
  }
  function speechText() {
    if (!data) return '';
    var L = data.L, t = data.r.t, d = data.d, rd = H.rdFromDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
    var parts = ['זמני היום, ' + (L.src === 'default' ? 'אשקלון' : 'לפי מיקום הרכב') + '. ' + H.hebrewDateOfRD(rd) + '.'];
    ROWS.forEach(function (x) { if (t[x[1]]) parts.push(x[2].replace(/ק״ש/, 'קריאת שמע').replace(/מג״א/, 'מָגֵן אברהם').replace(/גר״א/, 'הגאון מוילנה') + ' ' + fmt(t[x[1]], L) + '.'); });
    if (shab && shab.r) {
      parts.push(shab.r.label + ': הדלקת נרות ' + fmt(shab.r.candle, shab.L, true) + (shab.r.havdalah ? ', הבדלה ' + fmt(shab.r.havdalah, shab.L) : '') + '.');
    }
    return parts.join(' ');
  }
  $('prevBtn').addEventListener('click', function () { off--; render(); });
  $('nextBtn').addEventListener('click', function () { off++; render(); });
  $('todayBtn').addEventListener('click', function () { off = 0; render(); });
  Y.wireBack(); Y.wireRead('zmanim', speechText);
  render();
  $('note').textContent = 'סוף זמן ק״ש/תפילה מחושבים לפי שעות זמניות (גר״א ומג״א). עלות השחר 16.1°, משיכיר 11.5°, צאת הכוכבים 8.5°; הדלקת נרות לפי Hebcal (ירושלים 40 דק׳ לפני השקיעה, חיפה 30, שאר הארץ 20). לשאלות מנהג — לפי הוראת רבך.';
  window.__zmanim = { speechText: speechText, data: function () { return data; }, shab: function () { return shab; } };
})();
