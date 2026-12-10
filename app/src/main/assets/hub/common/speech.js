/* הקראה משותפת (אותו מנגנון כמו ב-POI): TTS של האפליקציה ברכב (AACar.speak / AACar.stop, אירוע window.__aaTtsEvent)
   ואם אין – Web Speech API בעברית.
   API:  CarHubSpeech.speak(text, id, onEnd?)  -> true אם התחילה הקראה
         CarHubSpeech.stop()
         CarHubSpeech.playing()                -> id שמוקרא כרגע או null
         CarHubSpeech.clean(text)              -> טקסט להקראה: בלי ניקוד/תגיות, ה׳ -> השם
         CarHubSpeech.onChange(fn)             -> fn(playingId|null) בכל שינוי מצב */
(function () {
  'use strict';
  if (window.CarHubSpeech) return;
  var playingId = null, onEnd = null, listeners = [], webVoice = null, myToken = 0;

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
    if (nativeTts()) { try { window.AACar.stop(); } catch (e) {} }
    else if (window.speechSynthesis) { try { speechSynthesis.cancel(); } catch (e) {} }
    myToken++; playingId = null; onEnd = null;
    if (was) emit();
  }
  function speak(text, id, cb) {
    stop();
    text = clean(text);
    if (!text) return false;
    id = String(id == null ? 'speech' : id);
    playingId = id; onEnd = cb || null; var tok = ++myToken;
    if (nativeTts()) { try { window.AACar.speak(text, id); } catch (e) { playingId = null; onEnd = null; return false; } emit(); return true; }
    if (!window.speechSynthesis) { playingId = null; onEnd = null; return false; }
    var parts = text.match(/[^.!?:;]+[.!?:;]*/g) || [text], left = parts.length;
    parts.forEach(function (s) {
      s = s.trim(); if (!s) { left--; return; }
      var u = new SpeechSynthesisUtterance(s);
      u.lang = 'he-IL'; if (webVoice) u.voice = webVoice; u.rate = 1;
      u.onend = u.onerror = function () { if (--left <= 0 && tok === myToken) finish(id); };
      speechSynthesis.speak(u);
    });
    if (left <= 0) { finish(id); return false; }
    emit();
    return true;
  }
  window.CarHubSpeech = {
    speak: speak, stop: stop, clean: clean,
    playing: function () { return playingId; },
    native: nativeTts,
    onChange: function (fn) { if (typeof fn === 'function') listeners.push(fn); }
  };
})();
