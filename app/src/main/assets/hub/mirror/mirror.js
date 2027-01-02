/* «🪞 שיקוף מסך» – מסך הטלפון על מסך הרכב (Car Hub 2.14+), ומ-2.19 גם שליטה מהרכב וכפתורי סאונד.
   האפליקציה (MediaProjection → VirtualDisplay → TextureView) מציירת את התמונה מעל #fbox; הדף שולט דרך AACar:
   smStart() / smStop() / smPause(bool) / smRect(x,y,w,h,clipTop,clipBottom,dpr,visible) / smState() (גם דופק – כל 400ms).
   נעילת נסיעה כמו ביוטיוב: מעל 30 קמ"ש התמונה מכוסה והצילום מושהה (חוסך סוללה); חוזר ב-≤25 או אחרי 6 ש' בין 25–30.
   יציאה מהריבוע (pagehide) עוצרת הכול. הדגמה: ?sim=stop / ?sim=fast.
   2.19: smTap(fx,fy,long) / smSwipe(dfx,dfy,fromFx,fromFy) / smKey(k) / smControlSettings(appInfo) / smAudio(cmd).
   fx/fy = שבר (0..1) מתוך המסגרת #fbox; האפליקציה מחשבת את הפסים השחורים, הסיבוב ואת הנקודה בטלפון (MirrorMath).
   גרירה ברכב מגיעה כ-AAInput.steer(dx,dy) (רק הפרשים – אנדרואיד אוטו לא מוסר איפה האצבע) ונשלחת כהחלקה ממרכז התמונה.
   smState() מחזיר גם ctl (שירות הנגישות פעיל), ctlR/ctlN (תוצאת הפעולה האחרונה), vol/volMax/muted.
   מסך מלא: כפתור בפס העליון; הבחירה ב-localStorage (carhub.mirrorFs). 2.20: smFullscreen(on) – מסך מלא אמיתי, יציאה בלחיצה כפולה בפינה. */
