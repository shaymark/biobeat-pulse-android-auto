/* Car Hub – «יש גרסה חדשה» (update-available notice on the home screen).
 * When the installed app (AACar.appVersion(), since app 2.8) is older than the newest APK published on the site
 * (/api/app-version, network only – /api/ is never served from the app's offline cache), shows a Hebrew card once:
 *   «יש גרסה חדשה של האפליקציה» + every change from the versions after the installed one up to the newest.
 * Once per newest version: the shown version is remembered in localStorage (carhub.updateSeen). A newer published
 * version shows the notice again, once. Offline / error / not inside the app / already up to date: nothing is shown.
 * «📱 פתח את האתר בטלפון»: app 2.34+ has AACar.openOnPhone(url) → the phone gets a notification that opens the
 *   download page in the phone's browser (on the phone screen of the app the browser opens directly).
 *   Older apps can't open the phone's browser: the card shows the site address to open on the phone instead.
 * «⬇ הורדה במסך הזה» (only on the phone screen of the app, AACar.anSurface()==='phone'): opens /download/ in the app.
 * API (tests): CarHubUpdate.check(), .cmp(a,b), .pending(installed, data, seen), .KEY
 */
(function () {
  'use strict';
  if (window.CarHubUpdate) return;
  var KEY = 'carhub.updateSeen', URL_API = '/api/app-version', PAGE = 'https://car-hub-il.vercel.app/download/';
  var TIMEOUT = 6000;

  function cmp(a, b) {
    var x = String(a || '').replace(/^v/i, '').split('.'), y = String(b || '').replace(/^v/i, '').split('.');
    for (var i = 0; i < Math.max(x.length, y.length); i++) {
      var p = parseInt(x[i], 10) || 0, q = parseInt(y[i], 10) || 0;
      if (p !== q) return p < q ? -1 : 1;
    }
    return 0;
  }
  function valid(v) { return /^\d+(\.\d+){0,3}$/.test(String(v || '').replace(/^v/i, '')); }
  function seen() { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } }
  function markSeen(v) { try { localStorage.setItem(KEY, v); } catch (e) {} }

  /** Versions to list: newer than installed, up to latest, newest first. */
  function pending(installed, data, seenV) {
    if (!data || !valid(data.latest) || !valid(installed)) return null;
    var latest = String(data.latest);
    if (cmp(installed, latest) >= 0) return null;
    if (seenV && valid(seenV) && cmp(seenV, latest) >= 0) return null;
    var list = (data.versions || []).filter(function (e) {
      return e && valid(e.v) && cmp(e.v, installed) > 0 && cmp(e.v, latest) <= 0;
    }).sort(function (a, b) { return cmp(b.v, a.v); });
    return { installed: String(installed), latest: latest, versions: list, page: data.page || PAGE };
  }

  function installedVersion() {
    try {
      var B = window.AACar;
      if (!B || typeof B.appVersion !== 'function') return '';
      var v = String(B.appVersion() || '').trim();
      return valid(v) ? v : '';
    } catch (e) { return ''; }
  }
  function surface() { try { return window.AACar && AACar.anSurface ? AACar.anSurface() : ''; } catch (e) { return ''; } }
  function canOpenPhone() { try { return !!(window.AACar && typeof AACar.openOnPhone === 'function'); } catch (e) { return false; } }

  function el(tag, css, text) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (text != null) e.textContent = text; return e; }

  function show(p) {
    if (document.getElementById('cuOverlay')) return;
    var ov = el('div', 'position:fixed;inset:0;z-index:90;background:rgba(3,6,12,.78);display:flex;align-items:center;justify-content:center;padding:2.5vh 3vw;box-sizing:border-box;direction:rtl;font-family:system-ui,Arial,sans-serif');
    ov.id = 'cuOverlay'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
    var card = el('div', 'background:#141c2b;color:#fff;border:.3vh solid #3b82f6;border-radius:3vh;max-width:150vh;width:100%;max-height:100%;display:flex;flex-direction:column;box-shadow:0 2vh 6vh rgba(0,0,0,.6);overflow:hidden');
    var head = el('div', 'padding:2.2vh 3.2vh 1.2vh');
    head.appendChild(el('div', 'font-size:4.6vh;font-weight:900;line-height:1.2', '🆕 יש גרסה חדשה של האפליקציה'));
    head.appendChild(el('div', 'font-size:3.2vh;opacity:.85;margin-top:.6vh', 'מותקנת אצלך גרסה ' + p.installed + ' · באתר כבר יש גרסה ' + p.latest));
    card.appendChild(head);
    var body = el('div', 'overflow-y:auto;-webkit-overflow-scrolling:touch;padding:.4vh 3.2vh 1vh;flex:1 1 auto;min-height:0');
    body.id = 'cuList';
    body.appendChild(el('div', 'font-size:3.4vh;font-weight:800;margin:.4vh 0 1vh', 'מה השתנה מגרסה ' + p.installed + ' ועד גרסה ' + p.latest + ':'));
    if (!p.versions.length) body.appendChild(el('div', 'font-size:3.2vh;opacity:.85', 'פרטי השינויים מופיעים בדף ההורדה באתר.'));
    p.versions.forEach(function (v) {
      var h = el('div', 'font-size:3.5vh;font-weight:800;color:#8fc1ff;margin:1.4vh 0 .4vh', 'גרסה ' + v.v);
      body.appendChild(h);
      var ul = el('ul', 'margin:0;padding:0 3.4vh 0 0;font-size:3.2vh;line-height:1.35');
      (v.changes || []).forEach(function (c) { ul.appendChild(el('li', 'margin:.3vh 0', String(c))); });
      body.appendChild(ul);
    });
    card.appendChild(body);
    var foot = el('div', 'padding:1.4vh 3.2vh 2.2vh;border-top:.15vh solid #2a3650');
    var msg = el('div', 'font-size:3vh;line-height:1.35;margin-bottom:1.2vh;display:none'); msg.id = 'cuMsg';
    foot.appendChild(msg);
    var row = el('div', 'display:flex;gap:1.6vh;flex-wrap:wrap;align-items:center');
    function btn(id, text, bg) { var b = el('button', 'font:800 3.4vh system-ui,Arial,sans-serif;color:#fff;background:' + bg + ';border:0;border-radius:2.2vh;padding:1.6vh 3vh;min-height:9vh;flex:1 1 auto', text); b.type = 'button'; b.id = id; return b; }
    function say(t) { msg.textContent = t; msg.style.display = 'block'; }
    var onPhone = surface() === 'phone';
    if (canOpenPhone()) {
      var bp = btn('cuPhone', '📱 פתח את האתר בטלפון', '#1f6feb');
      bp.onclick = function () {
        var r = {};
        try { r = JSON.parse(AACar.openOnPhone(p.page) || '{}'); } catch (e) { r = {}; }
        if (r.how === 'browser') say('דף ההורדה נפתח בדפדפן של הטלפון.');
        else if (r.notif) say('📲 נשלחה לטלפון התראה «Car Hub – יש גרסה חדשה». לחצו עליה בטלפון כדי לפתוח את דף ההורדה בדפדפן.');
        else say('לא הצלחתי לשלוח לטלפון. פתחו בטלפון את הדפדפן והקלידו: car-hub-il.vercel.app/download');
      };
      row.appendChild(bp);
    } else if (onPhone) {
      var bd = btn('cuDl', '⬇ לדף ההורדה', '#1f6feb');
      bd.onclick = function () { location.href = '/download/'; };
      row.appendChild(bd);
    }
    var bc = btn('cuClose', 'סגור', '#2a303d');
    bc.onclick = function () { ov.parentNode && ov.parentNode.removeChild(ov); };
    row.appendChild(bc);
    foot.appendChild(row);
    if (!canOpenPhone()) foot.appendChild(el('div', 'font-size:2.9vh;opacity:.85;margin-top:1.2vh', 'להורדה: פתחו בטלפון את הדפדפן והקלידו car-hub-il.vercel.app/download'));
    card.appendChild(foot);
    ov.appendChild(card);
    document.body.appendChild(ov);
    markSeen(p.latest);   // shown once for this newest version
  }

  function fetchData() {
    return new Promise(function (resolve) {
      if (!window.fetch) return resolve(null);
      var done = false, ctl = typeof AbortController === 'function' ? new AbortController() : null;
      var t = setTimeout(function () { if (!done) { done = true; try { ctl && ctl.abort(); } catch (e) {} resolve(null); } }, TIMEOUT);
      var opt = { cache: 'no-store', credentials: 'omit' }; if (ctl) opt.signal = ctl.signal;
      fetch(URL_API + '?t=' + Date.now(), opt).then(function (r) {
        if (!r.ok) throw new Error('http ' + r.status);
        return r.json();
      }).then(function (j) { if (!done) { done = true; clearTimeout(t); resolve(j); } },
              function () { if (!done) { done = true; clearTimeout(t); resolve(null); } });
    });
  }

  var running = false;
  function check() {
    var inst = installedVersion();
    if (!inst || running || document.getElementById('cuOverlay')) return Promise.resolve(null);
    running = true;
    return fetchData().then(function (data) {
      running = false;
      var p = pending(inst, data, seen());
      if (p && navigator.onLine !== false) show(p);
      return p;
    }, function () { running = false; return null; });
  }

  window.CarHubUpdate = { check: check, cmp: cmp, pending: pending, KEY: KEY };
  function start() { setTimeout(check, 800); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  // back online later: try again (still once per newest version)
  window.addEventListener('online', function () { setTimeout(check, 1500); });
})();
