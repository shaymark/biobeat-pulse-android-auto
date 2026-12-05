/* BioBeat Car Hub – מזג אוויר באזור הרכב.
   מקורות מיקום (לפי עדיפות): האפליקציה ברכב (window.__aaLoc / אירוע carlocation),
   navigator.geolocation בדפדפן רגיל, ומיקום ברירת מחדל: אשקלון (מסומן במפורש). */
(function () {
  'use strict';
  var FALLBACK = { lat: 31.6697, lon: 34.5715, name: 'אשקלון' };
  var REFRESH_MS = 10 * 60 * 1000, MOVE_M = 5000, MAX_HOURS = 12;
  var R = 6371000, rad = Math.PI / 180;
  var $ = function (id) { return document.getElementById(id); };

  var WMO = {
    0: ['בהיר', '☀️', '🌙'],
    1: ['בהיר בדרך כלל', '🌤️', '🌙'],
    2: ['מעונן חלקית', '⛅', '☁️'],
    3: ['מעונן', '☁️', '☁️'],
    45: ['ערפל', '🌫️', '🌫️'], 48: ['ערפל', '🌫️', '🌫️'],
    51: ['טפטוף קל', '🌦️', '🌧️'], 53: ['טפטוף', '🌦️', '🌧️'], 55: ['טפטוף חזק', '🌧️', '🌧️'],
    56: ['טפטוף קפוא', '🌧️', '🌧️'], 57: ['טפטוף קפוא', '🌧️', '🌧️'],
    61: ['גשם קל', '🌦️', '🌧️'], 63: ['גשם', '🌧️', '🌧️'], 65: ['גשם חזק', '🌧️', '🌧️'],
    66: ['גשם קפוא', '🌧️', '🌧️'], 67: ['גשם קפוא', '🌧️', '🌧️'],
    71: ['שלג קל', '🌨️', '🌨️'], 73: ['שלג', '🌨️', '🌨️'], 75: ['שלג חזק', '🌨️', '🌨️'], 77: ['שלג', '🌨️', '🌨️'],
    80: ['ממטרים קלים', '🌦️', '🌧️'], 81: ['ממטרים', '🌧️', '🌧️'], 82: ['ממטרים חזקים', '🌧️', '🌧️'],
    85: ['ממטרי שלג', '🌨️', '🌨️'], 86: ['ממטרי שלג חזקים', '🌨️', '🌨️'],
    95: ['סופת רעמים', '⛈️', '⛈️'], 96: ['רעמים וברד', '⛈️', '⛈️'], 99: ['רעמים וברד חזק', '⛈️', '⛈️']
  };
  var WIND = ['צפון', 'צפון-מזרח', 'מזרח', 'דרום-מזרח', 'דרום', 'דרום-מערב', 'מערב', 'צפון-מערב'];
  var SRC_LABEL = { car: 'GPS הרכב', phone: 'GPS הטלפון', browser: 'GPS', sim: 'הדגמה', fallback: 'ברירת מחדל' };
  var PLACES = [
    { name: 'אשקלון', lat: 31.6697, lon: 34.5715 },
    { name: 'תל אביב', lat: 32.0853, lon: 34.7818 },
    { name: 'פתח תקווה', lat: 32.0840, lon: 34.8878 },
    { name: 'אדם', lat: 31.8523, lon: 35.3004 },
    { name: 'חיפה', lat: 32.7940, lon: 34.9896 },
    { name: 'ירושלים', lat: 31.7683, lon: 35.2137 }
  ];

  var fix = null, source = null, lastNative = 0, sim = null;
  var weather = null, placeName = '', placeNote = '', fetching = false;
  var lastFetchAt = 0, lastFetchLL = null, lastPlaceLL = null, speaking = false;
  var webVoice = null, fallbackTimer = null;

  function dist(a, b, c, d) {
    var p1 = a * rad, p2 = c * rad, dp = (c - a) * rad, dl = (d - b) * rad;
    var h = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function info(code, isDay) {
    var x = WMO[code] || ['מזג אוויר', '🌡️', '🌡️'];
    return { desc: x[0], icon: isDay ? x[1] : x[2] };
  }
  function windName(deg) { return WIND[Math.round(((+deg) % 360) / 45) % 8]; }
  function rnd(n) { return Math.round(+n); }
  function jerNow() {
    return new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Jerusalem' }).replace(' ', 'T');
  }
  function hourKey(iso) { return String(iso).slice(0, 13); } // YYYY-MM-DDTHH
  function dayKey(iso) { return String(iso).slice(0, 10); }
  function hh(iso) { return String(iso).slice(11, 13) + ':00'; }

  // ---------- location ----------
  function onFix(f, src) {
    if (!f || !isFinite(+f.lat) || !isFinite(+f.lon)) return;
    if (src !== 'sim' && sim) return;
    if (src === 'browser' && Date.now() - lastNative < 5000) return;
    if (src === 'car' || src === 'phone') lastNative = Date.now();
    var wasFallback = source === 'fallback';
    fix = { lat: +f.lat, lon: +f.lon, acc: +f.acc || 0, t: Date.now(), fixTime: f.time || Date.now() };
    source = src;
    if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
    paintChip();
    if (src !== 'fallback') placeNote = '';
    maybeLoad(wasFallback && src !== 'fallback');
  }

  window.__aaLoc = function (f) { onFix(f, f && f.src === 'car' ? 'car' : 'phone'); };
  window.addEventListener('carlocation', function (e) { if (e.detail) window.__aaLoc(e.detail); });
  if (window.__carLocation) window.__aaLoc(window.__carLocation);

  var watchId = null;
  function startBrowserGps() {
    if (watchId != null || !navigator.geolocation || sim) return;
    watchId = navigator.geolocation.watchPosition(function (p) {
      onFix({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, time: p.timestamp }, 'browser');
    }, function (err) {
      if (!fix && !sim) {
        setChip('off', err.code === 1 ? 'אין הרשאת מיקום' : 'אין GPS');
        useFallback();
      }
    }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  }
  setTimeout(function () { if (Date.now() - lastNative > 3000 && !sim && !fix) startBrowserGps(); }, 1500);
  fallbackTimer = setTimeout(function () { if (!fix && !sim) useFallback(); }, 5000);

  function useFallback() {
    placeName = FALLBACK.name;
    placeNote = 'אין מיקום מהרכב · מוצג מזג האוויר באשקלון';
    onFix({ lat: FALLBACK.lat, lon: FALLBACK.lon, acc: 0 }, 'fallback');
  }

  function setChip(cls, text) {
    var c = $('gps');
    if (c.className !== 'chip ' + cls) c.className = 'chip ' + cls;
    if (c.textContent !== text) c.textContent = text;
  }
  function paintChip() {
    if (sim) setChip('sim', 'הדגמה');
    else if (source === 'fallback') setChip('fb', 'ברירת מחדל');
    else if (source) setChip('ok', SRC_LABEL[source] || 'GPS');
  }
  setInterval(function () {
    if (sim || source === 'fallback' || !fix) return;
    var age = (Date.now() - (fix.fixTime || fix.t)) / 1000;
    if (age > 30) setChip('off', 'אין אות GPS');
    else paintChip();
  }, 2000);

  // ---------- load weather + place ----------
  function maybeLoad(force) {
    if (!fix) return;
    var moved = lastFetchLL && dist(lastFetchLL.lat, lastFetchLL.lon, fix.lat, fix.lon) > MOVE_M;
    var stale = !lastFetchAt || (Date.now() - lastFetchAt) > REFRESH_MS;
    if (force || !weather || stale || moved) loadWeather();
    else if (source !== 'fallback') maybePlace(false);
  }

  function cacheKey(lat, lon) { return 'wx:' + lat.toFixed(2) + ',' + lon.toFixed(2); }

  function loadWeather() {
    if (!fix || fetching) return;
    fetching = true;
    if (!weather) showStatus('טוען את מזג האוויר באזור הרכב…');
    var lat = fix.lat, lon = fix.lon;
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat.toFixed(5) + '&longitude=' + lon.toFixed(5) +
      '&current=temperature_2m,apparent_temperature,weather_code,precipitation,wind_speed_10m,wind_direction_10m,relative_humidity_2m,is_day' +
      '&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,is_day' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum' +
      '&timezone=Asia/Jerusalem&forecast_days=2';
    fetch(url).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (data) {
        weather = data;
        lastFetchAt = Date.now();
        lastFetchLL = { lat: lat, lon: lon };
        try { sessionStorage.setItem(cacheKey(lat, lon), JSON.stringify({ t: lastFetchAt, data: data })); } catch (e) {}
        try { localStorage.setItem('bb_wx_last', JSON.stringify({ t: lastFetchAt, lat: lat, lon: lon, data: data })); } catch (e) {}
        fetching = false;
        maybePlace(true);
        paint();
      })
      .catch(function () {
        fetching = false;
        var cached = null;
        try { cached = JSON.parse(sessionStorage.getItem(cacheKey(lat, lon)) || 'null'); } catch (e) {}
        if (!(cached && cached.data)) {   // תחזית אחרונה מהשמירה הקבועה (עד 12 שעות, באותו אזור)
          try { var ls = JSON.parse(localStorage.getItem('bb_wx_last') || 'null');
            if (ls && ls.data && Date.now() - ls.t < 12 * 3600 * 1000 && Math.abs(ls.lat - lat) < 0.3 && Math.abs(ls.lon - lon) < 0.3) cached = ls; } catch (e) {}
        }
        if (cached && cached.data && cached.data.current && cached.data.hourly && cached.data.daily) { weather = cached.data; paint(); toast('מוצגת תחזית שמורה – אין חיבור לאינטרנט'); }
        else showStatus('אין חיבור לאינטרנט. התחזית תופיע לבד כשהחיבור יחזור.', true);
      });
  }

  function maybePlace(force) {
    if (source === 'fallback' || sim && sim.name) {
      if (sim && sim.name) { placeName = sim.name; placeNote = 'מיקום לדוגמה'; }
      paintPlace();
      return;
    }
    if (!fix) return;
    if (!force && lastPlaceLL && dist(lastPlaceLL.lat, lastPlaceLL.lon, fix.lat, fix.lon) < 1000 && placeName) return;
    var lat = fix.lat, lon = fix.lon;
    var url = 'https://nominatim.openstreetmap.org/reverse?lat=' + lat.toFixed(5) + '&lon=' + lon.toFixed(5) +
      '&format=jsonv2&accept-language=he&addressdetails=1&zoom=16';
    fetch(url, { headers: { 'Accept': 'application/json', 'Accept-Language': 'he' } })
      .then(function (r) { if (!r.ok) throw new Error('geo'); return r.json(); })
      .then(function (j) {
        var a = j.address || {};
        placeName = a.city || a.town || a.village || a.municipality || a.hamlet || a.suburb || a.county || j.name || 'באזור הרכב';
        placeNote = '';
        lastPlaceLL = { lat: lat, lon: lon };
        paintPlace();
      })
      .catch(function () {
        if (!placeName) placeName = 'באזור הרכב';
        paintPlace();
      });
  }
  function paintPlace() {
    if ($('place')) $('place').textContent = placeName || '—';
    if ($('placeNote')) $('placeNote').textContent = placeNote || '';
  }

  // ---------- render ----------
  function showStatus(msg, err) {
    $('panel').classList.add('hidden');
    var s = $('status'); s.classList.remove('hidden'); s.className = 'status' + (err ? ' err' : ''); s.textContent = msg;
    if (err) {
      var b = document.createElement('div'); b.style.marginTop = '3vh';
      var btn = document.createElement('button'); btn.className = 'btn'; btn.textContent = 'נסה שוב';
      btn.onclick = function () { fetching = false; loadWeather(); };
      b.appendChild(btn); s.appendChild(document.createElement('br')); s.appendChild(b);
    }
  }

  function rainClass(p) { return p >= 50 ? 'hi' : p >= 20 ? 'mid' : 'lo'; }

  function parseTodayHours(data) {
    var now = jerNow();
    var today = dayKey(now), curH = hourKey(now);
    var t = data.hourly.time, p = data.hourly.precipitation_probability, temp = data.hourly.temperature_2m;
    var code = data.hourly.weather_code, isDay = data.hourly.is_day;
    var i, start = 0, todayMax = 0, hours = [];
    for (i = 0; i < t.length; i++) if (hourKey(t[i]) >= curH) { start = i; break; }
    for (i = start; i < t.length; i++) {
      if (dayKey(t[i]) === today) todayMax = Math.max(todayMax, +p[i] || 0);
      if (hours.length < MAX_HOURS) hours.push({
        time: t[i], label: hh(t[i]), tomorrow: dayKey(t[i]) !== today,
        temp: rnd(temp[i]), pop: +p[i] || 0, code: code[i], isDay: isDay[i]
      });
    }
    return { todayMax: todayMax, hours: hours };
  }

  function paint() {
    if (!weather || !weather.current) return;
    $('status').classList.add('hidden');
    $('panel').classList.remove('hidden');
    var c = weather.current, daily = weather.daily;
    var w = info(c.weather_code, c.is_day === 1);
    var hrs = parseTodayHours(weather);
    $('temp').textContent = rnd(c.temperature_2m);
    $('icon').textContent = w.icon;
    $('desc').textContent = w.desc;
    $('feels').textContent = 'מרגיש כמו ' + rnd(c.apparent_temperature) + '°';
    $('wind').textContent = 'רוח ' + rnd(c.wind_speed_10m) + ' קמ"ש · ' + windName(c.wind_direction_10m);
    $('rain').textContent = hrs.todayMax + '%';
    $('rainBox').className = 'rainbox ' + rainClass(hrs.todayMax);
    paintPlace();

    var box = $('hours'); box.innerHTML = '';
    hrs.hours.forEach(function (h) {
      var d = info(h.code, h.isDay === 1);
      var el = document.createElement('div');
      el.className = 'hour' + (h.tomorrow ? ' tomor' : '');
      el.innerHTML = '<div class="ht">' + h.label + '</div>' +
        '<div class="hi">' + d.icon + '</div>' +
        '<div class="hv">' + h.temp + '°</div>' +
        '<div class="hp ' + rainClass(h.pop) + '">' + h.pop + '%</div>';
      box.appendChild(el);
    });

    var tom = $('tomorrow');
    var ti = 1;
    if (!daily || !daily.time || daily.time.length < 2) {
      tom.innerHTML = '<div class="tdesc">אין תחזית למחר</div>';
    } else {
      var tw = info(daily.weather_code[ti], true);
      tom.innerHTML = '<div class="tic">' + tw.icon + '</div>' +
        '<div><div class="tdesc">' + tw.desc + '</div>' +
        '<div class="trange">' + rnd(daily.temperature_2m_min[ti]) + '° – ' + rnd(daily.temperature_2m_max[ti]) + '°</div>' +
        '<div class="tmeta">מינימום עד מקסימום</div></div>' +
        '<div class="tstats">' +
        '<div class="tstat"><b>' + (daily.precipitation_probability_max[ti] || 0) + '%</b><span>סיכוי לגשם</span></div>' +
        '<div class="tstat"><b>' + (Math.round((daily.precipitation_sum[ti] || 0) * 10) / 10) + '</b><span>מ"מ גשם</span></div>' +
        '</div>';
    }
    var upd = new Date().toLocaleTimeString('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' });
    $('updated').textContent = 'עודכן ' + upd + ' · מקור: Open-Meteo';
  }

  // ---------- speech ----------
  function pickVoice() {
    if (!window.speechSynthesis) return;
    var v = speechSynthesis.getVoices() || [];
    webVoice = v.filter(function (x) { return /^he/i.test(x.lang); })[0] || v.filter(function (x) { return /hebrew|ivrit|עבר/i.test(x.name); })[0] || null;
  }
  if (window.speechSynthesis) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  function nativeTts() { return window.AACar && typeof AACar.speak === 'function'; }

  function summaryText() {
    if (!weather || !weather.current) return '';
    var c = weather.current, w = info(c.weather_code, c.is_day === 1), hrs = parseTodayHours(weather);
    var loc = placeName || 'באזור הרכב';
    var s = 'מזג האוויר ב' + loc + ': ' + w.desc + ', ' + rnd(c.temperature_2m) + ' מעלות, מרגיש כמו ' + rnd(c.apparent_temperature) + '. ';
    s += hrs.todayMax ? ('סיכוי לגשם היום ' + hrs.todayMax + ' אחוז. ') : 'אין גשם צפוי היום. ';
    if (source === 'fallback') s = 'אין מיקום מהרכב, מוצג מזג האוויר באשקלון. ' + s;
    var d = weather.daily;
    if (d && d.time && d.time.length > 1) {
      var tw = info(d.weather_code[1], true);
      s += 'מחר, ' + tw.desc + ', בין ' + rnd(d.temperature_2m_min[1]) + ' ל' + rnd(d.temperature_2m_max[1]) + ' מעלות, ';
      var p = d.precipitation_probability_max[1] || 0;
      s += p ? ('סיכוי לגשם ' + p + ' אחוז.') : 'בלי גשם צפוי.';
    }
    return s;
  }

  function stopSpeak() {
    if (nativeTts()) { try { AACar.stop(); } catch (e) {} }
    else if (window.speechSynthesis) speechSynthesis.cancel();
    speaking = false; paintSpeak();
  }
  function speak() {
    var text = summaryText();
    if (!text) { toast('התחזית עדיין נטענת'); return; }
    stopSpeak();
    speaking = true; paintSpeak();
    if (nativeTts()) { AACar.speak(text, 'weather'); return; }
    if (!window.speechSynthesis) { speaking = false; paintSpeak(); toast('אין תמיכה בהקראה במכשיר זה'); return; }
    var parts = text.match(/[^.!?]+[.!?]*/g) || [text], left = parts.length;
    parts.forEach(function (s) {
      var u = new SpeechSynthesisUtterance(s.trim());
      u.lang = 'he-IL'; if (webVoice) u.voice = webVoice; u.rate = 1;
      u.onend = u.onerror = function () { if (--left <= 0) { speaking = false; paintSpeak(); } };
      speechSynthesis.speak(u);
    });
  }
  function paintSpeak() {
    var b = $('speakBtn');
    b.textContent = speaking ? '■ עצור' : '🔊 הקראה';
    b.classList.toggle('on', speaking);
  }
  if (window.AACar && typeof AACar.onTts === 'function') {
    /* some builds push end events via __aaTts; POI listens on AACar if present */
  }
  window.__aaTts = function (ev) { if (ev === 'end' || ev === 'stop' || ev === 'error' || ev === 'nolang') { speaking = false; paintSpeak(); } };
  $('speakBtn').onclick = function () { if (speaking) stopSpeak(); else speak(); };

  var toastT;
  function toast(msg) {
    var t = $('toast');
    if (!t) {
      t = document.createElement('div'); t.id = 'toast';
      t.style.cssText = 'position:fixed;bottom:5vh;left:50%;transform:translateX(-50%);background:#1c2433;padding:2vh 4vh;border-radius:3vh;font-size:3.4vh;font-weight:700;z-index:20;max-width:90vw;text-align:center';
      document.body.appendChild(t);
    }
    t.textContent = msg; t.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(function () { t.style.display = 'none'; }, 4000);
  }

  // ---------- demo ----------
  function startSim(p) {
    sim = p;
    placeName = p.name;
    placeNote = 'מיקום לדוגמה';
    onFix({ lat: p.lat, lon: p.lon, acc: 5 }, 'sim');
    $('simBtn').textContent = '📍 ' + p.name;
    paintSim();
  }
  function stopSim() {
    if (!sim) return;
    sim = null; fix = null; weather = null; lastFetchAt = 0; lastFetchLL = null; lastPlaceLL = null;
    placeName = ''; placeNote = '';
    $('simBtn').textContent = '📍 הדגמה';
    paintSim();
    setChip('off', 'מחפש GPS…');
    showStatus('טוען את מזג האוויר באזור הרכב…');
    startBrowserGps();
    fallbackTimer = setTimeout(function () { if (!fix && !sim) useFallback(); }, 5000);
  }
  function paintSim() {
    var box = $('simPlaces'); box.innerHTML = '';
    PLACES.forEach(function (p) {
      var b = document.createElement('button');
      b.className = 'btn' + (sim && sim.name === p.name ? ' sel' : '');
      b.textContent = p.name;
      b.onclick = function () { startSim(p); $('simPanel').classList.add('hidden'); };
      box.appendChild(b);
    });
  }
  $('simBtn').onclick = function () { paintSim(); $('simPanel').classList.toggle('hidden'); };
  $('simStop').onclick = function () { stopSim(); $('simPanel').classList.add('hidden'); };
  $('simClose').onclick = function () { $('simPanel').classList.add('hidden'); };

  var qs = new URLSearchParams(location.search);
  if (qs.get('at')) {
    var ll = qs.get('at').split(',').map(Number);
    var named = PLACES.filter(function (p) { return Math.abs(p.lat - ll[0]) < 0.02 && Math.abs(p.lon - ll[1]) < 0.02; })[0];
    startSim({ name: named ? named.name : 'נקודה קבועה', lat: ll[0], lon: ll[1] });
  } else if (qs.get('sim')) {
    var hit = PLACES.filter(function (p) { return p.name === qs.get('sim'); })[0];
    if (hit) startSim(hit);
  } else {
    paintSim();
    try {
      // warm start from a recent cache near fallback so the first paint isn't blank if GPS is slow
    } catch (e) {}
  }

  setInterval(function () { if (fix && !fetching) maybeLoad(false); }, 30000);
  try { if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(function () {}); } catch (e) {}
  window.__wx = { get fix() { return fix; }, get source() { return source; }, get weather() { return weather; }, get place() { return placeName; } };
  // אופליין: כשהחיבור חוזר (או כל חצי דקה) מנסים שוב לבד
  window.addEventListener('online', function () { if (fix) { fetching = false; loadWeather(); } });
  setInterval(function () { if (fix && !fetching && (!weather || $('status') && !$('status').classList.contains('hidden'))) loadWeather(); }, 30000);
})();
