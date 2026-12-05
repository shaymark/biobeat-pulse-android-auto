/* BioBeat Car Hub – police siren. Web Audio wail + yelp, ~3.8s. Second tap stops. */
(function (w) {
  var ctx = null, nodes = [], timer = null, playing = false;
  var DUR = 3.8;

  function ensureAudio() {
    var AC = w.AudioContext || w.webkitAudioContext;
    if (!AC) return null;
    if (!ctx) {
      try { ctx = new AC(); } catch (e) { return null; }
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function flash(on) {
    var el = document.getElementById('bbPoliceFlash');
    if (!el) {
      el = document.createElement('div');
      el.id = 'bbPoliceFlash';
      el.className = 'police-flash';
      el.setAttribute('aria-hidden', 'true');
      document.body.appendChild(el);
    }
    el.classList.toggle('on', !!on);
  }

  function setPlaying(v) {
    playing = !!v;
    flash(playing);
    var list = document.querySelectorAll('[data-police-siren]');
    for (var i = 0; i < list.length; i++) {
      var btn = list[i];
      btn.classList.toggle('on', playing);
      btn.setAttribute('aria-pressed', playing ? 'true' : 'false');
      var sub = btn.querySelector('[data-police-sub]');
      if (sub) sub.textContent = playing ? 'פועל · לחיצה לעצירה' : 'לחיצה = סירנה';
      if (btn.classList.contains('police-fab')) {
        btn.setAttribute('aria-label', playing ? 'עצור סירנה' : 'סירנת משטרה');
        btn.title = playing ? 'עצור סירנה' : 'משטרה';
      }
    }
  }

  function kill() {
    if (timer) { clearTimeout(timer); timer = null; }
    for (var i = 0; i < nodes.length; i++) {
      try { nodes[i].stop(); } catch (e) {}
      try { nodes[i].disconnect(); } catch (e) {}
    }
    nodes = [];
  }

  function stop() {
    kill();
    setPlaying(false);
  }

  function play() {
    kill();
    var c = ensureAudio();
    if (!c) { setPlaying(false); return; }
    var t0 = c.currentTime;
    var master = c.createGain();
    master.gain.setValueAtTime(0.0001, t0);
    master.gain.exponentialRampToValueAtTime(0.26, t0 + 0.05);
    master.gain.setValueAtTime(0.26, t0 + DUR - 0.16);
    master.gain.exponentialRampToValueAtTime(0.0001, t0 + DUR);
    master.connect(c.destination);

    var filt = c.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(2800, t0);
    filt.Q.value = 0.7;
    filt.connect(master);

    function voice(type, detune, gainVal) {
      var osc = c.createOscillator();
      var g = c.createGain();
      osc.type = type;
      osc.detune.value = detune;
      g.gain.value = gainVal;
      osc.connect(g);
      g.connect(filt);
      var lo = 680, hi = 1480, t = t0;
      osc.frequency.setValueAtTime(lo, t);
      var i, period;
      for (i = 0; i < 2; i++) {
        period = 1.15;
        osc.frequency.linearRampToValueAtTime(hi, t + period * 0.5);
        osc.frequency.linearRampToValueAtTime(lo, t + period);
        t += period;
      }
      while (t < t0 + DUR - 0.02) {
        period = 0.2;
        var end = Math.min(t + period, t0 + DUR);
        var mid = t + (end - t) * 0.5;
        osc.frequency.linearRampToValueAtTime(hi, mid);
        osc.frequency.linearRampToValueAtTime(lo, end);
        t = end;
      }
      osc.start(t0);
      osc.stop(t0 + DUR + 0.03);
      nodes.push(osc, g);
    }

    voice('sawtooth', 0, 0.72);
    voice('square', 8, 0.16);
    nodes.push(master, filt);
    setPlaying(true);
    timer = setTimeout(function () { timer = null; stop(); }, Math.round(DUR * 1000) + 50);
  }

  function toggle() {
    if (playing) stop();
    else play();
  }

  function bind(el) {
    if (!el || el.__bbPolice) return;
    el.__bbPolice = true;
    if (!el.hasAttribute('aria-pressed')) el.setAttribute('aria-pressed', 'false');
    el.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      toggle();
    });
  }

  function scan() {
    var list = document.querySelectorAll('[data-police-siren]');
    for (var i = 0; i < list.length; i++) bind(list[i]);
  }

  function unlock() { ensureAudio(); }

  function onFirstGesture() {
    unlock();
    document.removeEventListener('pointerdown', onFirstGesture, true);
    document.removeEventListener('touchstart', onFirstGesture, true);
    document.removeEventListener('click', onFirstGesture, true);
  }

  function init() {
    scan();
    document.addEventListener('pointerdown', onFirstGesture, true);
    document.addEventListener('touchstart', onFirstGesture, true);
    document.addEventListener('click', onFirstGesture, true);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  w.BBPolice = {
    play: play,
    stop: stop,
    toggle: toggle,
    isOn: function () { return playing; },
    unlock: unlock,
    duration: DUR
  };
})(window);
