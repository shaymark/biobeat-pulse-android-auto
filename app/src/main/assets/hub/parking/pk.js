/* «תזכורת חנייה» (2.33): «חניתי» שומר מיקום GPS, שעה, קומה, הערה ותמונה; כשהרכב מתנתק מ-Android Auto האפליקציה שומרת
   לבד ושואלת בהתראה «באיזו קומה חנית?» (לפי ההגדרה: כבוי / בכל חניה / רק בחניונים שלי). הכול נשמר בטלפון, באפליקציה עצמה:
   הדף רק מציג ושולט דרך AACar.pkState/pkPark/pkSetFloor/pkSetNote/pkSetPhoto/pkPhoto/pkClear/pkSaveLot/pkRenameLot/pkDeleteLot/pkWalk.
   המצב נדחף מהאפליקציה (window.__aaPk) לטלפון ולמסך הרכב; סקירה כל 5 שניות כגיבוי. */
(function () {
  'use strict';
  var B = window.AACar; function hasB() { B = window.AACar; return !!(B && typeof B.pkState === 'function'); } var has = hasB();
  var $ = function (id) { return document.getElementById(id); };
  var FLOORS = ['0', '-1', '-2', '-3', '-4', '+1'];
  var st = {}, parkFloor = '', showAsk = /[?&]pick=1/.test(location.search), otherFor = '', oNum = -5, photoKey = '', delArm = '', editId = '';
  function parse(j) { try { return JSON.parse(j || '{}') || {}; } catch (e) { return {}; } }
  function isNum(f) { return /^[+-]?\d+$/.test(String(f || '').trim()); }
  function flTxt(f) { f = String(f || '').trim(); return f === '0' ? '0 (קרקע)' : f; }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function ltr(t) { return document.createTextNode('\u2066' + t + '\u2069'); }   // LRI…PDI: «-2» stays «-2» inside Hebrew text
  function ago(sec) {
    if (sec < 60) return 'עכשיו';
    var m = Math.round(sec / 60); if (m < 60) return 'לפני ' + m + ' דק׳';
    var h = Math.floor(m / 60), r = m % 60; if (h < 24) return 'לפני ' + h + ' שע׳' + (r ? ' ו-' + r + ' דק׳' : '');
    var d = Math.floor(h / 24); return 'לפני ' + d + (d === 1 ? ' יום' : ' ימים');
  }
  function hhmm(ms) { try { return new Date(ms).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } }

  function floorButtons(box, sel, onPick) {
    box.__pick = onPick;
    if (box.childNodes.length && box.__sel === (sel || '')) return;   // unchanged: keep the buttons (a rebuild between press and release eats the tap)
    box.__sel = sel || ''; box.textContent = '';
    FLOORS.forEach(function (f) {
      var b = el('button', 'btn' + (sel === f ? ' sel' : '')); b.appendChild(ltr(f)); b.onclick = function () { box.__pick(f); }; box.appendChild(b);
    });
    var o = el('button', 'btn oth' + (sel && FLOORS.indexOf(sel) < 0 ? ' sel' : ''), sel && FLOORS.indexOf(sel) < 0 ? sel : 'אחר…');
    o.onclick = function () { openOther(box.getAttribute('data-for')); }; box.appendChild(o);
  }
  function openOther(forWhat) { otherFor = forWhat; $('other').classList.remove('hidden'); $('oVal').textContent = String(oNum); try { $('other').scrollIntoView({ block: 'center' }); } catch (e) {} }
  function closeOther() { otherFor = ''; $('other').classList.add('hidden'); $('oTxt').value = ''; }
  function pickOther(f) {
    if (!f) return;
    if (otherFor === 'park') { parkFloor = f; paint(); } else act(function () { return B.pkSetFloor(f); });
    closeOther();
  }

  function paint() {
    if (!has) {
      $('parkBox').classList.remove('hidden'); $('parkBtn').disabled = true;
      $('msg').textContent = B ? 'צריך לעדכן את אפליקציית Car Hub לגרסה 2.33 ומעלה' : 'תזכורת החנייה עובדת רק בתוך אפליקציית Car Hub';
      $('gps').textContent = 'אין אפליקציה'; $('gps').className = 'chip off';
      floorButtons(document.querySelector('.floors[data-for=park]'), parkFloor, function (f) { parkFloor = f; paint(); });
      return;
    }
    var s = st.spot, gps = $('gps'), fx = st.fix;
    if (!st.perm) { gps.className = 'chip off'; gps.textContent = 'אין הרשאת מיקום'; }
    else if (fx && fx.ageS < 30 && (fx.acc < 0 || fx.acc <= 35)) { gps.className = 'chip ok'; gps.textContent = 'GPS ' + (fx.acc > 0 ? '±' + Math.round(fx.acc) + ' מ׳' : 'פעיל'); }
    else if (fx && fx.ageS < 30) { gps.className = 'chip wait'; gps.textContent = 'GPS חלש ±' + Math.round(fx.acc) + ' מ׳'; }
    else { gps.className = 'chip wait'; gps.textContent = 'מחפש GPS…'; }

    $('parkBox').classList.toggle('hidden', !!s);
    $('spotBox').classList.toggle('hidden', !s);
    if (!s) {
      $('parkBtn').disabled = false;
      floorButtons(document.querySelector('.floors[data-for=park]'), parkFloor, function (f) { parkFloor = parkFloor === f ? '' : f; paint(); });
    } else {
      var fb = $('floorBig'); fb.textContent = '';
      if (s.floor) { fb.className = 'floorBig'; fb.appendChild(document.createTextNode('קומה ')); fb.appendChild(ltr(flTxt(s.floor))); }
      else { fb.className = 'floorBig none'; fb.textContent = 'לא נבחרה קומה'; }
      $('lotName').textContent = s.lotName ? '⭐ ' + s.lotName : (s.auto ? 'נשמר אוטומטית כשהרכב התנתק' : 'החנייה שלך');
      $('ago').textContent = 'חנית ' + ago(s.agoS || 0) + ' · ' + hhmm(s.at);
      $('noteTxt').textContent = s.note || '';
      $('locTxt').textContent = s.lat != null ? ('מיקום נשמר' + (s.acc > 0 ? ' (±' + Math.round(s.acc) + ' מ׳)' : '') + (s.fixAgeS > 90 ? ' · ' + Math.round(s.fixAgeS / 60) + ' דק׳ לפני החנייה' : '')) : 'אין מיקום GPS (מחכה לקליטה…)';
      var ask = showAsk || s.askFloor || !s.floor;
      $('askBox').classList.toggle('hidden', !ask);
      $('askLbl').textContent = s.floor ? 'שינוי קומה' : 'באיזו קומה חנית?';
      if (ask) floorButtons(document.querySelector('.floors[data-for=spot]'), s.floor, function (f) { showAsk = false; act(function () { return B.pkSetFloor(f); }); });
      $('navBtn').disabled = s.lat == null;
      $('photoDel').classList.toggle('hidden', !s.photo);
      $('photoBtn').textContent = s.photo ? '📷 צלם שוב' : '📷 צלם';
      if (document.activeElement !== $('spotNote')) $('spotNote').value = s.note || '';
      $('saveLotBtn').classList.toggle('hidden', !!s.lotId || s.lat == null);
      var key = s.photo ? String(s.photoAt || s.at) : '';
      if (key !== photoKey) {
        photoKey = key;
        var src = key ? (B.pkPhoto() || '') : '';
        $('photo').classList.toggle('hidden', !src); if (src) $('photo').src = src; else $('photo').removeAttribute('src');
      }
    }
    paintLots();
    var mode = st.mode || 'lots';
    $('modeTxt').textContent = (mode === 'off' ? 'שאלה אוטומטית כשהרכב מתנתק: כבויה.' : mode === 'all' ? 'כשהרכב מתנתק מ-Android Auto אשאל «באיזו קומה חנית?» בכל חניה.' :
      'כשהרכב מתנתק מ-Android Auto אשאל «באיזו קומה חנית?» רק בחניונים שלי (עד ' + (st.radiusM || 80) + ' מ׳ מהם).') + ' שינוי ב«הגדרות».';
    $('notifWarn').classList.toggle('hidden', st.notif !== false || mode === 'off');
    if (st.error) $('msg').textContent = st.error;
  }

  function paintLots() {
    var box = $('lots'), lots = st.lots || [];
    $('lotHere').classList.toggle('hidden', !has || !!st.spot || !!st.hereLot || !st.fix);
    var sig = JSON.stringify([lots, editId, delArm, st.hereLot || '']);
    if (box.__sig === sig) return;
    box.__sig = sig; box.textContent = '';
    if (!lots.length) box.appendChild(el('p', 'note', 'עוד אין חניונים שמורים. בחנייה, לחצו «⭐ שמור את המקום הזה כחניון שלי», ואז השאלה האוטומטית תופיע רק שם.'));
    lots.forEach(function (l) {
      var r = el('div', 'lot' + (st.hereLot === l.id ? ' here' : ''));
      if (editId === l.id) {
        var inp = el('input', 'txt'); inp.type = 'text'; inp.maxLength = 40; inp.value = l.name;
        var ok = el('button', 'btn go', 'שמור'), no = el('button', 'btn', 'ביטול');
        ok.onclick = function () { var v = inp.value.trim(); editId = ''; if (v) act(function () { return B.pkRenameLot(l.id, v); }); else paint(); };
        no.onclick = function () { editId = ''; paint(); };
        r.appendChild(inp); r.appendChild(ok); r.appendChild(no); box.appendChild(r);
        setTimeout(function () { try { inp.focus(); } catch (e) {} }, 50);
        return;
      }
      r.appendChild(el('div', 'nm', l.name));
      if (l.lastFloor) { var fl = el('div', 'fl', 'קומה '); fl.appendChild(ltr(l.lastFloor)); r.appendChild(fl); }
      var ed = el('button', 'btn', '✏️ שם'); ed.onclick = function () { editId = l.id; delArm = ''; paint(); };
      var del = el('button', 'btn del' + (delArm === l.id ? ' sure' : ''), delArm === l.id ? 'בטוח? מחק' : '🗑');
      del.onclick = function () { if (delArm === l.id) { delArm = ''; act(function () { return B.pkDeleteLot(l.id); }); } else { delArm = l.id; paint(); setTimeout(function () { if (delArm === l.id) { delArm = ''; paint(); } }, 4000); } };
      r.appendChild(ed); r.appendChild(del); box.appendChild(r);
    });
  }

  function refresh() { has = hasB(); if (has && !editId) { try { st = parse(B.pkState()); } catch (e) {} } try { paint(); } catch (e) {} }
  function act(fn) { if (!hasB()) return; $('msg').textContent = ''; st = parse(fn()); paint(); }

  $('parkBtn').onclick = function () { act(function () { return B.pkPark(parkFloor, $('parkNote').value || ''); }); parkFloor = ''; $('parkNote').value = ''; };
  $('foundBtn').onclick = function () { showAsk = false; photoKey = 'x'; act(function () { return B.pkClear(); }); };
  function parkNav(app) {
    if (!hasB()) return;
    if (typeof B.pkNavigate === 'function') { B.pkNavigate(app); return; }
    var s = st.spot;
    if (!s) return;
    if (!window.CarNav.go(app, { lat: s.lat, lon: s.lon, name: 'הרכב שלי' })) {
      if (app === 'waze' && typeof B.pkWalk === 'function') B.pkWalk();
      else window.CarNav.unavailable();
    }
  }
  $('navBtn').onclick = function () {
    if (!hasB() || $('navBtn').disabled) return;
    window.CarNav.choose($('navBtn'), 'הרכב שלי', parkNav);
  };
  $('floorBtn').onclick = function () { showAsk = !showAsk; paint(); };
  $('noteSave').onclick = function () { var v = $('spotNote').value || ''; $('spotNote').blur(); act(function () { return B.pkSetNote(v); }); };
  $('saveLotBtn').onclick = function () { act(function () { return B.pkSaveLot(''); }); };
  $('lotHere').onclick = function () { act(function () { return B.pkSaveLot(''); }); };
  $('photoDel').onclick = function () { act(function () { return B.pkClearPhoto(); }); };
  $('photoBtn').onclick = function () { $('photoIn').value = ''; $('photoIn').click(); };
  $('photo').onclick = function () { $('bigImg').src = $('photo').src; $('big').classList.remove('hidden'); };
  $('big').onclick = function () { $('big').classList.add('hidden'); };
  $('notifAsk').onclick = function () { if (hasB()) B.pkAskNotif(); };
  $('notifSet').onclick = function () { if (hasB()) B.pkNotifSettings(); };
  $('oMinus').onclick = function () { oNum = Math.max(-20, oNum - 1); $('oVal').textContent = String(oNum > 0 ? '+' + oNum : oNum); };
  $('oPlus').onclick = function () { oNum = Math.min(60, oNum + 1); $('oVal').textContent = String(oNum > 0 ? '+' + oNum : oNum); };
  $('oNum').onclick = function () { pickOther(oNum > 0 ? '+' + oNum : String(oNum)); };
  $('oTxtOk').onclick = function () { pickOther(($('oTxt').value || '').trim().slice(0, 20)); };
  $('oCancel').onclick = closeOther;

  // תמונה: מוקטנת בדף (עד 1280 פיקסלים, JPEG) ונשמרת באפליקציה
  $('photoIn').onchange = function () {
    var f = this.files && this.files[0]; if (!f || !hasB()) return;
    $('msg').textContent = 'שומר תמונה…';
    var url = URL.createObjectURL(f), img = new Image();
    img.onload = function () {
      try {
        var k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        var d = c.toDataURL('image/jpeg', 0.8); URL.revokeObjectURL(url);
        act(function () { return B.pkSetPhoto(d.slice(d.indexOf(',') + 1)); });
      } catch (e) { $('msg').textContent = 'לא הצלחתי לשמור את התמונה'; }
    };
    img.onerror = function () { URL.revokeObjectURL(url); $('msg').textContent = 'לא הצלחתי לקרוא את התמונה'; };
    img.src = url;
  };

  var prevPush = window.__aaPk;
  window.__aaPk = function (j) { try { if (prevPush) prevPush(j); if (editId) return; st = typeof j === 'string' ? parse(j) : (j || {}); has = true; paint(); } catch (e) {} };
  var timer = 0;
  function loop() { clearTimeout(timer); try { refresh(); } catch (e) {} timer = setTimeout(loop, 5000); }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); });
  window.addEventListener('pageshow', function () { refresh(); });
  loop();
  if (showAsk) setTimeout(function () { try { $('askBox').scrollIntoView({ block: 'center' }); } catch (e) {} }, 300);
})();
