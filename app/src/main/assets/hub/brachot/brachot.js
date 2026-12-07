/* «ברכות לדרך» — ברכות ראייה, שמיעה והודאה: גומל, הטוב והמטיב, שהחיינו, דיין האמת, ברק, רעם, קשת, הים הגדול ועוד.
   נוסח מנוקד ומקור לכל ברכה (נבדק מול ספריא, ראה data.js). הקראה דרך /common/speech.js; ה׳ מוקרא «השם». עובד אופליין. */
(function () {
  'use strict';
  var Y = window.CarHubYH, $ = Y.$, S = window.CarHubSpeech, D = window.CarHubBrachotData;
  var sel = 'all';
  function chips() {
    var h = '<button type="button" class="chip" data-id="all">הכל</button>' + D.items.map(function (b) { return '<button type="button" class="chip" data-id="' + b.id + '">' + Y.esc(b.short) + '</button>'; }).join('');
    $('chips').innerHTML = h; markChips();
  }
  function markChips() { Array.prototype.forEach.call($('chips').children, function (b) { b.classList.toggle('sel', b.dataset.id === sel); b.setAttribute('aria-pressed', b.dataset.id === sel); }); }
  function speechOf(b) { return b.title + '. ' + b.text + (b.answer ? ' ' + b.answer : ''); }
  function visible() { return sel === 'all' ? D.items : D.items.filter(function (b) { return b.id === sel; }); }
  function render() {
    $('list').innerHTML = visible().map(function (b) {
      return '<section class="card bcard" data-id="' + b.id + '"><h2>' + Y.esc(b.title) + '</h2><div class="when">' + Y.esc(b.when) + '</div><div class="bl">' + Y.esc(b.text) + '</div>' +
        (b.answer ? '<div class="ans">' + Y.esc(b.answer) + '</div>' : '') +
        '<div class="ref">מקור: ' + Y.esc(b.ref) + ' — ' + Y.esc(b.url.replace('https://', '')) + '</div>' +
        '<div class="row"><button class="btn" type="button" data-say="' + b.id + '">🔊 הקרא</button></div></section>';
    }).join('');
    paintBtns();
  }
  function paintBtns() { Array.prototype.forEach.call(document.querySelectorAll('[data-say]'), function (b) { b.textContent = S.playing() === 'brachot-' + b.dataset.say ? '■ עצור' : '🔊 הקרא'; }); }
  $('chips').addEventListener('click', function (e) { var b = e.target.closest ? e.target.closest('.chip') : null; if (!b) return; S.stop(); sel = b.dataset.id; markChips(); render(); });
  $('list').addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-say]') : null; if (!b) return;
    var id = 'brachot-' + b.dataset.say; if (S.playing() === id) { S.stop(); return; }
    var it = D.items.filter(function (x) { return x.id === b.dataset.say; })[0];
    if (!S.speak(speechOf(it), id)) Y.toast('אין תמיכה בהקראה במכשיר זה');
  });
  $('tefBtn').addEventListener('click', function () { S.stop(); location.href = '/tefila/'; });
  S.onChange(paintBtns);
  Y.wireBack(); Y.wireRead('brachot-all', function () { return visible().map(speechOf).join(' '); });
  chips(); render();
  var qs = Y.q.get('b'); if (qs && D.items.some(function (x) { return x.id === qs; })) { sel = qs; markChips(); render(); }
  $('note').textContent = 'הנוסח כפי שנהוג בעדות אשכנז; בנוסחים אחרים יש הבדלים קלים. מתי מברכים, וכמה זמן אחרי — לשאול את הרב; כאן מצוין העיקר והמקור בלבד.';
  $('src').textContent = 'מקורות: ' + D.src + ' — sefaria.org';
  window.__brachot = { items: D.items, speechOf: speechOf };
})();
