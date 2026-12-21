/* מפת מצלמות מהירות: Leaflet + OSM, סימון לפי סוג, כרטיס עברי, רשימת קרובות ומיקום הרכב.
   הנתונים מגיעים מ-CarHubSpeedCam (API → מטמון → /speedcam/cameras.json). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var Lgc = window.CarHubSpeedCamLogic;
  var FILTERS = [
    { id: 'all', label: 'הכל' },
    { id: 'speed', label: 'מהירות' },
    { id: 'red', label: 'אור אדום' },
    { id: 'average', label: 'ממוצעת' },
    { id: 'lane', label: 'נת״צ / רכבת' },
    { id: 'inactive', label: 'לא פעיל' }
  ];
  var LS = window.localStorage || { getItem: function () { return null; }, setItem: function () {} };
  var filter = LS.getItem('carhub.speedCam.filter') || 'all';
  if (!FILTERS.some(function (f) { return f.id === filter; })) filter = 'all';
  var cams = [], fix = null, follow = true, lastHead = null, sel = null;

  var map = L.map('map', {
    zoomControl: false, attributionControl: true, preferCanvas: true,
    zoomSnap: 1, zoomDelta: 1, maxBounds: [[29.15, 34.1], [33.6, 36.0]], minZoom: 7, maxZoom: 18, tap: false
  });
  map.attributionControl.setPrefix(false);
  map.setView([31.4, 34.9], 8);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(map);
  var layer = L.layerGroup().addTo(map);
  var markers = [];
  var carIcon = L.divIcon({
    className: 'carm', iconSize: null,
    html: '<div class="ring"></div><svg viewBox="0 0 56 56"><path d="M28 2 L38 20 L28 15 L18 20 Z" fill="#1a73e8" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/></svg>'
  });
  var car = null;

  function catOf(c) { return Lgc.category(c); }
  function colorOf(c) { var k = catOf(c); return (Lgc.CATS[k] && Lgc.CATS[k].color) || '#90a4ae'; }
  function visible(c) { return filter === 'all' || catOf(c) === filter; }
  function radius() { var z = map.getZoom(); return z < 10 ? 4 : z < 12 ? 6 : z < 14 ? 8 : 11; }

  function draw() {
    layer.clearLayers(); markers = [];
    var r = radius(), n = 0;
    cams.forEach(function (c) {
      if (!visible(c)) return;
      n++;
      var m = L.circleMarker([c.lat, c.lon], {
        radius: r, color: '#fff', weight: r > 6 ? 2 : 1.2, fillColor: colorOf(c), fillOpacity: 0.95
      });
      m.on('click', function (e) { L.DomEvent.stop(e); openCard(c); });
      m.addTo(layer);
      markers.push(m);
    });
    var src = (window.__scMeta && window.__scMeta.source) || '';
    var when = (window.__scMeta && window.__scMeta.updated) || '';
    $('count').textContent = n + ' מצלמות על המפה' + (cams.length && n !== cams.length ? ' · ' + cams.length + ' בסינון' : '') + (when ? ' · ' + when : '') + (src === 'snapshot' || src === 'mitsu' ? ' · עותק מקומי' : '');
  }
  map.on('zoomend', function () {
    var r = radius();
    markers.forEach(function (m) { m.setRadius(r); m.setStyle({ weight: r > 6 ? 2 : 1.2 }); });
  });
  map.on('click', function (e) {
    var best = null, bd = 48 * 48;
    cams.forEach(function (c) {
      if (!visible(c)) return;
      var pt = map.latLngToContainerPoint([c.lat, c.lon]);
      var dx = pt.x - e.containerPoint.x, dy = pt.y - e.containerPoint.y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = c; }
    });
    if (best) openCard(best);
  });

  function row(label, value) {
    if (value == null || value === '') return '';
    return '<div><b>' + label + '</b><span>' + esc(value) + '</span></div>';
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function distText(c) {
    if (!fix) return '';
    var m = Lgc.haversine(fix.lat, fix.lon, c.lat, c.lon);
    if (m < 1000) return Math.round(m) + ' מ׳';
    return (m / 1000).toFixed(m < 10000 ? 1 : 0) + ' ק״מ';
  }
  function openCard(c) {
    sel = c;
    $('list').classList.add('hidden');
    $('card').classList.remove('hidden');
    $('cDot').style.background = colorOf(c);
    var cat = Lgc.CATS[catOf(c)];
    $('cType').textContent = (cat && cat.label) || c.camera_type || 'מצלמה';
    $('cDist').textContent = distText(c) || 'מרחק לא ידוע';
    var limit = c.speed_limit_kmph != null ? Math.round(c.speed_limit_kmph) + ' קמ״ש' : '';
    var heads = [];
    if (c.heading != null) heads.push(Math.round(c.heading) + '°');
    if (c.secondary_heading != null) heads.push(Math.round(c.secondary_heading) + '°');
    $('cRows').innerHTML =
      row('סוג', c.camera_type) +
      row('מהירות', limit) +
      row('כביש', c.description) +
      row('מצב', c.camera_status) +
      row('כיוון', heads.join(' / ')) +
      row('ק״מ', c.km_on_road != null ? String(c.km_on_road) : '') +
      row('שם', c.name);
    map.panTo([c.lat, c.lon], { animate: true });
  }
  function renderFilters() {
    $('filters').innerHTML = FILTERS.map(function (f) {
      var col = f.id === 'all' ? '' : '<i class="dot" style="background:' + (Lgc.CATS[f.id] ? Lgc.CATS[f.id].color : '#fff') + '"></i>';
      return '<button type="button" class="btn' + (f.id === filter ? ' on' : '') + '" data-f="' + f.id + '">' + col + f.label + '</button>';
    }).join('');
  }
  $('filters').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    filter = b.getAttribute('data-f');
    try { LS.setItem('carhub.speedCam.filter', filter); } catch (err) {}
    renderFilters(); draw();
    if (!$('list').classList.contains('hidden')) renderNear();
  });

  function renderNear() {
    var body = $('lBody');
    if (!fix) { body.innerHTML = '<div class="empty">ממתינים למיקום הרכב</div>'; return; }
    var rows = cams.filter(visible).map(function (c) {
      return { c: c, d: Lgc.haversine(fix.lat, fix.lon, c.lat, c.lon) };
    }).sort(function (a, b) { return a.d - b.d; }).slice(0, 12);
    if (!rows.length) { body.innerHTML = '<div class="empty">אין מצלמות בסינון הזה</div>'; return; }
    body.innerHTML = '';
    rows.forEach(function (r) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'row';
      var limit = r.c.speed_limit_kmph != null ? Math.round(r.c.speed_limit_kmph) + ' קמ״ש' : '';
      b.innerHTML = '<i class="rdot" style="background:' + colorOf(r.c) + '"></i><div class="rt"><div class="rn"></div><div class="rs"></div></div><div class="rd"></div>';
      b.querySelector('.rn').textContent = (Lgc.CATS[catOf(r.c)] && Lgc.CATS[catOf(r.c)].label) || r.c.camera_type;
      b.querySelector('.rs').textContent = (r.c.description || '') + (limit ? ' · ' + limit : '');
      b.querySelector('.rd').textContent = r.d < 1000 ? Math.round(r.d) + ' מ׳' : (r.d / 1000).toFixed(1) + ' ק״מ';
      b.addEventListener('click', function () { openCard(r.c); });
      body.appendChild(b);
    });
  }

  function setChip(cls, txt) { var c = $('gps'); c.className = 'chip ' + cls; c.textContent = txt; }
  function onFix(f) {
    if (!f || !isFinite(+f.lat) || !isFinite(+(f.lon != null ? f.lon : f.lng))) return;
    var lat = +f.lat, lon = +(f.lon != null ? f.lon : f.lng);
    var head = isFinite(+f.heading) && +f.heading >= 0 ? +f.heading : null;
    if (head != null) lastHead = head;
    fix = { lat: lat, lon: lon };
    var ll = [lat, lon];
    if (!car) car = L.marker(ll, { icon: carIcon, interactive: false, zIndexOffset: 1000, keyboard: false }).addTo(map);
    else car.setLatLng(ll);
    var svg = car.getElement() && car.getElement().querySelector('svg');
    if (svg) {
      svg.style.display = lastHead == null ? 'none' : '';
      if (lastHead != null) svg.style.transform = 'rotate(' + lastHead + 'deg)';
    }
    if (follow) {
      if (!onFix.centered) { onFix.centered = true; map.setView(ll, Math.max(map.getZoom(), 13), { animate: false }); }
      else map.panTo(ll, { animate: true, duration: 0.8 });
    }
    var kmh = f.speed != null && isFinite(+f.speed) ? Math.round(+f.speed * 3.6) : null;
    setChip('on', 'GPS' + (kmh != null ? ' · ' + kmh + ' קמ״ש' : ''));
    if (sel) $('cDist').textContent = distText(sel);
    if (!$('list').classList.contains('hidden')) renderNear();
    if (window.CarHubSpeedCam && typeof window.CarHubSpeedCam.feed === 'function') {
      try { window.CarHubSpeedCam.feed(f); } catch (e) {}
    }
  }
  var prevLoc = window.__aaLoc;
  function wrapped(f) { onFix(f); if (typeof prevLoc === 'function' && !prevLoc.__speedcam) { try { prevLoc(f); } catch (e) {} } }
  wrapped.__map = 1;
  if (!window.__aaLoc || !window.__aaLoc.__speedcam) window.__aaLoc = wrapped;
  else {
    var outer = window.__aaLoc;
    window.__aaLoc = function (f) { onFix(f); try { outer(f); } catch (e) {} };
    window.__aaLoc.__speedcam = 1;
  }
  window.addEventListener('carlocation', function (e) { if (e.detail) onFix(e.detail); });
  if (window.__carLocation) onFix(window.__carLocation);
  if (navigator.geolocation) {
    navigator.geolocation.watchPosition(function (p) {
      onFix({ lat: p.coords.latitude, lon: p.coords.longitude, speed: p.coords.speed, heading: p.coords.heading });
    }, function () { if (!fix) setChip('off', 'אין GPS'); }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  }

  function setFollow(on) { follow = on; $('rec').classList.toggle('free', !on); if (on && fix) map.setView([fix.lat, fix.lon], Math.max(map.getZoom(), 13)); }
  map.on('dragstart', function () { setFollow(false); });
  $('zin').onclick = function () { map.setZoom(Math.round(map.getZoom()) + 1); };
  $('zout').onclick = function () { map.setZoom(Math.round(map.getZoom()) - 1); };
  $('rec').onclick = function () { if (!fix) { setChip('off', 'עדיין אין מיקום'); return; } setFollow(true); };
  $('homeBtn').onclick = function () { location.href = '/'; };
  $('cClose').onclick = function () { $('card').classList.add('hidden'); sel = null; };
  $('nearBtn').onclick = function () { $('card').classList.add('hidden'); $('list').classList.remove('hidden'); renderNear(); };
  $('lClose').onclick = function () { $('list').classList.add('hidden'); };
  $('testBtn').onclick = function () {
    var SC = window.CarHubSpeedCam;
    var cam = sel;
    if (!cam && fix) {
      var best = null, bd = Infinity;
      cams.forEach(function (c) {
        if (!Lgc.isAlertable(c)) return;
        var d = Lgc.haversine(fix.lat, fix.lon, c.lat, c.lon);
        if (d < bd) { bd = d; best = c; }
      });
      cam = best;
    }
    if (SC) SC.testAlert(cam || null);
  };

  var pend = { x: 0, y: 0, raf: 0 }, zacc = 0;
  function flushPan() {
    pend.raf = 0;
    if (!$('list').classList.contains('hidden')) { $('lBody').scrollTop -= pend.y; }
    else if (pend.x || pend.y) { setFollow(false); map.panBy([-pend.x, -pend.y], { animate: false }); }
    pend.x = pend.y = 0;
  }
  var prevInput = window.AAInput;
  window.AAInput = {
    steer: function (dx, dy) {
      pend.x += +dx || 0; pend.y += +dy || 0;
      if (!pend.raf) pend.raf = requestAnimationFrame(flushPan);
      if (prevInput && prevInput.steer) { try { prevInput.steer(dx, dy); } catch (e) {} }
    },
    end: function () { if (prevInput && prevInput.end) { try { prevInput.end(); } catch (e) {} } },
    zoom: function (f, fx, fy) {
      if (!(f > 0)) return;
      zacc += Math.log(f) / Math.LN2;
      if (Math.abs(zacc) >= 0.45) {
        var z = Math.max(7, Math.min(18, Math.round(map.getZoom()) + (zacc > 0 ? 1 : -1)));
        zacc = 0;
        map.setZoom(z, { animate: false });
      }
    }
  };

  renderFilters();
  function take(list, meta) {
    cams = list || [];
    window.__scMeta = meta || null;
    draw();
    if (!$('list').classList.contains('hidden')) renderNear();
    if (!fix && cams.length) {
      var b = L.latLngBounds(cams.map(function (c) { return [c.lat, c.lon]; }));
      if (b.isValid()) map.fitBounds(b.pad(0.08));
    }
  }
  var SC = window.CarHubSpeedCam;
  if (SC) {
    SC.whenReady(function (p) { take((p && p.cameras) || SC.cameras(), p); });
    SC.ready().then(function (list) { take(list, window.__scMeta); }).catch(function () {});
  }
})();
