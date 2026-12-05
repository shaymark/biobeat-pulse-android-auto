/* Live current temp + icon on the home-screen weather tile. Same GPS sources as /weather/. */
(function () {
  'use strict';
  var FALLBACK = { lat: 31.6697, lon: 34.5715 };
  var ic = document.getElementById('wxIc'), sub = document.getElementById('wxSub');
  if (!ic || !sub) return;
  var WMO = { 0: ['בהיר', '☀️', '🌙'], 1: ['בהיר בדרך כלל', '🌤️', '🌙'], 2: ['מעונן חלקית', '⛅', '☁️'], 3: ['מעונן', '☁️', '☁️'], 45: ['ערפל', '🌫️', '🌫️'], 48: ['ערפל', '🌫️', '🌫️'], 51: ['טפטוף קל', '🌦️', '🌧️'], 53: ['טפטוף', '🌦️', '🌧️'], 55: ['טפטוף חזק', '🌧️', '🌧️'], 61: ['גשם קל', '🌦️', '🌧️'], 63: ['גשם', '🌧️', '🌧️'], 65: ['גשם חזק', '🌧️', '🌧️'], 80: ['ממטרים קלים', '🌦️', '🌧️'], 81: ['ממטרים', '🌧️', '🌧️'], 82: ['ממטרים חזקים', '🌧️', '🌧️'], 95: ['סופת רעמים', '⛈️', '⛈️'], 96: ['רעמים וברד', '⛈️', '⛈️'], 99: ['רעמים וברד חזק', '⛈️', '⛈️'] };
  var fix = null, lastNative = 0, done = false;

  function iconOf(code, isDay) {
    var x = WMO[code] || ['מזג אוויר', '🌤️', '🌙'];
    return { desc: x[0], icon: isDay ? x[1] : x[2] };
  }
  function apply(lat, lon, label) {
    var key = 'wx:' + lat.toFixed(2) + ',' + lon.toFixed(2);
    try {
      var c = JSON.parse(sessionStorage.getItem(key) || 'null');
      if (c && c.data && c.data.current && Date.now() - c.t < 10 * 60 * 1000) { paint(c.data.current, label); return; }
    } catch (e) {}
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat.toFixed(5) + '&longitude=' + lon.toFixed(5) +
      '&current=temperature_2m,weather_code,is_day&timezone=Asia/Jerusalem&forecast_days=1';
    fetch(url).then(function (r) { return r.json(); }).then(function (d) {
      if (!d.current) return;
      try { var prev = JSON.parse(sessionStorage.getItem(key) || 'null');
      if (!(prev && prev.data && prev.data.hourly)) sessionStorage.setItem(key, JSON.stringify({ t: Date.now(), data: d })); } catch (e) {}
      paint(d.current, label);
    }).catch(function () { if (!done) sub.textContent = 'אין חיבור לאינטרנט'; });
  }
  function paint(cur, label) {
    var w = iconOf(cur.weather_code, cur.is_day === 1);
    ic.textContent = w.icon;
    sub.textContent = Math.round(cur.temperature_2m) + '° · ' + w.desc;
    done = true;
  }
  function onFix(f, src) {
    if (!f || !isFinite(+f.lat) || !isFinite(+f.lon)) return;
    if (src === 'browser' && Date.now() - lastNative < 5000) return;
    if (src === 'car' || src === 'phone') lastNative = Date.now();
    if (fix && Math.abs(fix.lat - f.lat) < 0.02 && Math.abs(fix.lon - f.lon) < 0.02 && done) return;
    fix = { lat: +f.lat, lon: +f.lon };
    apply(fix.lat, fix.lon, src === 'fallback' ? 'אשקלון' : '');
  }
  window.__aaLoc = function (f) { onFix(f, f && f.src === 'car' ? 'car' : 'phone'); };
  window.addEventListener('carlocation', function (e) { if (e.detail) window.__aaLoc(e.detail); });
  if (window.__carLocation) window.__aaLoc(window.__carLocation);
  setTimeout(function () {
    if (fix) return;
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(function (p) {
        onFix({ lat: p.coords.latitude, lon: p.coords.longitude }, 'browser');
      }, function () { onFix(FALLBACK, 'fallback'); }, { enableHighAccuracy: true, timeout: 4000, maximumAge: 60000 });
    } else onFix(FALLBACK, 'fallback');
  }, 1500);
  setTimeout(function () { if (!fix) onFix(FALLBACK, 'fallback'); }, 5000);
  window.addEventListener('online', function () { if (fix && !done) apply(fix.lat, fix.lon, ''); });
})();
