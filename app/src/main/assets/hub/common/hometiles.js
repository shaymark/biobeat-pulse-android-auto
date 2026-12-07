/* משבצות המסך הראשי (Car Hub): אילו אייקונים מוצגים בבית.
   ברירת מחדל: הכול מוצג. נשמר ב-localStorage (מפתח carhub.homeTiles) כמערך מזהים מוסתרים,
   כך שמשבצת חדשה שתתווסף בעתיד תופיע אוטומטית. משבצת «הגדרות» לעולם לא ניתנת להסתרה.
   API:  CarHubHomeTiles.catalog          -> [{id, ic, name, locked?}, ...] לפי סדר המסך
         CarHubHomeTiles.hidden()         -> מערך המזהים המוסתרים
         CarHubHomeTiles.isHidden(id)     -> true אם הוסתרה (הגדרות תמיד false)
         CarHubHomeTiles.setHidden(id,b)  -> מסתיר/מציג ומודיע לכל הדפים הפתוחים
         CarHubHomeTiles.showAll()        -> מציג הכול
         CarHubHomeTiles.apply(root?)     -> מוסיף/מסיר .hid על [data-tile]
         CarHubHomeTiles.onChange(fn)     -> fn(hidden[]) בכל שינוי (גם בסקירה כל שנייה)
   מסך הרכב ומסך הטלפון חולקים אחסון; הסנכרון כמו ב-speedlock (BroadcastChannel + storage). */
(function () {
  'use strict';
  if (window.CarHubHomeTiles) return;
  var KEY = 'carhub.homeTiles', CH = 'carhub-hometiles', SETTINGS_ID = 'settings';
  var CATALOG = [
    { id: 'poi', ic: '🧭', name: 'נקודות עניין' },
    { id: 'weather', ic: '🌤️', name: 'מזג אוויר' },
    { id: 'food', ic: '🍽️', name: 'אוכל בדרך' },
    { id: 'money', ic: '💰', name: 'כמה חסכת' },
    { id: 'recognize', ic: '📻', name: 'מה מתנגן?' },
    { id: 'karaoke', ic: '🎤', name: 'קריוקי' },
    { id: 'media', ic: '📀', name: 'מהטלפון' },
    { id: 'youtube', ic: '▶️', name: 'YouTube' },
    { id: 'mirror', ic: '🪞', name: 'שיקוף מסך' },
    { id: 'spy', ic: '🕶️', name: 'גאדג\'טים של סוכן' },
    { id: 'road', ic: '🛣️', name: 'כביש ללא קצה' },
    { id: 'tenkm', ic: '⏱️', name: 'שעון 10 ק"מ' },
    { id: 'memory', ic: '🃏', name: 'זיכרון' },
    { id: '2048', ic: '🔢', name: '2048' },
    { id: 'sushi', ic: '🍣', name: 'סושי על השולחן' },
    { id: 'tefila', ic: '🤲', name: 'תפילת הדרך' },
    { id: 'parsha', ic: '📖', name: 'פרשת השבוע' },
    { id: 'settings', ic: '⚙️', name: 'הגדרות', locked: true }
  ];
  var listeners = [], last = '', mem = null, bc = null;

  function norm(arr) {
    var out = [], seen = {};
    (Array.isArray(arr) ? arr : []).forEach(function (id) {
      id = String(id == null ? '' : id);
      if (!id || id === SETTINGS_ID || seen[id]) return;
      seen[id] = 1;
      out.push(id);
    });
    return out;
  }
  function keyOf(arr) { return norm(arr).slice().sort().join('\n'); }
  function read() {
    try {
      var v = localStorage.getItem(KEY);
      if (!v) return mem ? norm(mem) : [];
      var j = JSON.parse(v);
      if (Array.isArray(j)) return norm(j);
      if (j && Array.isArray(j.h)) return norm(j.h);
      return [];
    } catch (e) { return mem ? norm(mem) : []; }
  }
  function write(arr) {
    var h = norm(arr);
    mem = h;
    try { localStorage.setItem(KEY, JSON.stringify(h)); } catch (e) {}
    try { if (bc) bc.postMessage(h); } catch (e) {}
    check();
  }
  function fire(h) { listeners.slice().forEach(function (f) { try { f(h); } catch (e) {} }); }
  function check() {
    var h = read(), k = keyOf(h);
    if (k !== last) { last = k; fire(h); }
  }
  last = keyOf(read());
  try { if (window.BroadcastChannel) { bc = new BroadcastChannel(CH); bc.onmessage = check; } } catch (e) {}
  window.addEventListener('storage', function (e) { if (!e || e.key === KEY || e.key === null) check(); });
  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', check);
  setInterval(check, 1000);

  window.CarHubHomeTiles = {
    SETTINGS_ID: SETTINGS_ID,
    catalog: CATALOG,
    hidden: function () { return read(); },
    isHidden: function (id) { return id !== SETTINGS_ID && read().indexOf(id) >= 0; },
    setHidden: function (id, hide) {
      if (!id || id === SETTINGS_ID) return;
      var h = read(), i = h.indexOf(id);
      if (hide && i < 0) h.push(id);
      else if (!hide && i >= 0) h.splice(i, 1);
      else return;
      write(h);
    },
    showAll: function () { write([]); },
    apply: function (root) {
      (root || document).querySelectorAll('[data-tile]').forEach(function (el) {
        var id = el.getAttribute('data-tile');
        el.classList.toggle('hid', !!(id && id !== SETTINGS_ID && window.CarHubHomeTiles.isHidden(id)));
      });
    },
    onChange: function (fn) { if (typeof fn === 'function') listeners.push(fn); }
  };
})();
