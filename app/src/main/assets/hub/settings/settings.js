/* «הגדרות» – מקום מרכזי להגדרות Car Hub: נעילת נסיעה (30 קמ"ש) דרך /common/speedlock.js, ואילו אייקונים במסך הראשי דרך /common/hometiles.js.
   כיבוי דורש אישור (הודעה שזה מיועד לנוסע, והנהג אסור שישתמש במסך); הדלקה מחדש מיידית.
   אי אפשר לכבות בזמן נסיעה (מהירות > 10 קמ"ש על נתון טרי). הדגמה: ?speed=62 מדמה מהירות.
   קלט ברכב הוא click בלבד, ולכן הדיאלוג הוא HTML ולא confirm(). */
(function () {
  'use strict';
  var SL = window.CarHubSpeedLock;
  var $ = function (id) { return document.getElementById(id); };
  var BLOCK_KMH = 10, FRESH_MS = 10000;
  var kmh = null, lastFresh = 0, lastTime = null;
  var simQ = new URLSearchParams(location.search).get('speed');
  var sim = simQ != null && isFinite(+simQ) ? +simQ : null;

  // ---------- מהירות (רק כדי לחסום כיבוי בנסיעה) ----------
  function onFix(f) {
    if (!f || f.stale || sim != null) return;
    if (f.time && f.time === lastTime) return; lastTime = f.time || null;
    if (f.speed != null && isFinite(+f.speed) && +f.speed >= 0) { kmh = +f.speed * 3.6; lastFresh = Date.now(); }
  }
  window.__aaLoc = function (f) { onFix(f); };
  window.addEventListener('carlocation', function (e) { if (e.detail) onFix(e.detail); });
  if (window.__carLocation) onFix(window.__carLocation);
  function speed() { return sim != null ? sim : (kmh != null && Date.now() - lastFresh < FRESH_MS ? kmh : null); }
  function moving() { var v = speed(); return v != null && v > BLOCK_KMH; }

  // ---------- תצוגה ----------
  function paint() {
    var on = SL.enabled(), v = speed();
    $('slSw').classList.toggle('on', on); $('slSw').setAttribute('aria-checked', on ? 'true' : 'false');
    $('slCard').classList.toggle('off', !on);
    $('slState').textContent = on ? 'פעילה' : 'כבויה';
    $('slDesc').textContent = on
      ? 'ברירת מחדל: מעל 30 קמ"ש הווידאו והחיפוש מכוסים, והשיקוף והשליטה בטלפון נעצרים. חוזרים אחרי שהמהירות יורדת.'
      : 'הנעילה כבויה: הווידאו, החיפוש והשיקוף זמינים גם בנסיעה, בכל מהירות.';
    $('slWarn').classList.toggle('hidden', on);
    var c = $('spd');
    c.className = 'chip ' + (sim != null ? 'sim' : v == null ? '' : 'ok');
    c.textContent = sim != null ? 'הדגמה · ' + Math.round(v) + ' קמ"ש' : v == null ? 'מהירות לא ידועה' : Math.round(v) + ' קמ"ש';
  }

  // ---------- דיאלוג אישור לכיבוי ----------
  function openDlg() { $('dlg').classList.remove('hidden'); try { $('dlgNo').focus(); } catch (e) {} }
  function closeDlg() { $('dlg').classList.add('hidden'); }
  $('slSw').addEventListener('click', function () {
    if (!SL.enabled()) { SL.set(true); $('slBlk').classList.add('hidden'); paint(); return; }   // הדלקה: מיידית
    if (moving()) { $('slBlk').classList.remove('hidden'); return; }
    openDlg();
  });
  $('dlgNo').addEventListener('click', closeDlg);
  $('dlgYes').addEventListener('click', function () {
    closeDlg();
    if (moving()) { $('slBlk').classList.remove('hidden'); return; }
    SL.set(false); $('slBlk').classList.add('hidden'); paint();
  });
  $('dlg').addEventListener('click', function (e) { if (e.target === this) closeDlg(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDlg(); });
  $('homeBtn').addEventListener('click', function () { location.href = '/'; });
  SL.onChange(paint);
  setInterval(function () { paint(); if (!moving()) $('slBlk').classList.add('hidden'); }, 1000);
  paint();

  // ---------- אייקונים במסך הראשי ----------
  var HT = window.CarHubHomeTiles;
  function paintTiles() {
    var hid = HT.hidden(), all = HT.catalog.length - 1;   // minus the locked settings tile
    var shown = all - hid.length;
    $('htState').textContent = hid.length ? (shown + ' מתוך ' + all + ' מוצגות') : 'הכול מוצג';
    $('htAll').disabled = !hid.length;
    HT.catalog.forEach(function (t) {
      var row = document.querySelector('.trow[data-tile="' + t.id + '"]');
      if (!row) return;
      var on = !HT.isHidden(t.id);
      var sw = row.querySelector('.sw');
      if (sw) { sw.classList.toggle('on', on); sw.setAttribute('aria-checked', on ? 'true' : 'false'); }
    });
  }
  function esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
  function buildTiles() {
    var html = HT.catalog.map(function (t) {
      var name = esc(t.name), id = esc(t.id), ic = esc(t.ic);
      if (t.locked) {
        return '<div class="trow lock" data-tile="' + id + '"><div class="tn"><span class="tic">' + ic + '</span><b>' + name + '</b></div><span class="tfix">תמיד מוצגת</span></div>';
      }
      return '<div class="trow" data-tile="' + id + '"><div class="tn"><span class="tic">' + ic + '</span><b>' + name + '</b></div>' +
        '<button type="button" class="sw on" role="switch" aria-checked="true" aria-label="הצג את ' + name + '"><i></i></button></div>';
    }).join('');
    $('htList').innerHTML = html;
    paintTiles();
  }
  $('htList').addEventListener('click', function (e) {
    var sw = e.target.closest('.sw'); if (!sw) return;
    var row = sw.closest('.trow'); if (!row || row.classList.contains('lock')) return;
    HT.setHidden(row.getAttribute('data-tile'), sw.classList.contains('on'));   // on -> hide
  });
  $('htAll').addEventListener('click', function () { HT.showAll(); });
  HT.onChange(paintTiles);
  buildTiles();

  // ---------- תפילת הדרך אוטומטית (/common/driveprayer.js) ----------
  var DP = window.CarHubDrivePrayer, DP_LBL = { off: 'כבויה', drive: 'בתחילת כל נסיעה', day: 'פעם ביום' };
  function paintDp() {
    var m = DP ? DP.mode() : 'off';
    $('tfState').textContent = DP_LBL[m]; $('tfState').classList.toggle('off', m === 'off');
    Array.prototype.forEach.call($('tfSeg').querySelectorAll('.opt'), function (b) { b.setAttribute('aria-checked', b.getAttribute('data-mode') === m ? 'true' : 'false'); });
  }
  $('tfSeg').addEventListener('click', function (e) {
    var b = e.target.closest('.opt'); if (!b || !DP) return;
    DP.setMode(b.getAttribute('data-mode')); paintDp();
  });
  if (DP) DP.onChange(paintDp);
  paintDp();

  // ---------- תזכורת שבת ----------
  var SR = window.CarHubShabbatRem, SR_LBL = { off: 'כבויה', '30': '30 דק׳ לפני', '60': '60 דק׳ לפני', '90': '90 דק׳ לפני' };
  function paintSr() {
    var m = SR ? SR.mode() : 'off';
    $('srState').textContent = SR_LBL[m]; $('srState').classList.toggle('off', m === 'off');
    Array.prototype.forEach.call($('srSeg').querySelectorAll('.opt'), function (b) { b.setAttribute('aria-checked', b.getAttribute('data-m') === m ? 'true' : 'false'); });
  }
  $('srSeg').addEventListener('click', function (e) {
    var b = e.target.closest('.opt'); if (!b || !SR) return;
    SR.setMode(b.getAttribute('data-m')); paintSr();
  });
  if (SR) SR.onChange(paintSr);
  paintSr();

  window.__st = { on: function () { return SL.enabled(); }, dlg: function () { return !$('dlg').classList.contains('hidden'); }, hidden: function () { return HT.hidden(); } };
})();
