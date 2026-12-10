/* הקראה אוטומטית של «תפילת הדרך» בתחילת נסיעה (ברירת מחדל: כבוי).
   הגדרה (localStorage carhub.tefilaAuto): 'off' | 'drive' (בתחילת כל נסיעה) | 'day' (פעם ביום, בנסיעה הראשונה).
   זיהוי תחילת נסיעה, מתוך אירוע 'carlocation' שהאפליקציה שולחת (שדה speed במ'/ש', כמו שאר הדפים):
     1. "מוכנים": רואים מהירות < 3 קמ"ש ברצף 3 דקות (חנייה), או התחלה חדשה של האפליקציה בעמידה (לא נראה מיקום 10 דקות);
        עצירה קצרה ברמזור לא מזינה מחדש.
     2. נסיעה: מהירות > 10 קמ"ש בשני נתונים רצופים → מקריאים פעם אחת ומורידים את ה"מוכנות".
   אם האפליקציה נפתחת כשכבר נוסעים (לא נראתה עמידה) – לא מקריאים, כדי לא להפתיע באמצע הדרך.
   הקראה = התפילה עצמה (בלי הפסוקים), דרך /common/speech.js כמו POI. יש כרטיסון עם כפתור «עצור».
   נטען בדפים שמקבלים מיקום (בית, POI, מזג אוויר, אוכל, חסכון, שיקוף, הגדרות), לא בדפי ווידאו/מוזיקה.
   API: CarHubDrivePrayer.mode() / setMode(m) / feed(fix) / reset() / state() */
(function () {
  'use strict';
  if (window.CarHubDrivePrayer) return;
  var MODE_KEY = 'carhub.tefilaAuto', STATE_KEY = 'carhub.tefilaAuto.state', CH = 'carhub-tefilaauto';
  var MOVE_KMH = 10, STILL_KMH = 3, PARK_MS = 3 * 60000, FRESH_GAP_MS = 10 * 60000;
  var memState = null, bc = null, listeners = [], aboveCount = 0, busy = false;

  function mode() { try { var m = localStorage.getItem(MODE_KEY); return m === 'drive' || m === 'day' ? m : 'off'; } catch (e) { return 'off'; } }
  function setMode(m) {
    m = m === 'drive' || m === 'day' ? m : 'off';
    try { localStorage.setItem(MODE_KEY, m); } catch (e) {}
    if (m === 'off') { aboveCount = 0; }
    listeners.slice().forEach(function (f) { try { f(m); } catch (e) {} });
    try { if (bc) bc.postMessage(m); } catch (e) {}
  }
  function readState() { try { return JSON.parse(localStorage.getItem(STATE_KEY) || 'null') || memState || {}; } catch (e) { return memState || {}; } }
  function writeState(s) { memState = s; try { localStorage.setItem(STATE_KEY, JSON.stringify(s)); } catch (e) {} }
  function dayStr(d) { d = d || new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s);
    });
  }
  function ensureDeps() {
    var p = Promise.resolve();
    if (!window.CarHubSpeech) p = p.then(function () { return loadScript('/common/speech.js'); });
    if (!window.CarHubTefila) p = p.then(function () { return loadScript('/tefila/text.js'); });
    // 2.30: the prayer recordings (ElevenLabs); if they fail to load, the phone voice reads as before
    if (!window.CarHubTtsClips) p = p.then(function () { return loadScript('/tts/v1/clips.js').catch(function () {}); });
    return p;
  }

  // כרטיסון קטן בראש המסך בזמן ההקראה
  function banner(on) {
    var el = document.getElementById('dpBanner');
    if (!on) { if (el) el.remove(); return; }
    if (el) return;
    el = document.createElement('div'); el.id = 'dpBanner';
    el.style.cssText = 'position:fixed;top:2vh;left:50%;transform:translateX(-50%);z-index:60;display:flex;align-items:center;gap:2.4vh;background:#1c2433;color:#fff;border:.3vh solid #3a7bfd;border-radius:3vh;padding:1.6vh 3vh;font:800 3.6vh system-ui,Arial,sans-serif;box-shadow:0 1vh 4vh rgba(0,0,0,.6);direction:rtl';
    el.innerHTML = '<span>🤲 תפילת הדרך</span>';
    var b = document.createElement('button'); b.type = 'button'; b.textContent = '■ עצור';
    b.style.cssText = 'background:#e53950;color:#fff;border:0;border-radius:2vh;font:800 3.4vh system-ui,Arial,sans-serif;padding:1.2vh 2.6vh;min-height:8vh';
    b.onclick = function () { try { window.CarHubSpeech.stop(); } catch (e) {} banner(false); };
    el.appendChild(b); (document.body || document.documentElement).appendChild(el);
  }

  function speakNow() {
    if (busy) return; busy = true;
    ensureDeps().then(function () {
      var S = window.CarHubSpeech, T = window.CarHubTefila;
      if (S.playing() != null) { busy = false; return; }
      var ok = S.speak(T.speechText(false, T.getRet()), 'tefila-auto', function () { banner(false); });
      if (ok) banner(true);
      busy = false;
    }).catch(function () { busy = false; });
  }

  // feed: מקבל {speed (מ'/ש'), time?} ; מחזיר true אם הופעלה הקראה
  function feed(f) {
    if (!f || f.speed == null || !isFinite(+f.speed) || +f.speed < 0) return false;
    var m = mode(), kmh = +f.speed * 3.6, now = Date.now(), s = readState(), fired = false;
    var seen = s.lastSeen || 0;
    if (kmh < STILL_KMH) {
      aboveCount = 0;
      if (!seen || now - seen > FRESH_GAP_MS) s.armed = 1;                 // התחלה חדשה בעמידה
      if (!s.stillSince) s.stillSince = now; else if (now - s.stillSince >= PARK_MS) s.armed = 1;   // חנייה של 3 דקות
    } else {
      s.stillSince = 0;
      if (kmh > MOVE_KMH) {
        aboveCount++;
        if (aboveCount >= 2 && s.armed) {
          s.armed = 0; aboveCount = 0;
          if (m === 'drive' || (m === 'day' && s.day !== dayStr())) {
            s.day = dayStr(); s.lastSpoken = now; fired = true;
          }
        }
      } else aboveCount = 0;
    }
    s.lastSeen = now;
    writeState(s);
    if (fired) speakNow();
    return fired;
  }
  function reset() { memState = null; aboveCount = 0; try { localStorage.removeItem(STATE_KEY); } catch (e) {} }

  window.addEventListener('carlocation', function (e) { if (e.detail && mode() !== 'off') feed(e.detail); });
  try { if (window.BroadcastChannel) { bc = new BroadcastChannel(CH); bc.onmessage = function () { listeners.slice().forEach(function (f) { try { f(mode()); } catch (e) {} }); }; } } catch (e) {}
  window.addEventListener('storage', function (e) { if (e.key === MODE_KEY) listeners.slice().forEach(function (f) { try { f(mode()); } catch (x) {} }); });
  window.CarHubDrivePrayer = { mode: mode, setMode: setMode, feed: feed, reset: reset, state: readState, onChange: function (fn) { if (typeof fn === 'function') listeners.push(fn); } };
})();
