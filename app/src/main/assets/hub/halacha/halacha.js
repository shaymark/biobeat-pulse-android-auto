/* «הלכה יומית» — קטעים נבחרים, מילה במילה, מתוך «קיצור שולחן ערוך» (גנצפריד), כולל «הלכות דרך».
   מקור הטקסט: ספריא (גרסת On Your Way, נחלת הכלל). בלי שום הוספה או ניסוח מחדש; לכל קטע מצוין סימן וסעיף וקישור.
   ההלכה של היום נקבעת לפי היום (מחזורית), עובד גם בלי אינטרנט (הנתונים מוטמעים: data.js). */
(function () {
  'use strict';
  var Y = window.CarHubYH, $ = Y.$, H = window.CarHubHCal, S = window.CarHubSpeech, D = window.CarHubHalachaData;
  var items = D.items, cat = 'all', idx = 0, dayIdx = 0;
  function todayRD() { var n = Y.now(); return H.rdFromDate(n.getFullYear(), n.getMonth() + 1, n.getDate()); }
  function list() { return cat === 'all' ? items : items.filter(function (x) { return x.cat === cat; }); }
  function paintCats() {
    var h = '<button type="button" class="btn tog" data-cat="all">הכל</button>';
    Object.keys(D.cats).forEach(function (k) { h += '<button type="button" class="btn tog" data-cat="' + k + '">' + (k === 'derech' ? '🛣️ ' : '') + D.cats[k] + '</button>'; });
    $('cats').innerHTML = h; markCats();
  }
  function markCats() { Array.prototype.forEach.call($('cats').children, function (b) { b.classList.toggle('on', b.dataset.cat === cat); b.setAttribute('aria-pressed', b.dataset.cat === cat); }); }
  function render(isToday) {
    var L = list(), it = L[((idx % L.length) + L.length) % L.length];
    $('kick').textContent = (isToday ? 'ההלכה של היום · ' : '') + D.cats[it.cat];
    $('ttl').textContent = it.title;
    $('txt').textContent = it.text;
    $('srcLine').textContent = 'מקור: ' + it.src + ' — ' + it.url.replace('https://', '');
    cur = it; S.stop();
  }
  var cur = null;
  function speechText() { return cur ? (cur.title + '. ' + cur.text + '. מקור: ' + cur.src + '.') : ''; }
  $('cats').addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-cat]') : null; if (!b) return;
    cat = b.dataset.cat; markCats();
    var L = list(); idx = ((dayIdx % L.length) + L.length) % L.length; render(true);
  });
  $('prevBtn').addEventListener('click', function () { idx--; render(false); });
  $('nextBtn').addEventListener('click', function () { idx++; render(false); });
  $('todayBtn').addEventListener('click', function () { var L = list(); idx = ((dayIdx % L.length) + L.length) % L.length; render(true); });
  Y.wireBack(); Y.wireRead('halacha', speechText);
  dayIdx = todayRD();
  paintCats();
  var qc = Y.q.get('cat'); if (qc && (qc === 'all' || D.cats[qc])) { cat = qc; markCats(); }
  idx = ((dayIdx % list().length) + list().length) % list().length;
  render(true);
  $('note').textContent = 'הקטעים נבחרו ממגוון נושאים ואינם פסיקה מעשית לשאלה ספציפית — לשאלות הלכה למעשה יש לפנות לרב. בקטעי «הלכות דרך» מופיע הנוסח כפי שנכתב במקור.';
  $('src').textContent = 'מקור: ' + D.src + ' — sefaria.org/Kitzur_Shulchan_Arukh';
  window.__halacha = { speechText: speechText, count: function () { return items.length; }, cur: function () { return cur; } };
})();
