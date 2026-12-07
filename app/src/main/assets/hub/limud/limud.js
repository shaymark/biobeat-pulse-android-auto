/* «לימוד יומי» — דף יומי, רמב״ם יומי (פרק אחד) ומשנה יומית.
   מקור: לוחות הלימוד של ספריא (https://www.sefaria.org/api/calendars, ללא מפתח, CORS פתוח; לוח ארץ ישראל) והטקסט הפותח מ-api/v3/texts.
   שם הדף/הפרק והטקסט הפותח נשמרים לפי תאריך במטמון המכשיר. בלי רשת ובלי מטמון: דף יומי מחושב מקומית (dafyomi.js), והשאר יופיע כשיהיה חיבור.
   גרסאות הטקסט (כולן מצוינות במסך): תלמוד — William Davidson Edition, מנוקד (CC-BY-NC); רמב"ם — Wikisource Mishneh Torah (CC-BY-SA);
   משנה — מהדורת רומם וילנא 1913 (נחלת הכלל). הקראה דרך /common/speech.js. ?date=YYYY-MM-DD / ?offline=1 לבדיקות. */
(function () {
  'use strict';
  var Y = window.CarHubYH, $ = Y.$, S = window.CarHubSpeech, DY = window.CarHubDafYomi;
  var CAL = 'https://www.sefaria.org/api/calendars?diaspora=0&custom=sephardi';
  var TXT = 'https://www.sefaria.org/api/v3/texts/';
  var VER = { daf: 'William Davidson Edition - Vocalized Aramaic', ram: 'Wikisource Mishneh Torah', mis: 'Mishnah, ed. Romm, Vilna 1913' };
  var VLBL = { daf: 'מהדורת וויליאם דיוויידסון, מנוקד (ספריא, CC-BY-NC)', ram: 'ויקיטקסט — משנה תורה (ספריא, CC-BY-SA)', mis: 'משנה, מהדורת רומם וילנא 1913 (ספריא, נחלת הכלל)' };
  var state = { daf: null, ram: null, mis: null, ram3: null, src: '' };

  function dateStr() { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(Y.q.get('date') || ''); if (m) return [+m[1], +m[2], +m[3]]; var n = Y.now(); return [n.getFullYear(), n.getMonth() + 1, n.getDate()]; }
  function flat(x, out) { out = out || []; if (Array.isArray(x)) x.forEach(function (y) { flat(y, out); }); else if (typeof x === 'string') out.push(x); return out; }
  function clean(t) { return String(t).replace(/<[^>]*>/g, '').replace(/&nbsp;|&thinsp;/g, ' ').replace(/\s+/g, ' ').trim(); }
  function opening(segs, minLen, maxLen) {
    var out = '', i = 0; segs = segs.map(clean).filter(Boolean);
    while (i < segs.length && out.length < minLen) { out += (out ? ' ' : '') + segs[i++]; }
    if (out.length > maxLen) { var cut = out.lastIndexOf(' ', maxLen); out = out.slice(0, cut > 0 ? cut : maxLen) + '…'; }
    return out;
  }
  function fetchText(url, ver, one) {
    return Y.fetchJson(TXT + url + '?version=' + encodeURIComponent('hebrew|' + ver), 6500).then(function (j) {
      var v = j && j.versions && j.versions[0]; if (!v) return null;
      var segs = flat(v.text); if (!segs.length) return null;
      return one ? opening(segs.slice(0, 1), 1, 520) : opening(segs, 220, 520);
    });
  }
  function itemOf(items, en) { return items.filter(function (i) { return i.title && i.title.en === en; })[0] || null; }
  function load() {
    var ds = dateStr(), iso = ds[0] + '-' + Y.pad(ds[1]) + '-' + Y.pad(ds[2]), ck = 'limud:' + iso;
    var url = CAL + '&year=' + ds[0] + '&month=' + ds[1] + '&day=' + ds[2];
    $('sub').textContent = new Date(ds[0], ds[1] - 1, ds[2]).toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    return Y.fetchJson(url, 6500).then(function (cal) {
      var items = cal && cal.calendar_items;
      if (items && items.length) {
        var daf = itemOf(items, 'Daf Yomi'), ram = itemOf(items, 'Daily Rambam'), ram3 = itemOf(items, 'Daily Rambam (3 Chapters)'), mis = itemOf(items, 'Daily Mishnah');
        var cached = Y.cacheGet(ck) || {};
        function mk(it, k) { return it ? { he: it.displayValue.he, url: it.url, ref: it.ref, text: (cached[k] && cached[k].url === it.url && cached[k].text) || null } : null; }
        state.daf = mk(daf, 'daf'); state.ram = mk(ram, 'ram'); state.mis = mk(mis, 'mis'); state.ram3 = ram3 ? ram3.displayValue.he : null; state.src = 'sefaria';
        Y.cacheSet(ck, pack(), 40); paint();
        return Promise.all([['daf', false], ['ram', true], ['mis', true]].map(function (a) {
          var k = a[0], s = state[k]; if (!s || s.text) return null;
          return fetchText(s.url, VER[k], a[1]).then(function (t) { if (t) { s.text = t; Y.cacheSet(ck, pack(), 40); paint(); } });
        }));
      }
      var c = Y.cacheGet(ck);
      if (c) { state.daf = c.daf; state.ram = c.ram; state.mis = c.mis; state.ram3 = c.ram3; state.src = 'cache'; return; }
      var l = DY.forDate(ds[0], ds[1], ds[2]);
      state.daf = l ? { he: l.label, url: null, text: null, local: true } : null; state.src = 'local';
    }).then(paint);
  }
  function pack() { return { daf: state.daf, ram: state.ram, mis: state.mis, ram3: state.ram3 }; }
  function show(k, n, t, s) {
    var o = state[k];
    $('n' + n).textContent = o ? o.he : 'לא זמין בלי חיבור';
    $('t' + n).textContent = o ? (o.text || (o.local ? 'הטקסט הפותח יוצג כשיהיה חיבור לאינטרנט.' : 'טוען…')) : 'יוצג כשיהיה חיבור לאינטרנט ויישמר במכשיר.';
    $('s' + n).textContent = o && o.url ? ('מקור: ספריא — ' + (o.ref || '') + ' · ' + VLBL[k] + (o.text ? '' : '')) : '';
  }
  function paint() {
    show('daf', 'Daf'); show('ram', 'Ram'); show('mis', 'Mis');
    $('n3Ram').textContent = state.ram3 ? ('מסלול 3 פרקים ביום: ' + state.ram3) : '';
    $('src').textContent = state.src === 'sefaria' ? 'לוחות הלימוד: ספריא (sefaria.org/calendars)' : state.src === 'cache' ? 'לוחות הלימוד: ספריא — נשמר במכשיר (אין רשת)' : state.src === 'local' ? 'אין רשת: דף יומי מחושב מקומית; רמב״ם ומשנה יופיעו כשיהיה חיבור' : '';
  }
  function say(k) {
    var o = state[k]; if (!o) return '';
    var title = { daf: 'דף יומי: ', ram: 'רמב״ם יומי: ', mis: 'משנה יומית: ' }[k];
    return title + o.he + '.' + (o.text ? ' ' + (k === 'daf' ? 'פתיחת הדף: ' : 'בפתיחה: ') + o.text.replace(/…$/, '') + '.' : '');
  }
  function all() { return ['daf', 'ram', 'mis'].map(say).filter(Boolean).join(' '); }
  Array.prototype.forEach.call(document.querySelectorAll('[data-say]'), function (b) {
    b.addEventListener('click', function () {
      var id = 'limud-' + b.dataset.say, k = b.dataset.say;
      if (S.playing() === id) { S.stop(); return; }
      var t = say(k); if (!t) { Y.toast('אין מה להקריא'); return; }
      if (!S.speak(t, id)) Y.toast('אין תמיכה בהקראה במכשיר זה');
    });
  });
  function paintBtns() { Array.prototype.forEach.call(document.querySelectorAll('[data-say]'), function (b) { b.textContent = S.playing() === 'limud-' + b.dataset.say ? '■ עצור' : '🔊 הקרא'; }); }
  S.onChange(paintBtns);
  Y.wireBack(); Y.wireRead('limud-all', all);
  $('note').textContent = 'דף יומי — מחזור הש״ס (ארץ ישראל). רמב״ם יומי — פרק אחד ביום. משנה יומית — לפי לוח ספריא. מוצגת פתיחת הלימוד בלבד; ללימוד מלא — בספריא או בספר.';
  load();
  window.__limud = { say: say, all: all, state: function () { return state; } };
})();
