/* התראת מצלמות מהירות בכל מסכי Car Hub.
   ברירת מחדל: פעילה. localStorage carhub.speedCamAlert = '1' | '0'.
   נתונים: /api/speed-cameras, נשמר המטען הטוב האחרון ב-localStorage, וגיבוי /speedcam/cameras.json.
   מיקום: carlocation / __aaLoc (מתעלמים מ-stale). מתריעים רק על מצלמת מהירות, אור אדום ומהירות,
   ומהירות ממוצעת ניסיונית — לא על לא-פעיל, דחליל או ביטחון — כשהמצלמה לפני הרכב ובכיוון הנסיעה.
   קירור לכל מצלמה נשמר ב-localStorage כדי שמעבר בין משבצות לא יפעיל אותה שוב.
   API: CarHubSpeedCam.enabled() / set(bool) / onChange(fn) / whenReady(fn) / testAlert(cam?) / cameras() */
(function () {
  'use strict';
  if (window.CarHubSpeedCam) return;
  var KEY = 'carhub.speedCamAlert';
  var DATA_KEY = 'carhub.speedCam.data';
  var COOL_KEY = 'carhub.speedCam.cool';
  var CH = 'carhub-speedcam';
  var COOL_MS = 4 * 60 * 1000;
  var MIN_GOOD = 120;
  var listeners = [], lastEn = null, mem = null, bc = null;
  var cams = [], ready = false, readyWait = [], latest = null, seenKey = '';
  var logicP = null, bannerTimer = 0, activeId = null;
  var prevPos = null, derivedHeading = null;

  function readEnabled() {
    try {
      var v = localStorage.getItem(KEY);
      if (v === '0') return false;
      if (v === '1') return true;
      return true;
    } catch (e) { return mem == null ? true : mem; }
  }
  function fireEn(v) { listeners.slice().forEach(function (f) { try { f(v); } catch (e) {} }); }
  function checkEn() { var v = readEnabled(); if (v !== lastEn) { lastEn = v; fireEn(v); } }
  lastEn = readEnabled();
  try { if (window.BroadcastChannel) { bc = new BroadcastChannel(CH); bc.onmessage = checkEn; } } catch (e) {}
  window.addEventListener('storage', function (e) {
    if (!e || e.key === KEY || e.key === null) checkEn();
    if (!e || e.key === DATA_KEY || e.key === null) {
      var c = readCache();
      if (c && good(c)) { cams = c.cameras; ready = true; }
    }
  });
  document.addEventListener('visibilitychange', checkEn);
  window.addEventListener('focus', checkEn);
  setInterval(checkEn, 1000);

  function good(p) { return !!(p && Array.isArray(p.cameras) && p.cameras.length >= MIN_GOOD); }
  function readCache() {
    try {
      var j = JSON.parse(localStorage.getItem(DATA_KEY) || 'null');
      if (j && j.p && good(j.p)) return j.p;
      if (j && good(j)) return j;
    } catch (e) {}
    return null;
  }
  function writeCache(p) {
    if (!good(p)) return;
    try { localStorage.setItem(DATA_KEY, JSON.stringify({ t: Date.now(), p: p })); } catch (e) {}
  }
  function readCool() {
    try { var j = JSON.parse(localStorage.getItem(COOL_KEY) || '{}'); return j && typeof j === 'object' ? j : {}; } catch (e) { return {}; }
  }
  function writeCool(map) {
    var now = Date.now(), out = {};
    Object.keys(map || {}).forEach(function (k) { if (map[k] > now) out[k] = map[k]; });
    try { localStorage.setItem(COOL_KEY, JSON.stringify(out)); } catch (e) {}
    return out;
  }
  function loadScript(src) {
    return new Promise(function (res, rej) {
      if (src.indexOf('logic.js') >= 0 && window.CarHubSpeedCamLogic) { res(); return; }
      if (src.indexOf('speech.js') >= 0 && window.CarHubSpeech) { res(); return; }
      var s = document.createElement('script');
      s.src = src; s.async = true; s.onload = function () { res(); }; s.onerror = function () { rej(new Error(src)); };
      (document.head || document.documentElement).appendChild(s);
    });
  }
  function ensureLogic() {
    if (window.CarHubSpeedCamLogic) return Promise.resolve(window.CarHubSpeedCamLogic);
    if (!logicP) logicP = loadScript('/speedcam/logic.js').then(function () { return window.CarHubSpeedCamLogic; });
    return logicP;
  }
  function fetchJson(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    });
  }
  function publish(p) {
    if (!good(p)) return false;
    cams = p.cameras;
    ready = true;
    readyWait.splice(0).forEach(function (fn) { try { fn(p); } catch (e) {} });
    if (latest) consider(latest);
    return true;
  }
  function loadCameras() {
    var cached = readCache();
    if (cached) publish(cached);
    return fetchJson('/api/speed-cameras').then(function (p) {
      if (good(p)) { writeCache(p); publish(p); return p; }
      throw new Error('short');
    }).catch(function () {
      if (ready && good({ cameras: cams })) return { cameras: cams, source: 'cache' };
      var again = readCache();
      if (again) { publish(again); return again; }
      return fetchJson('/speedcam/cameras.json').then(function (p) {
        if (good(p)) { writeCache(p); publish(p); return p; }
        throw new Error('snapshot');
      });
    });
  }

  function numOrNull(v) { var n = +v; return isFinite(n) ? n : null; }
  function enrich(f) {
    var lat = numOrNull(f.lat), lon = numOrNull(f.lon != null ? f.lon : f.lng);
    if (lat == null || lon == null) return null;
    var speedMs = numOrNull(f.speed);
    var speedKmh = speedMs == null ? null : speedMs * 3.6;
    var heading = numOrNull(f.heading);
    if (heading != null && (heading < 0 || heading > 360)) heading = null;
    var L = window.CarHubSpeedCamLogic;
    if (L && prevPos && L.haversine(prevPos.lat, prevPos.lon, lat, lon) > 8) {
      var moved = L.bearing(prevPos.lat, prevPos.lon, lat, lon);
      derivedHeading = moved;
      if (heading == null || (speedMs != null && speedMs <= 1)) heading = moved;
    }
    if (!prevPos || !L || L.haversine(prevPos.lat, prevPos.lon, lat, lon) > 8) prevPos = { lat: lat, lon: lon };
    if (heading == null && derivedHeading != null && speedKmh != null && speedKmh >= 15) heading = derivedHeading;
    return { lat: lat, lon: lon, heading: heading, speedKmh: speedKmh, raw: f };
  }

  function modelOf(cam, dist) {
    var L = window.CarHubSpeedCamLogic;
    var cat = L && L.CATS[L.category(cam)];
    var limit = cam && cam.speed_limit_kmph != null && isFinite(+cam.speed_limit_kmph) ? Math.round(+cam.speed_limit_kmph) : null;
    return {
      id: cam && cam.id,
      title: (cat && cat.label) || (cam && cam.camera_type) || 'מצלמה',
      limit: limit,
      dist: dist != null && isFinite(+dist) ? Math.round(+dist) : null,
      desc: (cam && (cam.description || cam.name)) || ''
    };
  }
  function hideBanner() {
    var el = document.getElementById('scBanner');
    if (el) el.remove();
    if (bannerTimer) { clearTimeout(bannerTimer); bannerTimer = 0; }
    activeId = null;
  }
  function showBanner(model) {
    hideBanner();
    var parent = document.body || document.documentElement;
    if (!parent) return;
    var el = document.createElement('button');
    el.type = 'button';
    el.id = 'scBanner';
    el.setAttribute('aria-live', 'assertive');
    el.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:100000;display:flex;flex-direction:column;align-items:stretch;gap:.4vh;margin:0;text-align:right;direction:rtl;cursor:pointer;background:linear-gradient(#b91c1c,#7f1d1d);color:#fff;border:0;border-bottom:.5vh solid #fecaca;padding:1.6vh 4vw 1.8vh;font-family:system-ui,Arial,sans-serif;box-shadow:0 1vh 4vh rgba(0,0,0,.45)';
    function line(text, css) {
      var d = document.createElement('div');
      d.style.cssText = css;
      d.textContent = text;
      el.appendChild(d);
    }
    line('📷 ' + model.title, 'font-size:2.8vh;font-weight:800;opacity:.95');
    var bits = [];
    if (model.limit != null) bits.push(model.limit + ' קמ״ש');
    if (model.dist != null) bits.push(model.dist + ' מ׳');
    line(bits.join('  ·  ') || model.title, 'font-size:5.2vh;font-weight:900;line-height:1.05');
    if (model.desc) line(model.desc, 'font-size:3vh;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis');
    line('לחצו לסגירה', 'font-size:2.2vh;font-weight:700;opacity:.8');
    el.addEventListener('click', hideBanner);
    parent.appendChild(el);
    activeId = model.id;
    bannerTimer = setTimeout(hideBanner, 10000);
  }
  function beep() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      var ctx = beep.ctx || (beep.ctx = new AC());
      if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} }
      var t0 = ctx.currentTime;
      function tone(freq, start, dur) {
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, t0 + start);
        g.gain.exponentialRampToValueAtTime(0.06, t0 + start + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + start + dur);
        o.connect(g); g.connect(ctx.destination);
        o.start(t0 + start); o.stop(t0 + start + dur + 0.03);
      }
      tone(880, 0, 0.12);
      tone(660, 0.15, 0.16);
    } catch (e) {}
  }
  function speak(model) {
    var parts = ['שים לב', model.title];
    if (model.limit != null) parts.push(model.limit + ' קמ״ש');
    var text = parts.join(', ') + '.';
    function go() {
      var S = window.CarHubSpeech;
      if (S && S.speak) { try { S.speak(text, 'speedcam'); } catch (e) {} }
    }
    if (window.CarHubSpeech) go();
    else loadScript('/common/speech.js').then(go).catch(function () {});
  }
  function trigger(cam, dist, opts) {
    opts = opts || {};
    var model = modelOf(cam, dist);
    if (!opts.skipCool) {
      var cool = readCool();
      var L = window.CarHubSpeedCamLogic;
      if (L && !L.cooledDown(cool, cam.id, Date.now())) return false;
      if (String(activeId) === String(cam.id)) return false;
      cool[String(cam.id)] = Date.now() + COOL_MS;
      writeCool(cool);
    }
    showBanner(model);
    beep();
    speak(model);
    return true;
  }

  function consider(f) {
    if (!readEnabled()) return;
    var L = window.CarHubSpeedCamLogic;
    if (!L || !cams.length) return;
    var fix = enrich(f);
    if (!fix) return;
    var best = null, bestD = Infinity;
    for (var i = 0; i < cams.length; i++) {
      var d = L.shouldAlert(cams[i], fix);
      if (d.alert && d.dist < bestD) { best = { cam: cams[i], dist: d.dist }; bestD = d.dist; }
    }
    if (!best) return;
    var cool = readCool();
    if (!L.cooledDown(cool, best.cam.id, Date.now())) return;
    trigger(best.cam, best.dist);
  }
  function onFix(f) {
    if (!f || f.stale) return;
    var key = [f.time || '', Math.round((+f.lat) * 1e5), Math.round((+(f.lon != null ? f.lon : f.lng)) * 1e5), Math.round((+f.speed || 0) * 10)].join('|');
    if (key === seenKey) return;
    seenKey = key;
    latest = f;
    consider(f);
  }
  function hookLoc() {
    var cur = window.__aaLoc;
    if (cur && cur.__speedcam) return;
    function wrapped(f) {
      try { onFix(f); } catch (e) {}
      if (typeof cur === 'function') { try { cur(f); } catch (e) {} }
    }
    wrapped.__speedcam = 1;
    window.__aaLoc = wrapped;
  }
  hookLoc();
  setInterval(hookLoc, 1000);
  window.addEventListener('carlocation', function (e) { if (e && e.detail) onFix(e.detail); });
  if (window.__carLocation) onFix(window.__carLocation);

  function whenReady(fn) {
    if (typeof fn !== 'function') return;
    if (ready && cams.length) { try { fn({ cameras: cams }); } catch (e) {} return; }
    readyWait.push(fn);
  }
  function testAlert(cam) {
    var sample = cam;
    if (!sample) {
      var L = window.CarHubSpeedCamLogic;
      for (var i = 0; i < cams.length; i++) if (!L || L.isAlertable(cams[i])) { sample = cams[i]; break; }
    }
    if (!sample) {
      sample = { id: 'test', camera_type: 'מצלמת מהירות', speed_limit_kmph: 90, description: 'בדיקת התראה', name: 'בדיקה', heading: 0, lat: 0, lon: 0 };
    }
    return trigger(sample, 320, { skipCool: true });
  }

  ensureLogic();
  var loadP = loadCameras();

  window.CarHubSpeedCam = {
    KEY: KEY,
    enabled: function () { return readEnabled(); },
    set: function (on) {
      on = !!on; mem = on;
      try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) {}
      try { if (bc) bc.postMessage(on ? 1 : 0); } catch (e) {}
      if (!on) hideBanner();
      checkEn();
    },
    onChange: function (fn) { if (typeof fn === 'function') listeners.push(fn); },
    whenReady: whenReady,
    cameras: function () { return cams.slice(); },
    ready: function () { return loadP.then(function () { return cams.slice(); }); },
    testAlert: testAlert,
    hide: hideBanner,
    feed: onFix
  };
})();
