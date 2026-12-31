/* 2.51 חיפוש קולי. באפליקציה: זיהוי הדיבור של אנדרואיד דרך AACar.voiceStart (עברית he-IL, ואם לא זוהה – אנגלית en-US).
   בדפדפן רגיל: Web Speech API אם קיים. תוצאות: window.__aaVoice(r) / אירוע aavoice מהאפליקציה.
   API: CarHubVoice.supported()  -> האם יש זיהוי דיבור (אפליקציה או דפדפן)
        CarHubVoice.start({onState, onResult, onError})  -> מתחיל האזנה. onState('listening'|'partial', text)
        CarHubVoice.cancel()
        CarHubVoice.message(code) -> הודעה בעברית */
(function () {
  'use strict';
  if (window.CarHubVoice) return;
  var B = window.AACar || null;
  function native() { try { return !!(B && typeof B.voiceStart === 'function'); } catch (e) { return false; } }
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  var cur = null, webRec = null, timer = 0;

  var MSG = {
    permission: 'כדי לחפש בקול צריך לאשר גישה למיקרופון. אם נפתח חלון בטלפון – אשרו אותו, ואז לחצו שוב על המיקרופון',
    unavailable: 'זיהוי דיבור לא זמין במכשיר הזה. אפשר לחפש עם המקלדת',
    nomatch: 'לא הצלחתי להבין. נסו שוב ודברו ברור',
    network: 'זיהוי הדיבור צריך חיבור לאינטרנט. בדקו את החיבור ונסו שוב',
    busy: 'המיקרופון תפוס כרגע. נסו שוב בעוד רגע',
    audio: 'לא הצלחתי להקליט מהמיקרופון. נסו שוב',
    failed: 'החיפוש הקולי נכשל. נסו שוב או חפשו עם המקלדת',
    unsupported: 'חיפוש קולי זמין רק באפליקציית Car Hub',
    driving: 'חיפוש קולי לא זמין בנסיעה'
  };
  function message(code) { return MSG[code] || MSG.failed; }

  function finish() { cur = null; clearTimeout(timer); timer = 0; }
  function handle(r) {
    if (!cur || !r) return;
    var c = cur;
    if (r.state === 'listening') { c.onState && c.onState('listening'); }
    else if (r.state === 'partial') { c.onState && c.onState('partial', r.text || ''); }
    else if (r.state === 'result') { finish(); var t = String(r.text || '').trim(); if (t) c.onResult && c.onResult(t, r.lang || ''); else c.onError && c.onError('nomatch', message('nomatch')); }
    else if (r.state === 'cancelled') { finish(); c.onError && c.onError('cancelled', ''); }
    else if (r.state === 'error') { finish(); c.onError && c.onError(r.error || 'failed', message(r.error)); }
  }
  window.addEventListener('aavoice', function (e) { handle(e && e.detail); });
  var prev = window.__aaVoice;
  window.__aaVoice = function (r) { try { if (prev) prev(r); } catch (e) {} handle(r); };

  function startWeb(c) {
    try {
      webRec = new SR();
      webRec.lang = 'he-IL'; webRec.interimResults = true; webRec.maxAlternatives = 1;
      var got = false;
      webRec.onstart = function () { c.onState && c.onState('listening'); };
      webRec.onresult = function (e) {
        var t = '';
        for (var i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
        if (e.results[e.results.length - 1].isFinal) { got = true; handle({ state: 'result', text: t }); }
        else c.onState && c.onState('partial', t);
      };
      webRec.onerror = function (e) {
        var m = { 'not-allowed': 'permission', 'service-not-allowed': 'permission', 'no-speech': 'nomatch', 'network': 'network', 'audio-capture': 'audio' };
        if (e.error === 'aborted') { handle({ state: 'cancelled' }); return; }
        handle({ state: 'error', error: m[e.error] || 'failed' });
      };
      webRec.onend = function () { if (!got && cur === c) handle({ state: 'error', error: 'nomatch' }); };
      webRec.start();
    } catch (e) { handle({ state: 'error', error: 'failed' }); }
  }

  window.CarHubVoice = {
    supported: function () { return native() || !!SR; },
    native: native,
    message: message,
    start: function (cb) {
      cb = cb || {};
      if (cur) this.cancel();
      if (native()) {
        cur = cb;
        try { B.voiceStart(); } catch (e) { finish(); cb.onError && cb.onError('failed', message('failed')); return false; }
        timer = setTimeout(function () { if (cur === cb) { try { B.voiceCancel(); } catch (e) {} finish(); cb.onError && cb.onError('failed', message('failed')); } }, 30000);
        return true;
      }
      if (SR) { cur = cb; startWeb(cb); return true; }
      cb.onError && cb.onError('unsupported', message('unsupported'));
      return false;
    },
    cancel: function () {
      var c = cur; finish();
      if (native()) { try { B.voiceCancel(); } catch (e) {} }
      if (webRec) { try { webRec.abort(); } catch (e) {} webRec = null; }
      if (c && c.onError) c.onError('cancelled', '');
    }
  };
})();
