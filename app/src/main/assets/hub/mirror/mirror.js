/* «🪞 שיקוף מסך» – מסך הטלפון על מסך הרכב (Car Hub 2.14+), ומ-2.19 גם שליטה מהרכב וכפתורי סאונד.
   האפליקציה (MediaProjection → VirtualDisplay → TextureView) מציירת את התמונה מעל #fbox; הדף שולט דרך AACar:
   smStart() / smStop() / smPause(bool) / smRect(x,y,w,h,clipTop,clipBottom,dpr,visible) / smState() (גם דופק – כל 400ms).
   נעילת נסיעה כמו ביוטיוב: מעל 30 קמ"ש התמונה מכוסה והצילום מושהה (חוסך סוללה); חוזר ב-≤25 או אחרי 6 ש' בין 25–30.
   יציאה מהריבוע (pagehide) עוצרת הכול. הדגמה: ?sim=stop / ?sim=fast.
   2.19: smTap(fx,fy,long) / smSwipe(dfx,dfy,fromFx,fromFy) / smKey(k) / smControlSettings(appInfo) / smAudio(cmd).
   fx/fy = שבר (0..1) מתוך המסגרת #fbox; האפליקציה מחשבת את הפסים השחורים, הסיבוב ואת הנקודה בטלפון (MirrorMath).
   גרירה ברכב מגיעה כ-AAInput.steer(dx,dy) (רק הפרשים – אנדרואיד אוטו לא מוסר איפה האצבע) ונשלחת כהחלקה ממרכז התמונה.
   smState() מחזיר גם ctl (שירות הנגישות פעיל), ctlR/ctlN (תוצאת הפעולה האחרונה), vol/volMax/muted. */
(function () {
  'use strict';
  var LOCK_KMH = 30, UNLOCK_KMH = 25, UNLOCK_HOLD_MS = 6000, FRESH_MS = 10000;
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
  function setChip(cls, t) { var c = $('spd'); c.className = 'chip ' + cls; c.textContent = t; }
  function paintChip() {
    if (sim) { setChip('sim', 'הדגמה · ' + Math.round(kmh || 0) + ' קמ"ש'); return; }
    if (kmh == null) { setChip('', 'מהירות לא ידועה'); return; }
    if (!fresh()) { setChip(locked ? 'lock' : '', locked ? 'נעול · אין אות GPS' : 'אין אות GPS'); return; }
    setChip(locked ? 'lock' : 'ok', Math.round(kmh) + ' קמ"ש' + (locked ? ' · נעול' : ''));
  }
  setInterval(function () { if (!sim) evalLock(); else paintChip(); }, 1000);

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
  function stop() { call('smStop'); S = { st: 'idle', why: 'page' }; exitFs(); render(); syncRect(); }

  var MSG = {
    system: ['⏹', 'השיתוף הופסק בטלפון', 'אפשר להתחיל שוב בלחיצה'],
    notification: ['⏹', 'השיקוף נעצר מההתראה בטלפון', 'אפשר להתחיל שוב בלחיצה'],
    service: ['⏹', 'השיקוף נעצר', 'אפשר להתחיל שוב בלחיצה'],
    user: ['✋', 'לא אושר שיתוף מסך בטלפון', 'כדי לשקף צריך לאשר את החלון שנפתח בטלפון'],
    timeout: ['⌛', 'לא התקבל אישור בטלפון', 'נסו שוב, ואשרו את החלון בטלפון']
  };
  function btn(id, cls, t) { return '<button class="btn ' + cls + '" type="button" id="' + id + '">' + t + '</button>'; }
  function setMsg(ic, t, sub, btns, wait) {
    $('mIc').textContent = ic; $('mTitle').textContent = t; $('mSub').textContent = sub; $('mBtns').innerHTML = btns || '';
    $('msg').classList.toggle('wait', !!wait); $('msg').classList.remove('hidden');
  }
  function render() {
    document.body.classList.toggle('notlive', !isLive());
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
      setMsg('⚠️', 'לא הצלחנו להתחיל שיקוף', 'נסו שוב. אם זה חוזר – סגרו ופתחו את האפליקציה (' + w + ')', btn('startBtn', 'big', '▶ התחל שיקוף'));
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
    if (flash && Date.now() < flashUntil && isLive()) t = flash;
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
    var v = S.volMax ? Math.round(100 * (S.vol || 0) / S.volMax) + '%' : '';
    if (S.muted) v = 'מושתק';
    if ($('vol').textContent !== v) $('vol').textContent = v;
    $('muteBtn').classList.toggle('act', !!S.muted);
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
    var topB = (tb && !document.body.classList.contains('fs')) ? Math.max(0, tb.getBoundingClientRect().bottom) : 0;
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

  // ---------- fullscreen (button only; tap shows ✕; Back exits first) ----------
  var fs = false, fsChrome = false, fsTO = null, popIgnore = 0, fsPushed = false;
  function setChrome(on) { fsChrome = on; $('fsExit').classList.toggle('hidden', !(fs && on)); clearTimeout(fsTO); if (fs && on) fsTO = setTimeout(function () { setChrome(false); }, 4000); }
  function enterFs() {
    if (fs || !isLive()) return;
    fs = true; document.body.classList.add('fs'); $('fsBtn').textContent = '⛶ יציאה ממסך מלא';
    try { history.pushState({ mr: 'fs' }, ''); fsPushed = true; } catch (e) {}
    setChrome(true); rectKey = ''; setTimeout(syncRect, 30);
  }
  function exitFs(fromPop) {
    if (!fs) return;
    fs = false; document.body.classList.remove('fs'); $('fsBtn').textContent = '⛶ מסך מלא'; setChrome(false);
    if (fsPushed && !fromPop) { fsPushed = false; popIgnore++; try { history.back(); } catch (e) { popIgnore--; } } else fsPushed = false;
    rectKey = ''; setTimeout(syncRect, 30);
  }
  window.addEventListener('popstate', function () { if (popIgnore > 0) { popIgnore--; return; } if (fs) exitFs(true); });

  // ---------- events ----------
  $('homeBtn').addEventListener('click', function () { stop(); location.href = '/'; });
  $('fsBtn').addEventListener('click', function () { fs ? exitFs() : enterFs(); });
  $('fsExit').addEventListener('click', function (e) { e.stopPropagation(); exitFs(); });
  $('stopBtn').addEventListener('click', stop);
  $('fbox').addEventListener('click', function (e) {
    var t = e.target.closest('button');
    if (t && t.id === 'startBtn') { start(); return; }
    if (t && t.id === 'cancelBtn') { stop(); return; }
    // touches on the picture reach the page (pass-through overlay)
    var sent = tapPicture(e);
    if (fs) { if (sent) setChrome(true); else setChrome(!fsChrome); }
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
  window.addEventListener('pagehide', function () { call('smStop'); });

  if (sim) { kmh = rawKmh = sim === 'fast' ? 62 : 0; lastFresh = Date.now(); locked = sim === 'fast'; }
  render(); paintChip(); applyLock();
  if (hasBridge()) { poll(); setInterval(poll, 400); }
  setInterval(syncRect, 250);
  window.__mr = { state: function () { return { st: S.st, why: S.why, locked: locked, fs: fs, fsChrome: fsChrome, live: isLive(), status: $('status').textContent, ctl: !!S.ctl, longNext: longNext, rc: !$('rc').classList.contains('hidden'), help: helpOpen }; }, setState: function (j) { S = j; render(); paintStatus(); }, feed: function (v) { lastNative = Date.now(); feed(v); } };
})();
