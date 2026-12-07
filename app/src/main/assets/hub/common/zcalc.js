/* חישוב זמני היום מקומי (אלגוריתם NOAA) + לוח שבתות/חגים (ארץ ישראל) — גיבוי לאופליין ל-Hebcal.
   מדויק בד"כ עד ±1–2 דקות לעומת Hebcal; כל המסכים מציגים "חישוב מקומי (משוער)" כשהוא בשימוש.
   API (CarHubZCalc):
     sunDay(y,m,d,lat,lon)        -> {alot, misheyakir, sunrise, sunset, tzeit, ...} אובייקטי Date (או null בקוטב)
     zmanim(y,m,d,lat,lon)        -> sunDay + שעות זמניות (גר"א/מג"א): sofShmaGra, sofShmaMga, sofTfilla, chatzot, minchaGedola, minchaKetana, plag
     candleOffset(lat,lon)        -> דקות לפני שקיעה (ישראל 20; ירושלים 40; חיפה 30; בחו"ל 18 — כמו Hebcal)
     isYomTov(rd) isRest(rd) isCandleDay(rd) erevLabel(rd) restBlockEnd(rd)  (rd = R.D. של hcal.js)
     candleTime(rd,lat,lon)       -> Date הדלקת נרות ; havdalahTime(rd,lat,lon) -> Date צאת שבת/חג (8.5°) של היום האחרון בבלוק */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../parsha/hcal.js'));
  else root.CarHubZCalc = factory(root.CarHubHCal);
})(typeof self !== 'undefined' ? self : this, function (H) {
  'use strict';
  var R = Math.PI / 180;
  function sunMinutes(y, m, d, lat, lon, zenith, rise) {
    function once(jd) {
      var t = (jd - 2451545) / 36525;
      var L0 = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
      var M = 357.52911 + t * (35999.05029 - 0.0001537 * t);
      var e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
      var mr = M * R;
      var C = Math.sin(mr) * (1.914602 - t * (0.004817 + 0.000014 * t)) + Math.sin(2 * mr) * (0.019993 - 0.000101 * t) + Math.sin(3 * mr) * 0.000289;
      var trueLong = L0 + C, omega = 125.04 - 1934.136 * t;
      var lambda = trueLong - 0.00569 - 0.00478 * Math.sin(omega * R);
      var sec = 21.448 - t * (46.815 + t * (0.00059 - t * 0.001813));
      var eps = 23 + (26 + sec / 60) / 60 + 0.00256 * Math.cos(omega * R);
      var dec = Math.asin(Math.sin(eps * R) * Math.sin(lambda * R)) / R;
      var yy = Math.tan(eps * R / 2); yy *= yy;
      var l0r = L0 * R;
      var eq = 4 * (yy * Math.sin(2 * l0r) - 2 * e * Math.sin(mr) + 4 * e * yy * Math.sin(mr) * Math.cos(2 * l0r) - 0.5 * yy * yy * Math.sin(4 * l0r) - 1.25 * e * e * Math.sin(2 * mr)) / R;
      var arg = Math.cos(zenith * R) / (Math.cos(lat * R) * Math.cos(dec * R)) - Math.tan(lat * R) * Math.tan(dec * R);
      if (arg > 1 || arg < -1) return null;
      var ha = Math.acos(arg) / R; if (!rise) ha = -ha;
      return 720 - 4 * (lon + ha) - eq;
    }
    var jd = Date.UTC(y, m - 1, d) / 86400000 + 2440587.5;
    var t1 = once(jd); if (t1 == null) return null;
    var t2 = once(jd + t1 / 1440);
    return t2 == null ? t1 : t2;
  }
  function at(y, m, d, lat, lon, zen, rise) {
    var mi = sunMinutes(y, m, d, lat, lon, zen, rise);
    return mi == null ? null : new Date(Date.UTC(y, m - 1, d) + mi * 60000);
  }
  function sunDay(y, m, d, lat, lon) {
    return {
      alot: at(y, m, d, lat, lon, 106.1, true), misheyakir: at(y, m, d, lat, lon, 101.5, true),
      sunrise: at(y, m, d, lat, lon, 90.833, true), sunset: at(y, m, d, lat, lon, 90.833, false),
      tzeit: at(y, m, d, lat, lon, 98.5, false)
    };
  }
  function zmanim(y, m, d, lat, lon) {
    var s = sunDay(y, m, d, lat, lon);
    if (!s.sunrise || !s.sunset) return s;
    var rise = +s.sunrise, set = +s.sunset, sh = (set - rise) / 12;
    function g(h) { return new Date(rise + h * sh); }
    var mr = rise - 72 * 60000, ms = set + 72 * 60000, shm = (ms - mr) / 12;
    function mg(h) { return new Date(mr + h * shm); }
    s.sofShmaMga = mg(3); s.sofShmaGra = g(3); s.sofTfillaMga = mg(4); s.sofTfilla = g(4);
    s.chatzot = g(6); s.minchaGedola = g(6.5); s.minchaKetana = g(9.5); s.plag = g(10.75);
    return s;
  }
  function dist(a, b, c, d) { var dx = (b - d) * Math.cos(a * R) * 111.32, dy = (a - c) * 110.57; return Math.sqrt(dx * dx + dy * dy); }
  function candleOffset(lat, lon) {
    if (dist(lat, lon, 31.7767, 35.2345) < 12) return 40;   // ירושלים
    if (dist(lat, lon, 32.794, 34.9896) < 12) return 30;    // חיפה
    if (lat > 29.4 && lat < 33.4 && lon > 34.2 && lon < 35.9) return 20;   // שאר ישראל, כמו Hebcal (תל אביב/אשקלון: 20)
    return 18;
  }
  var YT = [[7, 1], [7, 2], [7, 10], [7, 15], [7, 22], [1, 15], [1, 21], [3, 6]];
  var YT_NAME = { '7-1': 'ראש השנה', '7-2': 'ראש השנה', '7-10': 'יום כיפור', '7-15': 'סוכות', '7-22': 'שמיני עצרת', '1-15': 'פסח', '1-21': 'שביעי של פסח', '3-6': 'שבועות' };
  function isYomTov(rd) { var h = H.fromRD(rd); return YT.some(function (x) { return x[0] === h.m && x[1] === h.d; }); }
  function isRest(rd) { return H.weekday(rd) === 6 || isYomTov(rd); }
  function isCandleDay(rd) { return (!isRest(rd) && isRest(rd + 1)) || (H.weekday(rd) === 5 && isRest(rd)); }
  function erevLabel(rd) {
    var h = H.fromRD(rd + 1), n = YT_NAME[h.m + '-' + h.d];
    if (n && H.weekday(rd + 1) === 6) return 'ערב שבת ו' + n;   // חג שחל בשבת
    if (n) return 'ערב ' + n;
    return 'ערב שבת';
  }
  function restBlockEnd(rd) { var e = rd + 1; while (isRest(e + 1)) e++; return e; }
  function ymd(rd) { return H.dateFromRD(rd); }
  function candleTime(rd, lat, lon) {
    var g = ymd(rd), s = sunDay(g.y, g.m, g.d, lat, lon);
    return s.sunset ? new Date(+s.sunset - candleOffset(lat, lon) * 60000) : null;
  }
  function havdalahTime(rd, lat, lon) {   // rd = יום ההדלקה; מחזיר צאת הבלוק (8.5°)
    var e = ymd(restBlockEnd(rd)), s = sunDay(e.y, e.m, e.d, lat, lon);
    return s.tzeit || null;
  }
  return { sunDay: sunDay, zmanim: zmanim, candleOffset: candleOffset, isYomTov: isYomTov, isRest: isRest, isCandleDay: isCandleDay,
    erevLabel: erevLabel, restBlockEnd: restBlockEnd, candleTime: candleTime, havdalahTime: havdalahTime };
});
