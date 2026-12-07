/* חישוב פרשת השבוע מקומית (לוח ארץ ישראל), בלי רשת. UMD: window.CarHubParshaCalc או require().
   נשען על hcal.js (לוח עברי) ועל parsha-data.js (טבלת 14 סוגי השנים + שמות + תקצירים).
   API: upcomingShabbat(rd)           -> R.D. של השבת הקרובה (שבת עצמה אם היום שבת)
        forShabbat(satRD)             -> {rd, greg:{y,m,d}, iso, hebrew, code, parts:[{n,nk,r,s}], holiday:false|label, nextCode}
        forDate(y,m,d)                -> forShabbat(upcomingShabbat(...)) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./hcal.js'), require('./parsha-data.js'));
  else root.CarHubParshaCalc = factory(root.CarHubHCal, root.CarHubParshaData);
})(typeof self !== 'undefined' ? self : this, function (H, D) {
  var byNum = {}; D.PARSHIOT.forEach(function (p) { byNum[p.n] = p; });
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function upcomingShabbat(rd) { return rd + ((6 - H.weekday(rd)) + 7) % 7; }
  function codeFor(satRD) {
    var y = H.fromRD(satRD).y, rh = H.rhRD(y), first = rh + ((6 - H.weekday(rh)) + 7) % 7;
    var t = D.TABLES[H.weekday(rh) + '-' + H.yearLength(y)];
    return t ? t[(satRD - first) / 7] : undefined;
  }
  function partsOf(code) {
    if (!code) return [];
    var s = String(code).split('-').map(Number);
    return s.map(function (n) { return byNum[n]; }).filter(Boolean);
  }
  function titleOf(code) {
    if (!code) return '';
    var c = D.COMBINED[code];
    if (c) return c.nk;
    var p = byNum[+code]; return p ? p.nk : '';
  }
  function rangeOf(code) {
    if (!code) return '';
    var c = D.COMBINED[code]; if (c) return c.r;
    var p = byNum[+code]; return p ? p.r : '';
  }
  // שם חג מקומי לשבת בלי פרשה רגילה (גיבוי; Hebcal נותן שם מדויק כשיש רשת)
  function holidayLabel(h) {
    var m = h.m, d = h.d;
    if (m === 7 && d <= 2) return 'שבת ראש השנה';
    if (m === 7 && d === 10) return 'שבת שובה — יום הכיפורים';
    if (m === 7 && d >= 15 && d <= 21) return 'שבת חול המועד סוכות';
    if (m === 7 && d === 22) return 'שבת שמיני עצרת ושמחת תורה';
    if (m === 1 && d >= 15 && d <= 21) return 'שבת חול המועד פסח';
    if (m === 3 && d === 6) return 'שבת שבועות';
    return 'שבת חג';
  }
  function forShabbat(satRD) {
    var g = H.dateFromRD(satRD), h = H.fromRD(satRD), code = codeFor(satRD), nextCode = null;
    var out = { rd: satRD, greg: g, iso: g.y + '-' + pad(g.m) + '-' + pad(g.d), hebrew: H.hebrewDateString(h), code: code || 0,
      parts: partsOf(code), title: titleOf(code), range: rangeOf(code), holiday: false, nextCode: null, source: 'local' };
    if (!code) {
      out.holiday = holidayLabel(h);
      for (var i = 1; i <= 3 && !nextCode; i++) nextCode = codeFor(satRD + 7 * i) || null;
      out.nextCode = nextCode; out.nextTitle = titleOf(nextCode); out.nextParts = partsOf(nextCode);
    }
    return out;
  }
  function forDate(y, m, d) { return forShabbat(upcomingShabbat(H.rdFromDate(y, m, d))); }
  return { upcomingShabbat: upcomingShabbat, forShabbat: forShabbat, forDate: forDate, codeFor: codeFor, titleOf: titleOf, holidayLabel: holidayLabel };
});