(function () {
  'use strict';
  var LOCK_KMH = 30, UNLOCK_KMH = 25, UNLOCK_HOLD_MS = 6000, FRESH_MS = 10000;
  var SL = window.CarHubSpeedLock || { enabled: function () { return true; }, onChange: function () {} };   // /common/speedlock.js: «נעילת נסיעה» (הגדרות)
  var $ = function (id) { return document.getElementById(id); };
  var Q = new URLSearchParams(location.search);
  var sim = Q.get('sim'); if (sim && !/^(stop|fast)$/.test(sim)) sim = 'stop';
  var B = window.AACar;
  function hasCtl() { return !!(B && typeof B.smTap === 'function' && typeof B.smKey === 'function'); }
  function hasBridge() { return !!(B && typeof B.smStart === 'function' && typeof B.smState === 'function' && typeof B.smRect === 'function'); }

  // ---------- speed (same rules as YouTube) ----------
  var kmh = null, rawKmh = null, lastFresh = 0, lastTime = null, prev = null, lastNative = 0, locked = false, belowSince = null;
  function hav(a1, o1, a2, o2) { var R = 6371000, r = Math.PI / 180, dA = (a2 - a1) * r, dO = (o2 - o1) * r; var h = Math.sin(dA / 2) * Math.sin(dA / 2) + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin(dO / 2) * Math.sin(dO / 2); return 2 * R * Math.asin(Math.sqrt(h)); }
  function feed(v) { v = Math.max(0, Math.min(250, v)); if (v < 2) v = 0; rawKmh = v; kmh = kmh == null ? v : (v >= kmh ? v * 0.7 + kmh * 0.3 : v * 0.45 + kmh * 0.55); lastFresh = Date.now(); evalLock(); }
  function onFix(f, from) {
    if (!f || !isFinite(+f.lat) || !isFinite(+f.lon) || sim) return;
    if (from === 'browser' && Date.now() - lastNative < 5000) return;
    if (from !== 'browser') lastNative = Date.now();
    if (f.stale || (f.time && f.time === lastTime)) return;
    lastTime = f.time || null;
    var now = Date.now(), v = null;
    if (f.speed != null && isFinite(+f.speed) && +f.speed >= 0) v = +f.speed * 3.6;
    else if (prev && (+f.acc || 0) < 60) { var dt = (now - prev.t) / 1000; if (dt >= 0.8 && dt < 15) v = hav(prev.lat, prev.lon, +f.lat, +f.lon) / dt * 3.6; }
    prev = { lat: +f.lat, lon: +f.lon, t: now };
    if (v != null) feed(v);
  }
  window.__aaLoc = function (f) { onFix(f, f && f.src === 'car' ? 'car' : 'phone'); };
  window.addEventListener('carlocation', function (e) { if (e.detail) window.__aaLoc(e.detail); });
  if (window.__carLocation) window.__aaLoc(window.__carLocation);
  setTimeout(function () {
    if (Date.now() - lastNative > 3000 && !sim && navigator.geolocation) try {
      navigator.geolocation.watchPosition(function (p) { onFix({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, speed: p.coords.speed, time: p.timestamp }, 'browser'); }, function () {}, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
    } catch (e) {}
  }, 1500);
  function fresh() { return sim || Date.now() - lastFresh < FRESH_MS; }
  function evalLock() {
    if (!SL.enabled()) { if (locked) { locked = false; belowSince = null; applyLock(); } paintChip(); return; }   // הנעילה כבויה בהגדרות
    var now = Date.now(), was = locked;
    if (kmh != null) {
      var hi = Math.max(kmh, rawKmh || 0);
      if (hi > LOCK_KMH) { locked = true; belowSince = null; }
      else if (locked && fresh()) {
        if (kmh <= UNLOCK_KMH) { locked = false; belowSince = null; }
        else { if (belowSince == null) belowSince = now; if (now - belowSince >= UNLOCK_HOLD_MS) { locked = false; belowSince = null; } }
      }
    }
    if (locked !== was) applyLock();
    paintChip();
  }
  function setChip(cls, t) { if (!SL.enabled()) t += ' · 🔓 ללא נעילה'; var c = $('spd'); c.className = 'chip ' + cls; c.textContent = t; }
  function paintChip() {
    if (sim) { setChip('sim', 'הדגמה · ' + Math.round(kmh || 0) + ' קמ"ש'); return; }
    if (kmh == null) { setChip('', 'מהירות לא ידועה'); return; }
    if (!fresh()) { setChip(locked ? 'lock' : '', locked ? 'נעול · אין אות GPS' : 'אין אות GPS'); return; }
    setChip(locked ? 'lock' : 'ok', Math.round(kmh) + ' קמ"ש' + (locked ? ' · נעול' : ''));
  }
  function simSync() { var want = sim === 'fast' && SL.enabled(); if (want !== locked) { locked = want; applyLock(); } paintChip(); }
  setInterval(function () { if (!sim) evalLock(); else simSync(); }, 1000);
  SL.onChange(function () { if (!sim) evalLock(); else simSync(); });

  // ---------- mirror state ----------
  var S = { st: 'idle' }, pausedSent = null, startedAt = 0, liveSince = 0;
  function isLive() { return S.st === 'live' || S.st === 'paused'; }
  function call(fn) { try { if (B && typeof B[fn] === 'function') return B[fn].apply(B, [].slice.call(arguments, 1)); } catch (e) {} }
  function poll() {
    if (!hasBridge()) return;
    var j = null; try { j = JSON.parse(B.smState() || '{}'); } catch (e) {}
    if (!j || !j.st) return;
    var was = S.st; S = j;
    if (S.st === 'live' && was !== 'live' && was !== 'paused') liveSince = Date.now();
    syncNativePrefs();
    if (was !== S.st) render();
    paintCtl();
    paintStatus();
    syncPause(); syncRect();
  }
  function start() {
    if (!hasBridge() || locked) return;
    startedAt = Date.now(); S = { st: 'asking' }; render();
    call('smStart');
  }
  function stop() { call('smStop'); S = { st: 'idle', why: 'page' }; exitFs(false, true); render(); syncRect(); }

  var MSG = {
    system: ['⏹', 'השיתוף הופסק בטלפון', 'אפשר להתחיל שוב בלחיצה'],
    notification: ['⏹', 'השיקוף נעצר מההתראה בטלפון', 'אפשר להתחיל שוב בלחיצה'],
    service: ['⏹', 'השיקוף נעצר', 'אפשר להתחיל שוב בלחיצה'],
    user: ['✋', 'לא אושר שיתוף מסך בטלפון', 'כדי לשקף צריך לאשר את החלון שנפתח בטלפון'],
    timeout: ['⌛', 'לא התקבל אישור בטלפון', 'נסו שוב, ואשרו את החלון בטלפון']
  };
  // 2.51: which step failed, and what to do
  var ERR = {
    noconfirm: ['📲', 'חלון אישור שיתוף המסך לא נפתח בטלפון', 'פתחו את נעילת הטלפון ופתחו את Car Hub בטלפון, או לחצו על ההתראה «שיקוף מסך לרכב». אם זה חוזר: הגדרות הטלפון ← אפליקציות ← Car Hub ← סוללה ← «ללא הגבלה», ובטלו «השהיית אפליקציות».'],
    noconfirm_notif: ['🔔', 'חלון האישור לא נפתח, וההתראות של Car Hub כבויות', 'בטלפון: הגדרות ← אפליקציות ← Car Hub ← התראות ← הפעלה. אחר כך נסו שוב.'],
    fgs: ['⚠️', 'אנדרואיד לא אפשר להפעיל את שירות השיקוף', 'בדקו שההתראות של Car Hub מופעלות, ושבסוללה של Car Hub מוגדר «ללא הגבלה». אחר כך נסו שוב.'],
    service: ['⚠️', 'לא הצלחנו להפעיל את שירות השיקוף', 'נסו שוב. אם זה חוזר, פתחו «פרטי תקלה» ושלחו את הפרטים.'],
    security: ['⚠️', 'אנדרואיד דחה את אישור שיתוף המסך', 'האישור תקף פעם אחת בלבד. לחצו «התחל שיקוף» ואשרו שוב בטלפון.'],
    projection: ['⚠️', 'לא התקבל אישור שיתוף מסך מהמערכת', 'לחצו «התחל שיקוף» ואשרו שוב בטלפון.'],
    nodata: ['⚠️', 'השיקוף נקטע לפני שהתחיל', 'לחצו «התחל שיקוף» ואשרו שוב בטלפון.']
  };
  function btn(id, cls, t) { return '<button class="btn ' + cls + '" type="button" id="' + id + '">' + t + '</button>'; }
  function setMsg(ic, t, sub, btns, wait) {
    $('mIc').textContent = ic; $('mTitle').textContent = t; $('mSub').textContent = sub; $('mBtns').innerHTML = btns || '';
    $('msg').classList.toggle('wait', !!wait); $('msg').classList.remove('hidden');
  }
  function render() {
    document.body.classList.toggle('notlive', !isLive());
    syncFs();
    paintFsBtn();
    paintCtl();
    if (!hasBridge()) {
      setMsg('📱', 'צריך את אפליקציית Car Hub 2.14 ומעלה', 'שיקוף המסך עובד רק מתוך האפליקציה במסך הרכב');
      return;
    }
    var st = S.st, w = S.why || '';
    if (st === 'asking' || st === 'starting') {
      setMsg('📲', 'אשר בטלפון את שיתוף המסך', 'בחלון שנפתח בטלפון בחרו «כל המסך» ואז «התחל». לא רואים חלון? פתחו את נעילת הטלפון ולחצו על ההתראה «שיקוף מסך לרכב»', btn('cancelBtn', 'sec', 'ביטול'), true);
    } else if (isLive()) {
      $('msg').classList.add('hidden');
    } else if (st === 'stopped' || st === 'denied') {
      var m = MSG[w] || MSG.system; setMsg(m[0], m[1], m[2], btn('startBtn', 'big', '▶ התחל שיקוף'));
    } else if (st === 'error') {
      var em = ERR[w];
      if (em) setMsg(em[0], em[1], em[2], btn('startBtn', 'big', '▶ התחל שיקוף'));
      else setMsg('⚠️', 'לא הצלחנו להתחיל שיקוף', 'נסו שוב. אם זה חוזר – פתחו «פרטי תקלה» ושלחו את הפרטים (' + w + ')', btn('startBtn', 'big', '▶ התחל שיקוף'));
    } else {
      setMsg('🪞', 'מסך הטלפון על מסך הרכב', (hasCtl() ? 'אפשר גם לשלוט בטלפון מהרכב (לחיצות, גלילה, חזרה ובית). ' : 'צפייה בלבד – לשליטה מהרכב צריך את Car Hub 2.19. ') + 'בכל פעם צריך לאשר בטלפון את שיתוף המסך', btn('startBtn', 'big', '▶ התחל שיקוף'));
    }
    if (locked) $('mBtns').querySelectorAll('#startBtn').forEach(function (b) { b.disabled = true; });
  }
  function paintStatus() {
    var t = '';
    if (isLive()) {
      if (locked) t = 'בנסיעה – השיקוף מושהה';
      else if (S.hidden) t = 'האפליקציה המשותפת לא מוצגת כרגע בטלפון';
      else if (!S.frames && Date.now() - liveSince > 3000) t = 'מסך שחור? פתחו את נעילת הטלפון והשאירו את המסך דולק';
      else t = 'משקף · ' + (S.w && S.h ? (S.w > S.h ? 'רוחבי' : 'אנכי') : '');
    }
    if (hasBridge() && S.inCar === false && (isLive() || S.st === 'asking')) t = 'השיקוף מיועד למסך הרכב – בטלפון תראו מסך בתוך מסך';
    if (flash && Date.now() < flashUntil) t = flash;
    if ($('status').textContent !== t) $('status').textContent = t;
  }
  // ---------- control from the car + sound (2.19) ----------
  var longNext = false, ctlSeen = -1, flash = '', flashUntil = 0, helpOpen = false;
  var CTLMSG = { outside: 'לחצו על התמונה עצמה', refused: 'הטלפון לא ביצע את הפעולה – נסו שוב', rotating: 'הטלפון מסתובב – נסו שוב בעוד רגע',
    off: 'השליטה מהרכב כבויה – לחצו «הפעלת שליטה מהרכב»', paused: 'בנסיעה אין שליטה', notlive: 'השיקוף לא פעיל', nogeom: 'רגע… נסו שוב' };
  function ctlReady() { return hasCtl() && isLive() && !locked && !!S.ctl; }
  function showFlash(t) { flash = t; flashUntil = Date.now() + 2500; paintStatus(); }
  function paintCtl() {
    var show = hasBridge() && hasCtl() && isLive() && S.inCar !== false;
    $('rc').classList.toggle('hidden', !show);
    document.body.classList.toggle('noctl', !S.ctl);
    $('ctlOn').classList.toggle('hidden', !!S.ctl);
    if (S.ctl && helpOpen) closeHelp();
    $('lpBtn').classList.toggle('act', longNext);
    if (S.ctlN != null && S.ctlN !== ctlSeen) {
      if (ctlSeen >= 0 && S.ctlR && S.ctlR !== 'ok' && S.ctlR !== 'short' && CTLMSG[S.ctlR]) showFlash(CTLMSG[S.ctlR]);
      ctlSeen = S.ctlN;
    }
  }
  function openHelp() { helpOpen = true; $('help').classList.remove('hidden'); $('note').classList.add('hidden'); call('smControlSettings', false); rectKey = ''; setTimeout(syncRect, 30); }
  function closeHelp() { helpOpen = false; $('help').classList.add('hidden'); $('note').classList.remove('hidden'); rectKey = ''; setTimeout(syncRect, 30); }
  function fracIn(e) {
    var r = $('fbox').getBoundingClientRect();
    if (!(r.width > 4 && r.height > 4)) return null;
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, w: r.width, h: r.height };
  }
  function tapPicture(e) {
    if (!hasCtl() || !isLive() || locked) return false;
    if (!S.ctl) { showFlash('כדי ללחוץ על הטלפון מהרכב – «🖐 הפעלת שליטה מהרכב» למטה'); return false; }
    var f = fracIn(e); if (!f) return false;
    call('smTap', f.x, f.y, longNext);
    if (longNext) { longNext = false; paintCtl(); }
    return true;
  }
  // Car drags: deltas only (CSS px). Collected and sent as one swipe when the finger stops.
  var drag = { x: 0, y: 0, to: null };
  function sendDrag() {
    clearTimeout(drag.to); drag.to = null;
    var dx = drag.x, dy = drag.y; drag.x = drag.y = 0;
    if (!ctlReady() || (Math.abs(dx) < 6 && Math.abs(dy) < 6)) return;
    var r = $('fbox').getBoundingClientRect(); if (!(r.width > 4 && r.height > 4)) return;
    call('smSwipe', dx / r.width, dy / r.height, -1, -1);
  }
  window.AAInput = {
    steer: function (dx, dy) {
      // 2.52: while «פרטי תקלה» is open, a car drag scrolls that text instead of being sent to the mirrored phone.
      var db = document.getElementById('diagBack');
      if (db && !db.classList.contains('hidden')) { var dt = document.getElementById('diagText'); if (dt) dt.scrollTop -= (+dy || 0); return; }
      if (!ctlReady()) return;
      drag.x += +dx || 0; drag.y += +dy || 0;
      clearTimeout(drag.to); drag.to = setTimeout(sendDrag, 260);
    },
    end: function () { if (drag.to) sendDrag(); },
    zoom: function () {}
  };

  function syncPause() {
    if (!isLive()) { pausedSent = null; return; }
    var want = !!(locked || document.hidden);
    if (pausedSent !== want) { pausedSent = want; call('smPause', want); }
  }
  var rectKey = '';
  function syncRect() {
    if (!hasBridge()) return;
    var r = $('fbox').getBoundingClientRect(), tb = document.querySelector('.top');
    var topB = tb && tb.offsetParent !== null ? Math.max(0, tb.getBoundingClientRect().bottom) : 0;
    var ct = Math.max(r.top, topB), cb = Math.min(r.bottom, window.innerHeight);
    var vis = isLive() && !locked && !document.hidden && r.width > 4 && cb > ct;
    var k = [vis, Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height), Math.round(ct), Math.round(cb)].join(',');
    if (k === rectKey) return; rectKey = k;
    call('smRect', r.left, r.top, r.width, r.height, ct, cb, window.devicePixelRatio || 1, vis);
  }
  function applyLock() {
    $('cover').classList.toggle('hidden', !locked);
    document.body.classList.toggle('locked', locked);
    rectKey = ''; syncPause(); syncRect(); render(); paintStatus();
  }

  // ---------- fullscreen ----------
  // הכפתור בפס העליון (ליד «בית»). במסך מלא הפס נשאר דק עם בית + יציאה – אי אפשר לשים כפתור מעל התמונה,
  // כי האפליקציה מציירת TextureView מעל #fbox ומעבירה אליו את הלחיצות. הבחירה נשמרת ב-localStorage.
  // 2.20+: AACar.smFullscreen(on) → האפליקציה מעלימה את הכפתורים שלה (בית/עין/רענון) ונותנת לדף את כל המשטח;
  // אז גם הפס הדק שלנו נעלם (body.truefs). יציאה: לחיצה כפולה בפינה, «יציאה» בפס של אנדרואיד אוטו, «חזרה», Escape.
  // ב-2.19 ובטלפון (smFullscreen חסר או מחזיר false) נשאר הפס הדק עם «יציאה ממסך מלא».
  var FS_KEY = 'carhub.mirrorFs', FILL_KEY = 'carhub.mirrorFit', CORNER_FRAC = 0.16, DBL_MS = 450;
  var fs = false, prefFs = false, popIgnore = 0, fsPushed = false, truefs = false, cornerT = null, fill = false, fabT = null;
  function nativeFs(on) {   // 2.21: דרך common/fullscreen.js (משותף לכל הדפים); בלי המודול – ישירות לגשר של 2.20
    if (window.CarHubFS) return CarHubFS.request(on);
    try { if (B && typeof B.smFullscreen === 'function') return !!B.smFullscreen(!!on); } catch (e) {} return false;
  }
  function inCorner(e) {
    var r = $('fbox').getBoundingClientRect(); if (!(r.width > 4 && r.height > 4)) return false;
    var z = Math.max(48, Math.min(r.width, r.height) * CORNER_FRAC);
    var x = e.clientX - r.left, y = e.clientY - r.top;
    return (x <= z || x >= r.width - z) && (y <= z || y >= r.height - z);
  }
  try { prefFs = localStorage.getItem(FS_KEY) === '1'; } catch (e) {}
  try { fill = localStorage.getItem(FILL_KEY) === 'fill'; } catch (e) {}
  function saveFs(on) { prefFs = !!on; try { localStorage.setItem(FS_KEY, on ? '1' : '0'); } catch (e) {} }
  function saveFill(on) { fill = !!on; try { localStorage.setItem(FILL_KEY, on ? 'fill' : 'fit'); } catch (e) {} }
  function paintFillBtn() {
    var label = fill ? '▭ התאמה' : '↔ מילוי';
    ;['fillBtn','fillFab'].forEach(function (id) {
      var b = $(id); if (!b) return;
      b.textContent = label;
      b.classList.toggle('act', fill);
      b.setAttribute('aria-pressed', fill ? 'true' : 'false');
      b.setAttribute('aria-label', fill ? 'חזרה להתאמה (פסים שחורים)' : 'מילוי המסך (חיתוך קצוות)');
    });
  }
  function applyFillNative() { try { if (B && typeof B.smFill === 'function') B.smFill(!!fill); } catch (e) {} }
  function setFill(on) { saveFill(on); paintFillBtn(); applyFillNative(); }
  function toggleFill() { setFill(!fill); }
  function fabs() { return ['fillFab'].map($).filter(Boolean); }
  function showFillFab() {
    if (!truefs) return;
    fabs().forEach(function (b) { b.classList.remove('hidden', 'fade'); });
    var p = $('avPanel'); if (p) p.classList.add('fab-show'); if (p) p.classList.remove('fade');
    clearTimeout(fabT);
    fabT = setTimeout(function () {
      fabs().forEach(function (b) { b.classList.add('fade'); }); if (p) p.classList.add('fade');
      fabT = setTimeout(function () { fabs().forEach(function (b) { b.classList.add('hidden'); }); if (p) p.classList.remove('fab-show', 'fade'); }, 500);
    }, 4000);
  }
  function hideFabs() {
    fabs().forEach(function (b) { b.classList.add('hidden'); }); clearTimeout(fabT);
    var p = $('avPanel'); if (p) p.classList.remove('fab-show', 'fade');
  }
  function paintFsBtn() {
    var on = fs || (!isLive() && prefFs);
    $('fsBtn').textContent = on ? '⛶ יציאה ממסך מלא' : '⛶ מסך מלא';
    $('fsBtn').classList.toggle('act', on);
    $('fsBtn').setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  function enterFs() {
    if (fs || !isLive()) return;
    fs = true; document.body.classList.add('fs'); saveFs(true); paintFsBtn();
    truefs = nativeFs(true); document.body.classList.toggle('truefs', truefs);
    showFillFab();
    try { history.pushState({ mr: 'fs' }, ''); fsPushed = true; } catch (e) {}
    rectKey = ''; syncRect(); setTimeout(syncRect, 30);
  }
  function exitFs(fromPop, keepPref, fromNative) {
    if (!fs) return;
    fs = false; document.body.classList.remove('fs', 'truefs');
    if (truefs && !fromNative) nativeFs(false);
    truefs = false; clearTimeout(cornerT); cornerT = null;
    hideFabs();
    if (!keepPref) saveFs(false);
    paintFsBtn();
    if (fsPushed && !fromPop) { fsPushed = false; popIgnore++; try { history.back(); } catch (e) { popIgnore--; } } else fsPushed = false;
    rectKey = ''; syncRect(); setTimeout(syncRect, 30);
  }
  function syncFs() {
    if (isLive() && (prefFs || (window.CarHubFS && CarHubFS.isOn())) && !fs) enterFs();   // גם כשהמסך המלא הודלק מ-⛶ ברכב
    else if (!isLive() && fs) exitFs(false, true);
  }
  function toggleFs() {
    if (fs) { exitFs(); return; }
    if (isLive()) enterFs();
    else { saveFs(!prefFs); paintFsBtn(); }
  }
  if (window.CarHubFS) CarHubFS.register({   // ⛶ / «יציאה» / «חזרה» ברכב, Escape; הפינות – כאן (לחיצה בודדת עוברת לטלפון)
    corners: false,
    enter: function () { if (!fs && isLive()) enterFs(); },
    exit: function () { if (fs) exitFs(false, false, true); }
  });
  else window.__aaFsExit = function () { if (fs) exitFs(false, false, true); };
  window.addEventListener('popstate', function () { if (popIgnore > 0) { popIgnore--; return; } if (fs) exitFs(true); });

  // ---------- 2.27: «סנכרון קול» (picture delay 0..500 ms, step 20) ----------
  var AV_KEY = 'carhub.mirrorAvDelay', AV_STEP = 20, AV_MAX = 500;
  var av = 0;
  function clampAv(v) { v = Math.round(+v || 0); v = Math.max(0, Math.min(AV_MAX, v)); return Math.round(v / AV_STEP) * AV_STEP; }
  try { av = clampAv(localStorage.getItem(AV_KEY)); } catch (e) {}
  function paintAv() {
    var r = $('avRange'); if (r && +r.value !== av) r.value = av;
    var o = $('avVal'); if (o) o.textContent = av + ' ms';
  }
  function setAv(v, fromNative) {
    av = clampAv(v);
    try { localStorage.setItem(AV_KEY, String(av)); } catch (e) {}
    paintAv();
    if (!fromNative) call('smAvDelay', av);
  }
  // native is the source of truth on the device (SharedPreferences); adopt it once per page load if it differs
  var prefsSynced = false;
  function syncNativePrefs() {
    if (prefsSynced || !hasBridge() || S.av == null) return;
    prefsSynced = true;
    var avStored = null;
    try { avStored = localStorage.getItem(AV_KEY); } catch (e) {}
    if (avStored == null && clampAv(S.av) !== av) setAv(S.av, true);          // nothing saved in the page: adopt the device value
    else call('smAvDelay', av);                                               // the page's saved choice wins
  }
  paintAv();

  // ---------- events ----------
  $('homeBtn').addEventListener('click', function () { stop(); location.href = '/'; });
  $('fsBtn').addEventListener('click', toggleFs);
  $('stopBtn').addEventListener('click', stop);
  $('fillBtn').addEventListener('click', function (e) { e.stopPropagation(); toggleFill(); });
  $('fillFab').addEventListener('click', function (e) { e.stopPropagation(); toggleFill(); showFillFab(); });
  $('avMinus').addEventListener('click', function (e) { e.stopPropagation(); setAv(av - AV_STEP); if (truefs) showFillFab(); });
  $('avPlus').addEventListener('click', function (e) { e.stopPropagation(); setAv(av + AV_STEP); if (truefs) showFillFab(); });
  $('avRange').addEventListener('input', function () { setAv(this.value); if (truefs) showFillFab(); });
  ['avPanel'].forEach(function (id) { $(id).addEventListener('click', function (e) { e.stopPropagation(); }); });
  applyFillNative(); paintFillBtn();
  $('fbox').addEventListener('click', function (e) {
    var t = e.target.closest('button');
    if (t && t.id === 'startBtn') { start(); return; }
    if (t && t.id === 'cancelBtn') { stop(); return; }
    // touches on the picture reach the page (pass-through overlay)
    if (fs && inCorner(e)) {   // לחיצה כפולה בפינה = יציאה; לחיצה בודדת עוברת לטלפון אחרי השהיה קצרה
      if (cornerT) { clearTimeout(cornerT); cornerT = null; if (truefs && window.CarHubFS) CarHubFS.exitAll(); else exitFs(); return; }
      var pt = { clientX: e.clientX, clientY: e.clientY };
      cornerT = setTimeout(function () { cornerT = null; tapPicture(pt); }, DBL_MS);
      return;
    }
    if (truefs) showFillFab();
    tapPicture(e);
  });
  $('rc').addEventListener('click', function (e) {
    var t = e.target.closest('button'); if (!t) return;
    if (t.dataset.k) { if (ctlReady()) call('smKey', t.dataset.k); else if (!S.ctl) openHelp(); return; }
    if (t.dataset.a) { call('smAudio', t.dataset.a); setTimeout(poll, 150); return; }
    if (t.id === 'lpBtn') { longNext = !longNext; paintCtl(); return; }
    if (t.id === 'ctlOn') { helpOpen ? closeHelp() : openHelp(); }
  });
  $('helpA11y').addEventListener('click', function () { call('smControlSettings', false); });
  $('helpInfo').addEventListener('click', function () { call('smControlSettings', true); });
  $('helpClose').addEventListener('click', closeHelp);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && fs) exitFs(); });
  window.addEventListener('resize', function () { rectKey = ''; syncRect(); });
  document.addEventListener('visibilitychange', function () { syncPause(); syncRect(); });
  window.addEventListener('pagehide', function () { call('smStop'); });   // האפליקציה מכבה מסך מלא של דף במעבר כתובת

  if (sim) { kmh = rawKmh = sim === 'fast' ? 62 : 0; lastFresh = Date.now(); locked = sim === 'fast' && SL.enabled(); }
  render(); paintChip(); applyLock();
  if (hasBridge()) { poll(); setInterval(poll, 400); }
  setInterval(syncRect, 250);
  window.__mr = { state: function () { return { st: S.st, why: S.why, locked: locked, fs: fs, prefFs: prefFs, truefs: truefs, fill: fill, live: isLive(), status: $('status').textContent, ctl: !!S.ctl, longNext: longNext, rc: !$('rc').classList.contains('hidden'), help: helpOpen }; }, setState: function (j) { S = j; render(); paintStatus(); }, feed: function (v) { lastNative = Date.now(); feed(v); }, box: function () { var r = $('fbox').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, frac: function (cx, cy) { var r = $('fbox').getBoundingClientRect(); return { x: (cx - r.left) / r.width, y: (cy - r.top) / r.height }; } };
})();

