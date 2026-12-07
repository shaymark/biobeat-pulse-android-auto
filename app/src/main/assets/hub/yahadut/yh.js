/* כלים משותפים לריבועי «יהדות» (תהילים, הלכה, זמנים, שבת, לימוד, ברכות): כפתור חזרה לתיקייה, הקראה, מטמון, מיקום, שעון.
   פרמטרי בדיקה בכתובת: ?now=2026-12-11T15:30:00+02:00  ?lat=..&lon=..  ?offline=1  */
(function () {
  'use strict';
  if (window.CarHubYH) return;
  var q = new URLSearchParams(location.search);
  var $ = function (id) { return document.getElementById(id); };
  var TZ_IL = 'Asia/Jerusalem', DEF = { lat: 31.66926, lon: 34.57149, name: 'אשקלון', geonameid: 295620 };
  var CACHE_KEY = 'carhub.yh.cache';

  function now() { var n = q.get('now'); if (n) { var d = new Date(n); if (!isNaN(d)) return d; } return new Date(); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function isoDate(d) { d = d || now(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

  // ---- מטמון (localStorage), מוגבל בגודל
  function cacheAll() { try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function cacheGet(k) { var c = cacheAll()[k]; return c ? c.v : null; }
  function cacheSet(k, v, max) {
    var c = cacheAll(); c[k] = { t: Date.now(), v: v };
    var keys = Object.keys(c); max = max || 60;
    if (keys.length > max) { keys.sort(function (a, b) { return c[a].t - c[b].t; }); while (keys.length > max) delete c[keys.shift()]; }
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)); } catch (e) {}
  }
  // ---- רשת עם timeout; null כשאין
  function fetchJson(url, ms) {
    if (q.get('offline') === '1' || !window.fetch) return Promise.resolve(null);
    var ctl = window.AbortController ? new AbortController() : null, to = setTimeout(function () { if (ctl) ctl.abort(); }, ms || 6000);
    return fetch(url, ctl ? { signal: ctl.signal } : {}).then(function (r) { clearTimeout(to); return r.ok ? r.json() : null; }).catch(function () { clearTimeout(to); return null; });
  }
  // ---- מיקום: פרמטר בדיקה > מיקום הרכב האחרון (carlocation, עד 3 ימים) > אשקלון
  var LOC_KEY = 'carhub.lastLoc';
  function inIsrael(lat, lon) { return lat > 29.4 && lat < 33.4 && lon > 34.2 && lon < 35.9; }
  function getLoc() {
    var la = parseFloat(q.get('lat')), lo = parseFloat(q.get('lon'));
    if (isFinite(la) && isFinite(lo)) return mk(la, lo, 'param');
    var c = window.__carLocation;
    if (c && isFinite(+c.lat) && isFinite(+c.lon)) return mk(+c.lat, +c.lon, 'car');
    try {
      var s = JSON.parse(localStorage.getItem(LOC_KEY) || 'null');
      if (s && isFinite(+s.lat) && isFinite(+s.lon) && Date.now() - (+s.t || 0) < 3 * 86400000) return mk(+s.lat, +s.lon, 'saved');
    } catch (e) {}
    return { lat: DEF.lat, lon: DEF.lon, src: 'default', label: 'אשקלון (ברירת מחדל)', tz: TZ_IL, geonameid: DEF.geonameid, il: true };
  }
  function mk(lat, lon, src) {
    var il = inIsrael(lat, lon), tz = il ? TZ_IL : (function () { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || TZ_IL; } catch (e) { return TZ_IL; } })();
    return { lat: lat, lon: lon, src: src, tz: tz, il: il,
      label: (src === 'default' ? 'אשקלון' : ('לפי מיקום ' + (src === 'car' ? 'הרכב' : src === 'saved' ? 'הרכב האחרון' : 'מותאם') + ' (' + lat.toFixed(2) + ', ' + lon.toFixed(2) + ')')) };
  }
  window.addEventListener('carlocation', function (e) {
    var d = e && e.detail; if (!d || !isFinite(+d.lat) || !isFinite(+d.lon)) return;
    try { localStorage.setItem(LOC_KEY, JSON.stringify({ lat: +d.lat, lon: +d.lon, t: Date.now() })); } catch (x) {}
  });
  // ---- זמנים
  function fmtTime(d, tz, floor) {
    if (!d) return '—';
    var t = new Date(+d + (floor ? 0 : 30000));
    try { return t.toLocaleTimeString('he-IL', { timeZone: tz || TZ_IL, hour: '2-digit', minute: '2-digit', hour12: false }); }
    catch (e) { return pad(t.getHours()) + ':' + pad(t.getMinutes()); }
  }
  // ---- הודעה קצרה
  var toastT;
  function toast(m) { var t = $('toast'); if (!t) return; t.textContent = m; t.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(function () { t.classList.add('hidden'); }, 4000); }
  // ---- חזרה לתיקייה
  function wireBack() {
    var b = $('homeBtn'); if (!b) return;
    b.addEventListener('click', function () { try { window.CarHubSpeech.stop(); } catch (e) {} location.href = '/yahadut/'; });
    window.addEventListener('pagehide', function () { try { window.CarHubSpeech.stop(); } catch (e) {} });
  }
  // ---- הקראה: כפתור #readBtn; getText() מחזיר את הטקסט להקראה (מחרוזת)
  function wireRead(id, getText, btnId) {
    var b = $(btnId || 'readBtn'); if (!b) return;
    function paint() { var on = window.CarHubSpeech && window.CarHubSpeech.playing() === id; b.textContent = on ? '■ עצור' : '🔊 הקרא'; b.classList.toggle('on', on); }
    b.addEventListener('click', function () {
      var S = window.CarHubSpeech;
      if (S.playing() === id) { S.stop(); return; }
      var t = getText(); if (!t) { toast('אין מה להקריא'); return; }
      if (!S.speak(t, id)) toast('אין תמיכה בהקראה במכשיר זה');
    });
    window.CarHubSpeech.onChange(paint); paint();
    var prev = window.__aaTtsEvent;
    window.__aaTtsEvent = function (i, ev) { if (typeof prev === 'function') prev(i, ev); if (ev === 'nolang') toast('אין קול עברי בטלפון. התקן "עברית" בהגדרות המרת טקסט לדיבור.'); };
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  window.CarHubYH = { q: q, $: $, now: now, isoDate: isoDate, pad: pad, cacheGet: cacheGet, cacheSet: cacheSet, fetchJson: fetchJson, getLoc: getLoc, inIsrael: inIsrael,
    fmtTime: fmtTime, toast: toast, wireBack: wireBack, wireRead: wireRead, esc: esc, TZ_IL: TZ_IL, DEF: DEF };
})();
