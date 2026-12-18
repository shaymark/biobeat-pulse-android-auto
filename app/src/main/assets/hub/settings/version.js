/* Car Hub – «⚙️ הגדרות» 2.38: כרטיס «📲 גרסת האפליקציה ועדכונים».
   הגרסה המותקנת: AACar.appVersion() (כמו /common/update.js). הגרסה האחרונה: /api/app-version מהרשת (לא ממטמון).
   השוואת גרסאות זהה ל-/common/update.js (cmp). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  if (!$('verCard')) return;
  var API = '/api/app-version', PAGE = 'https://car-hub-il.vercel.app/download/', TIMEOUT = 6000;
  function cmp(a, b) {
    var x = String(a || '').replace(/^v/i, '').split('.'), y = String(b || '').replace(/^v/i, '').split('.');
    for (var i = 0; i < Math.max(x.length, y.length); i++) {
      var p = parseInt(x[i], 10) || 0, q = parseInt(y[i], 10) || 0;
      if (p !== q) return p < q ? -1 : 1;
    }
    return 0;
  }
  function valid(v) { return /^\d+(\.\d+){0,3}$/.test(String(v || '').replace(/^v/i, '')); }
  function installed() {
    try {
      var B = window.AACar;
      if (!B || typeof B.appVersion !== 'function') return '';
      var v = String(B.appVersion() || '').trim();
      return valid(v) ? v.replace(/^v/i, '') : '';
    } catch (e) { return ''; }
  }
  function fetchLatest() {
    return new Promise(function (resolve) {
      if (!window.fetch) return resolve(null);
      var done = false, ctl = typeof AbortController === 'function' ? new AbortController() : null;
      var t = setTimeout(function () { if (!done) { done = true; try { ctl && ctl.abort(); } catch (e) {} resolve(null); } }, TIMEOUT);
      var opt = { cache: 'no-store', credentials: 'omit' }; if (ctl) opt.signal = ctl.signal;
      fetch(API + '?t=' + Date.now(), opt).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
        .then(function (j) { if (!done) { done = true; clearTimeout(t); resolve(j); } }, function () { if (!done) { done = true; clearTimeout(t); resolve(null); } });
    });
  }
  function setStatus(cls, text) { var s = $('verStatus'); s.className = 'vstat ' + cls; s.textContent = text; }
  function changes(inst, data) {
    var ul = $('verChanges'); ul.innerHTML = '';
    var list = (data.versions || []).filter(function (e) { return e && valid(e.v) && cmp(e.v, inst) > 0 && cmp(e.v, data.latest) <= 0; })
      .sort(function (a, b) { return cmp(b.v, a.v); });
    var n = 0;
    list.forEach(function (e) {
      (e.changes || []).forEach(function (c) {
        if (n >= 4 || /לא נדרשת הרשאה/.test(c)) return;
        var li = document.createElement('li'); li.textContent = c; ul.appendChild(li); n++;
      });
    });
    ul.classList.toggle('hidden', !n);
  }
  var busy = false;
  function check() {
    if (busy) return; busy = true;
    var inst = installed();
    $('verInstalled').textContent = inst ? ('מותקנת גרסה ' + inst) : 'נפתח בדפדפן רגיל';
    setStatus('', 'בודק אם יש גרסה חדשה…');
    $('verChanges').classList.add('hidden');
    fetchLatest().then(function (data) {
      busy = false;
      if (!data || !valid(data.latest)) { setStatus('unk', 'לא ניתן לבדוק עדכונים כרגע (אין חיבור)'); return; }
      var latest = String(data.latest);
      if (!inst) {
        setStatus('info', 'הגרסה האחרונה באתר: ' + latest + ' (את הגרסה המותקנת אפשר לראות כשפותחים את ההגדרות מתוך האפליקציה)');
        return;
      }
      if (cmp(inst, latest) < 0) {
        setStatus('new', '🆕 יש גרסה חדשה זמינה: ' + latest);
        changes(inst, data);
      } else {
        setStatus('ok', '✅ האפליקציה מעודכנת (גרסה ' + inst + ')');
      }
    });
  }
  $('verRecheck').addEventListener('click', check);
  try {
    if (window.AACar && typeof AACar.openOnPhone === 'function') {
      $('verPhoneNote').textContent = 'אפשר גם לפתוח את דף ההורדה בטלפון:';
      var b = document.createElement('button'); b.type = 'button'; b.className = 'btn vphone'; b.id = 'verPhone'; b.textContent = '📱 פתח את האתר בטלפון';
      b.addEventListener('click', function () {
        var r = {}; try { r = JSON.parse(AACar.openOnPhone(PAGE) || '{}'); } catch (e) {}
        b.textContent = r && r.ok === false ? 'פתח בטלפון: car-hub-il.vercel.app/download' : '📱 נשלחה התראה לטלפון – לחץ עליה כדי לפתוח';
      });
      $('verPhoneNote').appendChild(b);
    }
  } catch (e) {}
  window.addEventListener('online', check);
  check();
})();
