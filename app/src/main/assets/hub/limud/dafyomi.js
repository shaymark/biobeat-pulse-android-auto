/* דף יומי — חישוב מקומי (גיבוי לאופליין). מחזור 14 התחיל ב-5.1.2020 (ברכות ב׳); המחזור 2711 דפים; אחרי הסיום חוזר לברכות ב׳ (מחזור 15).
   אומת מול Sefaria Calendars API (ראה tools/test-limud.js). UMD. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CarHubDafYomi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // [שם בעברית (כמו בספריא), דף ראשון, מספר דפים]
  var M = [['ברכות', 2, 63], ['שבת', 2, 156], ['עירובין', 2, 104], ['פסחים', 2, 120], ['שקלים', 2, 21], ['יומא', 2, 87], ['סוכה', 2, 55], ['ביצה', 2, 39],
    ['ראש השנה', 2, 34], ['תענית', 2, 30], ['מגילה', 2, 31], ['מועד קטן', 2, 28], ['חגיגה', 2, 26], ['יבמות', 2, 121], ['כתובות', 2, 111], ['נדרים', 2, 90],
    ['נזיר', 2, 65], ['סוטה', 2, 48], ['גיטין', 2, 89], ['קידושין', 2, 81], ['בבא קמא', 2, 118], ['בבא מציעא', 2, 118], ['בבא בתרא', 2, 175], ['סנהדרין', 2, 112],
    ['מכות', 2, 23], ['שבועות', 2, 48], ['עבודה זרה', 2, 75], ['הוריות', 2, 13], ['זבחים', 2, 119], ['מנחות', 2, 109], ['חולין', 2, 141], ['בכורות', 2, 60],
    ['ערכין', 2, 33], ['תמורה', 2, 33], ['כריתות', 2, 27], ['מעילה', 2, 21], ['קינים', 23, 3], ['תמיד', 26, 9], ['מדות', 35, 3], ['נדה', 2, 72]];
  var TOTAL = M.reduce(function (a, x) { return a + x[2]; }, 0);   // 2711
  var START = Date.UTC(2020, 0, 5) / 86400000;
  function gem(n) {
    var ones = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'], tens = ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'], hund = ['', 'ק', 'ר', 'ש', 'ת'];
    var s = hund[Math.floor(n / 100)]; n %= 100;
    if (n === 15) s += 'טו'; else if (n === 16) s += 'טז'; else s += tens[Math.floor(n / 10)] + ones[n % 10];
    return s.length === 1 ? s + '׳' : s.slice(0, -1) + '״' + s.slice(-1);
  }
  function forDate(y, m, d) {
    var i = Math.floor(Date.UTC(y, m - 1, d) / 86400000 - START), cycle = Math.floor(i / TOTAL) + 14; i = ((i % TOTAL) + TOTAL) % TOTAL;
    for (var k = 0; k < M.length; k++) {
      if (i < M[k][2]) { var n = M[k][1] + i; return { masechta: M[k][0], daf: n, label: M[k][0] + ' ' + gem(n), cycle: cycle, local: true }; }
      i -= M[k][2];
    }
    return null;
  }
  return { forDate: forDate, TOTAL: TOTAL, TABLE: M, gem: gem };
});
