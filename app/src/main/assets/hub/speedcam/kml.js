/* פירוק KML של מפת Google My Maps «מיצו בדרכים» לרשימת מצלמות קומפקטית.
   כל Placemark: ExtendedData (id, latitude, longitude, heading, secondary_heading,
   speed_limit_kmph, camera_type, camera_status, km_on_road, description) + <name> + <Point><coordinates>lon,lat.
   heading הוא כיוון הנסיעה של הרכב המצולם, מעלות עם כיוון השעון מצפון (0=צפון, 90=מזרח).
   אומת מול הצילום: «כביש 2 צפון» ≈ 10°, «כביש 2 דרום» ≈ 193°. secondary_heading הוא הכיוון הנגדי
   במצלמה דו-כיוונית; «-» = אין. */
'use strict';

var MIN_CAMERAS = 150;
var CACHE_OK = 'public, s-maxage=86400, stale-while-revalidate=604800';
var CACHE_FALLBACK = 'public, max-age=60, s-maxage=300, stale-while-revalidate=3600';

function decode(s) {
  return String(s == null ? '' : s)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function num(v) {
  if (v == null) return null;
  var s = String(v).trim();
  if (!s || s === '-' || s.toLowerCase() === 'null') return null;
  var n = parseFloat(s);
  return isFinite(n) ? n : null;
}

function idOf(v) {
  if (v == null) return '';
  var s = String(v).trim();
  if (!s) return '';
  if (/^-?\d+(?:\.\d+)?$/.test(s)) {
    var n = parseFloat(s);
    if (Math.abs(n - Math.round(n)) < 1e-6) return String(Math.round(n));
    return String(n);
  }
  return s;
}

function dataMap(block) {
  var map = {};
  var re = /<Data\s+name="([^"]+)">\s*<value>([\s\S]*?)<\/value>\s*<\/Data>/g;
  var m;
  while ((m = re.exec(block))) map[m[1]] = decode(m[2]);
  return map;
}

function fromDescription(block) {
  var m = /<description>([\s\S]*?)<\/description>/.exec(block);
  if (!m) return {};
  var text = String(m[1])
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  var map = {};
  text.split(/\n/).forEach(function (line) {
    var i = line.indexOf(':');
    if (i < 1) return;
    var k = line.slice(0, i).trim();
    var v = line.slice(i + 1).trim();
    if (k && v && map[k] == null) map[k] = v;
  });
  return map;
}

function point(block) {
  var m = /<coordinates>\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)/.exec(block);
  if (!m) return null;
  return { lon: parseFloat(m[1]), lat: parseFloat(m[2]) };
}

function field(ext, desc, key) {
  if (ext[key] != null && String(ext[key]).trim() !== '') return ext[key];
  if (desc[key] != null && String(desc[key]).trim() !== '') return desc[key];
  return null;
}

function placemark(block) {
  var ext = dataMap(block);
  var desc = fromDescription(block);
  var c = point(block);
  var lat = num(field(ext, desc, 'latitude'));
  var lon = num(field(ext, desc, 'longitude'));
  if (lat == null && c) lat = c.lat;
  if (lon == null && c) lon = c.lon;
  if (lat == null || lon == null || !isFinite(lat) || !isFinite(lon)) return null;
  var nameM = /<name>([\s\S]*?)<\/name>/.exec(block);
  var id = idOf(field(ext, desc, 'id'));
  if (!id) id = lat.toFixed(5) + ',' + lon.toFixed(5);
  return {
    id: id,
    lat: lat,
    lon: lon,
    heading: num(field(ext, desc, 'heading')),
    secondary_heading: num(field(ext, desc, 'secondary_heading')),
    speed_limit_kmph: num(field(ext, desc, 'speed_limit_kmph')),
    camera_type: field(ext, desc, 'camera_type') || '',
    camera_status: field(ext, desc, 'camera_status') || '',
    km_on_road: num(field(ext, desc, 'km_on_road')),
    description: field(ext, desc, 'description') || '',
    name: nameM ? decode(nameM[1]) : ''
  };
}

function parseKml(xml) {
  var out = [];
  if (!xml) return out;
  var re = /<Placemark\b[^>]*>([\s\S]*?)<\/Placemark>/g;
  var m;
  while ((m = re.exec(String(xml)))) {
    var cam = placemark(m[1]);
    if (cam) out.push(cam);
  }
  return out;
}

function snapshotPayload(snap) {
  var cams = (snap && snap.cameras) || [];
  return {
    ok: true,
    fallback: true,
    source: 'snapshot',
    updated: (snap && snap.updated) || '2026-09-05',
    count: cams.length,
    cameras: cams
  };
}

function livePayload(cameras, updated) {
  return {
    ok: true,
    fallback: false,
    source: 'kml',
    updated: updated || null,
    count: cameras.length,
    cameras: cameras
  };
}

/* parsed קצר מדי או חסר → צילום מקומי. אחרת המטען החי עם המטמון הארוך. */
function choose(parsed, snap, updated) {
  if (parsed && parsed.length >= MIN_CAMERAS) {
    return { status: 200, cache: CACHE_OK, body: livePayload(parsed, updated) };
  }
  return { status: 200, cache: CACHE_FALLBACK, body: snapshotPayload(snap) };
}

module.exports = {
  MIN_CAMERAS: MIN_CAMERAS,
  CACHE_OK: CACHE_OK,
  CACHE_FALLBACK: CACHE_FALLBACK,
  parseKml: parseKml,
  choose: choose,
  snapshotPayload: snapshotPayload,
  livePayload: livePayload,
  num: num,
  idOf: idOf
};
