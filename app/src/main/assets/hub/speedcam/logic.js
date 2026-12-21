/* החלטת התראת מצלמה: מרחק תלוי-מהירות, המצלמה לפני הרכב, וכיוון הנסיעה תואם heading / secondary_heading.
   heading = כיוון הנסיעה של הרכב המצולם, מעלות מצפון עם כיוון השעון.
   אומת בצילום מיצו (2026-09-05): «כביש 2 צפון» heading ≈ 10, «כביש 2 דרום» heading ≈ 193.
   secondary_heading (כשאינו «-») הוא הכיוון השני במצלמה דו-כיוונית, בערך 180° מהראשי. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.CarHubSpeedCamLogic = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';
  var MIN_SPEED_KMH = 15;
  var URBAN_KMH = 50, HIGHWAY_KMH = 110;
  var NEAR_M = 350, FAR_M = 650;
  var AHEAD_TOL = 75;     // המצלמה בתוך חרוט קדמי, לא מאחור
  var HEADING_TOL = 55;   // כיוון הרכב קרוב לכיוון הצילום

  var CATS = {
    speed: { id: 'speed', label: 'מצלמת מהירות', color: '#e53935', alert: true },
    red: { id: 'red', label: 'אור אדום ומהירות', color: '#f57c00', alert: true },
    average: { id: 'average', label: 'מהירות ממוצעת', color: '#8e24aa', alert: true },
    lane: { id: 'lane', label: 'נת״צ / רכבת', color: '#1e88e5', alert: false },
    inactive: { id: 'inactive', label: 'לא פעיל / דחליל / ביטחון', color: '#90a4ae', alert: false }
  };

  function inactiveStatus(cam) {
    return /לא פעיל/.test(String(cam && cam.camera_status || ''));
  }
  /* צבע לפי סוג. דחליל, ביטחון, ומצלמת מהירות/אור אדום שסומנה לא פעילה — אפור.
     נת״צ ורכבת נשארים בקבוצה שלהם גם אם העמדה לא פעילה (הסטטוס מוצג בכרטיס, בלי התראה). */
  function category(cam) {
    var t = String(cam && cam.camera_type || '');
    if (/דחליל/.test(t) || /ביטחון/.test(t)) return 'inactive';
    if (/נתיב|רכבת/.test(t)) return 'lane';
    if (/ממוצעת/.test(t)) return inactiveStatus(cam) ? 'inactive' : 'average';
    if (/אור אדום/.test(t)) return inactiveStatus(cam) ? 'inactive' : 'red';
    if (/מהירות/.test(t)) return inactiveStatus(cam) ? 'inactive' : 'speed';
    return 'inactive';
  }

  function isAlertable(cam) {
    if (inactiveStatus(cam)) return false;
    var c = category(cam);
    return c === 'speed' || c === 'red' || c === 'average';
  }

  function haversine(a1, o1, a2, o2) {
    var R = 6371000, r = Math.PI / 180;
    var dA = (a2 - a1) * r, dO = (o2 - o1) * r;
    var x = Math.sin(dA / 2) * Math.sin(dA / 2) + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin(dO / 2) * Math.sin(dO / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
  }

  function bearing(a1, o1, a2, o2) {
    var r = Math.PI / 180;
    var y = Math.sin((o2 - o1) * r) * Math.cos(a2 * r);
    var x = Math.cos(a1 * r) * Math.sin(a2 * r) - Math.sin(a1 * r) * Math.cos(a2 * r) * Math.cos((o2 - o1) * r);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }

  function angleDelta(a, b) {
    var d = Math.abs((+a) - (+b)) % 360;
    return d > 180 ? 360 - d : d;
  }

  /* ~350 מ׳ עד 50 קמ"ש, עולה לינארית עד ~650 מ׳ ב-110 קמ"ש ומעלה. */
  function warnMeters(kmh) {
    var v = +kmh;
    if (!isFinite(v) || v < 0) v = 0;
    if (v <= URBAN_KMH) return NEAR_M;
    if (v >= HIGHWAY_KMH) return FAR_M;
    return NEAR_M + (v - URBAN_KMH) * ((FAR_M - NEAR_M) / (HIGHWAY_KMH - URBAN_KMH));
  }

  function headingsOf(cam) {
    var h = [];
    if (cam && isFinite(+cam.heading)) h.push((+cam.heading + 360) % 360);
    if (cam && cam.secondary_heading != null && isFinite(+cam.secondary_heading)) h.push((+cam.secondary_heading + 360) % 360);
    return h;
  }

  function isAhead(carHeading, bearingToCam) {
    if (!isFinite(+carHeading) || !isFinite(+bearingToCam)) return false;
    return angleDelta(carHeading, bearingToCam) <= AHEAD_TOL;
  }

  function headingMatches(carHeading, cam) {
    if (!isFinite(+carHeading)) return false;
    var hs = headingsOf(cam);
    for (var i = 0; i < hs.length; i++) if (angleDelta(carHeading, hs[i]) <= HEADING_TOL) return true;
    return false;
  }

  function cooledDown(map, id, now) {
    if (!map || id == null) return true;
    var until = map[String(id)];
    return !(until && until > (now || 0));
  }

  function shouldAlert(cam, fix) {
    var base = { alert: false, dist: null, limit: null, bearing: null };
    if (!cam || !fix) return Object.assign(base, { reason: 'missing' });
    if (!isAlertable(cam)) return Object.assign(base, { reason: 'type' });
    if (!isFinite(+fix.lat) || !isFinite(+fix.lon) || !isFinite(+cam.lat) || !isFinite(+cam.lon)) return Object.assign(base, { reason: 'pos' });
    var kmh = +fix.speedKmh;
    if (!(kmh >= MIN_SPEED_KMH)) return Object.assign(base, { reason: 'speed' });
    var dist = haversine(+fix.lat, +fix.lon, +cam.lat, +cam.lon);
    var limit = warnMeters(kmh);
    base.dist = dist; base.limit = limit;
    if (dist > limit) return Object.assign(base, { reason: 'distance' });
    if (!isFinite(+fix.heading)) return Object.assign(base, { reason: 'heading' });
    var brg = bearing(+fix.lat, +fix.lon, +cam.lat, +cam.lon);
    base.bearing = brg;
    if (!isAhead(+fix.heading, brg)) return Object.assign(base, { reason: 'behind' });
    if (!headingMatches(+fix.heading, cam)) return Object.assign(base, { reason: 'align' });
    return Object.assign(base, { alert: true, reason: 'approach' });
  }

  return {
    CATS: CATS,
    MIN_SPEED_KMH: MIN_SPEED_KMH,
    AHEAD_TOL: AHEAD_TOL,
    HEADING_TOL: HEADING_TOL,
    NEAR_M: NEAR_M,
    FAR_M: FAR_M,
    category: category,
    isAlertable: isAlertable,
    haversine: haversine,
    bearing: bearing,
    angleDelta: angleDelta,
    warnMeters: warnMeters,
    headingsOf: headingsOf,
    isAhead: isAhead,
    headingMatches: headingMatches,
    cooledDown: cooledDown,
    shouldAlert: shouldAlert
  };
});
