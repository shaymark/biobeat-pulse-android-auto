/* «תזכורת שבת»: בערבי שבת וערבי חג, בזמן שה-Hub פתוח, מציגה כרטיסון ומקריאה X דקות לפני הדלקת נרות.
   הגדרה (localStorage carhub.shabbatRem): 'off' | '30' | '60' | '90' (ברירת מחדל '60').
   זמן ההדלקה: Hebcal (https://www.hebcal.com/shabbat, לפי מיקום הרכב או אשקלון) -> מטמון -> חישוב מקומי (zcalc.js).
   נטען רק בדפים שלא מנגנים (לא ב-YouTube / מהטלפון / קריוקי / זיהוי שיר) — כך אין הקראה מעל מוזיקה, כמו בתפילת הדרך.
   לא מקריא אם כבר מוקרא משהו אחר (מנסה שוב עד הדלקת הנרות). פעם אחת ביום.
   API: CarHubShabbatRem.mode()/setMode(m)/minutes()/onChange(fn), upcoming(now?, loc?) -> Promise, check(now?, loc?) -> Promise<bool>, state(), reset() */
(function () {
  'use strict';
  if (window.CarHubShabbatRem) return;
  var KEY = 'carhub.shabbatRem', STATE = 'carhub.shabbatRem.state', CACHE = 'carhub.shabbat.v1', LOC_KEY = 'carhub.lastLoc', CH = 'carhub-shabbatrem';
  var DEF = { lat: 31.66926, lon: 34.57149, geonameid: 295620, tz: 'Asia/Jerusalem', src: 'default', label: 'אשקלון' };
  var listeners = [], bc = null, memo = {}, busy = false, testNow = null;
  var q = new URLSearchParams(location.search);

  function mode() { try { var m = localStorage.getItem(KEY); return m === 'off' || m === '30' || m === '60' || m === '90' ? m : '60'; } catch (e) { return '60'; } }
  function minutes() { var m = mode(); return m === 'off' ? 0 : +m; }
  function setMode(m) {
    m = (m === 'off' || m === '30' || m === '60' || m === '90') ? m : '60';
    try { localStorage.setItem(KEY, m); } catch (e) {}
    listeners.slice().forEach(function (f) { try { f(m); } catch (e) {} });
    try { if (bc) bc.postMessage(m); } catch (e) {}
  }
  function readState() { try { return JSON.parse(localStorage.getItem(STATE) || 'null') || {}; } catch (e) { return {}; } }
  function writeState(s) { try { localStorage.setItem(STATE, JSON.stringify(s)); } catch (e) {} }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function isoOf(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function nowDate() { if (testNow) return new Date(+testNow()); var n = q.get('now'); if (n) { var d = new Date(n); if (!isNaN(d)) return d; } return new Date(); }

  function loadScript(src) { return new Promise(function (res, rej) { var s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
  function deps(needSpeech) {
    var p = Promise.resolve();
    if (!window.CarHubHCal) p = p.then(function () { return loadScript('/parsha/hcal.js'); });
    if (!window.CarHubZCalc) p = p.then(function () { return loadScript('/common/zcalc.js'); });
    if (needSpeech && !window.CarHubSpeech) p = p.then(function () { return loadScript('/common/speech.js'); });
    return p;
  }
  function loc() {
    var la = parseFloat(q.get('lat')), lo = parseFloat(q.get('lon')), c = window.__carLocation, s = null, src = null;
    if (isFinite(la) && isFinite(lo)) { s = { lat: la, lon: lo }; src = 'param'; }
    else if (c && isFinite(+c.lat) && isFinite(+c.lon)) { s = { lat: +c.lat, lon: +c.lon }; src = 'car'; }
    else {
      try { var j = JSON.parse(localStorage.getItem(LOC_KEY) || 'null'); if (j && isFinite(+j.lat) && isFinite(+j.lon) && Date.now() - (+j.t || 0) < 3 * 86400000) { s = { lat: +j.lat, lon: +j.lon }; src = 'saved'; } } catch (e) {}
    }
    if (!s) return DEF;
    var il = s.lat > 29.4 && s.lat < 33.4 && s.lon > 34.2 && s.lon < 35.9, tz = 'Asia/Jerusalem';
    if (!il) { try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || tz; } catch (e) {} }
    return { lat: s.lat, lon: s.lon, tz: tz, src: src, label: 'מיקום הרכב' };
  }
  window.addEventListener('carlocation', function (e) {
    var d = e && e.detail; if (!d || !isFinite(+d.lat) || !isFinite(+d.lon)) return;
    try { var t = Date.now(), j = JSON.parse(localStorage.getItem(LOC_KEY) || 'null'); if (!j || t - (+j.t || 0) > 60000) localStorage.setItem(LOC_KEY, JSON.stringify({ lat: +d.lat, lon: +d.lon, t: t })); } catch (x) {}
  });

  function cacheAll() { try { return JSON.parse(localStorage.getItem(CACHE) || '{}') || {}; } catch (e) { return {}; } }
  function cacheSet(k, v) {
    var c = cacheAll(); c[k] = v; var keys = Object.keys(c).sort(); while (keys.length > 12) delete c[keys.shift()];
    try { localStorage.setItem(CACHE, JSON.stringify(c)); } catch (e) {}
  }
  function locKey(L) { return L.lat.toFixed(2) + ',' + L.lon.toFixed(2); }
  function fetchHebcal(iso, L) {
    if (q.get('offline') === '1' || !window.fetch) return Promise.resolve(null);
    var geo = L.src === 'default' ? 'geonameid=' + DEF.geonameid : 'latitude=' + L.lat.toFixed(3) + '&longitude=' + L.lon.toFixed(3) + '&tzid=' + encodeURIComponent(L.tz);
    var url = 'https://www.hebcal.com/shabbat?cfg=json&M=on&lg=he&' + geo + '&dt=' + iso;
    var ctl = window.AbortController ? new AbortController() : null, to = setTimeout(function () { if (ctl) ctl.abort(); }, 4500);
    return fetch(url, ctl ? { signal: ctl.signal } : {}).then(function (r) { clearTimeout(to); return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.items) return null;
      var c = j.items.filter(function (x) { return x.category === 'candles' && String(x.date).slice(0, 10) === iso; })[0];
      if (!c) return null;
      var h = j.items.filter(function (x) { return x.category === 'havdalah' && String(x.date).slice(0, 10) > iso; })[0];
      return { candle: new Date(c.date).toISOString(), havdalah: h ? new Date(h.date).toISOString() : null };
    }).catch(function () { clearTimeout(to); return null; });
  }
  // rd = יום ההדלקה -> Promise {iso, rd, label, candle:Date, havdalah:Date|null, src}
  function resolve(rd, L) {
    var H = window.CarHubHCal, Z = window.CarHubZCalc, g = H.dateFromRD(rd), iso = g.y + '-' + pad(g.m) + '-' + pad(g.d), key = iso + '|' + locKey(L);
    var m = memo[key]; if (m && Date.now() - m.t < (m.src === 'local' ? 600000 : 3600000)) return Promise.resolve(m.v);
    function done(c, hv, src) {
      var v = { iso: iso, rd: rd, label: Z.erevLabel(rd), candle: c, havdalah: hv, src: src };
      memo[key] = { t: Date.now(), v: v, src: src }; return v;
    }
    function local() {
      var c = Z.candleTime(rd, L.lat, L.lon), hv = Z.havdalahTime(rd, L.lat, L.lon);
      return done(c, hv, 'local');
    }
    var cached = cacheAll()[key];
    return fetchHebcal(iso, L).then(function (r) {
      if (r) { cacheSet(key, r); return done(new Date(r.candle), r.havdalah ? new Date(r.havdalah) : Z.havdalahTime(rd, L.lat, L.lon), 'hebcal'); }
      if (cached) return done(new Date(cached.candle), cached.havdalah ? new Date(cached.havdalah) : Z.havdalahTime(rd, L.lat, L.lon), 'cache');
      return local();
    });
  }
  function todayRD(now) { var H = window.CarHubHCal; return H.rdFromDate(now.getFullYear(), now.getMonth() + 1, now.getDate()); }
  // ההדלקה הקרובה (או השבת/חג הנוכחי אם כבר נכנסו)
  function upcoming(now, L) {
    now = now || nowDate(); L = L || loc();
    return deps().then(function () {
      var Z = window.CarHubZCalc, rd0 = todayRD(now), cands = [];
      for (var rd = rd0 - 3; rd <= rd0 + 10; rd++) if (Z.isCandleDay(rd)) cands.push(rd);
      var i = 0;
      function next() {
        if (i >= cands.length) return null;
        var rd = cands[i++];
        // לפי חישוב מקומי: הבלוק עוד לא נגמר?
        var hv = Z.havdalahTime(rd, L.lat, L.lon);
        if (hv && +hv + 3600000 < +now) return next();
        return resolve(rd, L).then(function (r) { return (r.havdalah && +r.havdalah < +now) ? next() : r; });
      }
      return next();
    });
  }
  function banner(on, text, onStop) {
    var el = document.getElementById('srBanner');
    if (!on) { if (el) el.remove(); return; }
    if (el) el.remove();
    el = document.createElement('div'); el.id = 'srBanner';
    el.style.cssText = 'position:fixed;top:2vh;left:50%;transform:translateX(-50%);z-index:61;display:flex;align-items:center;gap:2.2vh;background:#1c2433;color:#fff;border:.3vh solid #f5c04a;border-radius:3vh;padding:1.6vh 3vh;font:800 3.6vh system-ui,Arial,sans-serif;box-shadow:0 1vh 4vh rgba(0,0,0,.6);direction:rtl;max-width:94vw';
    var sp = document.createElement('span'); sp.id = 'srText'; sp.textContent = text; el.appendChild(sp);
    function btn(t, bg, fn) { var b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.style.cssText = 'background:' + bg + ';color:#fff;border:0;border-radius:2vh;font:800 3.2vh system-ui,Arial,sans-serif;padding:1.2vh 2.4vh;min-height:8vh;white-space:nowrap'; b.onclick = fn; el.appendChild(b); }
    btn('■ עצור', '#e53950', function () { try { window.CarHubSpeech.stop(); } catch (e) {} });
    btn('סגור', '#2a3550', function () { try { window.CarHubSpeech.stop(); } catch (e) {} banner(false); });
    (document.body || document.documentElement).appendChild(el);
  }
  function hhmm(d, tz) { try { return new Date(+d).toLocaleTimeString('he-IL', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }); } catch (e) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); } }
  function textFor(r, now, L) {
    var mins = Math.max(1, Math.round((+r.candle - +now) / 60000)), when = hhmm(r.candle, L.tz);
    var greet = r.label === 'ערב שבת' ? 'שבת שלום' : r.label;
    return { screen: '🕯️ ' + r.label + ' · הדלקת נרות בעוד ' + mins + ' דק׳ (' + when + ')',
      speech: greet + '. הדלקת נרות בעוד ' + mins + ' דקות, בשעה ' + when + '.' };
  }
  // בדיקה אחת; true אם הוצגה תזכורת
  function check(now, L) {
    var m = minutes(); if (!m || busy) return Promise.resolve(false);
    now = now || nowDate(); L = L || loc(); busy = true;
    return deps().then(function () {
      var Z = window.CarHubZCalc, rd = todayRD(now);
      if (!Z.isCandleDay(rd)) return false;
      var st = readState(), iso = isoOf(now);
      if (st.key === iso) return false;
      return resolve(rd, L).then(function (r) {
        if (!r.candle) return false;
        var start = +r.candle - m * 60000;
        if (+now < start || +now >= +r.candle) return false;
        writeState({ key: iso, at: Date.now(), candle: r.candle.toISOString(), mins: m });
        var t = textFor(r, now, L);
        banner(true, t.screen);
        return deps(true).then(function () {
          var S = window.CarHubSpeech;
          if (S.playing() == null) S.speak(t.speech, 'shabbat-rem', function () { setTimeout(function () { banner(false); }, 20000); });
          else setTimeout(function () { banner(false); }, 60000);
          // הכרטיסון נעלם בהדלקת הנרות
          setTimeout(function () { banner(false); }, Math.max(1000, +r.candle - Date.now()));
          return true;
        });
      });
    }).then(function (v) { busy = false; return v; }, function () { busy = false; return false; });
  }
  function reset() { memo = {}; try { localStorage.removeItem(STATE); } catch (e) {} }

  try { if (window.BroadcastChannel) { bc = new BroadcastChannel(CH); bc.onmessage = function () { listeners.slice().forEach(function (f) { try { f(mode()); } catch (e) {} }); }; } } catch (e) {}
  window.addEventListener('storage', function (e) { if (e.key === KEY) listeners.slice().forEach(function (f) { try { f(mode()); } catch (x) {} }); });
  function tick() { if (!q.get('norem')) check(); }
  setTimeout(tick, 3000);
  setInterval(tick, 20000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) tick(); });
  window.CarHubShabbatRem = { mode: mode, setMode: setMode, minutes: minutes, check: check, upcoming: upcoming, resolve: resolve, state: readState, reset: reset, loc: loc, textFor: textFor,
    onChange: function (fn) { if (typeof fn === 'function') listeners.push(fn); }, _setNow: function (fn) { testNow = fn; } };
})();
