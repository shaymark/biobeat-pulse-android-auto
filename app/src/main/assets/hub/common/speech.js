/* הקראה משותפת (אותו מנגנון כמו ב-POI): TTS של האפליקציה ברכב (AACar.speak / AACar.stop, אירוע window.__aaTtsEvent)
   ואם אין – Web Speech API בעברית.
   API:  CarHubSpeech.speak(text, id, onEnd?)  -> true אם התחילה הקראה
         CarHubSpeech.stop()
         CarHubSpeech.playing()                -> id שמוקרא כרגע או null
         CarHubSpeech.clean(text)              -> טקסט להקראה: בלי ניקוד/תגיות, ה׳ -> השם
         CarHubSpeech.onChange(fn)             -> fn(playingId|null) בכל שינוי מצב
         CarHubSpeech.clipPlan(text)           -> רשימת הקלטות שאומרות בדיוק את הטקסט, או null
   2.30: לתפילות (תפילת הדרך, ברכות) יש הקלטות קבועות של ElevenLabs (/tts/v1/clips.js). אם הטקסט הנקי תואם הקלטה – או רצף
   הקלטות – מנגנים אותן: באפליקציה דרך AACar.playClips (אותו פוקוס שמע כמו ההקראה, עובד בלי אינטרנט), בדפדפן דרך <audio>.
   אם אין הקלטה, או שהניגון נכשל ('cliperr'), מקריאים את אותו טקסט בקול של הטלפון כמו קודם. */
