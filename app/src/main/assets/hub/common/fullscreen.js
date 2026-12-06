/* Car Hub – מסך מלא אמיתי משותף לכל הדפים (אפליקציה 2.20+; ⛶ בפס של הרכב ב-2.21+).
   כשמסך מלא דלוק האפליקציה נותנת לדף את כל המשטח ומשאירה רק «יציאה» צף (מופיע בנגיעה). לדף מתווסף html.aafs.
   יציאה: לחיצה כפולה באחת הפינות · «יציאה» בפס · «חזרה» ברכב · Escape.
   API:
     CarHubFS.request(on)  -> true כשהאפליקציה מטפלת (מסך הרכב, 2.20+). דף שהדליק – גם מכבה; אם המסך המלא הודלק מ-⛶ ברכב,
                              כיבוי מהדף (למשל ✕ של סרטון) משאיר את המסך המלא של האפליקציה.
     CarHubFS.exitAll()    -> יציאה מלאה (פינות / Escape)
     CarHubFS.isOn()       -> האם מסך מלא אמיתי פעיל
     CarHubFS.register({ enter(src), exit(src), corners })  -> חיבור מסך מלא של הדף (src: 'native' | 'restore' | 'user').
                              corners:false = הדף מטפל בעצמו בלחיצה כפולה בפינות (שיקוף).
     CarHubFS.onChange(fn) -> fn(on)
   ב-2.19 ובטלפון אין גשר: request מחזיר false והדף נשאר עם מסך המלא הרגיל שלו. */
(function () {
  if (window.CarHubFS) return;
  var CORNER_FRAC = 0.16, DBL_MS = 450;
  var on = false, pageOwned = false, h = null, last = null, fns = [];
  function B() { return window.AACar; }
  function nat(v) { try { var b = B(); if (b && typeof b.smFullscreen === 'function') return !!b.smFullscreen(!!v); } catch (e) {} return false; }
  function natState() { try { var b = B(); if (b && typeof b.aaFsState === 'function') return !!b.aaFsState(); } catch (e) {} return false; }
  function paint() { document.documentElement.classList.toggle('aafs', on); }
  function emit() { for (var i = 0; i < fns.length; i++) try { fns[i](on); } catch (e) {} }
  function set(v, owned) { on = !!v; pageOwned = !!(v && owned); paint(); emit(); }

  function request(v) {
    if (v) {
      if (on) return true;
      if (!nat(true)) return false;
      set(true, true); return true;
    }
    if (!on) return false;
    if (!pageOwned) return true;          // הודלק מ-⛶ ברכב – נשאר
    nat(false); set(false); return true;
  }
  function exitAll() {
    var was = on;
    if (on) nat(false);
    set(false);
    if (h && h.exit) try { h.exit('user'); } catch (e) {}
    return was;
  }
  window.__aaFsEnter = function () {      // מהאפליקציה: ⛶ ברכב
    set(true, false);
    if (h && h.enter) try { h.enter('native'); } catch (e) {}
  };
  window.__aaFsExit = function () {       // מהאפליקציה: «יציאה» / «חזרה»
    set(false);
    if (h && h.exit) try { h.exit('native'); } catch (e) {}
  };

  function cornerOf(e) {
    var w = window.innerWidth, hh = window.innerHeight, z = Math.max(48, Math.min(w, hh) * CORNER_FRAC);
    var x = e.clientX, y = e.clientY;
    var cx = x <= z ? 'l' : x >= w - z ? 'r' : '', cy = y <= z ? 't' : y >= hh - z ? 'b' : '';
    return cx && cy ? cy + cx : '';
  }
  document.addEventListener('click', function (e) {
    if (!on || (h && h.corners === false)) return;
    var c = cornerOf(e);
    if (!c) { last = null; return; }
    var now = Date.now();
    if (last && last.c === c && now - last.t < DBL_MS) {
      last = null; e.stopPropagation(); e.preventDefault(); exitAll(); return;
    }
    last = { c: c, t: now };
  }, true);
  document.addEventListener('keydown', function (e) {
    if (on && (e.key === 'Escape' || e.key === 'Esc')) exitAll();
  }, true);

  if (natState()) set(true, false);       // מסך מלא שהודלק מ-⛶ נשמר במעבר בין דפים

  window.CarHubFS = {
    request: request, exitAll: exitAll,
    isOn: function () { return on; },
    register: function (x) { h = x || null; if (on && h && h.enter) try { h.enter('restore'); } catch (e) {} },
    onChange: function (fn) { if (typeof fn === 'function') fns.push(fn); },
    CORNER_FRAC: CORNER_FRAC, DBL_MS: DBL_MS
  };
})();
