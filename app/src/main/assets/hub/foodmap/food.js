/* אוכל בדרך: מפת מקומות אוכל לאורך כביש 6 והדרך מאשקלון למרכז.
   מיקום: האפליקציה ברכב (window.__aaLoc / אירוע carlocation), navigator.geolocation, או הדגמה (?sim=hw6 / ?sim=ashkelon-center).
   קלט ברכב: AAInput.steer(dx,dy) = גרירה להזזת המפה, AAInput.zoom(f,x,y) = צביטה (אפליקציה 2.5+), ולחיצות רגילות.
   נתונים: OpenStreetMap (amenity=restaurant/fast_food/cafe/food_court), עד ~3 ק"מ מכבישים 6, 4, 3, 40. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var LS = window.localStorage || { getItem: function () { return null; }, setItem: function () {} };
  var TYPE = { restaurant: ['מסעדה', '🍽️', '#e53950'], fast_food: ['מזון מהיר', '🍔', '#f08a00'], cafe: ['בית קפה', '☕', '#8d5a3b'], food_court: ['מתחם אוכל', '🍱', '#7b3fd1'] };
  var CUIS = { coffee_shop: 'קפה', burger: 'המבורגר', pizza: 'פיצה', regional: 'מקומי', italian: 'איטלקי', asian: 'אסייתי', ice_cream: 'גלידה', sushi: 'סושי', sandwich: 'כריכים',
    kebab: 'קבב', falafel: 'פלאפל', middle_eastern: 'מזרח תיכוני', juice: 'מיצים', shawarma: 'שווארמה', chicken: 'עוף', japanese: 'יפני', mediterranean: 'ים תיכוני', meat: 'בשרים',
    steak_house: 'סטייקיה', breakfast: 'ארוחת בוקר', mexican: 'מקסיקני', pasta: 'פסטה', chinese: 'סיני', hummus: 'חומוס', barbecue: 'על האש', grill: 'גריל', thai: 'תאילנדי',
    french: 'צרפתי', salad: 'סלטים', seafood: 'פירות ים', fish: 'דגים', bakery: 'מאפייה', cake: 'עוגות', dessert: 'קינוחים', vegetarian: 'צמחוני', vegan: 'טבעוני',
    indian: 'הודי', georgian: 'גאורגי', ethiopian: 'אתיופי', yemeni: 'תימני', moroccan: 'מרוקאי', arab: 'ערבי', international: 'בינלאומי', american: 'אמריקאי',
    noodle: 'נודלס', ramen: 'ראמן', bagel: 'בייגל', crepe: 'קרפים', donut: 'סופגניות', fries: 'צ\'יפס', hot_dog: 'נקניקיות', tea: 'תה', dairy: 'חלבי', kosher: 'כשר',
    sausage: 'נקניקיות', lebanese: 'לבנוני', turkish: 'טורקי', greek: 'יווני', asado: 'אסאדו', pita: 'פיתות', bubble_tea: 'באבל טי', wok: 'ווק', fish_and_chips: 'פיש אנד צ\'יפס', toast: 'טוסטים', bistro: 'ביסטרו' };
  var DAYS = { Mo: 1, Tu: 2, We: 3, Th: 4, Fr: 5, Sa: 6, Su: 0 };
  var DAYHE = { Mo: 'ב׳', Tu: 'ג׳', We: 'ד׳', Th: 'ה׳', Fr: 'ו׳', Sa: 'שבת', Su: 'א׳', PH: 'חג', off: 'סגור', closed: 'סגור' };
  var SRC_LABEL = { car: 'GPS הרכב', phone: 'GPS הטלפון', browser: 'GPS', sim: 'הדגמה' };

  var P = [], ROUTES = {}, filter = LS.getItem('fm.filter') || 'all';
  var fix = null, lastNative = 0, follow = true, sim = null, sel = null, lastHead = null, prev = null;
  var night = LS.getItem('fm.night'); night = night == null ? (function (h) { return h < 6 || h >= 18; })(new Date().getHours()) : night === '1';

  // ---------------- map ----------------
  var start = (function () { try { var s = JSON.parse(LS.getItem('fm.last') || 'null'); if (s && s.lat) return s; } catch (e) {} return null; })();
  var map = L.map('map', { zoomControl: false, attributionControl: true, preferCanvas: true, zoomSnap: 1, zoomDelta: 1, wheelPxPerZoomLevel: 90,
    maxBounds: [[29.3, 33.8], [33.6, 36.2]], minZoom: 8, maxZoom: 19, tap: false });
  map.attributionControl.setPrefix(false);
  if (start) map.setView([start.lat, start.lon], 13); else map.fitBounds([[31.35, 34.55], [32.65, 35.1]]);
  var tiles = null;
  function setTiles() {
    if (!tiles) tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);
    document.body.classList.toggle('night', night);
    $('night').textContent = night ? '☀️' : '🌙';
  }
  setTiles();
  var renderer = L.canvas({ padding: 0.3, tolerance: 10 });
  var layer = L.layerGroup().addTo(map);
  var markers = [];

  function radius() { var z = map.getZoom(); return z < 10 ? 3 : z < 12 ? 5 : z < 14 ? 8 : 11; }
  function visible(p) {
    if (filter === 'all') return true;
    if (filter === 'kosher') return p.k === 'yes' || p.k === 'only' || p.k === 'dairy';
    return p.a === filter || (filter === 'restaurant' && p.a === 'food_court');
  }
  function drawMarkers() {
    layer.clearLayers(); markers = [];
    var r = radius(), n = 0;
    P.forEach(function (p) {
      if (!visible(p)) return; n++;
      var m = L.circleMarker([p.la, p.lo], { renderer: renderer, radius: r, color: '#fff', weight: r > 5 ? 2.5 : 1, fillColor: TYPE[p.a][2], fillOpacity: 0.95 });
      m.on('click', function (e) { L.DomEvent.stop(e); openCard(p, true); });
      m.addTo(layer); markers.push(m);
    });
    $('count').textContent = n + ' מקומות אוכל · נתוני OSM';
  }
  var lastR = 0;
  map.on('zoomend', function () { var r = radius(); if (r !== lastR) { lastR = r; markers.forEach(function (m) { m.setRadius(r); m.setStyle({ weight: r > 5 ? 2.5 : 1 }); }); } });
  // tap near (not exactly on) a dot still opens it: big targets for the car screen
  map.on('click', function (e) {
    var best = null, bd = 44 * 44;
    P.forEach(function (p) {
      if (!visible(p)) return;
      var pt = map.latLngToContainerPoint([p.la, p.lo]), dx = pt.x - e.containerPoint.x, dy = pt.y - e.containerPoint.y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = p; }
    });
    if (best) openCard(best, true);
  });

  // car marker
  var carIcon = L.divIcon({ className: 'carm', iconSize: null,
    html: '<div class="ring"></div><svg viewBox="0 0 56 56"><path d="M28 2 L38 20 L28 15 L18 20 Z" fill="#1a73e8" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/></svg>' });
  var car = null, accCircle = null;
  var pinIcon = function (p) { return L.divIcon({ className: 'pin', iconSize: null, html: '<span class="pb" style="background:' + TYPE[p.a][2] + '"></span><span class="pe">' + TYPE[p.a][1] + '</span>' }); };
  var selPin = null;

  // ---------------- location ----------------
  function setChip(cls, txt) { var c = $('gps'); c.className = 'chip ' + cls; c.textContent = txt; }
  function hav(a1, o1, a2, o2) {
    var R = 6371000, r = Math.PI / 180, dA = (a2 - a1) * r, dO = (o2 - o1) * r;
    var x = Math.sin(dA / 2) * Math.sin(dA / 2) + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin(dO / 2) * Math.sin(dO / 2);
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  function bearing(a1, o1, a2, o2) {
    var r = Math.PI / 180, y = Math.sin((o2 - o1) * r) * Math.cos(a2 * r);
    var x = Math.cos(a1 * r) * Math.sin(a2 * r) - Math.sin(a1 * r) * Math.cos(a2 * r) * Math.cos((o2 - o1) * r);
    return (Math.atan2(y, x) / r + 360) % 360;
  }
  function onFix(f, src) {
    if (!f || !isFinite(f.lat) || !isFinite(f.lon)) return;
    if (src !== 'sim' && sim) return;
    if (src === 'browser' && Date.now() - lastNative < 5000) return;
    if (src === 'car' || src === 'phone') lastNative = Date.now();
    var head = isFinite(f.heading) && f.heading !== null && (f.speed == null || f.speed > 1) ? +f.heading : null;
    if (head == null && prev && hav(prev.lat, prev.lon, f.lat, f.lon) > 8) head = bearing(prev.lat, prev.lon, f.lat, f.lon);
    if (!prev || hav(prev.lat, prev.lon, f.lat, f.lon) > 8) prev = { lat: f.lat, lon: f.lon };
    if (head != null) lastHead = head;
    fix = { lat: +f.lat, lon: +f.lon, acc: +f.acc || 0, speed: f.speed, src: src, t: Date.now() };
    var ll = [fix.lat, fix.lon];
    if (!car) { car = L.marker(ll, { icon: carIcon, interactive: false, zIndexOffset: 1000, keyboard: false }).addTo(map); }
    else car.setLatLng(ll);
    var svg = car.getElement() && car.getElement().querySelector('svg');
    if (svg) { svg.style.display = lastHead == null ? 'none' : ''; if (lastHead != null) svg.style.transform = 'rotate(' + lastHead + 'deg)'; }
    if (fix.acc > 30 && fix.acc < 2000) { if (!accCircle) accCircle = L.circle(ll, { radius: fix.acc, interactive: false, color: '#1a73e8', weight: 1, fillOpacity: 0.08 }).addTo(map); else accCircle.setLatLng(ll).setRadius(fix.acc); }
    else if (accCircle) { map.removeLayer(accCircle); accCircle = null; }
    if (follow) {
      if (!onFix.centered) { onFix.centered = true; map.setView(ll, Math.max(map.getZoom(), 14), { animate: false }); }
      else map.panTo(ll, { animate: true, duration: 0.9, easeLinearity: 1, noMoveStart: true });
    }
    var kmh = f.speed != null && isFinite(f.speed) ? Math.round(f.speed * 3.6) : null;
    if (src === 'sim') setChip('sim', 'הדגמה · ' + Math.round(sim.v) + ' קמ"ש');
    else setChip('on', SRC_LABEL[src] + (kmh != null ? ' · ' + kmh + ' קמ"ש' : ''));
    if (sel) updateDist();
    if (!$('list').classList.contains('hidden') && Date.now() - (renderList.t || 0) > 4000) renderList();
    if (src !== 'sim' && (!onFix.saved || Date.now() - onFix.saved > 30000)) { onFix.saved = Date.now(); LS.setItem('fm.last', JSON.stringify({ lat: fix.lat, lon: fix.lon })); }
  }
  window.__aaLoc = function (f) { onFix({ lat: +f.lat, lon: +f.lon, acc: +f.acc || 0, speed: f.speed, heading: f.heading }, f.src === 'car' ? 'car' : 'phone'); };
  window.addEventListener('carlocation', function (e) { if (e.detail) window.__aaLoc(e.detail); });
  if (window.__carLocation) window.__aaLoc(window.__carLocation);
  function startBrowserGeo() {
    if (!navigator.geolocation) return;
    navigator.geolocation.watchPosition(function (p) {
      onFix({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, speed: p.coords.speed, heading: p.coords.heading }, 'browser');
    }, function (err) { if (!fix && !sim) setChip('off', err.code === 1 ? 'אין הרשאת מיקום' : 'אין GPS'); }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  }

  // ---------------- follow / pan / zoom ----------------
  function setFollow(on) {
    follow = on; $('rec').classList.toggle('free', !on);
        if (on && fix) map.setView([fix.lat, fix.lon], Math.max(map.getZoom(), 14), { animate: true });
  }
  map.on('dragstart', function () { setFollow(false); });
  map.on('moveend', function () { if (sel && !fix) updateDist(); });
  map.on('zoomstart', function (e) { /* keep following while zooming */ });
  $('zin').onclick = function () { map.setZoom(Math.round(map.getZoom()) + 1); };
  $('zout').onclick = function () { map.setZoom(Math.round(map.getZoom()) - 1); };
  $('rec').onclick = function () { if (!fix) { setChip(sim ? 'sim' : 'off', fix ? '' : 'עדיין אין מיקום'); return; } setFollow(true); };
  $('night').onclick = function () { night = !night; LS.setItem('fm.night', night ? '1' : '0'); setTiles(); };

  // Android Auto bridge (BioBeat Pulse app 2.3+ forwards drags here; 2.5+ also pinches)
  var pend = { x: 0, y: 0, raf: 0 }, zacc = 0;
  function flushPan() {
    pend.raf = 0;
    if (!$('list').classList.contains('hidden')) { $('lBody').scrollTop -= pend.y; }
    else if (pend.x || pend.y) { setFollow(false); map.panBy([-pend.x, -pend.y], { animate: false }); }
    pend.x = pend.y = 0;
  }
  window.AAInput = {
    steer: function (dx, dy) { pend.x += +dx || 0; pend.y += +dy || 0; if (!pend.raf) pend.raf = requestAnimationFrame(flushPan); },
    end: function () {},
    zoom: function (f, fx, fy) {
      if (!(f > 0)) return;
      zacc += Math.log(f) / Math.LN2;
      if (Math.abs(zacc) >= 0.45) {
        var z = Math.max(8, Math.min(19, Math.round(map.getZoom()) + (zacc > 0 ? 1 : -1))); zacc = 0;
        if (follow && fix) map.setZoom(z, { animate: false });
        else map.setZoomAround(L.point(isFinite(fx) ? fx : map.getSize().x / 2, isFinite(fy) ? fy : map.getSize().y / 2), z, { animate: false });
      }
    }
  };

  // ---------------- opening hours (common OSM forms) ----------------
  function parseHours(s) {
    if (!s) return null;
    s = s.trim();
    if (s === '24/7') return { open: true, txt: 'פתוח 24/7' };
    var now = new Date(), wd = now.getDay(), mins = now.getHours() * 60 + now.getMinutes();
    var yd = (wd + 6) % 7, state = null, known = false;
    var rules = s.split(';');
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i].trim(); if (!r) continue;
      if (/PH|SH|\d{4}|week|"|\[/.test(r)) { if (/^PH/.test(r)) continue; return { open: null }; }
      var m = r.match(/^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?,?\s*)+)?\s*(.*)$/);
      if (!m) return { open: null };
      var days = m[1] ? daySet(m[1]) : [0, 1, 2, 3, 4, 5, 6], times = (m[2] || '').trim();
      if (/^(off|closed)$/i.test(times)) { if (days.indexOf(wd) >= 0) { state = false; known = true; } continue; }
      if (!/^(\d{1,2}:\d{2}-\d{1,2}:\d{2}\+?)(\s*,\s*\d{1,2}:\d{2}-\d{1,2}:\d{2}\+?)*$/.test(times)) return { open: null };
      var spans = times.split(',').map(function (t) { var a = t.trim().replace('+', '').split('-'); return [hm(a[0]), hm(a[1])]; });
      if (days.indexOf(wd) >= 0) {
        known = true; state = false;
        spans.forEach(function (sp) { var e = sp[1] <= sp[0] ? sp[1] + 1440 : sp[1]; if (mins >= sp[0] && mins < e) state = true; });
      }
      if (days.indexOf(yd) >= 0) spans.forEach(function (sp) { if (sp[1] <= sp[0] && mins < sp[1]) { state = true; known = true; } });
    }
    return known ? { open: state } : { open: false };
  }
  function hm(t) { var a = t.split(':'); return (+a[0]) * 60 + (+a[1]); }
  function daySet(str) {
    var out = [];
    str.split(',').forEach(function (part) {
      part = part.trim(); if (!part) return;
      var ab = part.split('-'), a = DAYS[ab[0]], b = ab[1] ? DAYS[ab[1]] : a;
      for (var i = 0, d = a; i < 7; i++) { out.push(d); if (d === b) break; d = (d + 1) % 7; }
    });
    return out;
  }
  function hoursHe(s) {
    return s.replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH|off|closed)\b/g, function (w) { return DAYHE[w]; }).replace(/;\s*/g, ' · ').replace(/24\/7/, 'כל השבוע, 24 שעות');
  }

  // ---------------- card ----------------
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function cuisineHe(c) { return c.split(/[;,]/).map(function (x) { x = x.trim(); return CUIS[x] || x.replace(/_/g, ' '); }).filter(Boolean).join(', '); }
  function kosherHe(k) { return k === 'yes' || k === 'only' ? '✡️ כשר' : k === 'dairy' ? '✡️ כשר (חלבי)' : k === 'no' ? 'לא כשר' : null; }
  function fmtDist(m) { return m < 1000 ? Math.round(m / 10) * 10 + ' מ׳' : (m < 10000 ? (m / 1000).toFixed(1) : Math.round(m / 1000)) + ' ק"מ'; }
  function ref() { return fix ? { lat: fix.lat, lon: fix.lon, car: true } : (function (c) { return { lat: c.lat, lon: c.lng, car: false }; })(map.getCenter()); }
  var DIRS = ['צפונה', 'צפון-מזרחה', 'מזרחה', 'דרום-מזרחה', 'דרומה', 'דרום-מערבה', 'מערבה', 'צפון-מערבה'];
  function updateDist() {
    if (!sel) return;
    var r = ref(), d = hav(r.lat, r.lon, sel.la, sel.lo), b = bearing(r.lat, r.lon, sel.la, sel.lo);
    $('cDist').textContent = fmtDist(d) + ' ' + (r.car ? 'מהרכב' : 'ממרכז המפה') + ' · ' + DIRS[Math.round(b / 45) % 8];
  }
  function openCard(p, fromMap) {
    sel = p; $('list').classList.add('hidden');
    var t = TYPE[p.a];
    $('cIc').textContent = t[1]; $('cName').textContent = p.n;
    $('cAlt').textContent = [p.n2, t[0]].filter(Boolean).join(' · ');
    var rows = [];
    if (p.c) rows.push(['מטבח', esc(cuisineHe(p.c))]);
    var k = kosherHe(p.k); rows.push(['כשרות', k ? esc(k) : '<span style="opacity:.6">לא צוין</span>']);
    if (p.h) {
      var o = parseHours(p.h), st = o && o.open === true ? '<span class="open">פתוח עכשיו</span> · ' : o && o.open === false ? '<span class="closed">סגור עכשיו</span> · ' : '';
      rows.push(['שעות', st + esc(hoursHe(p.h))]);
    } else rows.push(['שעות', '<span style="opacity:.6">לא צוינו</span>']);
    var addr = [p.st, p.ci].filter(Boolean).join(', '); if (addr) rows.push(['כתובת', esc(addr)]);
    if (p.p) rows.push(['טלפון', '<span dir="ltr">' + esc(p.p) + '</span>']);
    $('cRows').innerHTML = rows.map(function (r) { return '<div><b>' + r[0] + '</b><span>' + r[1] + '</span></div>'; }).join('');
    var inApp = !!window.AACar, canNav = inApp && typeof window.AACar.navigate === 'function';
    $('cNote').textContent = inApp && !canNav ? 'לניווט ישיר מהרכב צריך את גרסה 2.5 של האפליקציה.' : '';
    updateDist();
    if (selPin) map.removeLayer(selPin);
    selPin = L.marker([p.la, p.lo], { icon: pinIcon(p), interactive: false, zIndexOffset: 900, keyboard: false }).addTo(map);
    $('card').classList.remove('hidden');
    if (!fromMap || !map.getBounds().pad(-0.15).contains([p.la, p.lo])) {
      setFollow(false);
      map.setView([p.la, p.lo], Math.max(map.getZoom(), 15), { animate: true });
    }
  }
  function closeCard() { sel = null; $('card').classList.add('hidden'); if (selPin) { map.removeLayer(selPin); selPin = null; } }
  $('cClose').onclick = closeCard;
  $('cNav').onclick = function () {
    if (!sel) return;
    if (window.AACar && typeof window.AACar.navigate === 'function') { window.AACar.navigate(sel.la, sel.lo, sel.n); return; }
    if (window.AACar) { $('cNote').textContent = 'לניווט ישיר מהרכב צריך את גרסה 2.5 של האפליקציה.'; return; }
    var android = /Android/i.test(navigator.userAgent);
    var url = android ? 'geo:' + sel.la + ',' + sel.lo + '?q=' + sel.la + ',' + sel.lo + '(' + encodeURIComponent(sel.n) + ')'
      : 'https://www.google.com/maps/dir/?api=1&destination=' + sel.la + ',' + sel.lo;
    window.location.href = url;
  };
  $('cNext').onclick = function () {
    if (!sel) return;
    var r = ref(), cur = sel, dcur = hav(r.lat, r.lon, cur.la, cur.lo);
    var cand = P.filter(function (p) { return visible(p) && p !== cur; }).map(function (p) { return [hav(r.lat, r.lon, p.la, p.lo), p]; })
      .filter(function (x) { return x[0] > dcur || (x[0] === dcur); }).sort(function (a, b) { return a[0] - b[0]; });
    if (cand.length) openCard(cand[0][1], false);
  };

  // ---------------- nearest list ----------------
  var FILTERS = [['all', 'הכול'], ['restaurant', '🍽️ מסעדות'], ['fast_food', '🍔 מהיר'], ['cafe', '☕ קפה'], ['kosher', '✡️ כשר']];
  function renderChips() {
    $('chips').innerHTML = FILTERS.map(function (f) { return '<button class="btn' + (f[0] === filter ? ' on' : '') + '" data-f="' + f[0] + '">' + f[1] + '</button>'; }).join('');
  }
  $('chips').onclick = function (e) {
    var b = e.target.closest('[data-f]'); if (!b) return;
    filter = b.getAttribute('data-f'); LS.setItem('fm.filter', filter); renderChips(); drawMarkers(); renderList();
  };
  function renderList() {
    renderList.t = Date.now();
    var r = ref();
    $('lTitle').textContent = r.car ? 'הכי קרוב לרכב' : 'הכי קרוב למרכז המפה';
    var arr = P.filter(visible).map(function (p) { return [hav(r.lat, r.lon, p.la, p.lo), p]; }).sort(function (a, b) { return a[0] - b[0]; }).slice(0, 40);
    if (!arr.length) { $('lBody').innerHTML = '<div class="empty">אין מקומות בסינון הזה.</div>'; return; }
    $('lBody').innerHTML = arr.map(function (x, i) {
      var p = x[1], t = TYPE[p.a], sub = [t[0], p.c ? cuisineHe(p.c) : '', kosherHe(p.k) || '', p.ci || ''].filter(Boolean).join(' · ');
      return '<div class="row" data-i="' + P.indexOf(p) + '"><div class="ri">' + t[1] + '</div><div class="rt"><div class="rn">' + esc(p.n) + '</div><div class="rs">' + esc(sub) + '</div></div><div class="rd">' + fmtDist(x[0]) + '</div></div>';
    }).join('');
  }
  $('lBody').onclick = function (e) { var row = e.target.closest('[data-i]'); if (row) openCard(P[+row.getAttribute('data-i')], false); };
  $('listBtn').onclick = function () {
    var l = $('list');
    if (l.classList.contains('hidden')) { closeCard(); renderChips(); renderList(); l.classList.remove('hidden'); $('lBody').scrollTop = 0; }
    else l.classList.add('hidden');
  };
  $('lClose').onclick = function () { $('list').classList.add('hidden'); };

  // ---------------- demo drive ----------------
  function simStart(key, x) {
    var R = ROUTES[key]; if (!R) return;
    var pts = R.pts, cum = [0];
    for (var i = 1; i < pts.length; i++) cum.push(cum[i - 1] + hav(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]));
    if (sim) clearInterval(sim.timer);
    sim = { key: key, pts: pts, cum: cum, s: 0, v: 0, x: x || (sim && sim.x) || 1, last: Date.now() };
    sim.timer = setInterval(simTick, 250);
    onFix.centered = false; setFollow(true);
    markSim();
  }
  function simTick() {
    var now = Date.now(), dt = Math.min(1, (now - sim.last) / 1000); sim.last = now;
    var target = 95 + 15 * Math.sin(sim.s / 3000);
    sim.v += Math.max(-6 * dt, Math.min(6 * dt, target - sim.v)) * (sim.v < 40 ? 3 : 1);
    sim.s += sim.v / 3.6 * dt * sim.x;
    var tot = sim.cum[sim.cum.length - 1]; if (sim.s >= tot) sim.s = 0;
    var i = 1; while (i < sim.cum.length - 1 && sim.cum[i] < sim.s) i++;
    var a = sim.pts[i - 1], b = sim.pts[i], f = (sim.s - sim.cum[i - 1]) / Math.max(1, sim.cum[i] - sim.cum[i - 1]);
    var j = Math.min(sim.pts.length - 1, i + 2);
    onFix({ lat: a[0] + (b[0] - a[0]) * f, lon: a[1] + (b[1] - a[1]) * f, acc: 5, speed: sim.v / 3.6, heading: bearing(a[0], a[1], sim.pts[j][0], sim.pts[j][1]) }, 'sim');
  }
  function simStop() { if (sim) { clearInterval(sim.timer); sim = null; } markSim(); setChip(fix && fix.src !== 'sim' ? 'on' : 'off', fix && fix.src !== 'sim' ? SRC_LABEL[fix.src] : 'מחפש GPS…'); if (fix && fix.src === 'sim') fix = null; }
  function markSim() {
    [].forEach.call(document.querySelectorAll('#simPanel [data-r]'), function (b) { b.classList.toggle('on', !!sim && sim.key === b.getAttribute('data-r')); });
    [].forEach.call(document.querySelectorAll('#simPanel [data-x]'), function (b) { b.classList.toggle('on', +b.getAttribute('data-x') === (sim ? sim.x : 1)); });
  }
  $('simBtn').onclick = function () { $('simPanel').classList.toggle('hidden'); markSim(); };
  $('simClose').onclick = function () { $('simPanel').classList.add('hidden'); };
  $('simStop').onclick = function () { simStop(); $('simPanel').classList.add('hidden'); };
  $('simPanel').onclick = function (e) {
    var r = e.target.closest('[data-r]'), x = e.target.closest('[data-x]');
    if (r) { simStart(r.getAttribute('data-r')); $('simPanel').classList.add('hidden'); }
    if (x) { if (sim) sim.x = +x.getAttribute('data-x'); else simStart('hw6', +x.getAttribute('data-x')); markSim(); }
  };

  // ---------------- load data ----------------
  function getJSON(u) { return fetch(u, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); }
  Promise.all([getJSON('/foodmap/places.json'), getJSON('/foodmap/routes.json')]).then(function (res) {
    P = res[0]; ROUTES = res[1];
    renderChips(); drawMarkers();
    var q = new URLSearchParams(location.search), s = q.get('sim');
    if (s && ROUTES[s]) simStart(s, +q.get('x') || 1);
    else startBrowserGeo();
    if (q.get('list')) $('listBtn').onclick();
    var o = q.get('open'); if (o) { var p = P.filter(function (p) { return p.id === o; })[0]; if (p) setTimeout(function () { openCard(p, false); }, 300); }
  }).catch(function () { $('count').textContent = 'שגיאה בטעינת הנתונים'; });
  setTimeout(function () { if (!fix && !sim && !window.AACar && !navigator.geolocation) setChip('off', 'אין GPS'); }, 3000);
})();
