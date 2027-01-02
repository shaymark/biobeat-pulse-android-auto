/* «המקלט הקרוב» (2.52): מפה + רשימה ממוינת לפי מרחק, ניווט בלחיצה (Waze / Google Maps, או AACar.navigate באפליקציה).
   הנתונים: /shelter/data/shelters.json מהאתר (לא נכלל ב-APK). אחרי טעינה ראשונה נשמרים ב-Cache Storage כדי שיעבדו גם בלי רשת,
   ומתרעננים ברקע כשיש חיבור. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var DATA_URL = '/shelter/data/shelters.json';
  var CACHE = 'carhub-shelters-v1';
  var LS_KEY = 'carhub.shelters.v1';
  var data = null, pts = [], fix = null, follow = true, sel = null, markers = [], car = null;

  var map = L.map('map', { zoomControl: false, attributionControl: true, preferCanvas: true, minZoom: 7, maxZoom: 19, tap: false });
  map.attributionControl.setPrefix(false);
  map.setView([31.6, 34.8], 8);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(map);
  var layer = L.layerGroup().addTo(map);
  var carIcon = L.divIcon({ className: 'carm', iconSize: [22, 22], html: '<div style="width:18px;height:18px;border-radius:50%;background:#1a73e8;border:3px solid #fff;box-shadow:0 0 0 3px rgba(26,115,232,.35)"></div>' });

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function hav(a, b, c, d) {
    var R = 6371000, p1 = a * Math.PI / 180, p2 = c * Math.PI / 180, dp = p2 - p1, dl = (d - b) * Math.PI / 180;
    var x = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  function fmtDist(m) { return m < 1000 ? Math.round(m / 10) * 10 + ' מ׳' : (m / 1000).toFixed(m < 10000 ? 1 : 0) + ' ק״מ'; }
  function walkMin(m) { return Math.max(1, Math.round(m * 1.3 / 80)); }

  // ---------- data + offline cache ----------
  function parse(j) {
    data = j;
    pts = (j.points || []).map(function (r, i) {
      return { i: i, lat: r[0], lon: r[1], city: j.cities[r[2]] || '', src: (r[3] || []).map(function (k) { return (j.sources[k] || {}).name || ''; }), name: r[4] || '', addr: r[5] || '', kind: r[6] || '' };
    });
  }
  function cacheGet() {
    if (window.caches) return caches.open(CACHE).then(function (c) { return c.match(DATA_URL); }).then(function (r) { return r ? r.json() : null; }).catch(function () { return lsGet(); });
    return Promise.resolve(lsGet());
  }
  function cachePut(text) {
    try { localStorage.setItem('carhub.shelters.saved', String(Date.now())); } catch (e) {}
    if (window.caches) return caches.open(CACHE).then(function (c) { return c.put(DATA_URL, new Response(text, { headers: { 'Content-Type': 'application/json' } })); }).catch(function () { lsPut(text); });
    lsPut(text); return Promise.resolve();
  }
  function lsGet() { try { var t = localStorage.getItem(LS_KEY); return t ? JSON.parse(t) : null; } catch (e) { return null; } }
  function lsPut(t) { try { if (t.length < 4000000) localStorage.setItem(LS_KEY, t); } catch (e) {} }

  function layout() {
    var top = document.querySelector('.top.fbar'), ban = $('alertBanner'), list = $('list');
    var y = top.getBoundingClientRect().bottom + 6;
    if (!ban.classList.contains('hidden')) y = Math.max(y, ban.getBoundingClientRect().bottom + 6);
    list.style.top = y + 'px';
  }
  window.addEventListener('resize', layout);
  setInterval(layout, 1000);

  function loadData() {
    return cacheGet().then(function (cached) {
      if (cached) { parse(cached); onData('cache'); }
      var net = fetch(DATA_URL, { cache: 'no-cache' }).then(function (r) {
        if (!r.ok) throw new Error('http ' + r.status);
        return r.text();
      }).then(function (t) {
        var j = JSON.parse(t);
        parse(j); onData(cached ? 'refresh' : 'net');
        return cachePut(t);
      }).catch(function () { if (!cached) $('status').textContent = 'אין חיבור ולא נשמרו מקלטים במכשיר. פתחו את המסך פעם אחת כשיש אינטרנט.'; });
      return cached ? null : net;
    });
  }
  function onData(src) {
    $('status').textContent = pts.length.toLocaleString('he-IL') + ' מקלטים ומרחבים מוגנים' + (src === 'cache' ? ' · עותק שמור במכשיר' : '') + (data && data.built ? ' · עודכן ' + data.built : '');
    update();
  }

  // ---------- location ----------
  function onFix(f) {
    if (!f || !isFinite(+f.lat) || !isFinite(+f.lon)) return;
    fix = { lat: +f.lat, lon: +f.lon };
    $('gps').className = 'chip ok'; $('gps').textContent = '📍 מיקום נקלט';
    if (!car) car = L.marker([fix.lat, fix.lon], { icon: carIcon, interactive: false, zIndexOffset: 1000 }).addTo(map);
    else car.setLatLng([fix.lat, fix.lon]);
    if (follow) map.setView([fix.lat, fix.lon], Math.max(map.getZoom(), 15));
    update();
  }
  var prevLoc = window.__aaLoc;
  window.__aaLoc = function (f) { onFix(f); if (typeof prevLoc === 'function') { try { prevLoc(f); } catch (e) {} } };
  window.addEventListener('carlocation', function (e) { if (e && e.detail) onFix(e.detail); });
  if (window.__carLocation) onFix(window.__carLocation);
  if (navigator.geolocation) {
    navigator.geolocation.watchPosition(function (p) { onFix({ lat: p.coords.latitude, lon: p.coords.longitude }); },
      function () { if (!fix) { $('gps').className = 'chip off'; $('gps').textContent = 'אין GPS'; } }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  }
  map.on('dragstart', function () { follow = false; });

  // ---------- nearest ----------
  function nearest(n) {
    if (!fix) return [];
    var arr = [];
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      if (Math.abs(p.lat - fix.lat) > 0.3 || Math.abs(p.lon - fix.lon) > 0.3) continue;
      p.d = hav(fix.lat, fix.lon, p.lat, p.lon); arr.push(p);
    }
    if (arr.length < n) { arr = pts.map(function (p) { p.d = hav(fix.lat, fix.lon, p.lat, p.lon); return p; }); }
    arr.sort(function (a, b) { return a.d - b.d; });
    return arr.slice(0, n);
  }
  function title(p) { return p.name || p.addr || (p.kind || 'מקלט') + (p.city ? ' · ' + p.city : ''); }
  function sub(p) { return [p.kind, p.addr && p.addr !== p.name ? p.addr : '', p.city].filter(Boolean).join(' · '); }

  function wazeUrl(p) { return 'https://waze.com/ul?ll=' + p.lat + ',' + p.lon + '&navigate=yes'; }
  function gmapsUrl(p) { return 'https://www.google.com/maps/dir/?api=1&destination=' + p.lat + ',' + p.lon + '&travelmode=driving'; }
  function navInApp(p) {
    if (window.AACar && typeof window.AACar.navigate === 'function') { try { window.AACar.navigate(p.lat, p.lon, title(p)); return true; } catch (e) {} }
    return false;
  }

  function drawMap(near) {
    layer.clearLayers(); markers = [];
    var show = near.length ? near : [];
    // also show shelters in the current view when zoomed in
    var b = map.getBounds(), extra = [];
    if (map.getZoom() >= 14) {
      for (var i = 0; i < pts.length && extra.length < 400; i++) if (b.contains([pts[i].lat, pts[i].lon]) && show.indexOf(pts[i]) < 0) extra.push(pts[i]);
    }
    show.concat(extra).forEach(function (p) {
      var m = L.circleMarker([p.lat, p.lon], { radius: 8, color: '#fff', weight: 2, fillColor: '#f97316', fillOpacity: 0.95 });
      m.on('click', function (e) { L.DomEvent.stop(e); openCard(p); });
      m.addTo(layer);
    });
  }
  map.on('moveend', function () { if (pts.length) drawMap(nearest(15)); });

  function update() {
    if (!pts.length) return;
    if (!fix) { drawMap([]); return; }
    var near = nearest(15);
    drawMap(near);
    if (!$('list').classList.contains('hidden')) renderList(near);
    if (sel) openCard(sel, true);
  }

  function openCard(p, keep) {
    sel = p;
    if (fix) p.d = hav(fix.lat, fix.lon, p.lat, p.lon);
    $('cName').textContent = title(p);
    $('cDist').textContent = fix ? fmtDist(p.d) + ' בקו אווירי · כ-' + walkMin(p.d) + ' דק׳ הליכה' : 'מרחק יוצג כשיתקבל מיקום';
    $('cInfo').textContent = sub(p) + (p.src && p.src.length ? ' · מקור: ' + p.src.join(', ') : '');
    $('cWaze').href = wazeUrl(p); $('cGmaps').href = gmapsUrl(p);
    $('card').classList.remove('hidden');
    if (!keep) { follow = false; map.panTo([p.lat, p.lon]); }
  }
  function renderList(near) {
    var body = $('lBody');
    if (!fix) { body.innerHTML = '<div class="lrow">ממתינים למיקום…</div>'; return; }
    body.innerHTML = near.map(function (p, k) {
      return '<div class="lrow" data-k="' + k + '"><div class="lt"><b>' + esc(title(p)) + '</b><span>' + esc(sub(p)) + '</span></div><div class="ld">' + fmtDist(p.d) + '</div>' +
        '<button class="btn" type="button" data-nav="' + k + '">נווט</button></div>';
    }).join('') || '<div class="lrow">לא נמצאו מקלטים</div>';
    body.__near = near;
  }
  $('lBody').addEventListener('click', function (e) {
    var near = $('lBody').__near || [];
    var nb = e.target.closest('[data-nav]'), row = e.target.closest('.lrow[data-k]');
    if (nb) { var p = near[+nb.getAttribute('data-nav')]; if (p && !navInApp(p)) window.open(wazeUrl(p), '_blank'); return; }
    if (row) { var q = near[+row.getAttribute('data-k')]; if (q) { openCard(q); $('list').classList.add('hidden'); } }
  });
  function navClick(kind) {
    return function (e) {
      if (!sel) return;
      var a = window.AACar;
      if (kind === 'gmaps') {
        // Never use the generic AACar.navigate here: it prefers Waze.
        if (a && typeof a.navigateGoogleMaps === 'function') {
          try { a.navigateGoogleMaps(sel.lat, sel.lon); e.preventDefault(); return; } catch (err) { e.preventDefault(); location.href = gmapsUrl(sel); return; }
        }
        if (a && typeof a.navigate === 'function') {
          // Older app versions: open the Google Maps web directions, not the default navigation app.
          e.preventDefault();
          location.href = gmapsUrl(sel);
          return;
        }
        if (!a && /Android/i.test(navigator.userAgent || '')) {
          e.preventDefault();
          var web = gmapsUrl(sel);
          location.href = 'intent://' + web.slice('https://'.length) + '#Intent;scheme=https;package=com.google.android.apps.maps;S.browser_fallback_url=' + encodeURIComponent(web) + ';end';
        }
        return;
      }
      if (navInApp(sel)) { e.preventDefault(); return; }
      // browser / no bridge: let the link open Waze or Google Maps
    };
  }

    $('cWaze').addEventListener('click', navClick('waze'));
  $('cGmaps').addEventListener('click', navClick('gmaps'));
  $('cClose').onclick = function () { sel = null; $('card').classList.add('hidden'); };
  $('listBtn').onclick = function () { $('list').classList.toggle('hidden'); if (!$('list').classList.contains('hidden')) renderList(nearest(15)); };
  $('lClose').onclick = function () { $('list').classList.add('hidden'); };
  $('zin').onclick = function () { map.zoomIn(); };
  $('zout').onclick = function () { map.zoomOut(); };
  $('rec').onclick = function () { follow = true; if (fix) map.setView([fix.lat, fix.lon], Math.max(map.getZoom(), 15)); };
  $('homeBtn').onclick = function () { location.href = '/'; };

  // ---------- Home Front Command alerts (native poll, opt-in) ----------
  function showAlert(a) {
    var b = $('alertBanner');
    if (!a || !a.active) { b.classList.add('hidden'); return; }
    $('alertTitle').textContent = '🚨 ' + (a.title || 'התרעת פיקוד העורף');
    $('alertText').textContent = (a.areas && a.areas.length ? 'אזורים: ' + a.areas.join(', ') + '. ' : '') + (a.desc || '') + ' היכנסו למרחב המוגן הקרוב.';
    b.classList.remove('hidden');
  }
  function refreshAlert() {
    if (!(window.AACar && typeof AACar.orefState === 'function')) return;
    try {
      var st = JSON.parse(AACar.orefState() || '{}');
      $('alertTools').classList.remove('hidden');
      $('alertOpt').checked = !!st.enabled;
      $('alertState').textContent = !st.enabled ? '' : (st.ok === false ? ' · הבדיקה האחרונה נכשלה' : (st.checkedAt ? ' · נבדק ' + new Date(st.checkedAt).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }) : ''));
      showAlert(st.enabled ? st.alert : null);
    } catch (e) {}
  }
  $('alertOpt').addEventListener('change', function () {
    if (window.AACar && typeof AACar.orefSetEnabled === 'function') { try { AACar.orefSetEnabled($('alertOpt').checked); } catch (e) {} }
    setTimeout(refreshAlert, 800);
  });
  window.__aaOref = function () { refreshAlert(); };
  setInterval(refreshAlert, 5000);
  refreshAlert();
  if (/[?&]alert=1/.test(location.search)) { $('list').classList.remove('hidden'); }

  window.__shelter = { pts: function () { return pts; }, nearest: nearest, fix: function () { return fix; }, setFix: onFix, waze: wazeUrl };
  loadData();
})();
