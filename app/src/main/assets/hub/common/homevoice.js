/* 2.51: חיפוש קולי כללי ממסך הבית – מיקרופון ליד השעון. מה שנאמר נפתח כחיפוש ביוטיוב (/youtube/?q=...).
   ברכב הכפתור מוצג רק כשידוע שהרכב עומד (אותה נעילה כמו יוטיוב: מעל 30 קמ"ש), ובנסיעה האזנה פעילה נעצרת. */
(function () {
  'use strict';
  var V = window.CarHubVoice, btn = document.getElementById('homeVoice');
  if (!V || !btn || !V.supported()) return;
  var SL = window.CarHubSpeedLock;
  var inCar = false;
  try { inCar = !!(window.AACar && typeof AACar.anSurface === 'function' && String(AACar.anSurface()) !== 'phone'); } catch (e) {}
  var kmh = null, lastFix = 0, locked = false, belowSince = null, on = false;
  function lockOn() { return !SL || SL.enabled(); }
  function feed(f) {
    if (!f || f.stale || f.speed == null || !isFinite(+f.speed)) return;
    var v = Math.max(0, +f.speed * 3.6); if (v < 2) v = 0;
    kmh = v; lastFix = Date.now();
    if (!lockOn()) locked = false;
    else if (v > 30) { locked = true; belowSince = null; }
    else if (locked) {
      if (v <= 25) { locked = false; belowSince = null; }
      else { if (belowSince == null) belowSince = Date.now(); if (Date.now() - belowSince >= 6000) { locked = false; belowSince = null; } }
    }
    paint();
  }
  function driving() {
    if (!inCar || !lockOn()) return false;
    if (locked) return true;
    return kmh == null || Date.now() - lastFix > 10000;   // unknown speed in the car: treat as driving
  }
  function paint() {
    var hide = driving();
    btn.classList.toggle('hidden', hide);
    if (hide && on) { cancel(); }
  }
  window.addEventListener('carlocation', function (e) { feed(e && e.detail); });
  if (window.__carLocation) feed(window.__carLocation);
  setInterval(paint, 1000);

  var box = document.getElementById('hvBox');
  function show(title, sub, ic) { document.getElementById('hvTitle').textContent = title; document.getElementById('hvSub').textContent = sub || ''; document.getElementById('hvIc').textContent = ic || '🎤'; box.classList.remove('hidden'); }
  function hide() { on = false; box.classList.add('hidden'); btn.classList.remove('on'); }
  function cancel() { hide(); V.cancel(); }
  function start() {
    if (driving()) return;
    on = true; btn.classList.add('on');
    show('מקשיב…', 'אמרו מה לחפש ביוטיוב');
    V.start({
      onState: function (st, t) { if (on && st === 'partial' && t) show('«' + t + '»', 'מקשיב…'); },
      onResult: function (t) { if (!on) return; hide(); if (driving()) return; location.href = '/youtube/?q=' + encodeURIComponent(t); },
      onError: function (code, msg) {
        if (!on) return;
        if (code === 'cancelled') { hide(); return; }
        on = false; btn.classList.remove('on');
        show(msg || V.message('failed'), 'אפשר לנסות שוב', '⚠️');
        setTimeout(function () { if (!on) box.classList.add('hidden'); }, 4500);
      }
    });
  }
  btn.addEventListener('click', function () { if (on) cancel(); else start(); });
  document.getElementById('hvCancel').addEventListener('click', cancel);
  paint();
  window.__homeVoice = { driving: driving, shown: function () { return !btn.classList.contains('hidden'); } };
})();
