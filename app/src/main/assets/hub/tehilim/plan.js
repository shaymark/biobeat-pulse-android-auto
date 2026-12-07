/* תהילים: חלוקת הפרקים לפי ימי החודש העברי (30 ימים) ולפי ימי השבוע. UMD (דפדפן + node לבדיקות).
   חלוקה חודשית: היום בחודש העברי; בחודש של 29 יום, ביום כ״ט קוראים גם את חלק היום ה-30.
   מקורות החלוקה: ספריא (אינדקס ספר תהילים), חב"ד, כוונות — https://www.sefaria.org/Psalms · https://chabadtorah.com/daily-tehillim */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../parsha/hcal.js'));
  else root.CarHubTehilimPlan = factory(root.CarHubHCal);
})(typeof self !== 'undefined' ? self : this, function (H) {
  'use strict';
  // [מפרק, עד פרק] ; פרק קיט מחולק: [119,119,'1-96'] / [119,119,'97-176']
  var MONTHLY = [[1, 9], [10, 17], [18, 22], [23, 28], [29, 34], [35, 38], [39, 43], [44, 48], [49, 54], [55, 59], [60, 65], [66, 68], [69, 71], [72, 76],
    [77, 78], [79, 82], [83, 87], [88, 89], [90, 96], [97, 103], [104, 105], [106, 107], [108, 112], [113, 118], [119, 119, 1, 96], [119, 119, 97, 176],
    [120, 134], [135, 139], [140, 144], [145, 150]];
  var WEEKLY = [[1, 29], [30, 50], [51, 72], [73, 89], [90, 106], [107, 119], [120, 150]];   // ראשון..שבת
  function plain(n) { return H.gematria(n).replace(/[׳״]/g, ''); }
  function seg(a) { return { c1: a[0], c2: a[1], v1: a[2] || null, v2: a[3] || null }; }
  function chaptersOf(s) { var o = []; for (var c = s.c1; c <= s.c2; c++) o.push({ c: c, v1: s.v1, v2: s.v2 }); return o; }
  function label(s) {
    if (s.v1) return 'פרק ' + plain(s.c1) + ' (פסוקים ' + plain(s.v1) + '–' + plain(s.v2) + ')';
    return s.c1 === s.c2 ? 'פרק ' + plain(s.c1) : 'פרקים ' + plain(s.c1) + '–' + plain(s.c2);
  }
  // rd = R.D. של hcal.js; מחזיר {mode, day, segs:[...], chapters:[{c,v1,v2}], label}
  function forRD(rd, mode) {
    var out;
    if (mode === 'weekly') {
      var wd = H.weekday(rd), segs = [seg(WEEKLY[wd])];
      out = { mode: 'weekly', day: wd + 1, segs: segs };
    } else {
      var h = H.fromRD(rd), len = H.monthLength(h.y, h.m), d = h.d, segs2 = [seg(MONTHLY[d - 1])];
      if (d === 29 && len === 29) segs2.push(seg(MONTHLY[29]));
      out = { mode: 'monthly', day: d, segs: segs2 };
    }
    out.chapters = []; out.segs.forEach(function (s) { out.chapters = out.chapters.concat(chaptersOf(s)); });
    out.label = out.segs.map(label).join(' + ');
    return out;
  }
  return { MONTHLY: MONTHLY, WEEKLY: WEEKLY, forRD: forRD, label: label, plain: plain, chaptersOf: chaptersOf };
});
