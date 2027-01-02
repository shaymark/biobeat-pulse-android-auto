/* 2.54: shared «נווט» button and in-app Waze / Google Maps picker for every hub screen. */
(function () {
  'use strict';
  var css = document.createElement('style');
  css.textContent =
    '.ch-navpair{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;flex:0 0 auto;width:100%;box-sizing:border-box;margin:6px 0}' +
    '.ch-navpair.hidden{display:none!important}' +
    '.ch-navpair .ch-navbtn,.ch-navpair.ch-navpair .btn.ch-navbtn,#ch-navpicker button{display:flex!important;align-items:center;justify-content:center;' +
    'box-sizing:border-box;min-width:0;width:100%;height:auto;min-height:max(64px,10vh);padding:8px 10px;margin:0;border:0;border-radius:14px;' +
    'color:#fff;font-family:inherit;font-size:max(20px,3.4vh);font-weight:800;line-height:1.2;text-align:center;white-space:normal;' +
    'text-decoration:none;cursor:pointer;touch-action:manipulation}' +
    '.ch-navpair .ch-navbtn,.ch-navpair.ch-navpair .btn.ch-navbtn{background:#1769aa!important}' +
    '.ch-navpair .ch-navbtn:disabled{opacity:.45;cursor:default}' +
    '#ch-navpicker{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;box-sizing:border-box;' +
    'padding:12px;background:rgba(0,0,0,.72);overflow:auto;direction:rtl}' +
    '#ch-navpicker .ch-np-box{box-sizing:border-box;width:min(100%,720px);max-height:100%;overflow:auto;background:#101722;color:#fff;' +
    'border:2px solid #526078;border-radius:20px;padding:18px;box-shadow:0 12px 40px rgba(0,0,0,.6);text-align:center;outline:none}' +
    '#ch-navpicker .ch-np-title{display:block;margin:0;padding:0;color:#fff;font-size:max(22px,4vh);font-weight:800;line-height:1.25}' +
    '#ch-navpicker .ch-np-dest{margin:6px 0 0;color:#d5dce8;font-size:max(16px,2.8vh);line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '#ch-navpicker .ch-np-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:16px 0 12px}' +
    '#ch-navpicker .ch-np-options button{min-height:max(76px,14vh);font-size:max(22px,4vh)}' +
    '#ch-navpicker .ch-np-waze{background:#087fb5!important}' +
    '#ch-navpicker .ch-np-google{background:#2e7d32!important}' +
    '#ch-navpicker .ch-np-cancel{background:#394557!important}' +
    '#ch-navpicker button:focus-visible,.ch-navpair .ch-navbtn:focus-visible{outline:3px solid #ffd166;outline-offset:2px}' +
    '#ch-navpicker .ch-np-disc{margin:14px 0 0;color:#e5e7eb;font-size:max(12px,1.9vh);line-height:1.35}' +
    '@media(max-width:560px){#ch-navpicker .ch-np-options{grid-template-columns:minmax(0,1fr)}}' +
    '@media(max-height:360px){#ch-navpicker .ch-np-box{padding:10px}#ch-navpicker .ch-np-options{margin:8px 0}' +
    '#ch-navpicker button{min-height:52px;font-size:18px}}';
  (document.head || document.documentElement).appendChild(css);

  function coords(d) {
    if (!d || d.lat == null || d.lon == null || d.lat === '' || d.lon === '') return null;
    var lat = Number(d.lat), lon = Number(d.lon);
    if (!isFinite(lat) || !isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
    return { lat: lat, lon: lon };
  }
  function webUrl(app, d) {
    var c = coords(d);
    if (!c) return '#';
    return app === 'waze'
      ? 'https://waze.com/ul?ll=' + c.lat + ',' + c.lon + '&navigate=yes'
      : 'https://www.google.com/maps/dir/?api=1&destination=' + c.lat + ',' + c.lon + '&travelmode=driving';
  }
  function go(app, d) {
    var c = coords(d);
    if (!c || (app !== 'waze' && app !== 'google')) return false;
    var name = String(d.name || '');
    var a = window.AACar;
    if (a) {
      try {
        if (typeof a.navigateWith === 'function') { a.navigateWith(app, c.lat, c.lon, name); return true; }
        // Compatibility with existing app versions while the web page updates first.
        if (app === 'waze' && typeof a.navigate === 'function') { a.navigate(c.lat, c.lon, name); return true; }
        if (app === 'google' && typeof a.navigateGoogleMaps === 'function') { a.navigateGoogleMaps(c.lat, c.lon); return true; }
      } catch (e) { return false; }
      return false;
    }
    var web = webUrl(app, c);
    if (/Android/i.test(navigator.userAgent || '')) {
      var pkg = app === 'waze' ? 'com.waze' : 'com.google.android.apps.maps';
      window.location.href = 'intent://' + web.slice('https://'.length) + '#Intent;scheme=https;package=' + pkg +
        ';S.browser_fallback_url=' + encodeURIComponent(web) + ';end';
    } else {
      window.open(web, '_blank', 'noopener');
    }
    return true;
  }
  var active = null;

  function closePicker() {
    if (!active) return;
    var old = active;
    active = null;
    if (old.overlay.parentNode) old.overlay.parentNode.removeChild(old.overlay);
    try { if (old.opener && document.contains(old.opener)) old.opener.focus({ preventScroll: true }); } catch (e) {}
  }

  function make(tag, cls, text) {
    var e = document.createElement(tag);
    e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function openPicker(opener, name, choose) {
    closePicker();
    var overlay = make('div', '');
    overlay.id = 'ch-navpicker';
    overlay.setAttribute('dir', 'rtl');
    var box = make('div', 'ch-np-box');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'ch-np-title');
    box.setAttribute('tabindex', '-1');
    var heading = make('div', 'ch-np-title', 'בחר אפליקציית ניווט');
    heading.id = 'ch-np-title';
    box.appendChild(heading);
    if (name) {
      var dest = make('div', 'ch-np-dest', String(name));
      dest.setAttribute('dir', 'auto');
      box.appendChild(dest);
    }
    var state = { overlay: overlay, opener: opener };
    active = state;

    function button(cls, text, action) {
      var b = make('button', cls, text);
      b.type = 'button';
      b.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (active !== state) return;
        closePicker();
        if (action) action();
      });
      return b;
    }

    var options = make('div', 'ch-np-options');
    var waze = button('ch-np-waze', 'Waze', function () { choose('waze'); });
    var google = button('ch-np-google', 'Google Maps', function () { choose('google'); });
    waze.setAttribute('data-nav-app', 'waze');
    google.setAttribute('data-nav-app', 'google');
    options.appendChild(waze);
    options.appendChild(google);
    box.appendChild(options);
    box.appendChild(button('ch-np-cancel', 'ביטול', null));

    // The shelter screen must always show its disclaimer, including while the picker is open.
    if (location.pathname.indexOf('/shelter/') === 0) {
      var disc = document.getElementById('disclaimer');
      if (disc) box.appendChild(make('div', 'ch-np-disc', disc.textContent));
    }

    overlay.appendChild(box);
    overlay.addEventListener('click', function (e) {
      e.stopPropagation();
      if (e.target === overlay && active === state) closePicker();
    });
    (document.fullscreenElement || document.webkitFullscreenElement || document.body).appendChild(overlay);
    try { box.focus({ preventScroll: true }); } catch (e) {}
  }

  document.addEventListener('keydown', function (e) {
    if (!active) return;
    if (e.key === 'Escape' || e.key === 'Esc') {
      e.preventDefault(); e.stopPropagation(); closePicker();
    } else if (e.key === 'Tab') {
      var bs = Array.prototype.slice.call(active.overlay.querySelectorAll('button'));
      var i = bs.indexOf(document.activeElement);
      var n = e.shiftKey ? (i <= 0 ? bs.length - 1 : i - 1) : (i < 0 || i === bs.length - 1 ? 0 : i + 1);
      e.preventDefault();
      bs[n].focus();
    }
  }, true);
  window.addEventListener('pagehide', closePicker);
  window.addEventListener('popstate', closePicker);

  function ask(d, opener) {
    if (!coords(d)) return false;
    var snapshot = { lat: Number(d.lat), lon: Number(d.lon), name: String(d.name || '') };
    openPicker(opener, snapshot.name, function (app) { if (!go(app, snapshot)) unavailable(); });
    return true;
  }

  function unavailable() {
    var old = document.getElementById('ch-nav-unavailable');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var m = make('div', '', 'לא ניתן לפתוח את הניווט שנבחר. יש לעדכן את Car Hub או לבחור באפשרות הניווט השנייה.');
    m.id = 'ch-nav-unavailable';
    m.setAttribute('role', 'alert');
    m.style.cssText = 'position:fixed;z-index:2147483001;top:12px;left:12px;right:12px;padding:16px;border-radius:12px;' +
      'background:#101722;color:#fff;border:2px solid #ffd166;font-size:18px;text-align:center;direction:rtl';
    (document.fullscreenElement || document.body).appendChild(m);
    m.addEventListener('click', function () { if (m.parentNode) m.parentNode.removeChild(m); });
    setTimeout(function () { if (m.parentNode) m.parentNode.removeChild(m); }, 6000);
  }

  function bind(el, getDest) {
    el.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (el.disabled) return;
      ask(getDest(), el);
    });
  }
  window.CarNav = { go: go, ask: ask, bind: bind, choose: openPicker, unavailable: unavailable, webUrl: webUrl, valid: function (d) { return !!coords(d); } };
})();
