/* Hebrew calendar arithmetic (molad / dechiyot) + helpers. UMD: window.CarHubHCal or require().
   Day numbers are R.D. days (1 = 1 Jan 1 CE, Gregorian). Weekday 0=Sunday .. 6=Saturday. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CarHubHCal = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  var EPOCH = -1373428; // R.D. offset such that rdOfRH(y) = elapsedDays(y) + EPOCH
  function isLeap(y) { return ((7 * y + 1) % 19) < 7; }
  function elapsedDays(y) {
    var m = 235 * Math.floor((y - 1) / 19) + 12 * ((y - 1) % 19) + Math.floor((7 * ((y - 1) % 19) + 1) / 19);
    var p = 204 + 793 * (m % 1080);
    var h = 5 + 12 * m + 793 * Math.floor(m / 1080) + Math.floor(p / 1080);
    var day = 1 + 29 * m + Math.floor(h / 24), parts = 1080 * (h % 24) + (p % 1080), alt = day;
    if (parts >= 19440 || (day % 7 === 2 && parts >= 9924 && !isLeap(y)) || (day % 7 === 1 && parts >= 16789 && isLeap(y - 1))) alt = day + 1;
    var w = alt % 7; if (w === 0 || w === 3 || w === 5) alt += 1;
    return alt;
  }
  function rhRD(y) { return elapsedDays(y) + EPOCH; }
  function yearLength(y) { return elapsedDays(y + 1) - elapsedDays(y); }
  // month numbers: 1=Nisan ... 6=Elul, 7=Tishrei ... 12=Adar (13=Adar II in leap years; 12 = Adar I)
  function monthLength(y, m) {
    var L = yearLength(y), leap = isLeap(y);
    switch (m) {
      case 1: case 3: case 5: case 7: case 11: return 30;
      case 2: case 4: case 6: case 10: case 13: return 29;
      case 8: return (L % 10 === 5) ? 30 : 29;
      case 9: return (L % 10 === 3) ? 29 : 30;
      case 12: return leap ? 30 : 29;
    }
  }
  var ORDER_TISHREI = [7, 8, 9, 10, 11, 12, 13, 1, 2, 3, 4, 5, 6]; // walk order from Tishrei
  function monthsOf(y) { var a = ORDER_TISHREI.slice(); if (!isLeap(y)) a.splice(a.indexOf(13), 1); return a; }
  function rdFromDate(yy, mm, dd) { // mm 1..12 Gregorian
    return Math.floor(Date.UTC(yy, mm - 1, dd) / 86400000) + 719163;
  }
  function dateFromRD(rd) { var d = new Date((rd - 719163) * 86400000); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; }
  function fromRD(rd) {
    var y = Math.floor((rd - EPOCH) / 365.2468) + 1;  // lower-ish guess
    while (rhRD(y + 1) <= rd) y++;
    while (rhRD(y) > rd) y--;
    var off = rd - rhRD(y), ms = monthsOf(y), i;
    for (i = 0; i < ms.length; i++) { var ml = monthLength(y, ms[i]); if (off < ml) break; off -= ml; }
    return { y: y, m: ms[i], d: off + 1 };
  }
  function toRD(y, m, d) {
    var off = 0, ms = monthsOf(y);
    for (var i = 0; i < ms.length && ms[i] !== m; i++) off += monthLength(y, ms[i]);
    return rhRD(y) + off + d - 1;
  }
  // R.D. 1 (1 Jan 1 CE) was a Monday => weekday = rd % 7 where 0=Sunday
  function weekday(rd) { return ((rd % 7) + 7) % 7; }

  var MONTH_HE = { 1: 'ניסן', 2: 'אייר', 3: 'סיוון', 4: 'תמוז', 5: 'אב', 6: 'אלול', 7: 'תשרי', 8: 'חשוון', 9: 'כסלו', 10: 'טבת', 11: 'שבט', 12: 'אדר', 13: 'אדר ב׳' };
  function monthName(y, m) { return (m === 12 && isLeap(y)) ? 'אדר א׳' : MONTH_HE[m]; }
  function gematria(n) {
    var ones = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'], tens = ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'], hund = ['', 'ק', 'ר', 'ש', 'ת'];
    var s = '';
    while (n >= 400) { s += 'ת'; n -= 400; }
    s += hund[Math.floor(n / 100)]; n %= 100;
    if (n === 15) s += 'טו'; else if (n === 16) s += 'טז'; else { s += tens[Math.floor(n / 10)] + ones[n % 10]; }
    if (s.length === 1) return s + '׳';
    return s.slice(0, -1) + '״' + s.slice(-1);
  }
  function hebrewDateString(h) { // e.g. ב׳ בטבת התשפ״ז
    return gematria(h.d) + ' ב' + monthName(h.y, h.m) + ' ה' + gematria(h.y % 1000);
  }
  function hebrewDateOfRD(rd) { return hebrewDateString(fromRD(rd)); }
  return { isLeap: isLeap, elapsedDays: elapsedDays, rhRD: rhRD, yearLength: yearLength, monthLength: monthLength, monthsOf: monthsOf,
    rdFromDate: rdFromDate, dateFromRD: dateFromRD, fromRD: fromRD, toRD: toRD, weekday: weekday, gematria: gematria,
    monthName: monthName, hebrewDateString: hebrewDateString, hebrewDateOfRD: hebrewDateOfRD };
});
