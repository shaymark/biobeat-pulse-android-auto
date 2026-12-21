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

  // ---------- התראת מצלמות מהירות (/common/speedcam.js) ----------
  var SC = window.CarHubSpeedCam;
  function paintSc() {
    if (!$('scSw')) return;
    var on = SC ? SC.enabled() : true;
    $('scSw').classList.toggle('on', on);
    $('scSw').setAttribute('aria-checked', on ? 'true' : 'false');
    $('scCard').classList.toggle('off', !on);
    $('scState').textContent = on ? 'פעילה' : 'כבויה';
    $('scState').classList.toggle('off', !on);
    if ($('scDesc')) $('scDesc').textContent = on
      ? 'ברירת מחדל: פעילה. בנסיעה, כשמתקרבים למצלמת מהירות, למצלמת אור אדום ומהירות או למצלמת מהירות ממוצעת, מופיעה התראה בראש המסך, נשמעת אזהרה קצרה בעברית וצליל קצר.'
      : 'ההתראות כבויות: המפה עדיין זמינה, אבל אין באנר, הקראה או צליל בזמן נסיעה.';
  }
  if ($('scSw') && SC) {
    $('scSw').addEventListener('click', function () { SC.set(!SC.enabled()); paintSc(); });
    SC.onChange(paintSc);
  }
  paintSc();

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

  // ---------- 2.27: «🔊 קול הקראה» ----------
  (function () {
    var V_KEY = 'carhub.ttsVoice', R_KEY = 'carhub.ttsRate';
    var AUTO_LABEL = 'אוטומטי – הקול העברי הטוב ביותר';
    var SAMPLE = 'שלום, זו דוגמה של קול ההקראה ברכב. נסיעה טובה!';
    var B = window.AACar;
    var native = !!(B && typeof B.ttsVoices === 'function');
    var info = null, voice = '', rate = 1;
    function clampRate(r) { r = parseFloat(r); if (!isFinite(r)) r = 1; r = Math.max(0.7, Math.min(1.5, r)); return Math.round(r * 10) / 10; }
    try { voice = localStorage.getItem(V_KEY) || ''; } catch (e) {}
    try { var r0 = localStorage.getItem(R_KEY); if (r0 != null) rate = clampRate(r0); } catch (e) {}
    function save() { try { localStorage.setItem(V_KEY, voice); localStorage.setItem(R_KEY, String(rate)); } catch (e) {} }
    function load() { if (!native) return null; try { return JSON.parse(B.ttsVoices() || '{}'); } catch (e) { return null; } }
    function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
    function engineLabel() { return info && (info.engineLabel || info.engine) || ''; }
    function render() {
      info = load();
      var list = $('tvList'); list.innerHTML = '';
      var voices = info && info.voices ? info.voices.filter(function (v) { return v.installed !== false; }) : [];
      // saved voice disappeared -> phone default
      if (voice && info && info.ready && !voices.some(function (v) { return v.name === voice; })) { voice = ''; save(); if (native) try { B.ttsSetVoice(''); } catch (e) {} }
      var eng = engineLabel();
      function opt(name, title, sub, badge) {
        var b = document.createElement('button'); b.type = 'button'; b.className = 'vopt'; b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', voice === name ? 'true' : 'false'); b.dataset.voice = name;
        b.innerHTML = '<span class="vt"><span>' + esc(title) + '</span>' + (sub ? '<span class="vs">' + esc(sub) + '</span>' : '') + '</span>' + (badge ? '<span class="vb">' + esc(badge) + '</span>' : '');
        b.addEventListener('click', function () { voice = name; save(); if (native) try { B.ttsSetVoice(voice); } catch (e) {} render(); });
        list.appendChild(b);
      }
      var autoIdx = -1; voices.forEach(function (v, i) { if (info && info.auto && v.name === info.auto) autoIdx = i; });
      opt('', AUTO_LABEL, autoIdx >= 0 ? 'כרגע: קול ' + (autoIdx + 1) + (eng ? ' · מנוע: ' + eng : '') : (eng ? 'מנוע: ' + eng : ''), '');
      voices.forEach(function (v, i) {
        opt(v.name, 'קול ' + (i + 1) + (i === autoIdx ? ' · מומלץ' : ''), eng ? 'מנוע: ' + eng : '', v.network ? 'אונליין' : 'אופליין');
      });
      // 2.43: if the engine supports Hebrew (info.hebrew) speaking works even when it lists no voice -> don't claim there are none
      $('tvNone').classList.toggle('hidden', !(native && info && info.ready && voices.length === 0 && info.hebrew === false));
      $('tvNoApp').classList.toggle('hidden', native);
      var st = $('tvState');
      var idx = -1; voices.forEach(function (v, i) { if (v.name === voice) idx = i; });
      st.textContent = idx >= 0 ? 'קול ' + (idx + 1) : 'אוטומטי';
      $('tvRate').value = rate; $('tvRateVal').textContent = '×' + rate.toFixed(1);
      var engs = info && info.engines ? info.engines.map(function (e) { return e.label || e.name; }) : [];
      $('tvEngine').textContent = eng ? 'מנוע ההקראה: ' + eng + (info && info.google ? ' ✓' : '') + (engs.length > 1 ? ' (מותקנים: ' + engs.join(', ') + ')' : '') + '.' : '';
      // 2.29: guidance – shown when the engine is not Google's, or no good offline Hebrew voice is installed
      var needHint = !!(native && info && info.ready && (!info.google || !info.hq));
      $('tvHint').classList.toggle('hidden', !needHint);
      if (needHint) {
        $('tvHintTxt').textContent = !info.google
          ? 'ההקראה עכשיו במנוע «' + (eng || 'ברירת המחדל') + '». הקול העברי של Google נשמע טבעי הרבה יותר – כדאי לבחור אותו ולהתקין קול עברי.'
          : 'לא מותקן קול עברי איכותי לשימוש בלי אינטרנט. כדאי להתקין אותו פעם אחת (קובץ קטן).';
        $('tvOpenData').classList.toggle('hidden', !info.googleInstalled);
      }
    }
    function setRate(r) {
      rate = clampRate(r); save();
      if (native) try { B.ttsSetRate(rate); } catch (e) {}
      $('tvRate').value = rate; $('tvRateVal').textContent = '×' + rate.toFixed(1);
    }
    $('tvOpenSet').addEventListener('click', function () { if (native) try { B.ttsOpenSettings(); } catch (e) {} });
    $('tvOpenData').addEventListener('click', function () { if (native) try { B.ttsInstallData(); } catch (e) {} });
    $('tvMinus').addEventListener('click', function () { setRate(rate - 0.1); });
    $('tvPlus').addEventListener('click', function () { setRate(rate + 0.1); });
    $('tvRate').addEventListener('input', function () { setRate(this.value); });
    $('tvTry').addEventListener('click', function () {
      if (native) { try { B.ttsSetVoice(voice); B.ttsSetRate(rate); } catch (e) {} }
      var SP = window.CarHubSpeech;
      if (SP && SP.speak) SP.speak(SAMPLE, 'tts-try');
      else if (native) try { B.speak(SAMPLE, 'tts-try'); } catch (e) {}
    });
    render();
    var tries = 0, t = setInterval(function () { tries++; if ((info && info.ready) || tries > 10) clearInterval(t); else render(); }, 700);   // engine may still be starting
  })();

  window.__st = { on: function () { return SL.enabled(); }, dlg: function () { return !$('dlg').classList.contains('hidden'); }, hidden: function () { return HT.hidden(); } };

  // ---------- 2.36: «🛡️ חוסם פרסומות (בסגנון Brave)» ----------
  (function () {
    var B = window.AACar;
    var hasNative = !!(B && typeof B.adBlockEnabled === 'function' && typeof B.setAdBlockEnabled === 'function');
    var sw = $('abSw'), st = $('abState'), noApp = $('abNoApp');
    if (!sw || !st) return;
    function getCount() {
      if (!hasNative || typeof B.adBlockCount !== 'function') return 0;
      try { return Number(B.adBlockCount()) || 0; } catch (e) { return 0; }
    }
    function paintAb() {
      if (!hasNative) {
        sw.classList.remove('on');
        sw.setAttribute('aria-checked', 'false');
        sw.disabled = true;
        sw.style.opacity = '.4';
        st.textContent = 'דורש גרסה 2.36+';
        st.classList.add('off');
        if (noApp) noApp.classList.remove('hidden');
        return;
      }
      if (noApp) noApp.classList.add('hidden');
      sw.disabled = false;
      sw.style.opacity = '';
      var on = false;
      try { on = !!B.adBlockEnabled(); } catch (e) {}
      var cnt = getCount();
      sw.classList.toggle('on', on);
      sw.setAttribute('aria-checked', on ? 'true' : 'false');
      st.textContent = on
        ? (cnt > 0 ? 'פעיל · נחסמו ' + cnt + ' פרסומות בסשן הזה' : 'פעיל')
        : (cnt > 0 ? 'כבוי · נחסמו ' + cnt + ' לפני הכיבוי' : 'כבוי');
      st.classList.toggle('off', !on);
    }
    sw.addEventListener('click', function () {
      if (!hasNative) return;
      var cur = false;
      try { cur = !!B.adBlockEnabled(); } catch (e) {}
      try { B.setAdBlockEnabled(!cur); } catch (e) {}
      paintAb();
    });
    paintAb();
    if (hasNative) setInterval(paintAb, 3000);
  })();
})();
