/* 2.52: באנר התרעת פיקוד העורף במסך הבית (רק אם המשתמש הפעיל את הבדיקה באפליקציה). לחיצה פותחת את «המקלט הקרוב».
   אינו תחליף להתרעות הרשמיות של פיקוד העורף. */
(function () {
  'use strict';
  if (!window.AACar || typeof AACar.orefState !== 'function') return;
  var el = null;
  function ensure() {
    if (el) return el;
    el = document.createElement('div');
    el.id = 'shelterAlert';
    el.setAttribute('role', 'alert');
    el.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147483000;background:#b3121b;color:#fff;border-bottom:4px solid #ffd166;padding:1.2vh 2vw;font:700 2.6vh system-ui,sans-serif;text-align:center;cursor:pointer;display:none';
    el.addEventListener('click', function () { location.href = '/shelter/?alert=1'; });
    document.body.appendChild(el);
    return el;
  }
  function tick() {
    var st;
    try { st = JSON.parse(AACar.orefState() || '{}'); } catch (e) { return; }
    var a = st.enabled && st.alert && st.alert.active ? st.alert : null;
    var e = ensure();
    if (!a) { e.style.display = 'none'; return; }
    e.innerHTML = '';
    var t = document.createElement('div'); t.textContent = '🚨 ' + (a.title || 'התרעת פיקוד העורף') + (a.areas && a.areas.length ? ' – ' + a.areas.slice(0, 6).join(', ') : '') + ' · לחצו למקלט הקרוב';
    var d = document.createElement('div'); d.style.cssText = 'font-weight:400;font-size:1.8vh;margin-top:.3vh';
    d.textContent = 'יש לפעול לפי הנחיות פיקוד העורף. המידע על המקלטים נאסף ממקורות פתוחים, עשוי להיות חלקי או לא מעודכן, והאפליקציה אינה אחראית לנכונותו.';
    e.appendChild(t); e.appendChild(d);
    e.style.display = 'block';
  }
  window.__aaOref = tick;
  setInterval(tick, 5000);
  tick();
})();
