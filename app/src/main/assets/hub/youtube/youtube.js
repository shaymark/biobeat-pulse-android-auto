/* יוטיוב בכוננית: חיפוש (/api/yt-search, עם גיבוי ישיר ל-Invidious), נגן מוטמע (YouTube IFrame API),
   נעילה בנסיעה: מעל 30 קמ"ש הווידאו מוסתר (השמע ממשיך) וגם החיפוש/התוצאות מוסתרים.
   מהירות: window.__aaLoc / אירוע carlocation / __carLocation (שדה speed במ'/ש' או נגזר מהמיקום), גיבוי navigator.geolocation,
   הדגמה: ?sim=stop (עומד) / ?sim=fast (62 קמ"ש); ?q=חיפוש ו-?v=מזהה&t=כותרת לפתיחה אוטומטית.
   הקלט מהמסך ברכב הוא click בלבד, ולכן יש מקלדת עברית/אנגלית על המסך.
   מסך מלא: כפתור ⛶ (בלי הקשה כפולה). CSS על #watch, בלי requestFullscreen.
   נעילת הנסיעה נשארת גם במסך מלא. Back יוצא קודם ממסך מלא.
   חשבון (אופציונלי): /api/yt-acct – התחברות Device Flow (קוד + google.com/device), מנויים / רשימות / אהבתי. בלי משתני הסביבה בשרת: «בקרוב». */
