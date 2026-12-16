/* BioBeat Car Hub – «קריוקי»: מילים לשיר שמתנגן עכשיו (ספוטיפי או כל נגן).
   מקור "מה מתנגן": האפליקציה 2.7+ (NotificationListener + MediaSession) דוחפת window.__aaNowPlaying(f)
   ואירוע 'nowplaying', ואפשר גם למשוך: AACar.nowPlaying(). f = {perm, active, pkg, title, artist, album,
   durationMs, positionMs, speed, state, sampleRt, nowRt}; מיקום בזמן הדחיפה = positionMs + (nowRt − sampleRt) × speed.
   מילים: LRCLIB (/api/get, ואז /api/search). syncedLyrics (LRC) → קריוקי; plainLyrics → גלילה ידנית.
   קלט ברכב: לחיצות וגלילה/החלקה של כל הדף בלבד. גלילה ידנית עוצרת את המעקב ל-6 שניות או עד «חזרה לשורה».
   הדגמה: ?sim=1 (עברית), ?sim=en, ?sim=plain, ?sim=none, ?sim=perm, ?sim=old, ?sim=web; ?t=שניות להתחלה. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var Q = new URLSearchParams(location.search);
  var SIM = Q.get('sim');
  // מצב קישור (מ«מה מתנגן?»): ?title=&artist= [&t=שנייה בשיר] [&from=recognize]. בלי t -> מילים רגילות לגלילה; עם t -> סנכרון מהמיקום שזוהה
  var LINK = !SIM && (Q.get('title') || '').trim() ? { title: Q.get('title').trim().slice(0, 160), artist: (Q.get('artist') || '').trim().slice(0, 160), from: Q.get('from') || '', t: Q.has('t') && isFinite(+Q.get('t')) ? Math.max(0, +Q.get('t')) : null } : null;
  var FIXED = !!(LINK && LINK.t == null);
  var API = 'https://lrclib.net/api/';
  var LS = 'bb_karaoke_v2';   // v2: מנקה תוצאות שגויות ששמורות במכשיר (למשל "Tania" של Fruko)
  var RESUME_MS = 6000;

  // ---------- now playing ----------
  var np = null, npAt = 0, npPos0 = 0;   // latest sample, performance.now() at receipt, position at receipt
  function setNP(f) {
    if (!f || typeof f !== 'object') return;
    np = f; npAt = performance.now();
    var p = +f.positionMs || 0;
    if (f.sampleRt > 0 && f.nowRt > 0 && f.state === 'playing') p += Math.max(0, f.nowRt - f.sampleRt) * (+f.speed || 1);
    npPos0 = p;
    onNP();
  }
  function playing() { return np && np.state === 'playing'; }
  function posMs() {
    if (!np) return 0;
    var p = npPos0;
    if (playing()) p += (performance.now() - npAt) * (+np.speed || 1);
    if (np.durationMs > 0) p = Math.min(p, np.durationMs);
    return p;
  }
  // במצב קישור (?title=&artist=) או הדגמה (?sim=) המסך מציג שיר קבוע: מה שהאפליקציה מדווחת שמתנגן בנגן (למשל "טניה" בספוטיפי)
  // אסור שיידחף פנימה, אחרת שני מקורות מחליפים זה את זה כל שנייה והמסך קופץ בין "Tania" ל"טניה".
  var EXT_OFF = !!(LINK || SIM);
  window.__aaNowPlaying = function (f) { if (!EXT_OFF) setNP(f); };
  window.addEventListener('nowplaying', function (e) { if (!EXT_OFF && e.detail && e.detail !== np) setNP(e.detail); });

  var B = window.AACar;
  var hasBridge = !!B && !SIM, hasNP = hasBridge && typeof B.nowPlayingAccess === 'function';
  function pull() {
    if (!hasNP || EXT_OFF) return;
    try { var s = B.nowPlaying(); if (s) setNP(JSON.parse(s)); } catch (e) {}
  }

  // ---------- simulation (screenshots / testing) ----------
  var SIMS = {
    '1':  { title: 'שני משוגעים', artist: 'עומר אדם', album: 'עומר', durationMs: 171000, start: 15.2 },
    en:   { title: 'Blinding Lights', artist: 'The Weeknd', album: 'After Hours', durationMs: 200040, start: 27.5 },
    plain:{ title: 'Plain Only Test', artist: 'Car Hub', album: '', durationMs: 120000, start: 0, plain: 'שורה ראשונה של השיר\nשורה שנייה\n\nפזמון חוזר\nפזמון חוזר' },
    nf:   { title: 'שיר שלא קיים בכלל xyz', artist: 'אף אחד', album: '', durationMs: 99000, start: 3 }
  };
  var sim = null;
  function simPush() {
    var now = performance.now();
    if (sim.state === 'playing' && sim.s.durationMs > 0 && sim.pos + (now - sim.at) > sim.s.durationMs) { sim.pos = 0; sim.at = now; }
    setNP({ perm: true, active: true, pkg: 'com.spotify.music', title: sim.s.title, artist: sim.s.artist, album: sim.s.album,
      durationMs: sim.s.durationMs, positionMs: sim.pos + (sim.state === 'playing' ? now - sim.at : 0), speed: sim.state === 'playing' ? 1 : 0,
      state: sim.state, sampleRt: 0, nowRt: 0 });
  }
  function simControl(cmd) {
    var now = performance.now();
    if (sim.state === 'playing') sim.pos += now - sim.at;
    sim.at = now;
    if (cmd === 'toggle') sim.state = sim.state === 'playing' ? 'paused' : 'playing';
    if (cmd === 'next') sim.pos = Math.min(sim.s.durationMs - 1000, sim.pos + 15000);
    if (cmd === 'prev') sim.pos = Math.max(0, sim.pos - 15000);
    simPush();
  }
  function control(cmd) {
    if (sim) return simControl(cmd);
    if (B && B.mediaControl) { try { B.mediaControl(cmd); } catch (e) {} setTimeout(pull, 400); }
  }

  // ---------- lyrics: LRCLIB ----------
  var mem = {}, store = {};
  try { store = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { store = {}; }
  function saveStore() {
    var ks = Object.keys(store);
    if (ks.length > 40) ks.sort(function (a, b) { return (store[a].at || 0) - (store[b].at || 0); }).slice(0, ks.length - 40).forEach(function (k) { delete store[k]; });
    try { localStorage.setItem(LS, JSON.stringify(store)); } catch (e) {}
  }
  function norm(s) {
    return String(s || '').toLowerCase().replace(/[\u0591-\u05C7]/g, '').replace(/['"`׳״’‘“”.,!?\-–—_:;()\[\]{}]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function cleanTitle(t) {
    t = String(t || '');
    t = t.replace(/\s*[\(\[](feat|ft|with|prod|remaster|live|radio|mono|stereo|bonus|explicit|מתוך|עם)[^\)\]]*[\)\]]/gi, '');
    t = t.replace(/\s+[-–—]\s+(.*(remaster|live|radio edit|mono|stereo|version|edit|mix|from|מתוך|לייב|גרסה).*)$/i, '');
    return t.trim() || String(t).trim();
  }
  function mainArtist(a) { return String(a || '').split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bx\b|\/|;| ו-)\s*/i)[0].trim(); }
  function fetchJson(url) {
    var ctl = window.AbortController ? new AbortController() : null;
    var to = setTimeout(function () { if (ctl) ctl.abort(); }, 9000);
    return fetch(url, ctl ? { signal: ctl.signal } : {}).then(function (r) {
      clearTimeout(to);
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    }, function (e) { clearTimeout(to); throw e; });
  }
  function score(c, want) {
    var s = 0;
    if (c.syncedLyrics) s += 50; else if (c.plainLyrics) s += 12; else if (c.instrumental) s += 8; else return -999;
    var tn = norm(cleanTitle(c.trackName)), wt = norm(want.title);
    if (tn === wt) s += 30; else if (tn && wt && (tn.indexOf(wt) >= 0 || wt.indexOf(tn) >= 0)) s += 15; else s -= 25;
    var an = norm(c.artistName), wa = norm(want.artist);
    if (wa && an && (an.indexOf(wa) >= 0 || wa.indexOf(an) >= 0)) s += 25;
    else if (wa && an && RTL.test(wa) === RTL.test(an)) s -= 50;   // אותו אלפבית ואמן אחר = שיר אחר באותו שם (למשל "Tania" של Fruko)
    if (want.dur > 0 && c.duration > 0) {
      var d = Math.abs(c.duration - want.dur);
      s += d <= 2 ? 30 : d <= 5 ? 18 : d <= 10 ? 4 : d <= 20 ? -15 : -45;
    }
    return s;
  }
  function artOk(c, want) {
    var an = norm(c.artistName), wa = norm(want.artist);
    return !!(wa && an && (an.indexOf(wa) >= 0 || wa.indexOf(an) >= 0));
  }
  function hasText(c) { return !!(c && (c.syncedLyrics || c.plainLyrics)); }
  // שם השיר בלטינית ("Tania") אבל ב-LRCLIB הוא בעברית ("טניה") ושם האמן שונה: מזהים דרך iTunes (שם, אמן ומשך),
  // ואז מחפשים ב-LRCLIB לפי האמן ובוחרים את הרצועה באותו משך.
  function aliasLookup(want) {
    if (!want.title) return Promise.resolve(null);
    var u = 'https://itunes.apple.com/search?' + new URLSearchParams({ media: 'music', entity: 'song', limit: '25', country: 'il', term: want.title });
    return fetchJson(u).then(function (j) {
      var wt = norm(want.title), wa = norm(want.artist), seen = {};
      var its = ((j && j.results) || []).filter(function (x) {
        if (norm(cleanTitle(x.trackName)) !== wt || !(x.trackTimeMillis > 0)) return false;
        var an = norm(x.artistName);
        return !wa || !an || an.indexOf(wa) >= 0 || wa.indexOf(an) >= 0 || RTL.test(wa) !== RTL.test(an) || RTL.test(x.artistName || '') ;
      }).filter(function (x) { var k = norm(x.artistName); if (seen[k]) return false; seen[k] = 1; return true; }).slice(0, 3);
      var best = null, bestS = -1e9;
      function one(i) {
        if (i >= its.length) return Promise.resolve(best);
        var x = its[i], art = mainArtist(x.artistName), dur = x.trackTimeMillis / 1000;
        // LRCLIB דורש q או track_name (artist_name לבד מחזיר ריק)
        return Promise.all([fetchJson(API + 'search?' + new URLSearchParams({ q: art })).catch(function () { return []; }),
          fetchJson(API + 'search?' + new URLSearchParams({ q: art + ' ' + want.title })).catch(function () { return []; })]).then(function (rs) {
          [].concat(Array.isArray(rs[0]) ? rs[0] : [], Array.isArray(rs[1]) ? rs[1] : []).slice(0, 60).forEach(function (c) {
            if (!hasText(c) || !(c.duration > 0) || Math.abs(c.duration - dur) > 3) return;
            var an = norm(c.artistName), aa = norm(art);
            if (!(an && aa && (an.indexOf(aa) >= 0 || aa.indexOf(an) >= 0))) return;
            var ct = norm(cleanTitle(c.trackName));
            // אותו שם בכתיב אחר (עברית/לטינית) או אותו שם; שיר אחר של אותו אמן באותו משך – לא
            if (!(ct === wt || ct.indexOf(wt) >= 0 || wt.indexOf(ct) >= 0 || RTL.test(ct) !== RTL.test(wt))) return;
            var s2 = (c.syncedLyrics ? 50 : 12) - Math.abs(c.duration - dur) * 5;
            if (s2 > bestS) { bestS = s2; best = c; }
          });
          return one(i + 1);
        }, function () { return one(i + 1); });
      }
      return one(0);
    }).catch(function () { return null; });
  }
  function lookup(meta) {
    var want = { title: cleanTitle(meta.title), artist: mainArtist(meta.artist), dur: meta.durationMs > 0 ? Math.round(meta.durationMs / 1000) : 0 };
    var steps = [];
    if (meta.album && want.dur) steps.push(API + 'get?' + new URLSearchParams({ track_name: meta.title, artist_name: meta.artist, album_name: meta.album, duration: want.dur }));
    if (want.dur) steps.push(API + 'get?' + new URLSearchParams({ track_name: want.title, artist_name: want.artist, album_name: meta.album || '', duration: want.dur }));
    if (want.artist) steps.push(API + 'search?' + new URLSearchParams({ track_name: want.title, artist_name: want.artist }));
    steps.push(API + 'search?' + new URLSearchParams({ q: (want.title + ' ' + want.artist).trim() }));
    steps.push(API + 'search?' + new URLSearchParams({ track_name: want.title }));
    var best = null, bestS = -1e9, i = 0, netErr = 0;
    function next() {
      if (i >= steps.length || (best && bestS >= 100)) return Promise.resolve(best && bestS >= 40 ? best : null).then(function (b) {
        if (!b && netErr === steps.length) throw new Error('net');
        if (b && artOk(b, want) && hasText(b)) return b;
        // אין התאמת אמן ברורה: בודקים דרך iTunes אם זה שיר אחר באותו שם (או אותו שיר בכתיב אחר) ומעדיפים תוצאה מאומתת
        return aliasLookup(want).then(function (a) { return a || b; });
      });
      var url = steps[i++];
      return fetchJson(url).then(function (r) {
        var list = !r ? [] : Array.isArray(r) ? r : [r];
        list.slice(0, 25).forEach(function (c) {
          var s = score(c, want);
          // a direct /get hit is trusted for title/artist even when LRCLIB spells them differently
          if (url.indexOf('/get?') >= 0) s += 30;
          if (s > bestS) { bestS = s; best = c; }
        });
        // synced lyrics already found with a good match: stop early
        return next();
      }, function () { netErr++; return next(); });
    }
    return next();
  }
  function keyOf(m) { return norm(m.artist) + '|' + norm(m.title) + '|' + Math.round((m.durationMs || 0) / 5000); }
  function getLyrics(m) {
    var k = keyOf(m);
    if (mem[k]) return Promise.resolve(mem[k]);
    var st = store[k];
    if (st && (st.found || Date.now() - st.at < 6 * 3600e3)) { mem[k] = st; return Promise.resolve(st); }
    if (SIM === 'plain') return Promise.resolve({ found: true, plain: SIMS.plain.plain, at: Date.now() });
    return lookup(m).then(function (c) {
      var e = c ? { found: true, id: c.id, synced: c.syncedLyrics || '', plain: c.plainLyrics || '', instr: !!c.instrumental && !c.syncedLyrics && !c.plainLyrics,
        lt: c.trackName, la: c.artistName, off: (st && st.off) || 0, at: Date.now() } : { found: false, at: Date.now() };
      mem[k] = e; store[k] = e; saveStore();
      return e;
    });
  }
  function parseLRC(txt) {
    var out = [], off = 0;
    String(txt || '').split(/\r?\n/).forEach(function (row) {
      var mo = row.match(/^\[offset:\s*([+-]?\d+)\]/i);
      if (mo) { off = +mo[1]; return; }
      var re = /\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g, m, times = [], last = 0;
      while ((m = re.exec(row))) { times.push((+m[1]) * 60000 + parseFloat(m[2].replace(':', '.')) * 1000); last = re.lastIndex; }
      if (!times.length) return;
      var text = row.slice(last).replace(/<\d{1,3}:\d{1,2}(?:\.\d{1,3})?>/g, '').trim();
      times.forEach(function (t) { out.push({ t: t, text: text }); });
    });
    out.sort(function (a, b) { return a.t - b.t; });
    if (off) out.forEach(function (l) { l.t = Math.max(0, l.t - off); });
    return out;
  }
  var RTL = /[\u0590-\u05FF\u0600-\u06FF]/;

  // ---------- UI state ----------
  var cur = { key: '', entry: null, lines: [], els: [], idx: -2, mode: 'none', req: 0 };
  var follow = true, manualAt = 0, lastSetY = -1, scrollY = 0;

  function showCard(ic, title, text, btns) {
    document.body.classList.add('carded');
    $('card').classList.remove('hidden');
    $('cIc').textContent = ic; $('cTitle').textContent = title; $('cText').textContent = text || '';
    var bx = $('cBtns'); bx.innerHTML = '';
    (btns || []).forEach(function (b) {
      var el = document.createElement('button');
      el.type = 'button'; el.className = 'btn' + (b.alt ? ' alt' : ''); el.textContent = b.label;
      el.addEventListener('click', b.fn); bx.appendChild(el);
    });
    $('plainNote').classList.add('hidden');
    $('followBtn').classList.add('hidden');
    window.scrollTo(0, 0);
  }
  function hideCard() { document.body.classList.remove('carded'); $('card').classList.add('hidden'); }
  function setHeader(t, a) { $('sTitle').textContent = t; $('sArtist').textContent = a; }

  function renderLines(lines, plain) {
    var box = $('lyrics'); box.innerHTML = '';
    cur.els = lines.map(function (l) {
      var d = document.createElement('div'), sp = document.createElement('span');
      var txt = l.text || '';
      d.className = 'ln' + (txt ? '' : ' gap');
      sp.className = 'tx'; sp.textContent = txt || '♪ ♪ ♪';
      d.setAttribute('dir', RTL.test(txt) || !txt ? 'rtl' : 'ltr');
      d.appendChild(sp); box.appendChild(d);
      return d;
    });
    document.body.classList.toggle('plain', !!plain);
    $('plainNote').classList.toggle('hidden', !plain);
    $('offGrp').classList.toggle('hidden', !!plain);
    cur.idx = -2;
  }

  function showLyrics(m, e) {
    hideCard();
    $('bar').classList.toggle('hidden', FIXED);
    if (e.synced && !FIXED) {
      var ls = parseLRC(e.synced);
      // collapse consecutive empty lines; add an intro line when the first words come late
      ls = ls.filter(function (l, i) { return l.text || !(i > 0 && !ls[i - 1].text); });
      if (ls.length && ls[0].t > 2500 && ls[0].text) ls.unshift({ t: 0, text: '' });
      cur.lines = ls; cur.mode = 'synced';
      renderLines(ls, false);
      follow = true; $('followBtn').classList.add('hidden');
    } else {
      var plainTxt = e.plain || String(e.synced || '').split(/\r?\n/).map(function (r) { return r.replace(/\[[^\]]*\]/g, '').replace(/<[^>]*>/g, ''); }).join('\n');
      var rows = String(plainTxt).split(/\r?\n/);
      var out = [];
      rows.forEach(function (r) { r = r.trim(); if (r || (out.length && out[out.length - 1].text)) out.push({ t: 0, text: r }); });
      cur.lines = out; cur.mode = 'plain';
      renderLines(out, true);
      window.scrollTo(0, 0);
    }
    updOff();
  }

  function onNP() {
    if (!np) return;
    var hasMedia = (!LINK && !!(B && B.mediaControl)) || (!!sim && !FIXED);
    $('mediaGrp').classList.toggle('hidden', !hasMedia);
    if (np.perm === false) return permCard();
    if (!np.active || !np.title) {
      cur.key = ''; cur.mode = 'none';
      setHeader('🎤 קריוקי', 'מילים לשיר שמתנגן עכשיו');
      return showCard('🎧', 'שום שיר לא מתנגן כרגע', 'הפעילו שיר בספוטיפי (או בכל נגן אחר),\nוהמילים יופיעו כאן לבד.', hasMedia ? [{ label: '▶ נגן', fn: function () { control('play'); } }] : []);
    }
    var k = keyOf(np);
    if (k === cur.key) return;
    cur.key = k; cur.entry = null; cur.mode = 'loading';
    setHeader(np.title, np.artist || '');
    $('bar').classList.add('hidden');
    showCard('🔎', 'מחפש מילים…', np.title + (np.artist ? ' · ' + np.artist : ''));
    var req = ++cur.req, m = { title: np.title, artist: np.artist, album: np.album, durationMs: np.durationMs };
    getLyrics(m).then(function (e) {
      if (req !== cur.req) return;
      cur.entry = e;
      if (!e.found) {
        cur.mode = 'none';
        return showCard('🙊', 'לא נמצאו מילים לשיר הזה', np.title + (np.artist ? ' · ' + np.artist : '') + '\nהשיר עדיין לא נמצא במאגר המילים החינמי LRCLIB.',
          [{ label: 'נסה שוב', fn: function () { delete store[k]; delete mem[k]; saveStore(); cur.key = ''; onNP(); } }]);
      }
      if (e.instr) { cur.mode = 'none'; return showCard('🎼', 'קטע אינסטרומנטלי', 'לשיר הזה אין מילים. תהנו מהמוזיקה!'); }
      showLyrics(m, e);
    }, function () {
      if (req !== cur.req) return;
      cur.mode = 'none';
      showCard('📡', 'אין חיבור למאגר המילים', 'בדקו את החיבור לאינטרנט ונסו שוב.', [{ label: 'נסה שוב', fn: function () { cur.key = ''; onNP(); } }]);
    });
  }

  function permCard() {
    cur.key = ''; cur.mode = 'none';
    setHeader('🎤 קריוקי', 'צריך אישור חד-פעמי');
    var btns = [];
    if (hasNP || SIM === 'perm') btns.push({ label: '⚙️ פתח את מסך ההרשאה', fn: function () { try { B.openNowPlayingAccess(); } catch (e) {} } });
    btns.push({ label: 'בדוק שוב', alt: true, fn: function () { pull(); } });
    showCard('🔐', 'צריך לאשר «גישה להתראות»',
      'כדי לדעת איזה שיר מתנגן בספוטיפי, אנדרואיד דורש לאשר פעם אחת ל-Car Hub «גישה להתראות».\n' +
      'בטלפון: הגדרות ← התראות ← גישה להתראות ← Car Hub ← להפעיל.\n' +
      'ברכב המסך נפתח בטלפון – עשו את זה כשהרכב עומד.', btns);
  }

  // ---------- render loop: highlight + follow ----------
  function idxAt(p) {
    var ls = cur.lines, lo = 0, hi = ls.length - 1, r = -1;
    while (lo <= hi) { var mid = (lo + hi) >> 1; if (ls[mid].t <= p) { r = mid; lo = mid + 1; } else hi = mid - 1; }
    return r;
  }
  function offMs() { return cur.entry && cur.entry.off ? cur.entry.off : 0; }
  var lastT = performance.now();
  function frame(now) {
    var dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
    if (sim && sim.state === 'playing' && now - (sim.lastPush || 0) > 1000) { sim.lastPush = now; simPush(); }
    if (np && np.durationMs > 0) $('progFill').style.width = (100 * posMs() / np.durationMs).toFixed(2) + '%';
    if (cur.mode === 'synced' && cur.els.length) {
      var p = posMs() + offMs(), i = idxAt(p);
      if (i !== cur.idx) {
        for (var j = 0; j < cur.els.length; j++) {
          var d = Math.abs(j - i), el = cur.els[j];
          el.className = 'ln' + (cur.lines[j].text ? '' : ' gap') + (j === i ? ' cur' : d === 1 ? ' d1' : d === 2 ? ' d2' : '') + (j < i ? ' done' : '');
        }
        cur.idx = i;
      }
      if (i >= 0) {
        var l = cur.lines[i], n = cur.lines[i + 1];
        var span = Math.max(600, Math.min(((n ? n.t : (np.durationMs || l.t + 4000)) - l.t), 12000) * 0.92);
        var f = Math.max(0, Math.min(1, (p - l.t) / span));
        cur.els[i].style.setProperty('--p', (f * 100).toFixed(1) + '%');
      }
      if (!follow && now - manualAt > RESUME_MS) setFollow(true);
      if (follow) {
        var tgtEl = cur.els[Math.max(0, i)];
        var center = window.innerHeight * 0.5;
        var tgt = Math.max(0, tgtEl.offsetTop + tgtEl.offsetHeight / 2 - center);
        var y = window.scrollY;
        var ny = Math.abs(tgt - y) < 1 ? tgt : y + (tgt - y) * Math.min(1, dt * 7);
        if (Math.abs(tgt - y) > window.innerHeight * 2.5) ny = tgt;   // seek / skip: jump
        if (Math.round(ny) !== Math.round(y)) { window.scrollTo(0, ny); lastSetY = window.scrollY; }
        else lastSetY = y;
      }
    }
    requestAnimationFrame(frame);
  }
  function setFollow(on) {
    follow = on;
    $('followBtn').classList.toggle('hidden', on || cur.mode !== 'synced');
  }
  function userScrolled() {
    if (cur.mode !== 'synced') return;
    manualAt = performance.now();
    if (follow) setFollow(false);
  }
  window.addEventListener('scroll', function () {
    if (cur.mode === 'synced' && lastSetY >= 0 && Math.abs(window.scrollY - lastSetY) > 6) userScrolled();
  }, { passive: true });
  ['touchstart', 'touchmove', 'wheel'].forEach(function (ev) {
    window.addEventListener(ev, function (e) { if (!e.target.closest || !e.target.closest('button')) userScrolled(); }, { passive: true });
  });

  // ---------- controls ----------
  function updOff() {
    var o = offMs() / 1000;
    $('offVal').textContent = (o > 0 ? '+' : '') + o.toFixed(1);
  }
  function addOff(ms) {
    if (!cur.entry) return;
    cur.entry.off = ms === 0 ? 0 : Math.max(-10000, Math.min(10000, (cur.entry.off || 0) + ms));
    store[cur.key] = cur.entry; saveStore(); updOff();
  }

  function init() {
    $('homeBtn').addEventListener('click', function () { location.href = LINK && LINK.from === 'recognize' ? '/recognize/' : '/'; });
    $('followBtn').addEventListener('click', function () { manualAt = 0; setFollow(true); });
    $('offPlus').addEventListener('click', function () { addOff(500); });
    $('offMinus').addEventListener('click', function () { addOff(-500); });
    $('offLbl').addEventListener('click', function () { addOff(0); });
    $('playBtn').addEventListener('click', function () { control('toggle'); });
    $('nextBtn').addEventListener('click', function () { control('next'); });
    $('prevBtn').addEventListener('click', function () { control('prev'); });

    if (LINK) {
      if (LINK.from === 'recognize') { $('homeBtn').textContent = 'חזרה ▶'; }
      sim = { s: { title: LINK.title, artist: LINK.artist, album: '', durationMs: 0 }, pos: (LINK.t || 0) * 1000, at: performance.now(), state: FIXED ? 'paused' : 'playing' };
      simPush();
    } else if (SIM && SIMS[SIM]) {
      sim = { s: SIMS[SIM], pos: (Q.has('t') ? +Q.get('t') : SIMS[SIM].start) * 1000, at: performance.now(), state: Q.get('paused') ? 'paused' : 'playing' };
      simPush();
    } else if (SIM === 'none') {
      setNP({ perm: true, active: false });
    } else if (SIM === 'perm') {
      B = { openNowPlayingAccess: function () {} }; setNP({ perm: false, active: false });
    } else if (SIM === 'old') {
      showCard('⬆️', 'צריך לעדכן את האפליקציה', 'הקריוקי דורש את Car Hub בגרסה 2.7 ומעלה.\nהתקינו את הגרסה החדשה ופתחו שוב את המסך.');
    } else if (hasNP) {
      pull();
      if (!np) setNP({ perm: !!B.nowPlayingAccess(), active: false });
      // pushes arrive on every change and each second while playing; pull now and then as a safety net
      setInterval(function () { if (!playing() || performance.now() - npAt > 4000) pull(); }, 3000);
      document.addEventListener('visibilitychange', function () { if (!document.hidden) pull(); });
    } else if (hasBridge || SIM === 'oldapp') {
      showCard('⬆️', 'צריך לעדכן את האפליקציה', 'הקריוקי דורש את Car Hub בגרסה 2.7 ומעלה.\nהתקינו את הגרסה החדשה ופתחו שוב את המסך.');
    } else {
      showCard('📱', 'הקריוקי עובד בתוך האפליקציה', 'פתחו את המסך הזה באפליקציית Car Hub (בטלפון או ברכב)\nכדי לראות את המילים של השיר שמתנגן בספוטיפי.',
        [{ label: '▶ הדגמה', fn: function () { location.href = '/karaoke/?sim=1'; } }]);
    }
    requestAnimationFrame(frame);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.__karaoke = { parseLRC: parseLRC, lookup: lookup, cleanTitle: cleanTitle, pos: posMs, state: function () { return { mode: cur.mode, idx: cur.idx, follow: follow, lines: cur.lines.length, key: cur.key, off: offMs() }; }, control: control };
})();
