/* נעילת נסיעה משותפת (Car Hub): מקור אחד להגדרה «לנעול מעל 30 קמ"ש».
   ברירת מחדל: פעילה. נשמרת ב-localStorage (מפתח carhub.speedLock = '1' | '0'); מסך הרכב ומסך הטלפון באפליקציה חולקים אחסון.
   API:  CarHubSpeedLock.enabled()      -> true כשהנעילה פעילה (גם אם אין ערך שמור / האחסון חסום)
         CarHubSpeedLock.set(bool)      -> שומר ומודיע לכל הדפים הפתוחים
         CarHubSpeedLock.onChange(fn)   -> fn(enabled) בכל שינוי (מכל חלון/לשונית; גם דרך סקירה כל שנייה, למקרה שאין אירוע אחסון)
         CarHubSpeedLock.LOCK_KMH       -> 30
   הדפים הנעולים (יוטיוב, מהטלפון, שיקוף מסך) קוראים את enabled() בכל בדיקת נעילה. האפליקציה (מ-2.19) משהה את השיקוף רק כשהדף מבקש (smPause),
   ולכן אין צורך בשינוי נייטיב: כשהנעילה כבויה הדף פשוט לא מבקש הפסקה. */
(function () {
  'use strict';
  if (window.CarHubSpeedLock) return;
  var KEY = 'carhub.speedLock', CH = 'carhub-speedlock';
  var listeners = [], last = null, mem = null, bc = null;
  function read() {
    try { var v = localStorage.getItem(KEY); if (v === '0') return false; if (v === '1') return true; return true; }
    catch (e) { return mem == null ? true : mem; }   // אחסון חסום: נשארים עם הערך בזיכרון (ברירת מחדל: פעילה)
  }
  function fire(v) { listeners.slice().forEach(function (f) { try { f(v); } catch (e) {} }); }
  function check() { var v = read(); if (v !== last) { last = v; fire(v); } }
  last = read();
  try { if (window.BroadcastChannel) { bc = new BroadcastChannel(CH); bc.onmessage = check; } } catch (e) {}
  window.addEventListener('storage', function (e) { if (!e || e.key === KEY || e.key === null) check(); });
  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', check);
  setInterval(check, 1000);
  window.CarHubSpeedLock = {
    LOCK_KMH: 30,
    enabled: function () { var v = read(); return v; },
    set: function (on) {
      on = !!on; mem = on;
      try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) {}
      try { if (bc) bc.postMessage(on ? 1 : 0); } catch (e) {}
      check();
    },
    onChange: function (fn) { if (typeof fn === 'function') listeners.push(fn); }
  };
})();
