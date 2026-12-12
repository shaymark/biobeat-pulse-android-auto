/* «טיימר מרחק» (2.31): מגדירים מרחק, הספירה לאחור רצה באפליקציה עצמה (שירות GPS ברקע) – ממשיכה גם בריבועים אחרים,
   עם מסך כבוי וגם אחרי סגירת האפליקציה. הדף רק מציג ושולט דרך AACar.dtStart/dtPause/dtReset/dtState. */
(function () {
  'use strict';
  var B = window.AACar; function hasB() { B = window.AACar; return !!(B && typeof B.dtState === 'function'); } var has = hasB();
  var $ = function (id) { return document.getElementById(id); };
  var setKm = 10, st = {};
  try { var s = parseFloat(localStorage.getItem('carhub.dtLastKm')); if (s > 0) setKm = s; } catch (e) {}
  function parse(j) { try { return JSON.parse(j || '{}') || {}; } catch (e) { return {}; } }
  function fmt(k) { return (Math.round(k * 10) / 10).toFixed(k >= 10 || k === Math.round(k) ? 0 : 1); }
  function paintSet() {
    $('setKm').textContent = fmt(setKm);
    [].forEach.call(document.querySelectorAll('.pre'), function (b) { b.classList.toggle('sel', +b.dataset.km === setKm); });
  }
  function step(d) {
    var inc = setKm < 5 ? 0.5 : setKm < 20 ? 1 : 5;
    setKm = Math.max(0.5, Math.min(999, Math.round((setKm + d * inc) * 10) / 10)); paintSet();
  }
  function paint() {
    var rem = $('rem'), go = $('go'), gps = $('gps');
    if (!has) {
      rem.textContent = '—'; go.disabled = true; $('reset').disabled = true;
      $('msg').textContent = B ? 'צריך לעדכן את אפליקציית Car Hub לגרסה 2.31 ומעלה' : 'הטיימר עובד רק בתוך אפליקציית Car Hub';
      gps.textContent = 'אין אפליקציה'; return;
    }
    var active = !!st.active, run = !!st.running, done = !!st.done;
    rem.textContent = active ? (st.remainingTxt || fmt(st.remainingKm || 0)) : fmt(setKm);
    rem.parentNode.className = 'rem' + (done ? ' done' : active && !run ? ' paused' : '');
    $('lbl').textContent = done ? '🏁 הגעת! סיימת את המרחק שהגדרת' : active ? (run ? 'נשארו' : 'מושהה – נשארו') : 'מרחק שנבחר';
    var pct = active && st.targetKm > 0 ? Math.min(100, 100 * (st.traveledKm || 0) / st.targetKm) : 0;
    $('barFill').style.width = pct + '%';
    $('sub').textContent = active ? ('נסעת ' + (st.traveledKm || 0).toFixed(1) + ' מתוך ' + fmt(st.targetKm) + ' ק"מ') : 'בחרו מרחק ולחצו «התחל»';
    $('setBox').classList.toggle('off', active && !done);
    go.className = 'btn go' + (run ? ' pause' : '');
    go.textContent = run ? '⏸ השהה' : done ? '▶ שוב' : active ? '▶ המשך' : '▶ התחל';
    go.disabled = false;
    if (!st.perm) { gps.className = 'chip off'; gps.textContent = 'אין הרשאת מיקום'; }
    else if (!run) { gps.className = 'chip'; gps.textContent = done ? 'הושלם' : active ? 'מושהה' : 'מוכן'; }
    else if (st.fixAgo >= 0 && st.fixAgo < 10) { gps.className = 'chip ok'; gps.textContent = 'GPS פעיל'; }
    else { gps.className = 'chip wait'; gps.textContent = 'מחפש GPS…'; }
    var m = '';
    if (run && !st.perm) m = 'אשרו גישה למיקום בטלפון כדי שהספירה תתחיל';
    else if (run && st.notif === false) m = 'מומלץ לאשר התראות בטלפון כדי לקבל התראה בסיום';
    $('msg').textContent = m;
  }
  function refresh() { has = hasB(); if (has) { try { st = parse(B.dtState()); } catch (e) {} } try { paint(); } catch (e) {} }
  function act(fn) { if (!hasB()) return; st = parse(fn()); paint(); if (window.CarHubDist) CarHubDist.refresh(); }
  [].forEach.call(document.querySelectorAll('.pre'), function (b) {
    b.onclick = function () { setKm = +b.dataset.km; paintSet(); paint(); };
  });
  $('minus').onclick = function () { step(-1); paint(); };
  $('plus').onclick = function () { step(1); paint(); };
  $('go').onclick = function () {
    if (st.running) act(function () { return B.dtPause(); });
    else if (st.active && !st.done) act(function () { return B.dtStart(0); });
    else { try { localStorage.setItem('carhub.dtLastKm', String(setKm)); } catch (e) {} act(function () { return B.dtStart(setKm); }); }
  };
  $('reset').onclick = function () { act(function () { return B.dtReset(); }); };
  // 2.32: the native side PUSHES every state change (window.__aaDt) to the phone and the car screen; this self-rescheduling
  // poll is only the backup (it can never die: no setInterval, try/catch, restarted on focus / visibility / touch).
  var prevPush = window.__aaDt;
  window.__aaDt = function (j) { try { if (prevPush) prevPush(j); st = typeof j === 'string' ? parse(j) : (j || {}); has = true; paint(); } catch (e) {} };
  var timer = 0;
  function loop() { clearTimeout(timer); try { refresh(); } catch (e) {} timer = setTimeout(loop, 1000); }
  ['visibilitychange', 'focus', 'pageshow', 'touchstart', 'click'].forEach(function (ev) { window.addEventListener(ev, function () { refresh(); if (!timer) loop(); }, true); });
  document.addEventListener('visibilitychange', function () { refresh(); });
  paintSet(); loop();
})();
