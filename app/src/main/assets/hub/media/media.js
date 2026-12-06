/* «מהטלפון»: מוזיקה וסרטונים ששמורים בטלפון.
   מקור: האפליקציה 2.8+ (window.AACar): mediaAccess() → JSON {audio, video, asked, ver}, requestMediaAccess(),
   listMedia(type, offset, limit) → {ok,total,items:[{id,type,title,artist,album,duration(ms),size,mime,folder,bucketId,path,added,width,height,src,thumb}]},
   mediaPlayingEx(on, video) (פוקוס שמע, נקרא רק לפני play(); ספוטיפי נעצר), mediaSession(json)/mediaStop() (MediaSession של המערכת, 2.10+),
   אירועים מהאפליקציה: __aaMediaFocus('loss'|'duck'|'unduck'|'gain'), __aaMediaCmd('play'|'pause'|'next'|'prev'|'stop'|'seek:<sec>'|'seekby:<sec>').
   הקבצים מוגשים ע"י האפליקציה בכתובת https://appassets.androidplatform.net/m/<token>/f/... (תומך Range לקפיצה בשיר).
   נעילה בנסיעה (כמו ביוטיוב): מעל 30 קמ"ש הווידאו מכוסה והשמע ממשיך; חזרה ב-25 קמ"ש או 6 שניות בין 25 ל-30, רק על נתון GPS טרי.
   מהירות לא ידועה = הווידאו גלוי עם הודעה. הדגמה: ?sim=1 (עומד) / ?sim=fast (62 קמ"ש) / ?sim=perm|old|empty|web,
   ועוד ?tab=audio|video|folders &play=a0|v1 &t=שניות. קלט ברכב: click בלבד, כל הדף נגלל. */