/* 2.51 diagnostics */
(function () {
  var b = document.getElementById('diagBtn'), panel = document.getElementById('diagBack') || document.getElementById('diagPanel');
  if (!b) return;
  b.addEventListener('click', function () {
    var txt = '';
    try { if (window.AACar && typeof AACar.smDiag === 'function') { var j = JSON.parse(AACar.smDiag() || '{}'); var log = (j.log || []).join('\n'); delete j.log; txt = JSON.stringify(j, null, 1) + '\n' + log; } } catch (e) { txt = ''; }
    document.getElementById('diagText').textContent = txt || 'פרטי התקלה זמינים רק בתוך אפליקציית Car Hub';
    panel.classList.remove('hidden');
  });
  document.getElementById('diagClose').addEventListener('click', function () { panel.classList.add('hidden'); });
})();
/* 2.52: the diagnostics overlay lives directly under <body> so no ancestor can clip it or become its containing block,
   and the page behind it is locked while it is open. Touches on the backdrop (outside the text) are swallowed. */
(function () {
  var back = document.getElementById('diagBack'), panel = document.getElementById('diagPanel'), pre = document.getElementById('diagText');
  if (!back || !panel) return;
  document.body.appendChild(back);
  function sync() { var open = !back.classList.contains('hidden'); document.documentElement.classList.toggle('diaglock', open); document.body.classList.toggle('diaglock', open); }
  new MutationObserver(sync).observe(back, { attributes: true, attributeFilter: ['class'] });
  ['touchmove', 'wheel'].forEach(function (t) {
    back.addEventListener(t, function (e) { if (!pre || !(e.target === pre || pre.contains(e.target))) { if (e.cancelable) e.preventDefault(); } e.stopPropagation(); }, { passive: false });
  });
  sync();
})();

/* 2.52: ▲ / ▼ scroll the diagnostics text (works with taps only, e.g. on the car screen) */
(function () {
  var pre = document.getElementById('diagText');
  function by(d) { if (pre) pre.scrollTop += d * Math.max(80, pre.clientHeight * 0.8); }
  var u = document.getElementById('diagUp'), dn = document.getElementById('diagDown');
  if (u) u.addEventListener('click', function () { by(-1); });
  if (dn) dn.addEventListener('click', function () { by(1); });
})();
