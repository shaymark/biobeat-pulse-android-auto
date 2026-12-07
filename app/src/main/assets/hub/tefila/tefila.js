/* «תפילת הדרך» – נוסח התפילה על המסך + כפתור הקראה (אותו מנגנון כמו ב-POI, דרך /common/speech.js).
   הנוסח והמקור ב-/tefila/text.js (משולב באפליקציה, עובד גם בלי אינטרנט). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };

  var T = window.CarHubTefila, MAIN = T.MAIN, VERSES = T.VERSES, SOURCE_URL = T.SOURCE_URL;

  var getRet = T.getRet, setRet = T.setRet, speechText = T.speechText;

  function render() {
    var h = '<p class="main"><span class="lbl">תפילת הדרך</span>' + MAIN.map(function (s) {
      return typeof s === 'string' ? s : '<span class="opt">' + s.opt + '</span>';
    }).join(' ') + '</p>';
    h += VERSES.map(function (v, i) { return '<p class="vs">' + (i === 0 ? '<span class="lbl">פסוקים שנהוג לומר אחריה</span>' : '') + v + '</p>'; }).join('');
    $('txt').innerHTML = h;
    $('note').textContent = 'נהוג לומר פעם אחת אחרי היציאה מהעיר, בתחילת הנסיעה. «ותחזירנו לשלום» נאמר למי שמתכוון לחזור באותו יום. נוסח אשכנז; בנוסחים אחרים יש הבדלים קלים.';
    $('src').textContent = 'מקור הנוסח: סידור אשכנז (דעת, נחלת הכלל), דרך Sefaria — ' + decodeURIComponent(SOURCE_URL).replace('https://', '') + ' · נבדק מול סידור קורן וסידור עדות המזרח';
  }
  function paintRet() {
    var on = getRet();
    $('retBtn').classList.toggle('on', on);
    $('retBtn').setAttribute('aria-pressed', on ? 'true' : 'false');
    $('retBtn').textContent = on ? '🏠 חוזר היום' : '🛣️ לא חוזר היום';
    $('txt').classList.toggle('noret', !on);
  }
  function paintPlay() {
    var on = CarHubSpeech.playing() === 'tefila';
    $('readBtn').textContent = on ? '■ עצור' : '🔊 הקרא';
    $('readBtn').classList.toggle('on', on);
  }
  var toastT;
  function toast(m) { var t = $('toast'); t.textContent = m; t.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(function () { t.classList.add('hidden'); }, 4000); }

  $('readBtn').addEventListener('click', function () {
    if (CarHubSpeech.playing() === 'tefila') { CarHubSpeech.stop(); return; }
    if (!CarHubSpeech.speak(speechText(true, getRet()), 'tefila')) toast('אין תמיכה בהקראה במכשיר זה');
  });
  $('retBtn').addEventListener('click', function () {
    setRet(!getRet()); paintRet();
    if (CarHubSpeech.playing() === 'tefila') CarHubSpeech.stop();
  });
  $('homeBtn').addEventListener('click', function () { CarHubSpeech.stop(); location.href = '/yahadut/'; });
  CarHubSpeech.onChange(paintPlay);
  window.addEventListener('pagehide', function () { CarHubSpeech.stop(); });
  // 'nolang' = אין קול עברי ב-TTS של הטלפון
  var prev = window.__aaTtsEvent;
  window.__aaTtsEvent = function (id, ev) { if (typeof prev === 'function') prev(id, ev); if (ev === 'nolang') toast('אין קול עברי בטלפון. התקן "עברית" בהגדרות המרת טקסט לדיבור.'); };

  render(); paintRet(); paintPlay();
  window.__tefila = { speechText: speechText, main: MAIN, verses: VERSES };
})();