(function () {
  'use strict';
  var LOCK_KMH = 30, UNLOCK_KMH = 25, UNLOCK_HOLD_MS = 6000, FRESH_MS = 10000;
  var SL = window.CarHubSpeedLock || { enabled: function () { return true; }, onChange: function () {} };   // /common/speedlock.js: «נעילת נסיעה» (הגדרות)
  var $ = function (id) { return document.getElementById(id); };
  var Q = new URLSearchParams(location.search);
  var SIM = Q.get('sim'); if (SIM && !/^(1|fast|perm|old|empty|web)$/.test(SIM)) SIM = '1';
  var B = window.AACar;
  var hasBridge = !!B, hasMedia = !!(B && typeof B.listMedia === 'function' && typeof B.mediaAccess === 'function');
  var LS = 'bb_media_v1';
  var S = (function () { try { return JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { return {}; } })();
  S.xc = S.xc || {}; S.pos = S.pos || {}; S.sort = S.sort || 'recent'; S.tab = S.tab || 'audio'; S.repeat = S.repeat || 'off'; S.qs = S.qs || [];
  function save() { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) {} }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(s) { s = Math.max(0, Math.floor(s || 0)); var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + (m < 10 ? '0' : '') + m : m) + ':' + (x < 10 ? '0' : '') + x; }
  function mb(b) { return b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? Math.round(b / 1e6) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB'; }

  // ---------- state ----------
  var mode = 'loading';            // loading | ok | web | old | perm
  var tab = /^(audio|video|folders)$/.test(Q.get('tab') || '') ? Q.get('tab') : S.tab;
  var folder = null, search = '', typing = false, typed = '', lang = 'he';
  var lib = { audio: [], video: [] }, access = { audio: false, video: false };
  var cur = null, queue = [], order = [], op = -1;
  var locked = false, belowSince = null, wantPlay = false;
  var mv = $('mv');
  var minimized = false;           // וידאו/נגן מכווץ לסרגל התחתון (חזרה לרשימה בלי לעצור)
  var realV = mv;
  // ---------- נגן טבעי (אפליקציה 2.12+): ExoPlayer עם המפענח של הטלפון, מצויר מעל תיבת הווידאו ----------
  // אובייקט שמתנהג כמו <video> (currentTime/duration/paused/play/pause/events), כך ששאר הקוד לא משתנה: mv מצביע עליו או על ה-<video>.
  var NV = (function () {
    var L = {}, s = { st: 'idle' }, src = null, wantP = false, vol = 1, seekTo = null, seekSeq0 = 0, metaSent = false, wasPlaying = false, lastPos = -1, endedSent = false, errSent = false, poller = null;
    function fire(ev) { (L[ev] || []).forEach(function (f) { try { f.call(o, { type: ev, target: o }); } catch (e) { dlog('nv handler ' + ev + ': ' + e); } }); }
    function poll() {
      if (!src) return;
      var n = parse(B.nvState());
      if (!n.st || (n.id && String(n.id) !== String(src.id))) return;     // עדיין לא נפתח / מצב ישן
      s = n;
      if (!metaSent && n.dur > 0) { metaSent = true; fire('loadedmetadata'); fire('durationchange'); }
      if (seekTo != null && (n.seekDone || 0) >= seekSeq0) { seekTo = null; fire('seeked'); }
      if (n.playing && !wasPlaying) { wasPlaying = true; fire('playing'); }
      else if (!n.playing && wasPlaying) { wasPlaying = false; if (n.st === 'buffering' && n.pwr) fire('waiting'); }
      if (n.pos !== lastPos) { lastPos = n.pos; fire('timeupdate'); }
      if (n.st === 'ended' && !endedSent) { endedSent = true; wantP = false; fire('pause'); fire('ended'); }
      if (n.st === 'error' && !errSent) { errSent = true; fire('error'); }
      if (n.pwr === false && wantP && n.st !== 'ended' && n.st !== 'error') { wantP = false; fire('pause'); }
    }
    var o = {
      isNative: true,
      addEventListener: function (ev, f) { (L[ev] = L[ev] || []).push(f); },
      open: function (it, startSec, play) {
        src = it; s = { st: 'buffering' }; metaSent = false; wasPlaying = false; lastPos = -1; endedSent = false; errSent = false; seekTo = null; wantP = !!play;
        var ok = false; try { ok = B.nvOpen(String(it.id), Math.round((startSec || 0) * 1000), !!play); } catch (e) { dlog('nvOpen threw ' + e); }
        if (!ok) { s = { st: 'error', err: 'OPEN_REFUSED', msg: 'nvOpen returned false' }; }
        if (!poller) poller = setInterval(poll, 250);
        if (play) fire('play');
        if (!ok) setTimeout(function () { if (src === it && !errSent) { errSent = true; fire('error'); } }, 0);
      },
      getAttribute: function (k) { return k === 'src' && src ? 'native:' + src.id : null; },
      removeAttribute: function () { if (src) { try { B.nvCmd('stop', 0); } catch (e) {} } src = null; s = { st: 'idle' }; wantP = false; wasPlaying = false; if (poller) { clearInterval(poller); poller = null; } },
      load: function () {},
      play: function () { if (!src) return Promise.resolve(); if (s.st === 'ended') endedSent = false; var was = wantP; wantP = true; try { B.nvCmd('play', 0); } catch (e) {} if (!was) fire('play'); return Promise.resolve(); },
      pause: function () { if (!src) return; var was = wantP; wantP = false; try { B.nvCmd('pause', 0); } catch (e) {} if (was) fire('pause'); },
      getVideoPlaybackQuality: function () { return { totalVideoFrames: s.w > 0 && s.playing ? 1 : 0 }; },
      get currentTime() { return seekTo != null ? seekTo : (s.pos || 0) / 1000; },
      set currentTime(t) { if (!src) return; seekTo = Math.max(0, +t || 0); seekSeq0 = (s.seekDone || 0) + 1; endedSent = false; try { B.nvCmd('seek', Math.round(seekTo * 1000)); } catch (e) {} fire('timeupdate'); },
      get duration() { return s.dur > 0 ? s.dur / 1000 : NaN; },
      get paused() { return !wantP; },
      get ended() { return s.st === 'ended'; },
      get seeking() { return seekTo != null; },
      get readyState() { return s.st === 'ready' || s.st === 'ended' ? 4 : s.st === 'buffering' && metaSent ? 2 : 0; },
      get networkState() { return src ? 2 : 0; },
      get videoWidth() { return s.w || 0; },
      get videoHeight() { return s.h || 0; },
      get error() { return s.st === 'error' ? { code: 3, message: (s.err || '') + ' ' + (s.msg || '') } : null; },
      get volume() { return vol; },
      set volume(v) { vol = v; try { if (src) B.nvCmd('vol', Math.round(v * 100)); } catch (e) {} },
      state: function () { return s; }
    };
    return o;
  })();
  // מאזינים נרשמים לשני הנגנים, ופועלים רק כשהנגן הוא הנוכחי (אירועים מאוחרים מהנגן הקודם מתעלמים)
  function onMv(ev, fn) {
    realV.addEventListener(ev, function (e) { if (mv === realV) fn.call(realV, e); });
    NV.addEventListener(ev, function (e) { if (mv === NV) fn.call(NV, e); });
  }
  // ---------- אבחון (ℹ️) ----------
  var dRing = [];
  function dlog(m) {
    var t = new Date(), line = ('0' + t.getHours()).slice(-2) + ':' + ('0' + t.getMinutes()).slice(-2) + ':' + ('0' + t.getSeconds()).slice(-2) + ' ' + m;
    dRing.push(line); if (dRing.length > 60) dRing.shift();
    try { if (B && typeof B.diag === 'function' && !SIM) B.diag(String(m)); } catch (e) {}
  }

  // ---------- speed (same rules as /youtube/) ----------
  var kmh = null, rawKmh = null, lastFresh = 0, lastTime = null, prev = null, lastNative = 0;
  function hav(a1, o1, a2, o2) {
    var R = 6371000, r = Math.PI / 180, dA = (a2 - a1) * r, dO = (o2 - o1) * r;
    var h = Math.sin(dA / 2) * Math.sin(dA / 2) + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin(dO / 2) * Math.sin(dO / 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function feed(v) {
    v = Math.max(0, Math.min(250, v)); if (v < 2) v = 0;
    rawKmh = v;
    kmh = kmh == null ? v : (v >= (kmh || 0) ? v * 0.7 + kmh * 0.3 : v * 0.45 + kmh * 0.55);
    lastFresh = Date.now();
    evalLock();
  }
  function onFix(f, from) {
    if (!f || !isFinite(+f.lat) || !isFinite(+f.lon)) return;
    if (SIM) return;
    if (from === 'browser' && Date.now() - lastNative < 5000) return;
    if (from === 'car' || from === 'phone') lastNative = Date.now();
    if (f.stale || (f.time && f.time === lastTime)) return;     // keep-alive re-send is not a new reading
    lastTime = f.time || null;
    var now = Date.now(), v = null;
    if (f.speed != null && isFinite(+f.speed) && +f.speed >= 0) v = +f.speed * 3.6;
    else if (prev && (+f.acc || 0) < 60) {
      var dt = (now - prev.t) / 1000;
      if (dt >= 0.8 && dt < 15) v = hav(prev.lat, prev.lon, +f.lat, +f.lon) / dt * 3.6;
    }
    prev = { lat: +f.lat, lon: +f.lon, t: now };
    if (v != null) feed(v);
  }
  window.__aaLoc = function (f) { onFix(f, f && f.src === 'car' ? 'car' : 'phone'); };
  window.addEventListener('carlocation', function (e) { if (e.detail) window.__aaLoc(e.detail); });
  if (window.__carLocation) window.__aaLoc(window.__carLocation);
  var watchId = null;
  function startBrowserGps() {
    if (watchId != null || !navigator.geolocation || SIM) return;
    try {
      watchId = navigator.geolocation.watchPosition(function (p) {
        onFix({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, speed: p.coords.speed, time: p.timestamp }, 'browser');
      }, function () {}, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
    } catch (e) {}
  }
  setTimeout(function () { if (Date.now() - lastNative > 3000 && !SIM) startBrowserGps(); }, 1500);
  function speedKnown() { return !!SIM || kmh != null; }
  function fresh() { return !!SIM || Date.now() - lastFresh < FRESH_MS; }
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
    if (SIM) { setChip('sim', 'הדגמה · ' + Math.round(kmh == null ? 0 : kmh) + ' קמ"ש'); return; }
    if (kmh == null) { setChip('', 'מהירות לא ידועה'); return; }
    if (!fresh()) { setChip(locked ? 'lock' : '', locked ? 'וידאו נעול · אין GPS' : 'אין אות GPS'); return; }
    setChip(locked ? 'lock' : 'ok', Math.round(kmh) + ' קמ"ש' + (locked ? ' · וידאו נעול' : ''));
  }
  function simSync() { var want = SIM === 'fast' && SL.enabled(); if (want !== locked) { locked = want; applyLock(); } paintChip(); }
  setInterval(function () { if (!SIM) evalLock(); else simSync(); }, 1000);
  SL.onChange(function () { if (!SIM) evalLock(); else simSync(); });
  function isVideo() { return !!(cur && cur.type === 'video'); }
  function applyLock() { document.body.classList.toggle('locked', locked); paintPlayer(); renderMain(); }

  // ---------- demo library (synthesized tunes + generated test-pattern clips; no copyrighted content) ----------
  function simLib() {
    var A = [
      ['זריחה בכביש 6', 'להקת הבדיקה', 'נסיעה ארוכה', 1, 32, 'Music', 2],
      ['רוח מהים', 'נועה דמו', 'קיץ בצפון', 2, 30, 'Music', 5],
      ['Night Drive Demo', 'Synth Lab', 'Demo Tapes', 3, 28, 'Download', 1],
      ['שקיעה בערבה', 'להקת הבדיקה', 'נסיעה ארוכה', 4, 34, 'Music', 9],
      ['Morning Coffee', 'Synth Lab', 'Demo Tapes', 1, 32, 'Download', 12],
      ['בדרך הביתה', 'נועה דמו', 'קיץ בצפון', 3, 28, 'Music', 15],
      ['Highway Loop', 'Test Signal', 'Loops', 2, 30, 'Bluetooth', 20],
      ['ירושלים בלילה', 'רועי סינתי', 'אורות', 4, 34, 'Music', 26],
      ['Coastline', 'Test Signal', 'Loops', 1, 32, 'Bluetooth', 33],
      ['פקק בבוקר', 'רועי סינתי', 'אורות', 2, 30, 'Music', 41]
    ];
    var V = [
      ['טיול לים המלח', 'Camera', 1, 640, 360, 1],
      ['יום הולדת לנועם', 'WhatsApp Video', 2, 640, 360, 3],
      ['Test Pattern', 'Download', 1, 480, 270, 6],
      ['מנדלברוט בתנועה', 'Movies', 2, 480, 270, 11],
      ['הדרך לאילת', 'Camera', 1, 1280, 720, 18]
    ];
    var now = Date.now(), day = 864e5;
    var paths = { Music: 'Music/', Download: 'Download/', Bluetooth: 'Bluetooth/', Camera: 'DCIM/Camera/', 'WhatsApp Video': 'Android/media/com.whatsapp/WhatsApp/Media/WhatsApp Video/', Movies: 'Movies/' };
    return {
      audio: A.map(function (a, i) { return { id: 'a' + i, type: 'audio', title: a[0], artist: a[1], album: a[2], duration: a[4] * 1000, size: a[4] * 6000, mime: 'audio/mpeg', folder: a[5], bucketId: 'b-' + a[5], path: paths[a[5]], added: now - a[6] * day, src: '/media/sim/tune' + a[3] + '.mp3', thumb: '' }; }),
      video: V.map(function (v, i) { return { id: 'v' + i, type: 'video', title: v[0], duration: 16000, size: 300000 + i * 41000, mime: 'video/mp4', folder: v[1], bucketId: 'b-' + v[1], path: paths[v[1]], added: now - v[5] * day, width: v[3], height: v[4], src: '/media/sim/clip' + v[2] + '.mp4', thumb: '/media/sim/clip' + v[2] + '.jpg' }; })
    };
  }
  var artCache = {};
  function genArt(it) {          // colourful placeholder for songs without album art (demo)
    var k = (it.album || it.title || '') + '|' + (it.artist || '');
    if (artCache[k]) return artCache[k];
    var h = 0; for (var i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) >>> 0;
    var c = document.createElement('canvas'); c.width = c.height = 240;
    var g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 240, 240);
    gr.addColorStop(0, 'hsl(' + (h % 360) + ',75%,55%)'); gr.addColorStop(1, 'hsl(' + ((h >>> 8) % 360) + ',70%,22%)');
    g.fillStyle = gr; g.fillRect(0, 0, 240, 240);
    g.globalAlpha = .18; g.fillStyle = '#fff';
    for (var j = 0; j < 5; j++) { g.beginPath(); g.arc((h >>> j) % 240, (h >>> (j + 3)) % 240, 30 + ((h >>> j) % 60), 0, 7); g.fill(); }
    g.globalAlpha = .95; g.font = 'bold 110px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(((it.album || it.title || '♪').trim()[0] || '♪'), 120, 128);
    return (artCache[k] = c.toDataURL('image/jpeg', .8));
  }
  function thumbOf(it) { return it.thumb || (SIM && it.type === 'audio' ? genArt(it) : ''); }

  // ---------- loading from the app ----------
  function parse(s) { try { return JSON.parse(s || '{}') || {}; } catch (e) { return {}; } }
  function readAccess() { var a = parse(B.mediaAccess()); access = { audio: !!a.audio, video: !!a.video, asked: !!a.asked }; return access; }
  var loadSeq = 0;
  function loadAll(done) {
    var my = ++loadSeq, out = { audio: [], video: [] }, types = ['audio', 'video'], ti = 0, off = 0;
    function stepLoad() {
      if (my !== loadSeq) return;
      if (ti >= types.length) { lib = out; done(); return; }
      var t = types[ti];
      if (!access[t]) { ti++; off = 0; setTimeout(stepLoad, 0); return; }
      var r = parse(B.listMedia(t, off, 400));
      if (!r.ok) { ti++; off = 0; setTimeout(stepLoad, 0); return; }
      var items = r.items || [];
      out[t] = out[t].concat(items); off += items.length;
      if (!items.length || off >= (r.total || 0) || off >= 6000) { ti++; off = 0; }
      setTimeout(stepLoad, 0);
    }
    stepLoad();
  }
  var permTimer = null;
  function startPermPoll() {
    if (permTimer || !hasMedia) return;
    permTimer = setInterval(function () {
      var was = access.audio + ',' + access.video; readAccess();
      if (access.audio + ',' + access.video !== was) boot();
      if (access.audio && access.video) { clearInterval(permTimer); permTimer = null; }
    }, 1500);
  }
  function boot() {
    if (SIM) {
      if (SIM === 'web') { mode = 'web'; renderAll(); return; }
      if (SIM === 'old') { mode = 'old'; renderAll(); return; }
      if (SIM === 'perm') { mode = 'perm'; access = { audio: false, video: false }; renderAll(); return; }
      access = { audio: true, video: true };
      lib = SIM === 'empty' ? { audio: [], video: [] } : simLib(); mode = 'ok'; renderAll(); afterLoad(); return;
    }
    if (!hasBridge) { mode = 'web'; renderAll(); return; }
    if (!hasMedia) { mode = 'old'; renderAll(); return; }
    readAccess();
    if (!access.audio && !access.video) { mode = 'perm'; renderAll(); startPermPoll(); return; }
    if (!access.audio || !access.video) startPermPoll();
    mode = 'loading'; renderAll();
    loadAll(function () { mode = 'ok'; relink(); renderAll(); afterLoad(); });
  }
  function relink() {   // file URLs carry a per-run token, so refresh the current item / queue from the new list
    function find(it) { var l = lib[it.type] || []; for (var i = 0; i < l.length; i++) if (String(l[i].id) === String(it.id)) return l[i]; return null; }
    if (cur) { var n = find(cur); if (n) cur = n; }
    queue = queue.map(function (q) { return find(q) || q; });
  }

  // ---------- lists ----------
  function norm(s) { return String(s || '').toLowerCase().replace(/[\u0591-\u05C7]/g, ''); }
  function matches(it) {
    if (!search) return true;
    var hay = norm([it.title, it.artist, it.album, it.folder, it.name].join(' ')), words = norm(search).split(/\s+/).filter(Boolean);
    return words.every(function (w) { return hay.indexOf(w) >= 0; });
  }
  function sorted(arr) {
    var a = arr.slice();
    if (S.sort === 'name') { var col = new Intl.Collator('he', { sensitivity: 'base', numeric: true }); a.sort(function (x, y) { return col.compare(x.title || '', y.title || ''); }); }
    else a.sort(function (x, y) { return (y.added || 0) - (x.added || 0); });
    return a;
  }
  function visibleList() {
    if (tab === 'folders') {
      if (!folder) return [];
      return sorted(lib.audio.concat(lib.video).filter(function (it) { return it.bucketId === folder.id && matches(it); }));
    }
    return sorted(lib[tab].filter(matches));
  }
  function folderList() {
    var m = {}, out = [];
    lib.audio.concat(lib.video).forEach(function (it) {
      var k = it.bucketId || it.folder || '?', f = m[k];
      if (!f) { f = m[k] = { id: k, name: it.folder || 'ללא שם', path: it.path || '', audio: 0, video: 0, latest: 0, thumb: '' }; out.push(f); }
      f[it.type]++; if ((it.added || 0) > f.latest) f.latest = it.added || 0;
      if (!f.thumb && it.type === 'video' && it.thumb) f.thumb = it.thumb;
    });
    if (search) out = out.filter(function (f) { return norm(f.name + ' ' + f.path).indexOf(norm(search)) >= 0; });
    var col = new Intl.Collator('he', { sensitivity: 'base', numeric: true });
    out.sort(S.sort === 'name' ? function (a, b) { return col.compare(a.name, b.name); } : function (a, b) { return b.latest - a.latest; });
    return out;
  }
  var shown = [], folderCache = [];
  function ago(t) {
    if (!t) return ''; var d = Math.floor((Date.now() - t) / 864e5);
    return d <= 0 ? 'היום' : d === 1 ? 'אתמול' : d < 30 ? 'לפני ' + d + ' ימים' : new Date(t).toLocaleDateString('he-IL');
  }
  function isCur(it) { return !!cur && cur.type === it.type && String(cur.id) === String(it.id); }
  function cardHtml(it, i) {
    var now = isCur(it), th = thumbOf(it), d = it.duration ? fmt(it.duration / 1000) : '', saved = S.pos[key(it)];
    if (it.type === 'video') {
      return '<button class="card v' + (now ? ' now' : '') + '" type="button" data-i="' + i + '">' +
        '<div class="th"><i>🎬</i>' + (th ? '<img loading="lazy" alt="" src="' + esc(th) + '" onerror="this.remove()">' : '') + (d ? '<em>' + d + '</em>' : '') + (now ? '<u>' + (playingNow() ? '▶ מתנגן' : '⏸') + '</u>' : '') + '</div>' +
        '<div class="tx"><b>' + esc(it.title) + '</b><span>📁 ' + esc(it.folder || '') + '</span><span>' + esc([it.height ? it.height + 'p' : '', it.size ? mb(it.size) : '', ago(it.added)].filter(Boolean).join(' · ') + (saved ? ' · המשך מ-' + fmt(saved) : '')) + '</span></div></button>';
    }
    return '<button class="card a' + (now ? ' now' : '') + '" type="button" data-i="' + i + '">' +
      '<div class="th sq"><i>🎵</i>' + (th ? '<img loading="lazy" alt="" src="' + esc(th) + '" onerror="this.remove()">' : '') + (now ? '<u>' + (playingNow() ? '▶' : '⏸') + '</u>' : '') + '</div>' +
      '<div class="tx"><b>' + esc(it.title) + '</b><span>' + esc([it.artist, it.album].filter(Boolean).join(' · ') || it.folder || '') + '</span></div>' +
      '<div class="du">' + d + '</div></button>';
  }
  function stateHtml(ic, title, sub, btns) {
    return '<div class="state"><div class="cic">' + ic + '</div><b>' + esc(title) + '</b>' + (sub ? '<small>' + esc(sub).replace(/\n/g, '<br>') + '</small>' : '') + (btns ? '<div class="eb">' + btns + '</div>' : '') + '</div>';
  }
  var OLD_MSG = 'הנגן מהטלפון דורש את Car Hub בגרסה 2.8 ומעלה.\nהתקינו את הגרסה החדשה (דרך KingInstaller, כעדכון) ופתחו שוב את המסך.';
  function emptyHtml(t) {
    if (t === 'audio') return stateHtml('🎵', 'לא נמצאו שירים בטלפון', 'שירים שהורדתם לטלפון (MP3, M4A, FLAC וכו׳) יופיעו כאן.\nשירים מספוטיפי או מיוטיוב מיוזיק לא נשמרים כקבצים ולכן לא יופיעו.');
    if (t === 'video') return stateHtml('🎬', 'לא נמצאו סרטונים בטלפון', 'סרטונים מהמצלמה, מוואטסאפ ומההורדות יופיעו כאן.');
    return stateHtml('📁', 'לא נמצאו קבצים בטלפון', 'אין בטלפון שירים או סרטונים שהאפליקציה יכולה לראות.');
  }
  function permPartHtml(what) { return '<div class="note">🔐 אין אישור גישה ל' + what + '. <button class="btn sm" type="button" data-act="grant">אשר גישה</button></div>'; }
  function toolbarHtml() {
    var h = '<div class="bar">';
    if (tab === 'folders' && folder) h += '<button class="cp hi" type="button" data-act="up">→ כל התיקיות</button><span class="fname">📁 ' + esc(folder.name) + '</span>';
    h += '<button class="cp' + (S.sort === 'recent' ? ' on' : '') + '" type="button" data-sort="recent">🕒 חדשים</button>';
    h += '<button class="cp' + (S.sort === 'name' ? ' on' : '') + '" type="button" data-sort="name">א–ב שם</button>';
    if (tab !== 'folders' || folder) {
      h += '<button class="cp go" type="button" data-act="all">▶ נגן הכול</button>';
      h += '<button class="cp" type="button" data-act="shufall">🔀 ערבב הכול</button>';
    }
    if (search) h += '<button class="cp srch" type="button" data-act="clear">✕ «' + esc(search) + '»</button>';
    var n = tab === 'folders' ? '' : (tab === 'audio' ? lib.audio.length + ' שירים' : lib.video.length + ' סרטונים');
    if (n) h += '<span class="cnt">' + n + '</span>';
    return h + '</div>';
  }
  function findItem(type, id) { var l = lib[type] || []; for (var i = 0; i < l.length; i++) if (String(l[i].id) === String(id)) return l[i]; return null; }
  function resumeHtml() {
    var L = S.last; if (!L || cur) return '';
    var it = findItem(L.type, L.id); if (!it || !(L.pos > 5)) return '';
    return '<button class="resume" type="button" data-act="resume"><span class="ri">⏯</span><span class="rt"><b>המשך מאיפה שהפסקת</b><span>' + esc(it.title) + ' · ' + fmt(L.pos) + '</span></span></button>';
  }
  function renderMain() {
    var m = $('main'), h = '';
    document.body.classList.toggle('nolib', mode !== 'ok');
    if (mode === 'web') h = stateHtml('📱', 'הנגן עובד בתוך האפליקציה', 'פתחו את המסך הזה באפליקציית Car Hub (בטלפון או ברכב)\nכדי לנגן שירים וסרטונים ששמורים בטלפון.', '<button class="btn" type="button" data-act="demo">▶ הדגמה</button>');
    else if (mode === 'old') h = stateHtml('⬆️', 'צריך לעדכן את האפליקציה', OLD_MSG, '<button class="btn" type="button" data-act="demo">▶ הדגמה</button>');
    else if (mode === 'perm') h = stateHtml('🔐', 'צריך אישור גישה למוזיקה ולסרטונים', 'לחצו «אשר גישה». בטלפון ייפתח חלון של אנדרואיד – בחרו «אפשר».\nברכב: עשו את זה כשהרכב עומד. אם החלון לא מופיע, ייפתחו הגדרות האפליקציה ← הרשאות ← מוזיקה וסרטונים.', '<button class="btn hi" type="button" data-act="grant">🔓 אשר גישה בטלפון</button>');
    else if (mode === 'loading') h = '<div class="state"><div class="spin"></div><br>טוען את הספרייה מהטלפון…</div>';
    else {
      h += toolbarHtml() + resumeHtml();
      if (tab === 'folders' && !folder) {
        var fl = folderList(); folderCache = fl;
        if (!fl.length) h += search ? stateHtml('🔍', 'לא נמצאו תיקיות', 'נסו מילים אחרות') : emptyHtml('folders');
        else h += '<div class="cards">' + fl.map(function (f, i) {
          var cnt = [f.audio ? f.audio + ' שירים' : '', f.video ? f.video + ' סרטונים' : ''].filter(Boolean).join(' · ');
          return '<button class="card f" type="button" data-f="' + i + '"><div class="th sq"><i>📁</i>' + (f.thumb ? '<img loading="lazy" alt="" src="' + esc(f.thumb) + '" onerror="this.remove()">' : '') + '</div>' +
            '<div class="tx"><b>' + esc(f.name) + '</b><span>' + esc(cnt) + '</span><span dir="ltr" class="pth">' + esc(f.path) + '</span></div><div class="du">‹</div></button>';
        }).join('') + '</div>';
      } else {
        var missing = (tab === 'video' && !access.video) || (tab === 'audio' && !access.audio);
        if (missing) h += permPartHtml(tab === 'video' ? 'סרטונים' : 'מוזיקה');
        shown = visibleList();
        if (!shown.length) h += search ? stateHtml('🔍', 'לא נמצא «' + search + '»', 'נסו מילים אחרות או נקו את החיפוש') : (missing ? '' : emptyHtml(tab));
        else h += '<div class="cards' + (tab === 'audio' || tab === 'folders' ? ' list' : '') + '">' + shown.map(cardHtml).join('') + '</div>';
      }
    }
    m.innerHTML = h;
  }
  function paintTabs() { Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === tab); }); }
  function renderAll() { paintTabs(); renderMain(); paintSbox(); paintPlayer(); }

  // ---------- player ----------
  function key(it) { return (SIM ? 'sim:' : '') + it.type + ':' + it.id; }
  function playingNow() { return !!cur && !mv.paused && !mv.ended; }
  function buildOrder(startIdx) {
    order = queue.map(function (_, i) { return i; });
    if (S.shuffle) {
      for (var i = order.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = order[i]; order[i] = order[j]; order[j] = t; }
      var k = order.indexOf(startIdx); if (k > 0) { order.splice(k, 1); order.unshift(startIdx); }
    }
    op = Math.max(0, order.indexOf(startIdx));
  }
  function playFrom(list, idx, startAt) {
    if (!list.length) return;
    queue = list.slice(); buildOrder(idx); minimized = false; load(queue[order[op]], startAt, true);
    if (isVideo()) pushView('player');
    if (!locked || !isVideo()) { try { window.scrollTo(0, 0); } catch (e) {} }
  }
  var pendingSeek = 0;
  function load(it, startAt, play) {
    savePos();
    cancelXcode(); cur = it; hideErr(); recoverTries = 0; retries = 0; clearStall(); clearFirstPlay();
    var p = startAt != null ? startAt : (S.pos[key(it)] || 0);
    pendingSeek = p > 3 ? p : 0;
    wantPlay = !!play;
    // בחירת נתיב לפני הניגון: סרטון קשה (HEVC / HDR / 10-bit / מעל 1080p) → ישר לנגן הטבעי; אחרת ה-<video> של הדף
    tried = {}; pathLog = [];
    startPath(it, firstPath(it), 'start');
    S.last = { type: it.type, id: it.id, pos: pendingSeek || 0, title: it.title }; save();
    paintPlayer(); renderMain();
  }
  onMv('loadedmetadata', function () {
    if (pendingSeek && isFinite(mv.duration) && pendingSeek < mv.duration - 3) { try { mv.currentTime = pendingSeek; } catch (e) {} }
    pendingSeek = 0; paintTime();
  });
  // פוקוס השמע נתבקש *לפני* play(): ככה הבקשה שלנו קודמת לבקשה של ה-WebView עצמו ולא דוחפת אותה החוצה (זה היה הניתוק אחרי שנייה).
  function doPlay() {
    var pr; if (cur && wantPlay) notifyPlaying(true);
    try { pr = mv.play(); } catch (e) {}
    if (pr && pr.catch) pr.catch(function (er) { paintPlayBtn(); dlog('play() rejected: ' + (er && er.name || er)); });
    if (cur && cur.type === 'video' && !confirmed && !fpTO && wantPlay && !xcRunning) armFirstPlay(cur, path === 'native' ? 9000 : 6000);
  }
  function toggle() {
    if (!cur) return;
    if (mv.paused || mv.ended) { wantPlay = true; retries = 0; recoverTries = 0; if (mv.ended) mv.currentTime = 0; doPlay(); } else { wantPlay = false; mv.pause(); }
  }
  function step(d, auto) {
    if (!cur || !queue.length) return;
    if (d < 0 && mv.currentTime > 4) { mv.currentTime = 0; return; }
    var n = op + d;
    if (n >= order.length) {
      if (S.repeat === 'all') { if (S.shuffle) buildOrder(order[0]); n = 0; }
      else if (auto) { wantPlay = false; notifyPlaying(false); delete S.pos[key(cur)]; if (S.last) S.last.pos = 0; save(); paintPlayer(); renderMain(); return; }
      else return;
    }
    if (n < 0) n = S.repeat === 'all' ? order.length - 1 : 0;
    op = n; load(queue[order[op]], 0, true);
  }
  function seekBy(s) { if (!cur || !isFinite(mv.duration)) return; mv.currentTime = Math.max(0, Math.min(mv.duration - 0.5, mv.currentTime + s)); }
  function closePlayer() {
    if (fs) exitFs(false);
    savePos(); wantPlay = false; cancelXcode(); hideErr(); clearFirstPlay(); try { mv.pause(); mv.removeAttribute('src'); mv.load(); } catch (e) {}
    if (mv !== realV) { mv = realV; } path = 'web';
    try { realV.muted = false; realV.volume = 1; } catch (e) {}
    minimized = false; cur = null; queue = []; order = []; op = -1; notifyPlaying(false); try { if (B && B.mediaStop) B.mediaStop(); } catch (e) {}
    clearStall(); mv.volume = 1; showDiag(false);
    paintPlayer(); renderMain();
  }
  function savePos() {
    if (!cur) return;
    var t = mv.currentTime || 0, d = isFinite(mv.duration) ? mv.duration : (cur.duration || 0) / 1000;
    if (pendingSeek) t = pendingSeek;
    var k = key(cur);
    if (d && t > d - 8) t = 0;            // finished = start over next time
    if (t > 5) S.pos[k] = Math.round(t); else delete S.pos[k];
    var ks = Object.keys(S.pos); if (ks.length > 300) delete S.pos[ks[0]];
    S.last = { type: cur.type, id: cur.id, pos: Math.round(t), title: cur.title };
    save();
  }
  setInterval(function () { if (playingNow()) savePos(); }, 5000);
  window.addEventListener('pagehide', function () { savePos(); try { if (B && B.nvCmd && !SIM) B.nvCmd('stop', 0); if (B && B.mediaStop && !SIM) B.mediaStop(); } catch (e) {} });
  document.addEventListener('visibilitychange', function () { if (document.hidden) savePos(); });

  var notified = null, retries = 0, recoverTries = 0, playingAt = 0, stallTO = null;
  function notifyPlaying(on) {
    if (notified === on) return; notified = on;
    try { if (!B) return; if (B.mediaPlayingEx) B.mediaPlayingEx(!!on, isVideo()); else if (B.mediaPlaying) B.mediaPlaying(!!on); } catch (e) {}
  }
  // פוקוס מהאפליקציה (2.10): 'loss' = אפליקציה אחרת באמת לקחה את השמע לצמיתות (לא הבקשה של ה-WebView עצמו) → עוצרים בנימוס, בלי הפעלה אוטומטית.
  // 'duck' = מנמיכים, 'unduck'/'gain' = מחזירים. אובדן זמני לא עוצר כלום.
  window.__aaMediaFocus = function (e) {
    if (e === 'duck') { try { mv.volume = 0.3; } catch (x) {} }
    else if (e === 'unduck' || e === 'gain') { try { mv.volume = 1; } catch (x) {} }
    else if (e === 'loss') { if (playingNow()) { wantPlay = false; retries = 99; mv.pause(); } notified = false; }
  };
  // פקודות מה-MediaSession של המערכת (מסך הרכב / כפתורי מדיה / התראה)
  window.__aaMediaCmd = function (c) {
    if (!cur) return; c = String(c);
    if (c === 'play') { if (mv.paused || mv.ended) { wantPlay = true; retries = 0; if (mv.ended) mv.currentTime = 0; doPlay(); } }
    else if (c === 'pause' || c === 'stop') { wantPlay = false; mv.pause(); }
    else if (c === 'next') step(1, false);
    else if (c === 'prev') step(-1, false);
    else if (c.indexOf('seekby:') === 0) seekBy(+c.slice(7) || 0);
    else if (c.indexOf('seek:') === 0) { var t = +c.slice(5); if (isFinite(t) && isFinite(mv.duration)) mv.currentTime = Math.max(0, Math.min(mv.duration - 0.5, t)); }
  };
  var sessTO = null;
  function pushSession() {
    if (SIM || !B || !B.mediaSession || sessTO) return;
    sessTO = setTimeout(function () {
      sessTO = null;
      try {
        var d = isFinite(mv.duration) && mv.duration > 0 ? mv.duration * 1000 : (cur && cur.duration) || 0;
        var st = !cur ? 'stopped' : playingNow() ? (mv.readyState >= 3 ? 'playing' : 'buffering') : 'paused';
        B.mediaSession(JSON.stringify({
          state: st, type: cur ? cur.type : '', id: cur ? String(cur.id) : '', title: cur ? cur.title : '', artist: cur ? (cur.artist || cur.folder || '') : '', album: cur ? (cur.album || '') : '',
          durationMs: Math.round(d), posMs: Math.round((mv.currentTime || 0) * 1000), hasPrev: op > 0 || S.repeat === 'all', hasNext: op < order.length - 1 || S.repeat === 'all'
        }));
      } catch (e) {}
    }, 150);
  }
  function renderCardsNow() { if (mode === 'ok') renderMain(); }
  function clearStall() { if (stallTO) { clearTimeout(stallTO); stallTO = null; } }

  // ---------- סרטוני מצלמה (HEVC / HDR / 10-bit / 4K-8K): שלושה נתיבים ----------
  // web    = ה-<video> של הדף (WhatsApp / H.264 / מוזיקה)
  // native = ExoPlayer באפליקציה (2.12+) עם המפענח החומרתי של הטלפון, מצויר מעל תיבת הווידאו  ← ברירת המחדל לסרטוני מצלמה
  // xcode  = האפליקציה ממירה לעותק H.264 SDR (480p) במטמון ומנגנת אותו ב-<video>                ← גיבוי
  // סדר: נבחר מראש לפי videoInfo; כל כישלון (שגיאה / אין תמונה או התקדמות תוך כמה שניות) עובר לנתיב הבא, בלי לולאות טעינה.
  var path = 'web', tried = {}, pathLog = [], confirmed = false, fpTO = null, xcStatus = null;
  var xcRunning = false, xcSrc = null, xcTimer = null;
  S.vp = S.vp || {};
  function canXcode() { return !!(B && typeof B.prepareVideo === 'function' && typeof B.prepareStatus === 'function'); }
  function hasNative() { return !!(B && typeof B.nvOpen === 'function' && typeof B.nvState === 'function' && typeof B.nvRect === 'function'); }
  function infoOf(it) {
    if (it._info !== undefined) return it._info;
    var r = null; try { if (B && typeof B.videoInfo === 'function' && !SIM) { r = parse(B.videoInfo(String(it.id))); if (!r.ok) { dlog('videoInfo: ' + JSON.stringify(r)); r = null; } } } catch (e) {}
    return (it._info = r);
  }
  function isHard(it) {
    var i = infoOf(it);
    if (i) return /hevc|h265|dolby|av01|vp9/i.test(i.mime || '') || !!i.hdr || (i.bitDepth || 8) > 8 || Math.max(i.w || 0, i.h || 0) > 1920 || (i.fps || 0) > 60 || i.platformDecoder === false;
    return Math.max(it.width || 0, it.height || 0) > 1920;
  }
  function avail(p) { return p === 'web' || (p === 'native' && hasNative()) || (p === 'xcode' && canXcode()); }
  function firstPath(it) {
    if (it.type !== 'video' || SIM) return 'web';
    var rem = S.vp[key(it)];
    if (rem && avail(rem)) return rem;
    if (isHard(it)) return hasNative() ? 'native' : canXcode() ? 'xcode' : 'web';
    return 'web';
  }
  function nextPath() {
    var o = ['native', 'xcode', 'web'];
    for (var i = 0; i < o.length; i++) if (!tried[o[i]] && avail(o[i])) return o[i];
    return null;
  }
  function codecName(it) {
    var i = infoOf(it), m = i && i.mime || '';
    var n = /hevc|h265/i.test(m) ? 'HEVC' : /dolby/i.test(m) ? 'Dolby Vision' : /av01/i.test(m) ? 'AV1' : /avc|h264/i.test(m) ? 'H.264' : /vp9/i.test(m) ? 'VP9' : '';
    return [n, i && i.hdr ? 'HDR' : '', i && i.bitDepth > 8 ? i.bitDepth + '-bit' : '', i && i.w && i.h ? Math.max(i.w, i.h) + '×' + Math.min(i.w, i.h) : '', i && i.fps > 0 ? i.fps + 'fps' : ''].filter(Boolean).join(' · ');
  }
  var PATH_HE = { web: 'נגן הדף', native: 'נגן הטלפון', xcode: 'עותק מומר' };
  function startPath(it, p, why) {
    tried[p] = true; path = p; confirmed = false;
    pathLog.push(p + '(' + why + ')');
    dlog('path ' + p + ' [' + why + '] ' + (it.type === 'video' ? codecName(it) || ((it.width || '?') + 'x' + (it.height || '?')) : 'audio') + ' id=' + it.id);
    hideErr(); clearStall(); cancelXcode(); clearFirstPlay();
    var prev = mv, at = pendingSeek || 0;
    mv = p === 'native' ? NV : realV;
    if (prev !== mv || p === 'xcode') { try { prev.pause(); prev.removeAttribute('src'); prev.load(); } catch (e) {} }
    if (p === 'native') {
      nvRectKey = ''; pendingSeek = 0;
      try { realV.muted = true; realV.volume = 0; } catch (e) {}
      if (wantPlay) notifyPlaying(true);
      NV.open(it, at, wantPlay); try { NV.volume = 1; } catch (e) {}
      syncNativeRect();
      if (wantPlay) armFirstPlay(it, 9000);
    } else if (p === 'xcode') {
      try { realV.muted = false; realV.volume = 1; } catch (e) {}
      if (fs) exitFs(false);
      startXcode(it);
    } else {
      try { realV.muted = false; realV.volume = 1; } catch (e) {}
      realV.src = it.src; try { realV.load(); } catch (e) {}
      if (wantPlay) { doPlay(); armFirstPlay(it, 6000); }
    }
    paintPlayer();
  }
  function pathFailed(why) {
    if (!cur || !$('perr').classList.contains('hidden')) return;     // כבר מוצגת שגיאה לסרטון הזה
    clearFirstPlay();
    dlog('FAIL ' + path + ': ' + why + ' | ' + elState());
    if (cur.type === 'video' && !SIM) {
      if (S.vp[key(cur)] === path) { delete S.vp[key(cur)]; save(); }
      var n = nextPath();
      if (n) { startPath(cur, n, path + ' failed'); return; }
    }
    if (fs) exitFs(false);
    var cn0 = cur.type === 'video' ? codecName(cur) : '';
    showErr('לא ניתן לנגן את הקובץ הזה' + (cn0 ? ' (' + cn0 + ')' : cur.mime ? ' (' + cur.mime + ')' : '') +
      (cur.type === 'video' && !SIM ? (hasNative() ? '. ניסיתי: ' + pathLog.map(function (x) { return PATH_HE[x.split('(')[0]] || x; }).join(' ← ') + '. צלמו מסך עם חלון האבחון ושלחו.' : '. עדכנו את האפליקציה לגרסה 2.13 – היא מנגנת סרטוני מצלמה (HEVC/HDR) בנגן של הטלפון, עם שמע.') : ''));
    if (cur.type === 'video') showDiag(true);
    else if (op < order.length - 1) setTimeout(function () { if (!$('perr').classList.contains('hidden')) step(1, true); }, 4000);
  }
  // אישור שהנתיב עובד: יש התקדמות בזמן ויש תמונה. בלי זה תוך כמה שניות מהבקשה לנגן → הנתיב הבא (לא טעינה מחדש בלולאה).
  function clearFirstPlay() { if (fpTO) { clearTimeout(fpTO); fpTO = null; } }
  function armFirstPlay(it, ms) {
    clearFirstPlay();
    if (confirmed || it.type !== 'video') return;
    var t0 = mv.currentTime || 0, eng = mv;
    fpTO = setTimeout(function () {
      fpTO = null;
      if (cur !== it || mv !== eng || confirmed) return;
      if (!wantPlay) return;                     // המשתמש עצר: נבדוק שוב בניגון הבא
      var moved = (mv.currentTime || 0) > t0 + 0.3, pic = (mv.videoWidth || 0) > 0;
      if (moved && pic) { markOk(); return; }
      pathFailed('no ' + (moved ? 'picture' : pic ? 'progress' : 'progress+picture') + ' after ' + Math.round(ms / 1000) + 's');
    }, ms);
  }
  function markOk() {
    if (confirmed || !cur) return; confirmed = true; clearFirstPlay();
    dlog('OK ' + path + ' ' + (mv.videoWidth || 0) + 'x' + (mv.videoHeight || 0) + ' t=' + (mv.currentTime || 0).toFixed(1));
    if (cur.type === 'video' && !SIM && (path !== 'web' || isHard(cur))) { S.vp[key(cur)] = path; save(); }
  }
  // ---------- המרה (גיבוי) ----------
  function showXc(pct, txt, sub) {
    var x = $('xc'); x.classList.remove('hidden'); hideErr();
    $('xcTxt').textContent = txt || 'ממיר את הסרטון לפורמט שהנגן יודע להציג…';
    $('xcPct').textContent = pct > 0 ? pct + '%' : '';
    $('xcFill').style.width = (pct > 0 ? pct : 4) + '%';
    var cn = cur && codecName(cur); $('xcSub').textContent = sub || ((cn ? cn + ' · ' : '') + 'ההמרה פעם אחת, אחר כך הסרטון נפתח מיד');
    if (minimized) { minimized = false; paintPlayer(); }
  }
  function hideXc() { $('xc').classList.add('hidden'); }
  function startXcode(it) {
    if (xcRunning || !canXcode()) { pathFailed('xcode unavailable'); return; }
    xcRunning = true; xcSrc = null; xcStatus = null;
    showXc(0);
    var id = String(it.id), r = {}; try { r = parse(B.prepareVideo(id)); } catch (e) {}
    xcStatus = r;
    if (!r.state) { xcRunning = false; hideXc(); pathFailed('prepareVideo refused ' + JSON.stringify(r)); return; }
    (function poll() {
      xcTimer = setTimeout(function () {
        if (!xcRunning || cur !== it) return;
        var st = {}; try { st = parse(B.prepareStatus(id)); } catch (e) {}
        xcStatus = st;
        if (st.state === 'done' && st.src) {
          xcRunning = false; xcSrc = st.src; hideXc(); dlog('xcode done → ' + st.src);
          realV.src = st.src; try { realV.load(); } catch (e) {}
          if (wantPlay) { doPlay(); armFirstPlay(it, 6000); }
        } else if (st.state === 'running') { showXc(+st.pct || 0, null, (codecName(it) ? codecName(it) + ' · ' : '') + 'ניסיון ' + (st.attempt || 1) + '/3' + (st.mode ? ' · ' + st.mode : '')); poll(); }
        else { xcRunning = false; hideXc(); pathFailed('conversion ' + (st.state || '?') + ': ' + (st.error || '')); }
      }, 700);
    })();
  }
  function cancelXcode() {
    var was = xcRunning;
    xcRunning = false; xcSrc = null; if (xcTimer) { clearTimeout(xcTimer); xcTimer = null; }
    hideXc();
    if (was) { try { B.cancelPrepare && B.cancelPrepare(); } catch (e) {} }
  }
  // ---------- מיקום הנגן הטבעי מעל תיבת הווידאו ----------
  var nvRectKey = '';
  function syncNativeRect() {
    if (mv !== NV || !hasNative()) return;
    var pb = $('pbox'), r = pb.getBoundingClientRect(), tb = document.querySelector('.top'), topB = tb ? Math.max(0, tb.getBoundingClientRect().bottom) : 0;
    var ct = Math.max(r.top, topB), cb = Math.min(r.bottom, window.innerHeight);
    var vis = !!cur && isVideo() && !minimized && !locked && !typing && !document.hidden && r.width > 4 && cb > ct && !$('player').classList.contains('hidden');
    var k = [vis, Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height), Math.round(ct), Math.round(cb)].join(',');
    if (k === nvRectKey) return; nvRectKey = k;
    try { B.nvRect(r.left, r.top, r.width, r.height, ct, cb, window.devicePixelRatio || 1, vis); } catch (e) {}
  }
  setInterval(syncNativeRect, 120);
  window.addEventListener('scroll', syncNativeRect, { passive: true });
  window.addEventListener('resize', syncNativeRect);
  // ---------- חלון אבחון ----------
  var diagOn = false;
  function elState() {
    var e = realV.error, n = NV.state();
    return 'web rs=' + realV.readyState + ' ns=' + realV.networkState + ' err=' + (e ? e.code + ':' + (e.message || '') : '-') + ' vw=' + realV.videoWidth + ' t=' + (realV.currentTime || 0).toFixed(1) +
      ' | native st=' + (n.st || '-') + (n.err ? ' ' + n.err : '') + ' w=' + (n.w || 0) + ' pos=' + ((n.pos || 0) / 1000).toFixed(1) + (n.decoder ? ' dec=' + n.decoder : '');
  }
  function showDiag(on) { diagOn = !!on; $('diag').classList.toggle('hidden', !diagOn); paintDiag(); }
  function paintDiag() {
    if (!diagOn) return;
    var L = [], i = cur && cur.type === 'video' ? infoOf(cur) : null, ver = '';
    try { ver = B && B.appVersion ? B.appVersion() : 'אין אפליקציה'; } catch (e) {}
    L.push('app ' + ver + ' · native=' + hasNative() + ' xcode=' + canXcode() + ' · ' + navigator.userAgent.replace(/.*Chrome\/([\d.]+).*/, 'Chrome $1'));
    if (cur) {
      L.push('item ' + cur.type + ':' + cur.id + ' «' + cur.title + '» ' + (cur.mime || '') + ' ' + (cur.width || '?') + 'x' + (cur.height || '?') + ' ' + (cur.size ? mb(cur.size) : '') + ' 📁' + (cur.folder || ''));
      if (i) L.push('codec ' + (i.mime || '?') + ' profile=' + i.profile + ' bitDepth=' + i.bitDepth + ' hdr=' + i.hdr + ' transfer=' + i.colorTransfer + ' ' + i.w + 'x' + i.h + ' fps=' + i.fps + ' br=' + Math.round((i.bitrate || 0) / 1e6) + 'Mbps platformDecoder=' + i.platformDecoder);
      else if (cur.type === 'video') L.push('codec: videoInfo לא זמין');
      L.push('path ' + path + (confirmed ? ' ✓' : '') + ' · tried ' + pathLog.join(' → ') + ' · want=' + wantPlay + (fs ? ' · FS' : ''));
      L.push(elState());
      var ns = NV.state();
      if (ns && (ns.audio || ns.focus || ns.vol != null)) L.push('audio mime=' + (ns.audio || '-') + ' dec=' + (ns.audioDec || '-') + ' hasAudio=' + ns.hasAudio + ' vol=' + ns.vol + ' focus=' + JSON.stringify(ns.focus || {}));
      if (xcStatus) L.push('xcode ' + JSON.stringify(xcStatus));
    } else L.push('אין סרטון פתוח');
    var lines = [];
    try { lines = B && B.diagLines && !SIM ? parse(B.diagLines(30)) : []; } catch (e) {}
    if (!lines || !lines.length) lines = dRing.slice(-30);
    L.push('— log —'); L = L.concat(lines.slice(-30));
    $('diag').textContent = L.join('\n');
  }
  setInterval(paintDiag, 1000);
  // קובץ שנתקע אחרי שכבר התנגן (אין נתונים) → טוענים מחדש מאותה נקודה, עד 3 פעמים. לפני שהתנגן – לא טוענים מחדש (ה-watchdog עובר נתיב).
  function recover(why) {
    if (!cur || !wantPlay || recoverTries >= 3 || xcRunning || !confirmed) return;
    if (path === 'native') return;
    recoverTries++;
    dlog('recover ' + why + ' #' + recoverTries);
    var t = mv.currentTime || 0; pendingSeek = t > 3 ? t : 0;
    try { mv.src = xcSrc || cur.src; mv.load(); } catch (e) {}
    doPlay();
  }
  function onWait() {
    pushSession();
    if (!wantPlay || stallTO || !confirmed) return;
    stallTO = setTimeout(function () { stallTO = null; if (cur && wantPlay && !mv.paused && mv.readyState < 3) recover('stall'); }, 5000);
  }
  onMv('waiting', onWait);
  onMv('stalled', onWait);
  onMv('play', function () { notifyPlaying(true); paintPlayBtn(); renderCardsNow(); pushSession(); });
  onMv('playing', function () { hideErr(); paintPlayBtn(); clearStall(); if (!playingAt) playingAt = Date.now(); pushSession(); if (cur && cur.type === 'audio') confirmed = true; });
  onMv('canplay', function () { clearStall(); });
  onMv('pause', function () {
    paintPlayBtn(); savePos(); playingAt = 0; if (!wantPlay) notifyPlaying(false); renderCardsNow(); pushSession();
    // נעצר בלי שביקשו (לא סוף שיר, לא קפיצה, לא שגיאה): מנסים להמשיך, עד 4 פעמים ברצף
    if (cur && wantPlay && !mv.ended && !mv.seeking && retries < 4 && $('perr').classList.contains('hidden')) {
      var n = ++retries;
      setTimeout(function () { if (cur && wantPlay && mv.paused && !mv.ended) doPlay(); }, 300 + 500 * n);
    }
  });
  onMv('seeked', pushSession);
  onMv('loadedmetadata', function () {
    pushSession(); dlog(path + ' metadata ' + (mv.videoWidth || 0) + 'x' + (mv.videoHeight || 0) + ' dur=' + (isFinite(mv.duration) ? mv.duration.toFixed(1) : '?'));
    // ה-<video> של הדף לא מפענח את רצועת הווידאו (HEVC וכו') → מדווח 0×0 ומנגן רק שמע: עוברים נתיב מיד
    if (mv === realV && cur && cur.type === 'video' && !SIM && !realV.videoWidth) setTimeout(function () { if (mv === realV && cur && !realV.videoWidth && !confirmed) pathFailed('video track not decodable (0x0)'); }, 300);
  });
  onMv('ended', function () { if (cur && cur.type === 'video' && !confirmed && !SIM) { pathFailed('ended without picture'); return; } if (S.repeat === 'one') { mv.currentTime = 0; doPlay(); return; } step(1, true); });
  onMv('timeupdate', function () {
    paintTime(); if (playingAt && Date.now() - playingAt > 10000) { retries = 0; recoverTries = 0; }
    if (!confirmed && cur && cur.type === 'video' && (mv.videoWidth || 0) > 0 && (mv.currentTime || 0) > 0.5 && !mv.paused) markOk();
  });
  onMv('durationchange', function () { paintTime(); pushSession(); });
  onMv('error', function () {
    if (!cur || !mv.getAttribute('src')) return;
    var e = mv.error, code = e ? e.code : 0;
    dlog(path + ' error event code=' + code + ' ' + (e && e.message || ''));
    if (path === 'web' && code === 2 && recoverTries < 2 && confirmed) { recover('net'); return; }
    pathFailed('error ' + code + (e && e.message ? ' ' + e.message : ''));
  });
  // גיבוי: אם הנגן נעצר מעצמו כשביקשו שינגן והאירוע 'pause' לא הגיע/נוצל, מנסים שוב (מוגבל, לא לולאה)
  var pausedSince = 0;
  setInterval(function () {
    if (cur && wantPlay && mv.paused && !mv.ended && mv.readyState >= 2 && retries < 4 && $('perr').classList.contains('hidden')) {
      if (!pausedSince) pausedSince = Date.now(); else if (Date.now() - pausedSince > 2500) { retries++; doPlay(); pausedSince = 0; }
    } else pausedSince = 0;
  }, 500);
  function showErr(msg) { $('perrTxt').textContent = msg; $('perr').classList.remove('hidden'); if (minimized) { minimized = false; paintPlayer(); } }
  function hideErr() { $('perr').classList.add('hidden'); }
  function paintTime() {
    var d = isFinite(mv.duration) && mv.duration > 0 ? mv.duration : (cur && cur.duration ? cur.duration / 1000 : 0), t = pendingSeek || mv.currentTime || 0;
    $('tCur').textContent = fmt(t); $('tDur').textContent = fmt(d);
    $('seekFill').style.width = d ? Math.min(100, t / d * 100) + '%' : '0';
  }
  function paintPlayBtn() { var p = playingNow(); $('playBtn').textContent = p ? '⏸' : '▶'; $('miniPlay').textContent = p ? '⏸' : '▶'; }
  function paintPlayer() {
    var on = !!cur, v = isVideo();
    $('player').classList.toggle('hidden', !on);
    document.body.classList.toggle('playing', on);
    $('player').classList.toggle('isv', v);
    $('player').classList.toggle('min', minimized && on);
    $('abox').classList.toggle('hidden', v);
    $('vinfo').classList.toggle('hidden', !v);
    $('cover').classList.toggle('hidden', !(locked && v));
    if (cur) {
      var sub = v ? ['📁 ' + (cur.folder || ''), cur.height ? cur.height + 'p' : ''].filter(Boolean).join(' · ') : [cur.artist, cur.album].filter(Boolean).join(' · ');
      $('wTitle').textContent = cur.title; $('wSub').textContent = sub; $('vTitle').textContent = cur.title; $('vSub').textContent = sub;
      var nx = order.length > 1 ? queue[order[(op + 1) % order.length]] : null;
      $('wQueue').textContent = order.length > 1 ? (op + 1) + ' מתוך ' + order.length + (nx && (op + 1 < order.length || S.repeat === 'all') ? ' · הבא: ' + nx.title : '') : '';
      var th = thumbOf(cur), im = $('artImg');
      if (th) { if (im.getAttribute('src') !== th) im.setAttribute('src', th); im.style.display = ''; } else { im.removeAttribute('src'); im.style.display = 'none'; }
    }
    $('shufBtn').classList.toggle('on', !!S.shuffle);
    $('repBtn').classList.toggle('on', S.repeat !== 'off');
    $('repBtn').textContent = S.repeat === 'one' ? '🔂 חזרה: שיר אחד' : S.repeat === 'all' ? '🔁 חזרה: הכול' : '🔁 חזרה: כבוי';
    $('fsBtn').classList.toggle('hidden', !v || !on);
    $('fsBtn').classList.toggle('on', fs);
    $('fsBtn').textContent = fs ? '⛶ יציאה' : '⛶ מסך מלא';
    $('minBtn').classList.toggle('hidden', !v || !on);
    $('spdNote').classList.toggle('hidden', !(v && !locked && !speedKnown()));
    paintPlayBtn(); paintTime(); paintMini(); pushSession();
    if (fs) syncNativeRect();
  }
  $('artImg').addEventListener('error', function () { this.style.display = 'none'; });
  setInterval(function () { if (cur && isVideo() && !locked) $('spdNote').classList.toggle('hidden', speedKnown()); }, 1500);

  var playerVisible = true;
  function paintMini() {
    var show = !!cur && !typing && (minimized || !playerVisible);
    $('mini').classList.toggle('hidden', !show);
    $('miniT').textContent = cur ? (isVideo() && locked ? '🔊 ' : '') + cur.title : '';
  }
  if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { playerVisible = es[0].isIntersecting; paintMini(); }, { threshold: 0.12 }).observe($('player'));

  // ---------- on-screen keyboard (same as /youtube/) ----------
  var KB = {
    he: [['1','2','3','4','5','6','7','8','9','0'], ['׳','ק','ר','א','ט','ו','ן','ם','פ'], ['ש','ד','ג','כ','ע','י','ח','ל','ך','ף'], ['ז','ס','ב','ה','נ','מ','צ','ת','ץ']],
    en: [['1','2','3','4','5','6','7','8','9','0'], ['q','w','e','r','t','y','u','i','o','p'], ['a','s','d','f','g','h','j','k','l'], ['z','x','c','v','b','n','m','-','\'']]
  };
  function buildKeys() {
    var h = '';
    KB[lang].forEach(function (r, ri) {
      h += '<div class="krow" dir="' + (lang === 'he' ? 'rtl' : 'ltr') + '">' + r.map(function (k) { return '<button class="k' + (ri === 0 ? ' num' : '') + '" type="button" data-k="' + esc(k) + '">' + esc(k) + '</button>'; }).join('') + '</div>';
    });
    h += '<div class="krow" dir="ltr"><button class="k fn" type="button" data-fn="lang">' + (lang === 'he' ? 'EN' : 'עב') + ' 🌐</button>' +
      '<button class="k sp" type="button" data-fn="space">רווח</button>' +
      '<button class="k fn" type="button" data-fn="del">⌫</button>' +
      '<button class="k fn" type="button" data-fn="clear">נקה</button>' +
      '<button class="k go" type="button" data-fn="go">🔍 חפש</button></div>';
    $('keys').innerHTML = h;
  }
  function paintSugs() {
    var a = S.qs.slice(0, 5);
    $('kSugs').innerHTML = a.length ? a.map(function (t, i) { return '<button class="cp" type="button" data-sq="' + i + '">' + esc(t) + '</button>'; }).join('') : '<span style="opacity:.6;font-size:3vh">הקלידו שם שיר, זמר, אלבום או תיקייה ואז «חפש»</span>';
  }
  function setTyping(on) {
    typing = on;
    document.body.classList.toggle('typing', on); document.documentElement.classList.toggle('kb', on);
    $('goBtn').classList.toggle('hidden', !on); $('kbd').classList.toggle('hidden', !on);
    paintSbox(); paintMini();
  }
  function paintSbox() {
    var t = typing ? typed : search, el = $('sTxt');
    el.textContent = t || (tab === 'video' ? 'חיפוש סרטון' : tab === 'folders' ? 'חיפוש תיקייה' : 'חיפוש שיר או זמר');
    el.classList.toggle('ph', !t);
  }
  function openKbd() { if (mode !== 'ok') return; typed = search; setTyping(true); buildKeys(); paintSugs(); }
  function closeKbd() { typed = ''; setTyping(false); }
  function typeKey(k) { if (typed.length < 60) typed += k; paintSbox(); }
  function submitTyped() {
    var q = typed.replace(/\s+/g, ' ').trim(); typed = ''; setTyping(false); search = q;
    if (q) { S.qs = [q].concat(S.qs.filter(function (x) { return x !== q; })).slice(0, 8); save(); }
    renderMain(); paintSbox(); try { window.scrollTo(0, 0); } catch (e) {}
  }

  // ---------- ניווט + מסך מלא ----------
  // חזרה מסרטון = מכווצים לסרגל התחתון (הסרטון ממשיך כשמע); בטלפון: Back יוצא קודם ממסך מלא. ברכב (אין Back): ⬇ לרשימה / לשוניות / ✕ במסך מלא.
  var hdepth = 0, fs = false, fsChrome = false, fsChromeTO = null, popIgnore = 0;
  function pushView(k) { try { history.pushState({ md: k }, ''); hdepth++; } catch (e) {} }
  function setFsChrome(on) {
    fsChrome = !!(fs && on);
    document.body.classList.toggle('fschrome', fsChrome);
    $('fsExit').classList.toggle('hidden', !fsChrome);
    clearTimeout(fsChromeTO);
    if (fsChrome) fsChromeTO = setTimeout(function () { setFsChrome(false); }, 4000);
    nvRectKey = ''; syncNativeRect();
  }
  function enterFs() {
    if (!cur || !isVideo() || minimized) return;
    if (!fs) { fs = true; pushView('fs'); }
    if (window.CarHubFS) CarHubFS.request(true);   // 2.20+: כל משטח הרכב, בלי הכפתורים של האפליקציה
    document.body.classList.add('fs');
    $('player').classList.add('fs');
    setFsChrome(true);
    paintPlayer();
    try { window.scrollTo(0, 0); } catch (e) {}
  }
  function exitFs(fromPop) {
    if (!fs) return;
    fs = false; fsChrome = false; clearTimeout(fsChromeTO);
    document.body.classList.remove('fs', 'fschrome');
    $('player').classList.remove('fs');
    if (window.CarHubFS) CarHubFS.request(false);
    $('fsExit').classList.add('hidden');
    nvRectKey = ''; paintPlayer(); syncNativeRect();
    if (!fromPop) { popIgnore++; try { history.back(); } catch (e) { popIgnore--; } }
  }
  function toggleFs() { if (fs) exitFs(false); else enterFs(); }
  // ⛶ ברכב / «יציאה» / «חזרה» / פינות → מסך המלא של הנגן (אם יש סרטון); בלי סרטון – כל הדף על כל המשטח
  if (window.CarHubFS) CarHubFS.register({
    enter: function (src) { if (src === 'native' && !fs) enterFs(); },
    exit: function () { if (fs) exitFs(false); }
  });
  function minimizeVideo() {
    if (fs) exitFs(false);
    if (cur && isVideo() && !minimized) { minimized = true; paintPlayer(); }
  }
  function backToList() {
    if (!cur) return;
    if (fs) exitFs(false);
    minimized = true; paintPlayer();
    try { window.scrollTo(0, 0); } catch (e) {}
  }
  function expandPlayer() {
    if (!cur) return; if (fs) exitFs(false);
    var was = minimized; minimized = false; paintPlayer();
    if (was && isVideo()) pushView('player');
    try { window.scrollTo(0, 0); } catch (e) {}
  }
  window.addEventListener('popstate', function () {
    if (popIgnore > 0) { popIgnore--; hdepth = Math.max(0, hdepth - 1); return; }
    hdepth = Math.max(0, hdepth - 1);
    if (fs) { exitFs(true); return; }
    if (cur && isVideo() && !minimized) { minimized = true; paintPlayer(); try { window.scrollTo(0, 0); } catch (e) {} return; }
    if (tab === 'folders' && folder) { folder = null; renderMain(); try { window.scrollTo(0, 0); } catch (e) {} return; }
    if (hdepth > 0) { try { history.back(); } catch (e) {} }
  });

  // ---------- events ----------
  function setTab(t) { minimizeVideo(); tab = t; folder = null; S.tab = t; save(); renderAll(); try { window.scrollTo(0, 0); } catch (e) {} }
  function grant() {
    if (SIM) { $('main').insertAdjacentHTML('afterbegin', '<div class="note">בהדגמה אין חלון הרשאה</div>'); return; }
    try { B.requestMediaAccess(); } catch (e) {}
    startPermPoll();
  }
  function init() {
    $('homeBtn').addEventListener('click', function () { savePos(); location.href = '/'; });
    $('tabs').addEventListener('click', function (e) { var b = e.target.closest('[data-tab]'); if (b) setTab(b.getAttribute('data-tab')); });
    $('sBox').addEventListener('click', function () { if (!typing) openKbd(); });
    $('goBtn').addEventListener('click', submitTyped);
    $('main').addEventListener('click', function (e) {
      var c = e.target.closest('[data-i]');
      if (c) { var it = shown[+c.getAttribute('data-i')]; if (!it) return; if (isCur(it)) { toggle(); return; } playFrom(shown, +c.getAttribute('data-i')); return; }
      var f = e.target.closest('[data-f]');
      if (f) { var fo = folderCache[+f.getAttribute('data-f')]; if (fo) { minimizeVideo(); folder = fo; pushView('folder'); search = ''; paintSbox(); renderMain(); try { window.scrollTo(0, 0); } catch (x) {} } return; }
      var s = e.target.closest('[data-sort]');
      if (s) { S.sort = s.getAttribute('data-sort'); save(); renderMain(); return; }
      var a = e.target.closest('[data-act]'); if (!a) return;
      var act = a.getAttribute('data-act');
      if (act === 'demo') location.href = '/media/?sim=1';
      else if (act === 'grant') grant();
      else if (act === 'up') { minimizeVideo(); folder = null; renderMain(); try { window.scrollTo(0, 0); } catch (x) {} }
      else if (act === 'clear') { search = ''; paintSbox(); renderMain(); }
      else if (act === 'all') { var l = visibleList(); if (l.length) { S.shuffle = false; save(); playFrom(l, 0, 0); } }
      else if (act === 'shufall') { var l2 = visibleList(); if (l2.length) { S.shuffle = true; save(); playFrom(l2, Math.floor(Math.random() * l2.length), 0); } }
      else if (act === 'resume') { var L = S.last, it2 = L && findItem(L.type, L.id); if (it2) { var pool = sorted(lib[it2.type]); var ix = pool.indexOf(it2); playFrom(pool, ix < 0 ? 0 : ix, L.pos); } }
    });
    $('kbd').addEventListener('click', function (e) {
      var k = e.target.closest('[data-k]'); if (k) { typeKey(k.getAttribute('data-k')); return; }
      var sq = e.target.closest('[data-sq]'); if (sq) { typed = S.qs[+sq.getAttribute('data-sq')] || ''; submitTyped(); return; }
      var fn = e.target.closest('[data-fn]'); if (!fn) return;
      var f2 = fn.getAttribute('data-fn');
      if (f2 === 'lang') { lang = lang === 'he' ? 'en' : 'he'; buildKeys(); }
      else if (f2 === 'space') typeKey(' ');
      else if (f2 === 'del') { typed = typed.slice(0, -1); paintSbox(); }
      else if (f2 === 'clear') { typed = ''; paintSbox(); }
      else if (f2 === 'go') submitTyped();
    });
    $('playBtn').addEventListener('click', toggle);
    $('miniPlay').addEventListener('click', toggle);
    $('miniNext').addEventListener('click', function () { step(1); });
    $('backBtn').addEventListener('click', function () { seekBy(-10); });
    $('fwdBtn').addEventListener('click', function () { seekBy(10); });
    $('prevBtn').addEventListener('click', function () { step(-1); });
    $('nextBtn').addEventListener('click', function () { step(1); });
    $('closeBtn').addEventListener('click', closePlayer);
    $('perrNext').addEventListener('click', function () { hideErr(); step(1); });
    $('perrClose').addEventListener('click', closePlayer);
    $('miniUp').addEventListener('click', expandPlayer);
    $('minBtn').addEventListener('click', backToList);
    $('fsBtn').addEventListener('click', function (e) { e.stopPropagation(); toggleFs(); });
    $('fsExit').addEventListener('click', function (e) { e.stopPropagation(); exitFs(false); });
    $('xcCancel').addEventListener('click', closePlayer);
    // אבחון מוסתר: לחיצה ארוכה על שם הסרטון, ונפתח לבד בכישלון מוחלט
    function bindDiagHold(el) {
      var t = 0;
      el.addEventListener('pointerdown', function () { clearTimeout(t); t = setTimeout(function () { showDiag(!diagOn); }, 800); });
      el.addEventListener('pointerup', function () { clearTimeout(t); });
      el.addEventListener('pointerleave', function () { clearTimeout(t); });
      el.addEventListener('pointercancel', function () { clearTimeout(t); });
      el.addEventListener('contextmenu', function (e) { e.preventDefault(); showDiag(!diagOn); });
    }
    bindDiagHold($('vTitle')); bindDiagHold($('wTitle'));
    $('pbox').addEventListener('click', function () {
      if (!cur || !isVideo() || minimized) return;
      if (fs) setFsChrome(!fsChrome);
    });
    $('player').addEventListener('click', function (e) {
      if (!fs || e.target.closest('#pbox') || e.target.closest('#fsExit')) return;
      setFsChrome(true);
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && fs) { exitFs(false); e.preventDefault(); } }, true);
    try { history.replaceState({ md: 'root' }, ''); } catch (e) {}
    $('shufBtn').addEventListener('click', function () {
      S.shuffle = !S.shuffle; save();
      if (cur && queue.length) buildOrder(order[op]);
      paintPlayer();
    });
    $('repBtn').addEventListener('click', function () { S.repeat = S.repeat === 'off' ? 'all' : S.repeat === 'all' ? 'one' : 'off'; save(); paintPlayer(); });
    $('seek').addEventListener('click', function (e) {
      if (!cur || !isFinite(mv.duration)) return;
      var r = this.getBoundingClientRect(), f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      mv.currentTime = mv.duration * f; paintTime();
    });
    document.addEventListener('keydown', function (e) {
      if (!typing) { if (mode === 'ok' && e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { if (e.key === ' ' && cur) { toggle(); e.preventDefault(); return; } openKbd(); typed = ''; typeKey(e.key); } return; }
      if (e.key === 'Enter') submitTyped(); else if (e.key === 'Backspace') { typed = typed.slice(0, -1); paintSbox(); }
      else if (e.key === 'Escape') closeKbd(); else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) typeKey(e.key);
    });
    document.addEventListener('visibilitychange', function () { if (!document.hidden && hasMedia && !SIM && mode === 'perm') { readAccess(); if (access.audio || access.video) boot(); } });

    if (SIM) { kmh = rawKmh = SIM === 'fast' ? 62 : 0; lastFresh = Date.now(); locked = SIM === 'fast' && SL.enabled(); document.body.classList.toggle('locked', locked); }
    boot(); paintChip();
  }
  function afterLoad() {
    var p = Q.get('play');
    if (p && /^[av]\d+$/.test(p)) {
      var t = p[0] === 'a' ? 'audio' : 'video', l = sorted(lib[t]), i = Math.min(l.length - 1, +p.slice(1));
      if (i >= 0) { if (tab !== t && tab !== 'folders') { tab = t; paintTabs(); renderMain(); } playFrom(l, i, Q.has('t') ? +Q.get('t') : 0); }
    } else if (SIM === 'fast') {
      tab = 'video'; paintTabs(); renderMain(); paintSbox(); var lv = sorted(lib.video); if (lv.length) playFrom(lv, 0, 4);
    }
  }
  window.__media = {
    state: function () { return { mode: mode, tab: tab, locked: locked, kmh: kmh, cur: cur && (cur.type + ':' + cur.id), playing: playingNow(), t: mv.currentTime, n: { audio: lib.audio.length, video: lib.video.length }, queue: order.length, op: op, shuffle: !!S.shuffle, repeat: S.repeat, search: search, folder: folder && folder.name, minimized: minimized, fs: fs, fsChrome: fsChrome, path: path, diagOn: diagOn, wantPlay: wantPlay }; },
    feed: function (v) { feed(v); }, lock: function () { return locked; }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
