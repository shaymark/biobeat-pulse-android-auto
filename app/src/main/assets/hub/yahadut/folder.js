/* תיקיית «יהדות»: כותרות משנה חיות (חישוב מקומי, בלי רשת): תהילים של היום, שעת הדלקת נרות / שקיעה, דף יומי, פרשה. */
(function () {
  'use strict';
  var Y = window.CarHubYH, $ = Y.$, H = window.CarHubHCal, n = Y.now(), rd = H.rdFromDate(n.getFullYear(), n.getMonth() + 1, n.getDate());
  var L = Y.getLoc();
  try { var r = window.CarHubParshaCalc.forShabbat(window.CarHubParshaCalc.upcomingShabbat(rd)); $('psSub').textContent = r.holiday ? r.holiday : r.title; } catch (e) {}
  try {
    var m; try { m = localStorage.getItem('carhub.tehilim.mode') === 'weekly' ? 'weekly' : 'monthly'; } catch (e) { m = 'monthly'; }
    $('thSub').textContent = window.CarHubTehilimPlan.forRD(rd, m).label;
  } catch (e) {}
  try { $('ldSub').textContent = window.CarHubDafYomi.forDate(n.getFullYear(), n.getMonth() + 1, n.getDate()).label; } catch (e) {}
  try {
    var Z = window.CarHubZCalc, s = Z.sunDay(n.getFullYear(), n.getMonth() + 1, n.getDate(), L.lat, L.lon);
    $('zmSub').textContent = 'שקיעה ' + Y.fmtTime(s.sunset, L.tz);
    var c = null;
    for (var d = rd; d < rd + 9 && !c; d++) if (Z.isCandleDay(d)) c = d;
    if (c != null) {
      var ct = Z.candleTime(c, L.lat, L.lon), dd = H.dateFromRD(c);
      $('shSub').textContent = (c === rd ? 'היום ' : 'הדלקה ') + Y.fmtTime(ct, L.tz, true) + (c === rd ? '' : ' · ' + ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'][H.weekday(c)]);
    }
  } catch (e) {}
})();
