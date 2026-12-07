/* «תהילים» — הפרקים של היום (מחזור חודשי לפי התאריך העברי, או שבועי), «פרק לדרך» (קכ״א), ניווט בין פרקים והקראה.
   הטקסט מוטמע באפליקציה (data.js, ספריא – Tanach with Nikkud, נחלת הכלל) ולכן עובד גם בלי אינטרנט.
   שם ה׳ מוצג «ה׳» ומוקרא «השם». הקראה דרך /common/speech.js. */
(function () {
  'use strict';
  var Y = window.CarHubYH, $ = Y.$, H = window.CarHubHCal, P = window.CarHubTehilimPlan, D = window.CarHubTehilimData, S = window.CarHubSpeech;
  var MODE_KEY = 'carhub.tehilim.mode';
  var NAME = /י[\u0591-\u05C7]*ה[\u0591-\u05C7]*ו[\u0591-\u05C7]*ה[\u0591-\u05C7]*/g;
  var cur = { c: 1, v1: null, v2: null }, plan = null, chain = null;

  function mode() { try { return localStorage.getItem(MODE_KEY) === 'weekly' ? 'weekly' : 'monthly'; } catch (e) { return 'monthly'; } }
  function setMode(m) { try { localStorage.setItem(MODE_KEY, m); } catch (e) {} }
  function todayRD() { var n = Y.now(); return H.rdFromDate(n.getFullYear(), n.getMonth() + 1, n.getDate()); }
  function pl(n) { return P.plain(n); }
  function disp(t) { return String(t).replace(NAME, 'ה׳'); }
  function chapterTitle(o) { return 'תהילים פרק ' + pl(o.c) + (o.v1 ? ' (פסוקים ' + pl(o.v1) + '–' + pl(o.v2) + ')' : ''); }
  function versesOf(o) {
    var arr = D.ch[o.c - 1] || [], from = o.v1 || 1, to = o.v2 || arr.length, out = [];
    for (var i = from; i <= to; i++) out.push({ n: i, t: arr[i - 1] });
    return out;
  }
  function speechText(o) {
    return chapterTitle(o) + '. ' + versesOf(o).map(function (v) { return v.t; }).join('. ');
  }
  function paintToday() {
    plan = P.forRD(todayRD(), mode());
    $('lbl').textContent = plan.label;
    var hd = H.hebrewDateOfRD(todayRD());
    $('sub').textContent = plan.mode === 'monthly' ? ('מחזור חודשי · ' + hd + ' · יום ' + pl(plan.day) + ' בחודש' + (plan.segs.length > 1 ? ' (חודש חסר: נוסף גם חלק יום ל׳)' : '')) :
      ('מחזור שבועי · יום ' + ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'][plan.day - 1] + ' · ' + hd);
    $('modeM').classList.toggle('on', plan.mode === 'monthly'); $('modeW').classList.toggle('on', plan.mode === 'weekly');
    $('modeM').setAttribute('aria-pressed', plan.mode === 'monthly'); $('modeW').setAttribute('aria-pressed', plan.mode === 'weekly');
    var h = '';
    plan.segs.forEach(function (s) {
      P.chaptersOf(s).forEach(function (o) {
        h += '<button type="button" class="chip" data-c="' + o.c + '"' + (o.v1 ? ' data-v1="' + o.v1 + '" data-v2="' + o.v2 + '"' : '') + '>' + pl(o.c) + (o.v1 ? ' (' + pl(o.v1) + '–' + pl(o.v2) + ')' : '') + '</button>';
      });
    });
    $('todayChips').innerHTML = h;
    markSel();
  }
  function markSel() {
    Array.prototype.forEach.call(document.querySelectorAll('#todayChips .chip'), function (b) {
      b.classList.toggle('sel', +b.dataset.c === cur.c && (+b.dataset.v1 || null) === (cur.v1 || null));
    });
  }
  function show(o, nostop) {
    if (!nostop) S.stop();
    cur = { c: o.c, v1: o.v1 || null, v2: o.v2 || null };
    $('chTitle').textContent = chapterTitle(cur);
    $('verses').innerHTML = versesOf(cur).map(function (v) { return '<p class="ver"><span class="vn">' + pl(v.n) + '</span>' + Y.esc(disp(v.t)) + '</p>'; }).join('');
    $('prevBtn').disabled = cur.c <= 1 && !cur.v1; $('nextBtn').disabled = cur.c >= 150 && !(cur.v1 && cur.v1 === 1);
    markSel();
  }
  function step(dir) {
    var o = cur;
    if (o.c === 119 && o.v1) {   // בתוך קיט המחולק
      if (dir > 0 && o.v1 === 1) return { c: 119, v1: 97, v2: 176 };
      if (dir < 0 && o.v1 === 97) return { c: 119, v1: 1, v2: 96 };
    }
    var c = o.c + dir; if (c < 1 || c > 150) return null;
    return { c: c };
  }
  function playCur() {
    S.stop();
    if (!S.speak(speechText(cur), 'tehilim')) Y.toast('אין תמיכה בהקראה במכשיר זה');
  }
  // הקראת כל פרקי היום ברצף
  function playAll() {
    if (S.playing() === 'tehilim-all') { chain = null; S.stop(); return; }
    var list = plan.chapters.slice(), i = 0; chain = list;
    (function next() {
      if (chain !== list || i >= list.length) { if (chain === list) chain = null; return; }
      var o = list[i++]; show(o, true);
      if (!S.speak(speechText(o), 'tehilim-all', next)) { chain = null; Y.toast('אין תמיכה בהקראה במכשיר זה'); }
    })();
  }
  function paintBtns() {
    var p = S.playing(), on = p === 'tehilim';
    $('readBtn').textContent = on ? '■ עצור' : '🔊 הקרא'; $('readBtn').classList.toggle('on', on);
    $('allBtn').textContent = p === 'tehilim-all' ? '■ עצור' : '🔊 כל פרקי היום';
  }
  $('readBtn').addEventListener('click', function () { if (S.playing() === 'tehilim') { S.stop(); return; } chain = null; playCur(); });
  $('allBtn').addEventListener('click', playAll);
  $('prevBtn').addEventListener('click', function () { var o = step(-1); if (o) { chain = null; show(o); } });
  $('nextBtn').addEventListener('click', function () { var o = step(1); if (o) { chain = null; show(o); } });
  $('modeM').addEventListener('click', function () { setMode('monthly'); paintToday(); var f = plan.chapters[0]; show(f); });
  $('modeW').addEventListener('click', function () { setMode('weekly'); paintToday(); var f = plan.chapters[0]; show(f); });
  $('todayChips').addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('.chip') : null; if (!b) return;
    chain = null; show({ c: +b.dataset.c, v1: +b.dataset.v1 || null, v2: +b.dataset.v2 || null });
  });
  $('derechBtn').addEventListener('click', function () { chain = null; show({ c: 121 }); playCur(); });
  $('derech2Btn').addEventListener('click', function () { chain = null; show({ c: 91 }); playCur(); });
  $('pickBtn').addEventListener('click', function () { $('picker').classList.toggle('hidden'); });
  (function buildPicker() {
    var h = ''; for (var c = 1; c <= 150; c++) h += '<button type="button" class="chip small" data-c="' + c + '">' + pl(c) + '</button>';
    $('pickGrid').innerHTML = h;
    $('pickGrid').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('.chip') : null; if (!b) return;
      chain = null; show({ c: +b.dataset.c }); $('picker').classList.add('hidden'); $('reader').scrollIntoView && $('reader').scrollIntoView();
    });
  })();
  S.onChange(paintBtns);
  Y.wireBack();
  var prevEv = window.__aaTtsEvent;
  window.__aaTtsEvent = function (i, ev) { if (typeof prevEv === 'function') prevEv(i, ev); if (ev === 'nolang') Y.toast('אין קול עברי בטלפון. התקן "עברית" בהגדרות המרת טקסט לדיבור.'); };

  paintToday();
  var qc = parseInt(Y.q.get('c'), 10);
  show(qc >= 1 && qc <= 150 ? { c: qc } : plan.chapters[0], true);
  paintBtns();
  $('note').textContent = 'מחזור חודשי: חלק לכל יום בחודש העברי (בחודש חסר — ביום כ״ט גם חלק ל׳). מחזור שבועי: ראשון 1–29, שני 30–50, שלישי 51–72, רביעי 73–89, חמישי 90–106, שישי 107–119, שבת 120–150. «פרק לדרך»: קכ״א «שיר למעלות» (ו־צ״א «יושב בסתר»). היום העברי מתחלף בחצות, לא בשקיעה.';
  $('src').textContent = 'מקור הטקסט: ' + D.src + ' — ' + D.url.replace('https://', '') + ' · החלוקה: אינדקס תהילים בספריא וחב"ד (chabadtorah.com/daily-tehillim)';
  window.__tehilim = { speechText: speechText, plan: function () { return plan; }, cur: function () { return cur; } };
})();