(function () {
  'use strict';
  if (window.CarHubSpeech) return;
  var playingId = null, onEnd = null, listeners = [], webVoice = null, myToken = 0;
  var curText = null, audioEl = null;

  // ---- 2.30: pre-recorded prayer clips ----
  function loadClips() {
    if (window.CarHubTtsClips || window.__chClipsLoading || typeof document === 'undefined' || !document.createElement) return;
    window.__chClipsLoading = true;
    var s = document.createElement('script'); s.src = '/tts/v1/clips.js'; s.async = true;
    (document.head || document.documentElement).appendChild(s);
  }
  try { loadClips(); } catch (e) {}
  // the clips that together say exactly `text` (longest match first, separated by single spaces), else null
  function clipPlan(text) {
    var C = window.CarHubTtsClips, L = C && C.clips;
    if (!L || !L.length || !text) return null;
    var out = [], pos = 0, n = text.length;
    while (pos < n && out.length < 40) {
      var best = null;
      for (var i = 0; i < L.length; i++) {
        var t = L[i] && L[i].t;
        if (!t || (best && t.length <= best.t.length)) continue;
        if (text.substr(pos, t.length) === t && (pos + t.length === n || text.charAt(pos + t.length) === ' ')) best = L[i];
      }
      if (!best) return null;
      out.push(best.f); pos += best.t.length;
      if (text.charAt(pos) === ' ') pos++;
    }
    return pos >= n && out.length ? out : null;
  }

  function pickVoice() {
    if (!window.speechSynthesis) return;
    var v = speechSynthesis.getVoices() || [];
    webVoice = v.filter(function (x) { return /^(he|iw)/i.test(x.lang); })[0] || null;
  }
  if (window.speechSynthesis) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  function nativeTts() { return !!(window.AACar && typeof window.AACar.speak === 'function'); }
  function emit() { listeners.slice().forEach(function (f) { try { f(playingId); } catch (e) {} }); }
  function finish(id) {
    if (String(playingId) !== String(id)) return;
    var cb = onEnd; playingId = null; onEnd = null; emit();
    if (cb) { try { cb(); } catch (e) {} }
  }
  // native TTS reports 'done' | 'error' | 'nolang' for the id we spoke; keep whatever handler a page already set
  var prev = window.__aaTtsEvent;
  window.__aaTtsEvent = function (id, ev) {
    if (typeof prev === 'function') { try { prev(id, ev); } catch (e) {} }
    // 2.30: the recording could not be played -> say the same text with the phone's voice
    if (ev === 'cliperr' && playingId != null && String(playingId) === String(id) && curText && nativeTts()) {
      try { window.AACar.speak(curText, String(id)); return; } catch (e) { finish(id); return; }
    }
    if (ev === 'done' || ev === 'error' || ev === 'nolang') finish(id);
  };

  function clean(t) {
    return String(t == null ? '' : t)
      .replace(/<[^>]*>/g, ' ')
      .replace(/[\u0591-\u05BD\u05BF-\u05C7]/g, '')   // nikud + taamim (keeps maqaf)
      // 2.29: kept on purpose. Numbers/units/abbreviations are normalized natively (HebrewSpeech.kt) for every caller;
      // whether the Google engine reads niqqud/taamim cleanly could not be verified on a device, so they stay stripped.
      .replace(/ה׳|ה'|יהוה/g, 'השם')
      .replace(/־/g, ' ')
      .replace(/[()\[\]]/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }
  function stop() {
    var was = playingId != null;
    if (audioEl) { try { audioEl.onended = audioEl.onerror = null; audioEl.pause(); } catch (e) {} audioEl = null; }
    if (nativeTts()) { try { window.AACar.stop(); } catch (e) {} }
    else if (window.speechSynthesis) { try { speechSynthesis.cancel(); } catch (e) {} }
    myToken++; playingId = null; onEnd = null; curText = null;
    if (was) emit();
  }
  function webSpeak(text, id, tok) {
    if (!window.speechSynthesis) return false;
    var parts = text.match(/[^.!?:;]+[.!?:;]*/g) || [text], left = parts.length;
    parts.forEach(function (s) {
      s = s.trim(); if (!s) { left--; return; }
      var u = new SpeechSynthesisUtterance(s);
      u.lang = 'he-IL'; if (webVoice) u.voice = webVoice; u.rate = 1;
      u.onend = u.onerror = function () { if (--left <= 0 && tok === myToken) finish(id); };
      speechSynthesis.speak(u);
    });
    return left > 0;
  }
  // browser (no app): play the clips one after another; on any failure fall back to Web Speech
  function webClips(plan, id, tok, text) {
    if (typeof window.Audio !== 'function') return false;
    var i = 0, failed = false;
    function fail() {
      if (failed || tok !== myToken) return; failed = true; audioEl = null;
      if (!webSpeak(text, id, tok)) finish(id);
    }
    function next() {
      if (tok !== myToken || failed) return;
      if (i >= plan.length) { audioEl = null; finish(id); return; }
      var a; try { a = new window.Audio(plan[i++]); } catch (e) { fail(); return; }
      audioEl = a; a.onended = next; a.onerror = fail;
      try { var p = a.play(); if (p && typeof p.catch === 'function') p.catch(fail); } catch (e) { fail(); }
    }
    next();
    return true;
  }
  function speak(text, id, cb) {
    stop();
    text = clean(text);
    if (!text) return false;
    id = String(id == null ? 'speech' : id);
    playingId = id; onEnd = cb || null; curText = text; var tok = ++myToken;
    var plan = clipPlan(text);
    if (nativeTts()) {
      // 2.30: the app's own player for the recordings (older apps have no playClips -> phone voice as before)
      if (plan && typeof window.AACar.playClips === 'function') {
        try { window.AACar.playClips(JSON.stringify(plan), id); emit(); return true; } catch (e) {}
      }
      try { window.AACar.speak(text, id); } catch (e) { playingId = null; onEnd = null; curText = null; return false; }
      emit(); return true;
    }
    if (plan && webClips(plan, id, tok, text)) { emit(); return true; }
    if (!webSpeak(text, id, tok)) {
      if (!window.speechSynthesis) { playingId = null; onEnd = null; curText = null; return false; }
      finish(id); return false;
    }
    emit();
    return true;
  }
  window.CarHubSpeech = {
    speak: speak, stop: stop, clean: clean, clipPlan: clipPlan,
    playing: function () { return playingId; },
    native: nativeTts,
    onChange: function (fn) { if (typeof fn === 'function') listeners.push(fn); }
  };
})();
