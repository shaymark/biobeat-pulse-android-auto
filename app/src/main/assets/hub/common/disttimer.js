/* «טיימר מרחק» (2.31) בכל הדפים: תווית קטנה עם הק"מ שנשארו (לחיצה פותחת את הטיימר) והודעת «הגעת!» על המסך.
   הספירה עצמה באפליקציה (AACar.dtState); בדפדפן / גרסה ישנה – לא מוצג כלום.
   API: CarHubDist.state() · CarHubDist.refresh() */
(function () {
  'use strict';
  if (window.CarHubDist) return;
  var B = window.AACar;
  if (!B || typeof B.dtState !== 'function') { window.CarHubDist = { state: function () { return {}; }, refresh: function () {} }; return; }
  var onPage = /^\/disttimer\/?/.test(location.pathname), st = {}, pill = null, ov = null, ACK = 'carhub.dtAck';
  var css = '#dtPill{position:fixed;z-index:9998;bottom:2vh;left:2vw;background:rgba(20,27,42,.92);color:#fff;border:.3vh solid #3a7bfd;' +
    'border-radius:4vh;font:800 3.6vh system-ui,Arial,sans-serif;padding:1vh 2.4vh;direction:rtl;box-shadow:0 1vh 3vh rgba(0,0,0,.5);cursor:pointer}' +
    '#dtPill.p{border-color:#b7791f}#dtPill[hidden]{display:none}' +
    '#dtOv{position:fixed;inset:0;z-index:9999;background:rgba(5,40,20,.94);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4vh;direction:rtl;text-align:center;color:#fff;font-family:system-ui,Arial,sans-serif}' +
    '#dtOv b{font-size:12vh}#dtOv p{font-size:5vh;font-weight:700;padding:0 4vw}#dtOv div{display:flex;gap:3vw}' +
    '#dtOv button{font:800 5vh system-ui,Arial,sans-serif;border:0;border-radius:3vh;padding:2.5vh 6vh;min-height:13vh;color:#fff;background:#1f8a4c}#dtOv button+button{background:#7a2330}';
  function parse(j) { try { return JSON.parse(j || '{}') || {}; } catch (e) { return {}; } }
  function ack() { try { return localStorage.getItem(ACK) || ''; } catch (e) { return ''; } }
  function setAck(v) { try { localStorage.setItem(ACK, String(v)); } catch (e) {} }
  function mk() {
    var s = document.createElement('style'); s.textContent = css; document.head.appendChild(s);
    pill = document.createElement('div'); pill.id = 'dtPill'; pill.hidden = true;
    pill.onclick = function () { location.href = '/disttimer/'; };
    document.body.appendChild(pill);
  }
  function overlay(show) {
    if (show && !ov) {
      ov = document.createElement('div'); ov.id = 'dtOv';
      ov.innerHTML = '<b>🏁 הגעת!</b><p>סיימת את המרחק שהגדרת (' + (st.targetKm ? (Math.round(st.targetKm * 10) / 10) : '') + ' ק"מ)</p><div><button id="dtOk">אישור</button><button id="dtRs">⟲ איפוס</button></div>';
      document.body.appendChild(ov);
      document.getElementById('dtOk').onclick = function () { setAck(st.doneAt); overlay(false); };
      document.getElementById('dtRs').onclick = function () { setAck(st.doneAt); try { B.dtReset(); } catch (e) {} overlay(false); refresh(); };
    } else if (!show && ov) { ov.remove(); ov = null; }
  }
  function refresh() {
    try { st = parse(B.dtState()); } catch (e) { return; }
    apply();
  }
  function apply() {
    if (!pill) return;
    var show = !onPage && st.active && !st.done;
    pill.hidden = !show;
    if (show) { pill.textContent = '📏 ' + (st.remainingTxt || '') + ' ק"מ' + (st.running ? '' : ' ⏸'); pill.className = st.running ? '' : 'p'; }
    overlay(!!(st.done && st.doneAt && String(st.doneAt) !== ack()));
  }
  window.CarHubDist = { state: function () { return st; }, refresh: refresh };
  // 2.32: native push (window.__aaDt) + a self-rescheduling backup poll that restarts on focus / visibility / touch
  var prev = window.__aaDt;
  window.__aaDt = function (j) { try { if (prev) prev(j); st = typeof j === 'string' ? parse(j) : (j || {}); apply(); } catch (e) {} };
  var timer = 0;
  function loop() { clearTimeout(timer); try { refresh(); } catch (e) {} timer = setTimeout(loop, 1000); }
  function go() {
    mk(); loop();
    ['visibilitychange', 'focus', 'pageshow', 'touchstart'].forEach(function (ev) { window.addEventListener(ev, function () { refresh(); }, true); });
  }
  if (document.body) go(); else document.addEventListener('DOMContentLoaded', go);
})();
