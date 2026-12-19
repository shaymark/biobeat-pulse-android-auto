/* 2.39 / 2.44: «⬅️ כפתור «חזרה» במסך מלא» – Settings toggle for the native Android Auto Back button in fullscreen.
   Stored natively (SharedPreferences), default ON (since v2.44). Needs the app's AACar.fsBackEnabled / setFsBackEnabled (v2.39+). */
(function () {
  'use strict';
  var B = window.AACar;
  var sw = document.getElementById('fbSw'), st = document.getElementById('fbState'), noApp = document.getElementById('fbNoApp');
  if (!sw || !st) return;
  var hasNative = !!(B && typeof B.fsBackEnabled === 'function' && typeof B.setFsBackEnabled === 'function');
  function paint() {
    if (!hasNative) {
      sw.classList.remove('on');
      sw.setAttribute('aria-checked', 'false');
      sw.disabled = true;
      sw.style.opacity = '.4';
      st.textContent = 'דורש גרסה 2.39+';
      st.classList.add('off');
      if (noApp) noApp.classList.remove('hidden');
      return;
    }
    if (noApp) noApp.classList.add('hidden');
    sw.disabled = false;
    sw.style.opacity = '';
    var on = true;
    try { on = !!B.fsBackEnabled(); } catch (e) {}
    sw.classList.toggle('on', on);
    sw.setAttribute('aria-checked', on ? 'true' : 'false');
    st.textContent = on ? 'מוצג במסך מלא' : 'כבוי';
    st.classList.toggle('off', !on);
  }
  sw.addEventListener('click', function () {
    if (!hasNative) return;
    var cur = true;
    try { cur = !!B.fsBackEnabled(); } catch (e) {}
    try { B.setFsBackEnabled(!cur); } catch (e) {}
    paint();
  });
  paint();
  if (hasNative) setInterval(paint, 3000);
})();