(function () {
  'use strict';
  var LOCK_KMH = 30, UNLOCK_KMH = 25, UNLOCK_HOLD_MS = 6000, FRESH_MS = 10000;
  var SL = window.CarHubSpeedLock || { enabled: function () { return true; }, onChange: function () {} };   // /common/speedlock.js: «נעילת נסיעה» (הגדרות)
  var $ = function (id) { return document.getElementById(id); };
  var Q = new URLSearchParams(location.search);
  var sim = Q.get('sim'); if (sim && !/^(stop|fast)$/.test(sim)) sim = 'stop';
  var LS = 'bb_yt_v1';
  var H = (function () { try { var h = JSON.parse(localStorage.getItem(LS) || '{}'); return { q: h.q || [], v: h.v || [] }; } catch (e) { return { q: [], v: [] }; } })();
  function saveH() { try { localStorage.setItem(LS, JSON.stringify(H)); } catch (e) {} }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  var QUICK = ['מוזיקה ישראלית', 'חדשות', 'פודקאסט', 'מתכונים', 'בדיחות', 'סרטון לילדים', 'שירי רכב', 'כדורגל'];

  // ---------- state ----------
  var view = 'home';              // home | kbd | results
  var query = '', typed = '', lang = 'he';
  var items = [], status = 'idle', errMsg = '';   // idle | loading | ok | err
  var queue = [], qi = -1, cur = null;
  var locked = false, belowSince = null;
  var acc = { enabled: null, signedIn: false, name: '', cid: '', email: '', denied: false, at: 0 };            // מצב החשבון (מהשרת)
  var A = { sec: '', items: [], next: '', pid: '', ptitle: '', status: 'idle', err: '', plist: [], more: false };
  var login = { st: 'idle', code: '', url: '', dc: '', interval: 5, until: 0, timer: null, msg: '', errs: 0 };
  var acctDepth = 0, outArm = 0;
  // אופליין: navigator.onLine=false או כשל רשת. הודעה ידידותית ושחזור אוטומטי כשהחיבור חוזר.
  function offline() { return navigator.onLine === false; }
  var netErr = false, perrNet = false;
  (function () { var st = document.createElement('style'); st.textContent = '.offnote{max-width:min(96vw,1400px);margin:0 auto 2.4vh;padding:1.8vh 3vh;border-radius:2.4vh;background:#2a2410;border:.3vh solid #6b5a1a;color:#ffe08a;font-size:3vh;font-weight:800;text-align:center;line-height:1.3}'; document.head.appendChild(st); })();
  function offNote() { return offline() ? '<div class="offnote">📡 אין חיבור לאינטרנט – יוטיוב צריך אינטרנט. הכול יחזור לעבוד לבד כשהחיבור יחזור</div>' : ''; }

  // ---------- speed ----------
  var kmh = null, rawKmh = null, lastFresh = 0, lastTime = null, prev = null, lastNative = 0, src = null;
  function hav(a1, o1, a2, o2) {
    var R = 6371000, r = Math.PI / 180, dA = (a2 - a1) * r, dO = (o2 - o1) * r;
    var h = Math.sin(dA / 2) * Math.sin(dA / 2) + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin(dO / 2) * Math.sin(dO / 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function feed(v, from) {      // v in km/h, fresh reading
    v = Math.max(0, Math.min(250, v)); if (v < 2) v = 0;
    rawKmh = v;
    kmh = kmh == null ? v : (v >= (kmh || 0) ? v * 0.7 + kmh * 0.3 : v * 0.45 + kmh * 0.55);   // up fast, down a bit slower
    lastFresh = Date.now(); src = from;
    evalLock();
  }
  function onFix(f, from) {
    if (!f || !isFinite(+f.lat) || !isFinite(+f.lon)) return;
    if (sim) return;
    if (from === 'browser' && Date.now() - lastNative < 5000) return;
    if (from === 'car' || from === 'phone') lastNative = Date.now();
    if (f.stale || (f.time && f.time === lastTime)) { return; }   // keep-alive re-send is not a new reading
    lastTime = f.time || null;
    var now = Date.now(), v = null;
    if (f.speed != null && isFinite(+f.speed) && +f.speed >= 0) v = +f.speed * 3.6;
    else if (prev && (+f.acc || 0) < 60) {
      var dt = (now - prev.t) / 1000;
      if (dt >= 0.8 && dt < 15) v = hav(prev.lat, prev.lon, +f.lat, +f.lon) / dt * 3.6;
    }
    prev = { lat: +f.lat, lon: +f.lon, t: now };
    if (v != null) feed(v, from);
  }
  window.__aaLoc = function (f) { onFix(f, f && f.src === 'car' ? 'car' : 'phone'); };
  window.addEventListener('carlocation', function (e) { if (e.detail) window.__aaLoc(e.detail); });
  if (window.__carLocation) window.__aaLoc(window.__carLocation);
  var watchId = null;
  function startBrowserGps() {
    if (watchId != null || !navigator.geolocation || sim) return;
    try {
      watchId = navigator.geolocation.watchPosition(function (p) {
        onFix({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, speed: p.coords.speed, time: p.timestamp }, 'browser');
      }, function () {}, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
    } catch (e) {}
  }
  setTimeout(function () { if (Date.now() - lastNative > 3000 && !sim) startBrowserGps(); }, 1500);

  function speedKnown() { return sim || kmh != null; }
  function fresh() { return sim || Date.now() - lastFresh < FRESH_MS; }

  // Lock: immediately when speed > 30. Unlock: smoothed <= 25, or 25..30 held for UNLOCK_HOLD_MS. Only on fresh data (GPS loss keeps the lock).
  function evalLock() {
    if (!SL.enabled()) { if (locked) { locked = false; belowSince = null; applyLock(); } paintChip(); return; }   // הנעילה כבויה בהגדרות
    var now = Date.now(), was = locked;
    if (kmh != null) {
      var hi = Math.max(kmh, rawKmh || 0);
      if (hi > LOCK_KMH) { locked = true; belowSince = null; }
      else if (locked && fresh()) {
        if (kmh <= UNLOCK_KMH) { locked = false; belowSince = null; }
        else { if (belowSince == null) belowSince = now; if (now - belowSince >= UNLOCK_HOLD_MS) { locked = false; belowSince = null; } }
      }
    }
    if (locked !== was) applyLock();
    paintChip();
  }
  function setChip(cls, t) { if (!SL.enabled()) t += ' · 🔓 ללא נעילה'; var c = $('spd'); if (c.className !== 'chip ' + cls) c.className = 'chip ' + cls; if (c.textContent !== t) c.textContent = t; }
  function paintChip() {
    if (sim) { setChip('sim', 'הדגמה · ' + Math.round(kmh == null ? 0 : kmh) + ' קמ"ש'); return; }
    if (kmh == null) { setChip('', 'מהירות לא ידועה'); return; }
    if (!fresh()) { setChip(locked ? 'lock' : '', locked ? 'נעול · אין אות GPS' : 'אין אות GPS'); return; }
    setChip(locked ? 'lock' : 'ok', Math.round(kmh) + ' קמ"ש' + (locked ? ' · נעול' : ''));
  }
  function simSync() { var want = sim === 'fast' && SL.enabled(); if (want !== locked) { locked = want; applyLock(); } paintChip(); }
  setInterval(function () { if (!sim) evalLock(); else simSync(); }, 1000);
  SL.onChange(function () { if (!sim) evalLock(); else simSync(); });

  function applyLock() {
    document.body.classList.toggle('locked', locked);
    if (locked && view === 'kbd') { view = query ? 'results' : 'home'; typed = ''; setTyping(false); }
    if (locked && voiceOn) voiceCancel();   // 2.51: נסיעה עוצרת חיפוש קולי
    if (locked) { try { window.scrollTo(0, 0); } catch (e) {} if (login.st === 'code' || login.st === 'starting') { stopLogin(); login.st = 'err'; login.msg = 'ההתחברות הופסקה בנסיעה'; } }
    $('cover').classList.toggle('hidden', !(locked && cur));
    $('lockMsg').classList.toggle('hidden', !(locked && !cur));
    $('watch').classList.toggle('hidden', !cur);
    renderAll();
  }

  // ---------- persistence ----------
  function pushQ(q) { H.q = [q].concat(H.q.filter(function (x) { return x !== q; })).slice(0, 8); saveH(); }
  function pushV(v) { H.v = [{ id: v.id, t: v.t, c: v.c, d: v.d }].concat(H.v.filter(function (x) { return x.id !== v.id; })).slice(0, 12); saveH(); }

  // ---------- rendering ----------
  function cardHtml(v, i, from) {
    return '<button class="card' + (cur && cur.id === v.id ? ' now' : '') + '" type="button" data-i="' + i + '" data-from="' + from + '">' +
      '<div class="th"><img loading="lazy" alt="" src="https://i.ytimg.com/vi/' + esc(v.id) + '/mqdefault.jpg">' + (v.d ? '<em>' + esc(v.d) + '</em>' : '') + '</div>' +
      '<div class="tx"><b>' + esc(v.t) + '</b><span>' + esc(v.c || '') + '</span><span>' + esc([v.v, v.p].filter(Boolean).join(' · ')) + '</span></div></button>';
  }
  // כפתור «🗑️ נקה» בכותרת של «נצפו לאחרונה» / «חיפושים אחרונים» (מוצג רק כשיש פריטים)
  function secHead(title, kind) { return '<div class="sechead"><div class="sec">' + title + '</div><button class="clrbtn" type="button" data-clr="' + kind + '" aria-label="נקה ' + title + '">🗑️ נקה</button></div>'; }
  function chipsHtml(arr, kind) { return arr.map(function (t, i) { return '<button class="cp" type="button" data-' + kind + '="' + i + '">' + esc(t) + '</button>'; }).join(''); }
  var lists = { quick: QUICK };
  function renderMain() {
    var m = $('main'), h = '';
    if (view === 'acct') { m.innerHTML = acctHtml(); return; }
    if (view === 'results' || (view === 'home' && status !== 'idle' && query)) {
      h += offNote() + acctBlock();
      h += '<div class="sec">תוצאות עבור «' + esc(query) + '»</div>';
      if (status === 'loading') h += '<div class="state"><div class="spin"></div><br>מחפש…</div>';
      else if (status === 'err') h += '<div class="state">' + esc(errMsg || 'החיפוש נכשל') + '<small>' + (netErr ? 'החיפוש יתחדש לבד כשהחיבור יחזור' : 'בדוק חיבור אינטרנט בטלפון ונסה שוב') + '</small><br><button class="btn" type="button" id="retryBtn">נסה שוב ↻</button></div>';
      else if (!items.length) h += '<div class="state">לא נמצאו סרטונים<small>נסה מילים אחרות</small></div>';
      else h += '<div class="cards">' + items.map(function (v, i) { return cardHtml(v, i, 'r'); }).join('') + '</div>';
      h += '<button class="big-search" type="button" id="newSearch">🔍 חיפוש חדש</button>';
    } else {
      h += offNote();
      h += '<button class="big-search" type="button" id="newSearch">🔍 חיפוש ביוטיוב</button>';
      h += acctBlock();
      if (H.v.length) { h += secHead('נצפו לאחרונה', 'v') + '<div class="cards">' + H.v.map(function (v, i) { return cardHtml(v, i, 'h'); }).join('') + '</div>'; }
      if (H.q.length) { h += secHead('חיפושים אחרונים', 'q') + '<div class="chips">' + chipsHtml(H.q, 'hq') + '</div>'; }
      h += '<div class="sec">חיפושים מהירים</div><div class="chips">' + chipsHtml(QUICK, 'qk') + '</div>';
    }
    m.innerHTML = h;
  }
  function setTyping(on) {
    document.body.classList.toggle('typing', on);
    document.documentElement.classList.toggle('kb', on);
    $('goBtn').classList.toggle('hidden', !on);
    $('kbd').classList.toggle('hidden', !on);
    paintSbox();
  }
  function paintSbox() {
    var typing = view === 'kbd', t = typing ? typed : query, el = $('sTxt');
    el.textContent = t || 'חיפוש ביוטיוב';
    el.classList.toggle('ph', !t);
  }
  function renderAll() { renderMain(); paintSbox(); paintMini(); }

  // ---------- keyboard ----------
  var KB = {
    he: [['1','2','3','4','5','6','7','8','9','0'], ['׳','ק','ר','א','ט','ו','ן','ם','פ'], ['ש','ד','ג','כ','ע','י','ח','ל','ך','ף'], ['ז','ס','ב','ה','נ','מ','צ','ת','ץ']],
    en: [['1','2','3','4','5','6','7','8','9','0'], ['q','w','e','r','t','y','u','i','o','p'], ['a','s','d','f','g','h','j','k','l'], ['z','x','c','v','b','n','m','-','\'']]
  };
  function buildKeys() {
    var rows = KB[lang], h = '';
    rows.forEach(function (r, ri) {
      h += '<div class="krow" dir="ltr">' + r.map(function (k) { return '<button class="k' + (ri === 0 ? ' num' : '') + '" type="button" data-k="' + esc(k) + '">' + esc(k) + '</button>'; }).join('') + '</div>';
    });
    h += '<div class="krow" dir="ltr"><button class="k fn" type="button" data-fn="lang">' + (lang === 'he' ? 'EN' : 'עב') + ' 🌐</button>' +
      '<button class="k sp" type="button" data-fn="space">רווח</button>' +
      '<button class="k fn" type="button" data-fn="del">⌫</button>' +
      '<button class="k fn" type="button" data-fn="clear">נקה</button>' +
      '<button class="k go" type="button" data-fn="go">🔍 חפש</button></div>';
    $('keys').innerHTML = h;
  }
  function paintSugs() {
    var a = H.q.slice(0, 5);
    $('kSugs').innerHTML = a.length ? a.map(function (t, i) { return '<button class="cp" type="button" data-sq="' + i + '">' + esc(t) + '</button>'; }).join('') : '<span style="opacity:.6;font-size:3vh">הקש על האותיות ואז «חפש»</span>';
  }
  function openKbd() {
    if (locked) return;
    if (fs) exitFs(false);
    view = 'kbd'; typed = ''; setTyping(true); buildKeys(); paintSugs(); renderMain();
  }
  function closeKbd() { view = query ? 'results' : 'home'; typed = ''; setTyping(false); renderMain(); }
  function typeKey(k) { if (typed.length < 80) typed += k; paintSbox(); }
  function submitTyped() { var q = typed.replace(/\s+/g, ' ').trim(); if (!q) return; typed = ''; setTyping(false); doSearch(q); }

  // ---------- search ----------
  var searchSeq = 0;
  function doSearch(q) {
    if (locked) return;
    query = q; view = 'results'; status = 'loading'; items = []; errMsg = ''; netErr = false; pushQ(q); setTyping(false); renderMain();
    var my = ++searchSeq;
    if (offline()) { status = 'err'; netErr = true; errMsg = 'אין חיבור לאינטרנט'; renderMain(); return; }
    searchVia(q).then(function (list) {
      if (my !== searchSeq) return;
      items = list; status = 'ok'; netErr = false; renderMain();
    }, function (e) {
      if (my !== searchSeq) return;
      netErr = offline(); status = 'err'; errMsg = netErr ? 'אין חיבור לאינטרנט' : 'החיפוש ביוטיוב לא זמין כרגע'; renderMain();
    });
  }
  function fetchJson(url, ms) {
    return new Promise(function (res, rej) {
      var done = false, t = setTimeout(function () { if (!done) { done = true; rej(new Error('timeout')); } }, ms);
      fetch(url).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); }).then(function (j) { if (!done) { done = true; clearTimeout(t); res(j); } }, function (e) { if (!done) { done = true; clearTimeout(t); rej(e); } });
    });
  }
  var INV = ['https://inv.nadeko.net', 'https://yewtu.be', 'https://invidious.nerdvpn.de'];
  function dur(s) { s = Math.round(+s || 0); var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + (m < 10 ? '0' : '') + m : m) + ':' + (x < 10 ? '0' : '') + x; }
  function searchVia(q) {
    return fetchJson('/api/yt-search?q=' + encodeURIComponent(q), 15000).then(function (j) {
      if (!j.ok || !j.items || !j.items.length) throw new Error('empty'); return j.items;
    }).catch(function () {
      // גיבוי: ישירות ממופע Invidious ציבורי (אם הוא מאפשר CORS)
      var p = Promise.reject(new Error('none'));
      INV.forEach(function (b) {
        p = p.catch(function () {
          return fetchJson(b + '/api/v1/search?type=video&q=' + encodeURIComponent(q), 6000).then(function (a) {
            var out = a.filter(function (x) { return x.type === 'video' && x.videoId; }).map(function (x) { return { id: x.videoId, t: x.title, c: x.author, d: x.liveNow ? 'שידור חי' : dur(x.lengthSeconds), v: '', p: x.publishedText || '' }; });
            if (!out.length) throw new Error('empty'); return out;
          });
        });
      });
      return p;
    });
  }

  // ---------- player ----------
  var player = null, apiState = 'none', pending = null, ready = false, wantPlay = false, pstate = -1, lastTick = 0, pausedSince = 0;
  var bad = {}, lastErr = null;   // ids that refuse embedding (this session)
  function loadApi(cb) {
    if (window.YT && YT.Player) { cb(true); return; }
    if (apiState === 'loading') { pending = cb; return; }
    apiState = 'loading'; pending = cb;
    var prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = function () { apiState = 'ready'; if (prevReady) try { prevReady(); } catch (e) {} var c = pending; pending = null; if (c) c(true); };
    var s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.async = true;
    s.onerror = function () { apiState = 'none'; var c = pending; pending = null; if (c) c(false); };
    document.head.appendChild(s);
    setTimeout(function () { if (apiState === 'loading') { apiState = 'none'; var c = pending; pending = null; if (c) c(false); } }, 15000);
  }
  function showLoad(on) { $('pload').classList.toggle('hidden', !on); }
  function showErr(msg) { $('perrTxt').textContent = msg; $('perr').classList.remove('hidden'); showLoad(false); }
  function hideErr() { $('perr').classList.add('hidden'); }
  function setCur(v) {
    cur = v; $('watch').classList.toggle('hidden', !cur);
    $('wTitle').textContent = v ? v.t : ''; $('wChan').textContent = v ? (v.c || '') : '';
    $('cover').classList.toggle('hidden', !(locked && cur));
    $('lockMsg').classList.toggle('hidden', !(locked && !cur));
    $('tCur').textContent = '0:00'; $('tDur').textContent = v && v.d && /^\d/.test(v.d) ? v.d : '0:00'; $('seekFill').style.width = '0';
    paintMini(); paintNote();
  }
  function playItem(v, list, idx) {
    if (!v || !v.id) return;
    queue = list || [v]; qi = typeof idx === 'number' ? idx : 0;
    setCur(v); pushV(v); hideErr(); showLoad(true); wantPlay = true; pstate = -1;
    if (!locked) { try { window.scrollTo(0, 0); } catch (e) {} }
    loadApi(function (ok) {
      if (!ok) { perrNet = true; showErr(offline() ? 'אין חיבור לאינטרנט – הסרטון יתנגן כשהחיבור יחזור' : 'לא ניתן לטעון את נגן יוטיוב. בדוק חיבור אינטרנט'); return; }
      perrNet = false;
      if (player && ready) { try { player.loadVideoById(v.id); } catch (e) {} return; }
      if (player) { return; }
      var origin = location.protocol.indexOf('http') === 0 ? location.origin : undefined;
      player = new YT.Player('ytp', {
        videoId: v.id, host: 'https://www.youtube.com',
        playerVars: { autoplay: 1, controls: 0, playsinline: 1, rel: 0, fs: 0, disablekb: 1, iv_load_policy: 3, modestbranding: 1, hl: 'he', origin: origin },
        events: { onReady: onReady, onStateChange: onState, onError: onError, onApiChange: onApiChange }
      });
    });
    renderMain();
  }
  // ---------- 2.26: כפתור כתוביות – הבחירה האחרונה נשמרת (carhub.ytCaptions = '1' פועל / '0' כבוי); בלי בחירה שמורה – ההתנהגות של יוטיוב ----------
  var CC_KEY = 'carhub.ytCaptions', cc = null, ccTimers = [];
  try { var ccv = localStorage.getItem(CC_KEY); cc = ccv === '1' ? true : (ccv === '0' ? false : null); } catch (e) {}
  function paintCc() {
    var b = $('ccBtn'); if (!b) return;
    b.textContent = cc === null ? 'CC כתוביות' : (cc ? 'CC כתוביות: פועל' : 'CC כתוביות: כבוי');
    b.classList.toggle('on', cc === true);
    b.setAttribute('aria-pressed', cc === null ? 'mixed' : (cc ? 'true' : 'false'));
  }
  function ccModules() {   // YouTube uses "captions" (HTML5) – older embeds used "cc"
    var out = [];
    try { var o = player.getOptions && player.getOptions(); if (o && o.length) out = o.filter(function (m) { return m === 'captions' || m === 'cc'; }); } catch (e) {}
    return out.length ? out : ['captions', 'cc'];
  }
  function applyCc() {
    if (!player || !ready || cc === null) return;
    ccModules().forEach(function (m) {
      try {
        if (cc === false) { try { player.setOption(m, 'track', {}); } catch (e) {} player.unloadModule(m); return; }
        player.loadModule(m);
        var list = []; try { list = player.getOption(m, 'tracklist') || []; } catch (e) {}
        var he = null;
        for (var i = 0; i < list.length; i++) { var lc = String(list[i].languageCode || ''); if (/^(iw|he)(-|$)/.test(lc)) { if (!he || list[i].kind !== 'asr') he = list[i]; } }
        if (he) player.setOption(m, 'track', { languageCode: he.languageCode });
      } catch (e) {}
    });
  }
  function scheduleCc() {   // YouTube may (re)load captions a moment after the video starts: re-apply a few times
    ccTimers.forEach(clearTimeout); ccTimers = [];
    applyCc();
    [400, 1200, 3000].forEach(function (ms) { ccTimers.push(setTimeout(applyCc, ms)); });
  }
  function setCc(on) {
    cc = !!on; try { localStorage.setItem(CC_KEY, cc ? '1' : '0'); } catch (e) {}
    paintCc(); scheduleCc();
  }
  function onApiChange() { scheduleCc(); }

  function onReady() { ready = true; try { if (wantPlay) player.playVideo(); } catch (e) {} scheduleCc(); }
  function onState(e) {
    pstate = e.data;
    if (pstate === 1 || pstate === 3) { showLoad(pstate === 3 && !lastTick); if (pstate === 1) { hideErr(); showLoad(false); } }
    if (pstate === 1 || pstate === 3) scheduleCc();
    if (pstate === 1) { try { var d = player.getVideoData(); if (cur && d && d.title && (!cur.t || cur.t === cur.id)) { cur.t = d.title; $('wTitle').textContent = d.title; paintMini(); } } catch (x) {} }
    if (pstate === 0) { wantPlay = false; step(1, true); }
    paintPlayBtn();
  }
  function onError(e) {
    var c = e.data, msg; lastErr = c;
    if (c === 101 || c === 150) { msg = 'בעל הסרטון לא מאפשר ניגון מחוץ ליוטיוב'; if (cur) bad[cur.id] = 1; }
    else if (c === 100) msg = 'הסרטון הוסר או שהוא פרטי';
    else if (c === 2) msg = 'מזהה הסרטון לא תקין';
    else if (c === 153) msg = 'שגיאה בהגדרת הנגן. נסה סרטון אחר';
    else msg = 'הנגן לא הצליח לנגן את הסרטון';
    wantPlay = false; showErr(msg);
    if (locked || (queue.length > qi + 1 && (c === 101 || c === 150))) { setTimeout(function () { if ($('perr') && !$('perr').classList.contains('hidden') && cur) step(1, true); }, locked ? 2500 : 4000); }
  }
  function step(d, auto) {
    var i = qi + d;
    while (i >= 0 && i < queue.length && bad[queue[i].id]) i += d;
    if (i < 0 || i >= queue.length) { if (auto) paintPlayBtn(); return; }
    playItem(queue[i], queue, i);
  }
  function playing() { return pstate === 1 || pstate === 3; }
  function toggle() {
    if (!player || !ready) return;
    try { if (playing()) { wantPlay = false; player.pauseVideo(); } else { wantPlay = true; player.playVideo(); } } catch (e) {}
  }
  function seekBy(s) { if (!player || !ready) return; try { var t = player.getCurrentTime() + s; player.seekTo(Math.max(0, t), true); } catch (e) {} }
  function closeVideo() {
    if (fs) exitFs(false);
    wantPlay = false; try { if (player && ready) player.stopVideo(); } catch (e) {}
    cur = null; queue = []; qi = -1; hideErr(); showLoad(false);
    $('watch').classList.add('hidden'); $('cover').classList.add('hidden'); $('lockMsg').classList.toggle('hidden', !locked);
    paintMini(); renderMain();
  }
  function fmt(s) { s = Math.max(0, Math.floor(s || 0)); var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + (m < 10 ? '0' : '') + m : m) + ':' + (x < 10 ? '0' : '') + x; }
  function paintPlayBtn() { $('playBtn').textContent = playing() ? '⏸' : '▶'; $('miniPlay').textContent = playing() ? '⏸' : '▶'; }
  setInterval(function () {
    if (!player || !ready || !cur) return;
    try {
      var t = player.getCurrentTime(), d = player.getDuration();
      lastTick = t;
      var vd = {}; try { vd = player.getVideoData() || {}; } catch (x) {}
      if (vd.isLive || (cur && cur.d === 'שידור חי')) { $('seekFill').style.width = '100%'; $('tDur').textContent = 'שידור חי'; $('tCur').textContent = ''; }
      else { if (d > 0) { $('seekFill').style.width = Math.min(100, t / d * 100) + '%'; $('tDur').textContent = fmt(d); }
        $('tCur').textContent = fmt(t); }
    } catch (e) {}
    // שמירה על שמע בזמן שהווידאו מוסתר: אם הנגן נעצר מעצמו בלי שביקשו, מנגנים שוב
    if (wantPlay && locked && pstate === 2) { if (!pausedSince) pausedSince = Date.now(); else if (Date.now() - pausedSince > 1200) { try { player.playVideo(); } catch (e) {} pausedSince = 0; } } else pausedSince = 0;
  }, 500);
  function paintNote() { $('spdNote').classList.toggle('hidden', !(cur && !locked && !speedKnown())); }
  setInterval(paintNote, 1500);

  // mini bar (only while browsing under a video that scrolled off-screen)
  var watchVisible = true;
  function paintMini() {
    var show = !!cur && !locked && view !== 'kbd' && !watchVisible;
    $('mini').classList.toggle('hidden', !show);
    $('miniT').textContent = cur ? cur.t : '';
  }
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (es) { watchVisible = es[0].isIntersecting; paintMini(); }, { threshold: 0.15 }).observe($('watch'));
  }

  // ---------- חשבון יוטיוב ----------
  function ago(iso) {
    var t = Date.parse(iso || ''); if (!isFinite(t)) return '';
    var m = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (m < 60) return 'לפני ' + Math.max(1, m) + ' דק׳';
    var h = Math.round(m / 60); if (h < 24) return h === 1 ? 'לפני שעה' : 'לפני ' + h + ' שעות';
    var d = Math.round(h / 24); if (d < 30) return d === 1 ? 'אתמול' : 'לפני ' + d + ' ימים';
    var mo = Math.round(d / 30); if (mo < 12) return mo === 1 ? 'לפני חודש' : 'לפני ' + mo + ' חודשים';
    var y = Math.round(mo / 12); return y === 1 ? 'לפני שנה' : 'לפני ' + y + ' שנים';
  }
  function api(act, o) {
    o = o || {};
    var url = '/api/yt-acct?a=' + act + (o.q || '');
    var init = o.post ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-bb': '1' }, body: JSON.stringify(o.body || {}) } : {};
    return new Promise(function (res, rej) {
      var done = false, t = setTimeout(function () { if (!done) { done = true; rej({ error: 'net' }); } }, o.ms || 20000);
      fetch(url, init).then(function (r) { return r.json().then(function (j) { j.__st = r.status; return j; }, function () { return { ok: false, error: 'bad', __st: r.status }; }); })
        .then(function (j) { if (!done) { done = true; clearTimeout(t); res(j); } }, function () { if (!done) { done = true; clearTimeout(t); rej({ error: 'net' }); } });
    });
  }
  // מטמון קל (localStorage, לפי חשבון): חוסך מכסת API; רק העמוד הראשון של כל רשימה
  var CKEY = 'bb_yt_acc_cache';
  function cacheGet(k, ttl) { try { var c = JSON.parse(localStorage.getItem(CKEY) || '{}'), e = c[(acc.cid || '') + '|' + k]; if (e && Date.now() - e.t < ttl) return e.d; } catch (x) {} return null; }
  function cachePut(k, d) {
    try {
      var c = JSON.parse(localStorage.getItem(CKEY) || '{}'); c[(acc.cid || '') + '|' + k] = { t: Date.now(), d: d };
      var ks = Object.keys(c); if (ks.length > 14) ks.sort(function (a, b) { return c[a].t - c[b].t; }).slice(0, ks.length - 14).forEach(function (x) { delete c[x]; });
      localStorage.setItem(CKEY, JSON.stringify(c));
    } catch (x) {}
  }
  function cacheClear() { try { localStorage.removeItem(CKEY); } catch (x) {} }
  // מצב החשבון מהשרת. נקרא בפתיחה, וגם כשהדף חוזר להיות גלוי / מקבל פוקוס / חוזר החיבור — כי ההתחברות
  // יכולה להתבצע במסך אחר של האפליקציה (טלפון מול מסך הרכב: שני WebView עם אותן עוגיות אבל עם דפים נפרדים).
  function setAcc(j) {
    acc.enabled = !!j.enabled; acc.signedIn = !!j.signedIn; acc.name = j.name || ''; acc.cid = j.cid || ''; acc.email = j.email || ''; acc.denied = !!j.denied; acc.at = Date.now();
    if (acc.denied) cacheClear();
  }
  var stBusy = false;
  function loadStatus(force) {
    if (stBusy || (!force && Date.now() - acc.at < 3000)) return;
    stBusy = true;
    api('status', { ms: 8000 }).then(function (j) {
      stBusy = false;
      if (!j || !j.ok) { if (acc.enabled === null) setTimeout(function () { loadStatus(true); }, 5000); return; }
      var was = acc.signedIn + '|' + acc.name + '|' + acc.enabled + '|' + acc.denied;
      setAcc(j);
      if ((view === 'home' || view === 'results') && was !== acc.signedIn + '|' + acc.name + '|' + acc.enabled + '|' + acc.denied) renderMain();
    }, function () { stBusy = false; if (acc.enabled === null) setTimeout(function () { loadStatus(true); }, 5000); });
  }
  function acctBlock() {
    if (acc.enabled === null) return '';
    if (!acc.enabled) return '<div class="soon">🔐 התחברות לחשבון יוטיוב – בקרוב</div>';
    if (!acc.signedIn) return (acc.denied ? '<div class="soon">' + esc(ERR.not_allowed_old) + '</div>' : '') + '<button class="big-acct" type="button" id="acctLogin">🔐 התחברות ליוטיוב — בהזמנה בלבד</button>';
    return '<div class="sec">✅ מחובר: ' + esc(acc.name || acc.email || 'יוטיוב') + (acc.name && acc.email ? ' <small>(' + esc(acc.email) + ')</small>' : '') + '</div><div class="chips acct">' +
      '<button class="cp" type="button" data-acct="subs">📺 מנויים</button>' +
      '<button class="cp" type="button" data-acct="pls">📋 רשימות השמעה</button>' +
      '<button class="cp" type="button" data-acct="liked">👍 סרטונים שאהבתי</button>' +
      '<button class="cp out' + (outArm ? ' arm' : '') + '" type="button" data-acct="out">' + (outArm ? 'בטוח? לחצו שוב להתנתקות' : 'התנתק') + '</button></div>';
  }
  function acctTabs() {
    var tabs = [['subs', '📺 מנויים'], ['pls', '📋 רשימות'], ['liked', '👍 אהבתי']];
    return '<div class="chips acct tabs">' + tabs.map(function (t) { return '<button class="cp' + (A.sec === t[0] || (t[0] === 'pls' && A.sec === 'pl') ? ' on' : '') + '" type="button" data-acct="' + t[0] + '">' + t[1] + '</button>'; }).join('') +
      '<button class="cp home" type="button" id="acctHome">↩ חזרה</button></div>';
  }
  var ERR = { signed_out: 'ההתחברות פגה. התחברו מחדש', not_allowed: 'החשבון הזה לא מורשה להתחבר. חיפוש וניגון ממשיכים לעבוד בלי התחברות.', quota: 'הגענו למכסה היומית של יוטיוב. נסו שוב מחר', forbidden: 'אין הרשאה לרשימה הזו', notfound: 'הרשימה לא נמצאה', net: 'אין חיבור לאינטרנט', not_allowed_old: 'ההתחברות הקודמת בוטלה (החשבון לא ברשימת המורשים או שההתחברות ישנה). התחברו מחדש.' };
  function acctHtml() {
    var h = '';
    if (A.sec === 'login') return loginHtml();
    h += acctTabs();
    var title = A.sec === 'subs' ? 'סרטונים חדשים מהערוצים שאני רשום אליהם' : A.sec === 'pls' ? 'רשימות ההשמעה שלי' : A.sec === 'liked' ? 'סרטונים שסימנתי בלייק' : A.sec === 'pl' ? esc(A.ptitle) : '';
    h += '<div class="sec">' + title + '</div>';
    if (A.status === 'loading') h += '<div class="state"><div class="spin"></div><br>טוען…</div>';
    else if (A.status === 'err') {
      h += '<div class="state">' + esc(ERR[A.err] || 'הטעינה נכשלה') + '<br>' +
        (A.err === 'signed_out' || A.err === 'not_allowed' ? '<button class="btn" type="button" id="acctLogin">התחבר מחדש</button> <button class="btn" type="button" id="acctHome">↩ חזרה</button>' : '<button class="btn" type="button" id="acctRetry">נסה שוב ↻</button>') + '</div>';
    } else if (A.sec === 'pls') {
      if (!A.plist.length) h += '<div class="state">אין רשימות השמעה בחשבון</div>';
      else h += '<div class="plgrid">' + A.plist.map(function (p, i) { return '<button class="plc" type="button" data-pl="' + i + '"><b>' + esc(p.t) + '</b><span>' + p.n + ' סרטונים</span></button>'; }).join('') + '</div>';
      h += '<div class="note">«לצפייה מאוחר» ו«היסטוריית צפייה» לא זמינות דרך הממשק הרשמי של יוטיוב</div>';
    } else {
      if (!A.items.length) h += '<div class="state">' + (A.sec === 'subs' ? 'אין סרטונים חדשים (בדקו שיש מנויים בחשבון)' : 'אין סרטונים להצגה') + '</div>';
      else h += '<div class="cards">' + A.items.map(function (v, i) { return cardHtml(v, i, 'a'); }).join('') + '</div>';
      if (A.next) h += '<button class="big-search more" type="button" id="moreBtn">' + (A.more ? 'טוען…' : 'עוד סרטונים ↓') + '</button>';
    }
    return h;
  }
  function loginHtml() {
    var h = '<div class="loginbox"><div class="sec">התחברות ליוטיוב — בהזמנה בלבד</div>';
    if (login.st === 'starting') h += '<div class="state"><div class="spin"></div><br>מכין קוד…</div>';
    else if (login.st === 'code') {
      h += '<ol class="lsteps"><li>בטלפון, פתחו דפדפן וגלשו אל <b class="lurl" dir="ltr">' + esc((login.url || 'google.com/device').replace(/^https?:\/\//, '')) + '</b></li>' +
        '<li>הקלידו את הקוד:</li></ol><div class="ucode" dir="ltr">' + esc(login.code) + '</div>' +
        '<ol class="lsteps" start="3"><li>בחרו את החשבון המוזמן ואשרו את ההרשאות</li></ol>' +
        '<div class="lwait"><div class="spin sm"></div> ממתין לאישור… הקוד תקף עוד <b id="lcount"></b></div>' +
        '<div class="eb"><button class="btn" type="button" id="loginCancel">ביטול</button></div>';
    } else {
      h += '<div class="state">' + esc(login.msg || 'ההתחברות לא הושלמה') + '<br><button class="btn" type="button" id="acctLogin">נסה שוב ↻</button> <button class="btn" type="button" id="acctHome">↩ חזרה</button></div>';
    }
    return h + '</div>';
  }
  function paintCount() {
    var el = $('lcount'); if (!el) return;
    var s = Math.max(0, Math.round((login.until - Date.now()) / 1000)); el.textContent = Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  setInterval(paintCount, 1000);
  function stopLogin() { if (login.timer) { clearTimeout(login.timer); login.timer = null; } if (login.st === 'code' || login.st === 'starting') login.st = 'idle'; }
  function pushAcct() { if (!acctDepth) { try { history.pushState({ yt: 'acct' }, ''); acctDepth = 1; } catch (e) {} } }
  function goHome(fromPop) {
    stopLogin(); view = 'home'; A.sec = ''; outArm = 0;
    if (!fromPop && acctDepth) { acctDepth = 0; popIgnore++; try { history.back(); } catch (e) { popIgnore--; } } else acctDepth = 0;
    renderAll(); try { window.scrollTo(0, 0); } catch (e) {}
  }
  function startLogin() {
    if (locked || !acc.enabled) return;
    if (fs) exitFs(false);
    stopLogin(); view = 'acct'; A.sec = 'login'; pushAcct();
    login = { st: 'starting', code: '', url: '', dc: '', interval: 5, until: 0, timer: null, msg: '', errs: 0 };
    renderAll(); try { window.scrollTo(0, 0); } catch (e) {}
    api('start', { post: true, ms: 12000 }).then(function (j) {
      if (login.st !== 'starting') return;
      if (!j.ok) { login.st = 'err'; login.msg = j.error === 'rate' ? 'יותר מדי ניסיונות. נסו שוב בעוד כמה דקות' : 'לא הצלחנו להתחיל התחברות'; renderMain(); return; }
      login.st = 'code'; login.code = j.user_code; login.url = j.verification_url; login.dc = j.device_code; login.interval = j.interval || 5; login.until = Date.now() + (j.expires_in || 1800) * 1000;
      renderMain(); paintCount(); schedulePoll();
    }, function () { if (login.st === 'starting') { login.st = 'err'; login.msg = ERR.net; renderMain(); } });
  }
  function schedulePoll() { if (login.timer) clearTimeout(login.timer); login.timer = setTimeout(pollLogin, login.interval * 1000); }
  function pollLogin() {
    login.timer = null;
    if (login.st !== 'code' || locked) return;
    if (Date.now() > login.until) { login.st = 'err'; login.msg = 'הקוד פג תוקף'; renderMain(); return; }
    api('poll', { post: true, body: { device_code: login.dc }, ms: 12000 }).then(function (j) {
      if (login.st !== 'code') return;
      login.errs = 0;
      if (j.ok && j.state === 'done') { acc.signedIn = true; acc.name = j.name || ''; loadStatusThen(function () { if (!acc.signedIn) { login.st = 'err'; login.msg = 'האישור הצליח אבל ההתחברות לא נשמרה במסך הזה (עוגיות). נסו שוב'; renderMain(); return; } login.st = 'idle'; openSection('subs'); }); return; }
      if (j.ok && j.state === 'pending') { schedulePoll(); return; }
      if (j.ok && j.state === 'slow') { login.interval += 5; schedulePoll(); return; }
      login.st = 'err';
      login.msg = (j.state === 'not_allowed' || j.error === 'not_allowed') ? ERR.not_allowed : j.state === 'denied' ? 'האישור נדחה בטלפון' : j.state === 'expired' ? 'הקוד פג תוקף' : 'ההתחברות נכשלה';
      if (j.state === 'not_allowed' || j.error === 'not_allowed') { acc.signedIn = false; acc.name = ''; cacheClear(); }
      renderMain();
    }, function () { if (login.st !== 'code') return; if (++login.errs > 6) { login.st = 'err'; login.msg = ERR.net; renderMain(); } else schedulePoll(); });
  }
  function loadStatusThen(cb) {
    api('status', { ms: 8000 }).then(function (j) { if (j && j.ok) setAcc(j); cb(); }, cb);
  }
  var secSeq = 0;
  function openSection(sec, o) {
    o = o || {}; if (locked) return;
    stopLogin(); outArm = 0;
    if (view !== 'acct') { view = 'acct'; pushAcct(); }
    A.sec = sec; A.items = []; A.next = ''; A.err = ''; A.more = false;
    if (sec === 'pl') { A.pid = o.pid; A.ptitle = o.title || ''; }
    var url = sec === 'pl' ? '&id=' + encodeURIComponent(A.pid) : '', ck = sec + (sec === 'pl' ? ':' + A.pid : ''), ttl = sec === 'subs' ? 15 * 60000 : 10 * 60000;
    var hit = o.fresh ? null : cacheGet(ck, ttl);
    if (hit) { applySec(sec, hit, false); renderAll(); try { window.scrollTo(0, 0); } catch (e) {} return; }
    A.status = 'loading'; renderAll(); try { window.scrollTo(0, 0); } catch (e) {}
    var my = ++secSeq;
    api(sec, { q: url }).then(function (j) {
      if (my !== secSeq) return;
      if (!j.ok) { fail(j.error); return; }
      cachePut(ck, j); applySec(sec, j, false); renderAll();
    }, function () { if (my === secSeq) fail('net'); });
  }
  function fail(code) {
    if (code === 'signed_out' || code === 'not_allowed') { acc.signedIn = false; acc.name = ''; cacheClear(); }
    A.status = 'err'; A.err = code; renderAll();
  }
  function applySec(sec, j, append) {
    A.status = 'ok'; A.next = j.next || '';
    if (sec === 'pls') { A.plist = (append ? A.plist : []).concat(j.items || []); return; }
    var its = (j.items || []).map(function (v) { v.p = ago(v.at); return v; });
    A.items = append ? A.items.concat(its) : its;
  }
  function loadMore() {
    if (!A.next || A.more) return; A.more = true; renderMain();
    var q = '&pt=' + encodeURIComponent(A.next) + (A.sec === 'pl' ? '&id=' + encodeURIComponent(A.pid) : ''), sec = A.sec, my = ++secSeq;
    api(sec, { q: q }).then(function (j) {
      if (my !== secSeq) return; A.more = false;
      if (!j.ok) { if (j.error === 'signed_out' || j.error === 'not_allowed') { fail(j.error); return; } renderMain(); return; }
      applySec(sec, j, true); renderMain();
    }, function () { A.more = false; renderMain(); });
  }
  function signOut() {
    api('signout', { post: true, ms: 10000 }).then(function () {}, function () {});
    acc.signedIn = false; acc.name = ''; cacheClear(); A = { sec: '', items: [], next: '', pid: '', ptitle: '', status: 'idle', err: '', plist: [], more: false };
    if (view === 'acct') goHome(false); else renderMain();
  }
  function acctClick(t) {
    if (t.id === 'acctLogin') { startLogin(); return true; }
    if (t.id === 'acctHome') { goHome(false); return true; }
    if (t.id === 'loginCancel') { goHome(false); return true; }
    if (t.id === 'acctRetry') { openSection(A.sec, { pid: A.pid, title: A.ptitle, fresh: true }); return true; }
    if (t.id === 'moreBtn') { loadMore(); return true; }
    if (t.dataset.pl != null) { var p = A.plist[+t.dataset.pl]; if (p) openSection('pl', { pid: p.id, title: p.t }); return true; }
    if (t.dataset.acct != null) {
      var a = t.dataset.acct;
      if (a === 'out') { if (!outArm) { outArm = 1; renderMain(); setTimeout(function () { if (outArm) { outArm = 0; if (view !== 'acct') renderMain(); } }, 4000); } else { outArm = 0; signOut(); } return true; }
      openSection(a, { fresh: A.sec === a }); return true;
    }
    return false;
  }

  // ---------- מסך מלא (CSS על #watch; המגן מעל ה-iframe קולט לחיצות כי ה-iframe בולע אותן) ----------
  var fs = false, fsChrome = false, fsChromeTO = null, popIgnore = 0;
  function setFsChrome(on) {
    fsChrome = !!(fs && on);
    document.body.classList.toggle('fschrome', fsChrome);
    $('fsExit').classList.toggle('hidden', !fsChrome);
    clearTimeout(fsChromeTO);
    if (fsChrome) fsChromeTO = setTimeout(function () { setFsChrome(false); }, 4000);
    paintFsBtn();
  }
  function paintFsBtn() {
    $('fsBtn').textContent = fs ? '⛶ יציאה' : '⛶ מסך מלא';
    $('fsBtn').classList.toggle('on', fs);
  }
  function enterFs() {
    if (!cur) return;
    if (!fs) { fs = true; try { history.pushState({ yt: 'fs' }, ''); } catch (e) {} }
    if (window.CarHubFS) CarHubFS.request(true);   // 2.20+: כל משטח הרכב, בלי הכפתורים של האפליקציה
    document.body.classList.add('fs');
    $('watch').classList.add('fs');
    setFsChrome(true);
    try { window.scrollTo(0, 0); } catch (e) {}
  }
  function exitFs(fromPop) {
    if (!fs) return;
    fs = false; fsChrome = false; clearTimeout(fsChromeTO);
    document.body.classList.remove('fs', 'fschrome');
    $('watch').classList.remove('fs');
    if (window.CarHubFS) CarHubFS.request(false);
    $('fsExit').classList.add('hidden');
    paintFsBtn();
    if (!fromPop) { popIgnore++; try { history.back(); } catch (e) { popIgnore--; } }
  }
  function toggleFs() { if (fs) exitFs(false); else enterFs(); }
  // ⛶ ברכב / «יציאה» / «חזרה» / פינות → מסך המלא של הנגן (אם יש סרטון); בלי סרטון – כל הדף על כל המשטח
  if (window.CarHubFS) CarHubFS.register({
    enter: function (src) { if (src === 'native' && !fs) enterFs(); },
    exit: function () { if (fs) exitFs(false); }
  });
  window.addEventListener('popstate', function () {
    if (popIgnore > 0) { popIgnore--; return; }
    if (fs) { exitFs(true); return; }
    if (acctDepth) {                                   // Back של הטלפון: מחשבון → דף הבית של הריבוע
      acctDepth = 0;
      if (view === 'acct') goHome(true); else { try { history.back(); } catch (e) {} }
    }
  });

  // ---------- 2.51: חיפוש קולי ----------
  var voiceOn = false;
  function voiceShow(title, sub, listening) {
    $('voiceTitle').textContent = title; $('voiceSub').textContent = sub || '';
    $('voiceIc').textContent = listening ? '🎤' : '⚠️';
    $('micBtn').classList.toggle('on', !!listening);
    $('voiceBox').classList.remove('hidden');
  }
  function voiceHide() { voiceOn = false; $('micBtn').classList.remove('on'); $('voiceBox').classList.add('hidden'); }
  function voiceStart() {
    if (locked) return;
    var V = window.CarHubVoice;
    if (!V) return;
    if (view === 'kbd') closeKbd();
    voiceOn = true;
    voiceShow('מקשיב…', 'אמרו מה לחפש ביוטיוב', true);
    V.start({
      onState: function (st, text) { if (!voiceOn) return; if (st === 'partial' && text) voiceShow('«' + text + '»', 'מקשיב…', true); },
      onResult: function (text) {
        if (!voiceOn) return;
        voiceHide();
        if (locked) return;
        doSearch(text);
      },
      onError: function (code, msg) {
        if (!voiceOn) return;
        if (code === 'cancelled') { voiceHide(); return; }
        voiceShow(msg || 'החיפוש הקולי נכשל', 'אפשר לנסות שוב או לחפש עם המקלדת', false);
        setTimeout(function () { if (!voiceOn) return; voiceHide(); }, 4500);
        voiceOn = true;
      }
    });
  }
  function voiceCancel() { var V = window.CarHubVoice; voiceHide(); if (V) V.cancel(); }

  // ---------- events ----------
  function init() {
    $('homeBtn').addEventListener('click', function () { location.href = '/'; });
    $('sBox').addEventListener('click', function () { if (view === 'kbd') return; openKbd(); });
    $('goBtn').addEventListener('click', submitTyped);
    $('micBtn').addEventListener('click', function () { if (voiceOn) { voiceCancel(); return; } voiceStart(); });
    $('voiceCancel').addEventListener('click', voiceCancel);
    $('keys').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.dataset.k != null) { typeKey(b.dataset.k); return; }
      var f = b.dataset.fn;
      if (f === 'space') { if (typed && typed.slice(-1) !== ' ') typeKey(' '); }
      else if (f === 'del') { typed = typed.slice(0, -1); paintSbox(); }
      else if (f === 'clear') { typed = ''; paintSbox(); }
      else if (f === 'lang') { lang = lang === 'he' ? 'en' : 'he'; buildKeys(); }
      else if (f === 'go') submitTyped();
    });
    $('kSugs').addEventListener('click', function (e) { var b = e.target.closest('[data-sq]'); if (b) { setTyping(false); doSearch(H.q[+b.dataset.sq]); } });
    $('main').addEventListener('click', function (e) {
      var t = e.target.closest('button'); if (!t) return;
      if (acctClick(t)) return;
      if (t.id === 'newSearch') { openKbd(); return; }
      if (t.id === 'retryBtn') { doSearch(query); return; }
      if (t.dataset.clr != null) { if (t.dataset.clr === 'v') H.v = []; else if (t.dataset.clr === 'q') H.q = []; saveH(); renderMain(); try { window.scrollTo(0, 0); } catch (x) {} return; }
      if (t.dataset.hq != null) { doSearch(H.q[+t.dataset.hq]); return; }
      if (t.dataset.qk != null) { doSearch(QUICK[+t.dataset.qk]); return; }
      if (t.classList.contains('card')) {
        var i = +t.dataset.i;
        if (t.dataset.from === 'r') playItem(items[i], items, i); else if (t.dataset.from === 'a') playItem(A.items[i], A.items.slice(), i); else playItem(H.v[i], H.v.slice(), i);
      }
    });
    $('playBtn').addEventListener('click', toggle); $('miniPlay').addEventListener('click', toggle);
    $('shield').addEventListener('click', function () {
      if (fs) setFsChrome(!fsChrome);
      else toggle();
    });
    $('cover').addEventListener('click', function () { if (fs) setFsChrome(!fsChrome); });
    $('fsBtn').addEventListener('click', function (e) { e.stopPropagation(); toggleFs(); });
    $('ccBtn').addEventListener('click', function (e) { e.stopPropagation(); setCc(cc === false); if (fs) setFsChrome(true); });
    paintCc();
    $('fsExit').addEventListener('click', function (e) { e.stopPropagation(); exitFs(false); });
    $('watch').addEventListener('click', function (e) {
      if (!fs || e.target.closest('#pbox') || e.target.closest('#fsExit') || e.target.closest('#fsBtn') || e.target.closest('#ccBtn')) return;
      setFsChrome(true);
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && fs) { exitFs(false); e.preventDefault(); } }, true);
    $('backBtn').addEventListener('click', function () { seekBy(-10); });
    $('fwdBtn').addEventListener('click', function () { seekBy(10); });
    $('prevBtn').addEventListener('click', function () { step(-1); });
    $('nextBtn').addEventListener('click', function () { step(1); });
    $('closeBtn').addEventListener('click', closeVideo);
    $('perrNext').addEventListener('click', function () { step(1); });
    $('perrClose').addEventListener('click', closeVideo);
    $('miniUp').addEventListener('click', function () { try { window.scrollTo(0, 0); } catch (e) {} });
    $('seek').addEventListener('click', function (e) {
      if (!player || !ready) return;
      var r = this.getBoundingClientRect(), f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      try { var d = player.getDuration(); if (d > 0) player.seekTo(d * f, true); } catch (x) {}
    });
    // מקלדת פיזית (טלפון / בלוטות')
    document.addEventListener('keydown', function (e) {
      if (view !== 'kbd') { if (!locked && e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && !playerFocus()) { openKbd(); typeKey(e.key); } return; }
      if (e.key === 'Enter') submitTyped(); else if (e.key === 'Backspace') { typed = typed.slice(0, -1); paintSbox(); }
      else if (e.key === 'Escape') closeKbd(); else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) typeKey(e.key);
    });
    function playerFocus() { return false; }

    if (sim) {
      feed(sim === 'fast' ? 62 : 0, 'sim'); locked = sim === 'fast' && SL.enabled(); kmh = sim === 'fast' ? 62 : 0; rawKmh = kmh;
      document.body.classList.toggle('locked', locked);
    }
    renderAll(); paintChip(); applyLock(); loadStatus(true);
    var v = Q.get('v'), q = Q.get('q');
    if (q) { doSearch(q); }
    if (v) { playItem({ id: v, t: Q.get('t') || v, c: Q.get('c') || '', d: '' }); }
  }
  window.addEventListener('pagehide', stopLogin);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) loadStatus(); });
  window.addEventListener('focus', function () { loadStatus(); });
  window.addEventListener('pageshow', function () { loadStatus(); });
  setInterval(function () { if (!document.hidden && !acc.signedIn && (view === 'home' || view === 'results')) loadStatus(); }, 15000);
  window.addEventListener('offline', function () { if (view === 'home' || view === 'results') renderMain(); });
  window.addEventListener('online', function () {
    loadStatus(true);
    if ((view === 'home' || view === 'results') && !(status === 'err' && netErr && query)) renderMain();
    if (status === 'err' && netErr && query && (view === 'results' || view === 'home')) doSearch(query);
    if (perrNet && cur && !$('perr').classList.contains('hidden')) { perrNet = false; hideErr(); playItem(cur, queue, qi); }
    if (view === 'acct' && A.status === 'err' && A.err === 'net') openSection(A.sec, { pid: A.pid, title: A.ptitle, fresh: true });
  });
  window.__yt = { voice: function () { return voiceOn; }, state: function () { return { locked: locked, kmh: kmh, view: view, cur: cur && cur.id, pstate: pstate, status: status, n: items.length, err: lastErr, acct: { enabled: acc.enabled, signedIn: acc.signedIn, name: acc.name, sec: A.sec, n: A.items.length, login: login.st, code: login.code }, fs: fs, fsChrome: fsChrome, wantPlay: wantPlay, cc: cc }; }, feed: function (v) { feed(v, 'test'); }, lock: function () { return locked; } };
  init();
})();
