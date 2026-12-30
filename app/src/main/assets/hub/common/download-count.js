/* Car Hub – anonymous APK download count (download page only).
 * On a click on an APK link, sends ONE Mixpanel event "apk_download" (EU host, ip=0 → no IP geolocation).
 *  - No cookies, no stored id: a fresh random distinct_id per event, no $device_id → events can't be linked to
 *    each other or to a person, and it is sent only after the user agreed to analytics.
 *  - Coarse properties only: app_version (from the versioned APK file name on the page), page path, referrer domain.
 *  - navigator.sendBeacon (fetch keepalive as fallback); never blocks, delays or cancels the download; errors ignored.
 *  - The Mixpanel part is fully inert while MP_TOKEN (common/analytics-config.js) is empty.
 *
 * Public download counter (Abacus, https://abacus.jasoncameron.dev – free, no account/key), shown on /download as
 * «⬇ 123 הורדות» in the small line under the main download button. Works independently of MP_TOKEN.
 *  - Page load: GET /get/carhub-shaymark/apk-downloads (3 s timeout). Hidden if it fails, times out or returns junk.
 *  - APK link click: GET /hit/... with keepalive (Abacus answers GET only; POST → 308). One increment per click event.
 *  - The service sees the visitor's IP like any HTTP request; it stores only the total number.
 */
(function () {
  "use strict";
  var CFG = window.CARHUB_ANALYTICS_CONFIG || {};
  var MP = String(CFG.MP_TOKEN || ""), HOST = String(CFG.MP_HOST || "https://api-eu.mixpanel.com");
  var APK = /\/download\/[^\/?#]+\.apk(?:[?#]|$)/i;

  function rnd() {
    var a = new Uint8Array(16);
    try { crypto.getRandomValues(a); } catch (e) { for (var i = 0; i < 16; i++) a[i] = Math.random() * 256 | 0; }
    return "dl-" + Array.prototype.map.call(a, function (x) { return (x + 256).toString(16).slice(1); }).join("");
  }
  function appVersion() {
    try {
      var a = document.querySelector('a[href*="/download/CarHub-v"]');
      var m = a && (a.getAttribute("href") || "").match(/CarHub-v([0-9]+(?:\.[0-9]+)*)\.apk/i);
      if (m) return m[1];
      var t = (document.querySelector(".meta") || {}).textContent || "";
      m = t.match(/גרסה\s+([0-9]+(?:\.[0-9]+)*)/);
      return m ? m[1] : "";
    } catch (e) { return ""; }
  }
  function refDomain() {
    try { return document.referrer ? new URL(document.referrer).hostname.slice(0, 64) : ""; } catch (e) { return ""; }
  }
  function payload() {
    var p = { token: MP, distinct_id: rnd(), time: Date.now(), $insert_id: rnd().slice(3, 19), mp_lib: "carhub-download",
              page: location.pathname || "/download/" };
    var v = appVersion(); if (v) p.app_version = v;
    var r = refDomain(); if (r && r !== location.hostname) p.referrer_domain = r;
    return "data=" + encodeURIComponent(JSON.stringify([{ event: "apk_download", properties: p }]));
  }
  function consented() {
    try {
      var B = window.AACar, c = "";
      if (B && typeof B.anConsent === "function") { try { c = String(B.anConsent() || ""); } catch (e) {} }
      if (!c) c = localStorage.getItem("carhub.analytics") || "";
      return c === "1";
    } catch (e) { return false; }
  }
  function send() {
    if (!MP || !consented()) return;   // Mixpanel only with a token and after consent
    try {
      var url = HOST + "/track?ip=0", body = payload();
      if (navigator.sendBeacon) {
        try { if (navigator.sendBeacon(url, new Blob([body], { type: "application/x-www-form-urlencoded" }))) return; } catch (e) {}
      }
      if (window.fetch) fetch(url, { method: "POST", body: body, keepalive: true, headers: { "Content-Type": "application/x-www-form-urlencoded" } }).catch(function () {});
    } catch (e) {}
  }
  function onClick(ev) {
    try {
      var a = ev.target && ev.target.closest ? ev.target.closest("a[href]") : null;
      if (!a) return;
      if (ev.type === "auxclick" && ev.button !== 1) return;
      var href = a.getAttribute("href") || "";
      var path = href; try { path = new URL(a.href, location.href).pathname; } catch (e) {}
      if (!APK.test(path)) return;
      if (counted.has(ev)) return;   // same click event seen twice → count once
      counted.add(ev);
      send();
      bump();
    } catch (e) {}
  }
  var counted = typeof WeakSet === "function" ? new WeakSet() : { has: function () { return false; }, add: function () {} };

  // ---------- public counter (Abacus) ----------
  var C_BASE = "https://abacus.jasoncameron.dev", C_NS = "carhub-shaymark", C_KEY = "apk-downloads", C_TIMEOUT = 3000;
  var shownCount = null;
  function num(j) {
    if (!j || typeof j !== "object" || typeof j.value !== "number") return null;
    var v = j.value;
    return isFinite(v) && v >= 0 && Math.floor(v) === v && v < 1e12 ? v : null;
  }
  function req(kind) {
    var url = C_BASE + "/" + kind + "/" + C_NS + "/" + C_KEY, ctl = null, t = 0;
    try { if (window.AbortController) { ctl = new AbortController(); t = setTimeout(function () { ctl.abort(); }, C_TIMEOUT); } } catch (e) {}
    if (!window.fetch) return Promise.resolve(null);
    return fetch(url, { method: "GET", keepalive: kind === "hit", cache: "no-store", signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.ok ? r.json() : (r.status === 404 && kind === "get" ? { value: 0 } : null); })
      .then(function (j) { clearTimeout(t); return num(j); })
      .catch(function () { clearTimeout(t); return null; });
  }
  function slot() { return document.getElementById("dlCount"); }
  function render(v) {
    var el = slot(); if (!el) return;
    if (v == null) { if (shownCount == null) { el.hidden = true; el.textContent = ""; } return; }
    if (shownCount != null && v < shownCount) v = shownCount;   // never go backwards on screen
    shownCount = v;
    el.textContent = "⬇ " + v.toLocaleString("he-IL") + (v === 1 ? " הורדה" : " הורדות");
    el.hidden = false;
  }
  function bump() {
    req("hit").then(function (v) { if (v != null) render(v); });
  }
  function load() { req("get").then(render); }

  document.addEventListener("click", onClick, true);
  document.addEventListener("auxclick", onClick, true);   // middle click → new tab
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", load); else load();
  window.CarHubDownloadCount = { refresh: load };
})();
