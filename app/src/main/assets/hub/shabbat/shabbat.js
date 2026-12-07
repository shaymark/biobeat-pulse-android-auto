/* «תזכורת שבת» — מציג את הדלקת הנרות הבאה (Hebcal -> מטמון -> חישוב מקומי) ואת ההגדרה: כבוי / 30 / 60 / 90 דקות לפני (ברירת מחדל 60).
   ההגדרה גם במסך «הגדרות». הלוגיקה (טיימר, דיבור, הכרטיסון) ב-/common/shabbatreminder.js. */
(function () {
  'use strict';
  var Y = window.CarHubYH, $ = Y.$, SR = window.CarHubShabbatRem, S = window.CarHubSpeech, H = window.CarHubHCal, C = window.CarHubParshaCalc;
  var cur = null;
  function fmt(d, L, floor) { return Y.fmtTime(d, L.tz, floor); }
  function paintSeg() { Array.prototype.forEach.call($('seg').children, function (b) { var on = b.dataset.m === SR.mode(); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); }
  function left(ms) {
    var m = Math.max(0, Math.floor(ms / 60000)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mi = m % 60, p = [];
    if (d) p.push(d === 1 ? 'יום' : d + ' ימים'); if (h) p.push(h === 1 ? 'שעה' : h + ' שעות'); if (mi || !p.length) p.push(mi === 1 ? 'דקה' : mi + ' דקות');
    return p.join(' ו');
  }
  function paint() {
    if (!cur) return;
    var r = cur.r, L = cur.L, n = Y.now(), inRest = +n >= +r.candle, wd = new Date(r.iso + 'T12:00:00').toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });
    $('kick').textContent = inRest ? 'עכשיו — ' + r.label.replace('ערב ', '') : 'הדלקת הנרות הקרובה';
    $('ttl').textContent = r.label + ' · ' + fmt(r.candle, L, true);
    $('sub').textContent = inRest ? ('הבדלה בשעה ' + fmt(r.havdalah, L) + (r.havdalah ? ' (בעוד ' + left(+r.havdalah - +n) + ')' : '')) : ('בעוד ' + left(+r.candle - +n) + ' · ' + wd);
    var h = '<div class="zrow ' + (inRest ? 'past' : 'hl') + '"><span>הדלקת נרות</span><span class="zt">' + fmt(r.candle, L, true) + '</span></div>';
    if (r.havdalah) h += '<div class="zrow"><span>הבדלה / צאת שבת</span><span class="zt">' + fmt(r.havdalah, L) + '</span></div>';
    var ps = C.forShabbat(C.upcomingShabbat(r.rd));
    h += '<div class="zrow"><span>' + (ps.holiday ? 'שבת' : 'פרשת השבוע') + '</span><span>' + Y.esc(ps.holiday ? ps.holiday : ps.title) + '</span></div>';
    var m = SR.minutes();
    h += '<div class="zrow"><span>התזכורת</span><span>' + (m ? Y.esc(fmt(new Date(+r.candle - m * 60000), L, true)) + ' (' + m + ' דק׳ לפני)' : 'כבויה') + '</span></div>';
    $('rows').innerHTML = h;
    $('src').textContent = 'מקור הזמנים: ' + (r.src === 'hebcal' ? 'Hebcal (hebcal.com)' : r.src === 'cache' ? 'Hebcal — נשמר במכשיר' : 'חישוב מקומי (משוער)') + ' · מיקום: ' + L.label;
  }
  function load() {
    var L = Y.getLoc();
    SR.upcoming(Y.now(), L).then(function (r) { if (r) { cur = { r: r, L: L }; paint(); } else $('ttl').textContent = 'לא נמצא'; });
  }
  function speechText() {
    if (!cur) return '';
    var r = cur.r, L = cur.L, n = Y.now(), inRest = +n >= +r.candle;
    return inRest ? ('עכשיו ' + r.label.replace('ערב ', '') + '. הבדלה בשעה ' + fmt(r.havdalah, L) + '.') :
      (r.label + '. הדלקת נרות בשעה ' + fmt(r.candle, L, true) + ', בעוד ' + left(+r.candle - +n) + '. הבדלה בשעה ' + fmt(r.havdalah, L) + '.');
  }
  $('seg').addEventListener('click', function (e) { var b = e.target.closest ? e.target.closest('[data-m]') : null; if (!b) return; SR.setMode(b.dataset.m); paintSeg(); paint(); });
  SR.onChange(function () { paintSeg(); paint(); });
  $('demoBtn').addEventListener('click', function () {
    var L = Y.getLoc(); if (!cur) return;
    var t = SR.textFor(cur.r, new Date(+cur.r.candle - (SR.minutes() || 60) * 60000), L);
    var el = document.createElement('div'); el.id = 'srBanner';
    if (document.getElementById('srBanner')) document.getElementById('srBanner').remove();
    el.style.cssText = 'position:fixed;top:2vh;left:50%;transform:translateX(-50%);z-index:61;display:flex;align-items:center;gap:2.2vh;background:#1c2433;color:#fff;border:.3vh solid #f5c04a;border-radius:3vh;padding:1.6vh 3vh;font:800 3.6vh system-ui,Arial,sans-serif;direction:rtl;max-width:94vw';
    el.textContent = t.screen; document.body.appendChild(el); setTimeout(function () { el.remove(); }, 8000);
    if (!S.speak(t.speech, 'shabbat-demo')) Y.toast('אין תמיכה בהקראה במכשיר זה');
  });
  Y.wireBack(); Y.wireRead('shabbat', speechText);
  paintSeg(); load(); setInterval(paint, 30000);
  $('note').textContent = 'התזכורת פועלת רק כשהאפליקציה פתוחה (לא בדפי YouTube / מוזיקה / קריוקי). המיקום — מיקום הרכב כשזמין, אחרת אשקלון. ערבי חג: ראש השנה, יום כיפור, סוכות, שמיני עצרת, פסח (ראשון ושביעי) ושבועות. הדלקת הנרות — לפי Hebcal;';
  window.__shabbat = { speechText: speechText, cur: function () { return cur; } };
})();
