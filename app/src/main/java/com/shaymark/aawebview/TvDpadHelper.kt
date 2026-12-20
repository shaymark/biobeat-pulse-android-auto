package com.shaymark.aawebview

import android.view.KeyEvent
import android.webkit.WebView

/**
 * Pure Android TV remote / D-pad mapping, double-Back exit guard, and WebView spatial navigation
 * injection so every CarHub tile, button, and media control is reachable without a touchscreen
 * (Google Play TV quality guidelines TV-DP / TV-NV / TV-FA).
 */
object TvDpadHelper {
    enum class Direction(val jsName: String) {
        UP("up"),
        DOWN("down"),
        LEFT("left"),
        RIGHT("right"),
    }

    enum class KeyAction {
        NAVIGATE,
        ACTIVATE,
        BACK,
        MEDIA_PLAY_PAUSE,
        MEDIA_NEXT,
        MEDIA_PREV,
        PASS_THROUGH,
    }

    enum class ExitDecision {
        PROMPT,
        EXIT,
    }

    /** Double-Back exit guard at the TV hub home screen (prevents accidental exits). */
    class ExitGuard(private val windowMs: Long = 2000L) {
        private var lastPressMs: Long = -1L

        fun onHomeBack(nowMs: Long): ExitDecision {
            val prev = lastPressMs
            if (prev >= 0L && nowMs >= prev && (nowMs - prev) <= windowMs) {
                lastPressMs = -1L
                return ExitDecision.EXIT
            }
            lastPressMs = nowMs
            return ExitDecision.PROMPT
        }

        fun reset() {
            lastPressMs = -1L
        }
    }

    fun directionOf(keyCode: Int): Direction? = when (keyCode) {
        KeyEvent.KEYCODE_DPAD_UP -> Direction.UP
        KeyEvent.KEYCODE_DPAD_DOWN -> Direction.DOWN
        KeyEvent.KEYCODE_DPAD_LEFT -> Direction.LEFT
        KeyEvent.KEYCODE_DPAD_RIGHT -> Direction.RIGHT
        else -> null
    }

    fun mapKeyCode(keyCode: Int): KeyAction = when (keyCode) {
        KeyEvent.KEYCODE_DPAD_UP,
        KeyEvent.KEYCODE_DPAD_DOWN,
        KeyEvent.KEYCODE_DPAD_LEFT,
        KeyEvent.KEYCODE_DPAD_RIGHT -> KeyAction.NAVIGATE

        KeyEvent.KEYCODE_DPAD_CENTER,
        KeyEvent.KEYCODE_ENTER,
        KeyEvent.KEYCODE_NUMPAD_ENTER -> KeyAction.ACTIVATE

        KeyEvent.KEYCODE_BACK,
        KeyEvent.KEYCODE_ESCAPE -> KeyAction.BACK

        KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
        KeyEvent.KEYCODE_MEDIA_PLAY,
        KeyEvent.KEYCODE_MEDIA_PAUSE -> KeyAction.MEDIA_PLAY_PAUSE

        KeyEvent.KEYCODE_MEDIA_NEXT -> KeyAction.MEDIA_NEXT
        KeyEvent.KEYCODE_MEDIA_PREVIOUS -> KeyAction.MEDIA_PREV
        else -> KeyAction.PASS_THROUGH
    }

    fun moveJs(direction: Direction): String =
        "window.__aaTvMove && window.__aaTvMove('${direction.jsName}');"

    fun activateJs(): String =
        "window.__aaTvActivate && window.__aaTvActivate();"

    fun mediaJs(action: String): String =
        "window.__aaTvMedia && window.__aaTvMedia('$action');"

    /** Installs TV focus styling and spatial D-pad navigation into the current page (idempotent). */
    fun install(webView: WebView) {
        webView.evaluateJavascript(INJECT_JS, null)
    }

    /**
     * Idempotent JS/CSS injected on Android TV:
     * - Marks html.aa-tv and window.__aaTv = true
     * - Adds a high-contrast 10-foot focus ring on focused tiles/buttons/links
     * - Ensures clickable tiles/cards receive tabindex="0"
     * - Provides spatial directional navigation (__aaTvMove), activation (__aaTvActivate), and media control (__aaTvMedia)
     */
    const val INJECT_JS: String = """(function(){
  try {
    window.__aaTv = true;
    var root = document.documentElement;
    if (root && !root.classList.contains('aa-tv')) root.classList.add('aa-tv');
    if (!document.getElementById('__aa_tv_style')) {
      var st = document.createElement('style');
      st.id = '__aa_tv_style';
      st.textContent = [
        ':root.aa-tv { --tv-safe-x: 48px; --tv-safe-y: 27px; }',
        '.aa-tv *:focus, .aa-tv *:focus-visible, .aa-tv .__aa-tv-focus {',
        '  outline: 4px solid #3BA3FF !important;',
        '  outline-offset: 3px !important;',
        '  box-shadow: 0 0 0 7px rgba(59, 163, 255, 0.38) !important;',
        '  border-radius: 12px;',
        '  position: relative;',
        '  z-index: 2;',
        '}',
        '.aa-tv { scroll-behavior: smooth; }'
      ].join('\n');
      (document.head || root).appendChild(st);
    }
    var SEL = 'a[href], button:not([disabled]), [role="button"], [onclick], .tile, .card, .app-tile, input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    function getFocusables() {
      var nodes = Array.prototype.slice.call(document.querySelectorAll(SEL));
      var out = [];
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        if (!el || el.offsetParent === null) continue;
        var r = el.getBoundingClientRect();
        if (r.width < 8 || r.height < 8) continue;
        var cs = window.getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none' || cs.pointerEvents === 'none') continue;
        if (!el.hasAttribute('tabindex') && el.tagName !== 'A' && el.tagName !== 'BUTTON' && el.tagName !== 'INPUT' && el.tagName !== 'SELECT' && el.tagName !== 'TEXTAREA') {
          el.setAttribute('tabindex', '0');
        }
        out.push({ el: el, r: r, cx: r.left + r.width / 2, cy: r.top + r.height / 2 });
      }
      return out;
    }
    function markFocus(el) {
      var prev = document.querySelector('.__aa-tv-focus');
      if (prev && prev !== el) prev.classList.remove('__aa-tv-focus');
      if (!el) return;
      el.classList.add('__aa-tv-focus');
      try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (_) {} }
      try { el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }); } catch (e) {}
    }
    window.__aaTvMove = function(dir) {
      var items = getFocusables();
      if (!items.length) return false;
      var curEl = document.activeElement;
      if (!curEl || curEl === document.body || curEl === document.documentElement) {
        curEl = document.querySelector('.__aa-tv-focus');
      }
      var cur = null;
      for (var i = 0; i < items.length; i++) {
        if (items[i].el === curEl) { cur = items[i]; break; }
      }
      if (!cur) {
        markFocus(items[0].el);
        return true;
      }
      var best = null;
      var bestScore = Infinity;
      for (var j = 0; j < items.length; j++) {
        var it = items[j];
        if (it.el === cur.el) continue;
        var dx = it.cx - cur.cx;
        var dy = it.cy - cur.cy;
        var primary = 0, cross = 0;
        if (dir === 'right') { if (dx <= 4) continue; primary = dx; cross = Math.abs(dy); }
        else if (dir === 'left') { if (dx >= -4) continue; primary = -dx; cross = Math.abs(dy); }
        else if (dir === 'down') { if (dy <= 4) continue; primary = dy; cross = Math.abs(dx); }
        else if (dir === 'up') { if (dy >= -4) continue; primary = -dy; cross = Math.abs(dx); }
        var score = primary + cross * 2.2;
        if (score < bestScore) { bestScore = score; best = it; }
      }
      if (best) {
        markFocus(best.el);
        return true;
      }
      if (dir === 'down') window.scrollBy(0, 220);
      else if (dir === 'up') window.scrollBy(0, -220);
      return false;
    };
    window.__aaTvActivate = function() {
      var el = document.activeElement;
      if (!el || el === document.body || el === document.documentElement) {
        el = document.querySelector('.__aa-tv-focus');
      }
      if (!el) {
        var items = getFocusables();
        if (items.length) { markFocus(items[0].el); return true; }
        return false;
      }
      el.click();
      return true;
    };
    window.__aaTvMedia = function(action) {
      var m = document.querySelector('video, audio');
      if (!m) return false;
      if (action === 'play_pause') {
        if (m.paused) { try { m.play(); } catch (e) {} } else { try { m.pause(); } catch (e) {} }
        return true;
      }
      if (action === 'next') { m.currentTime = Math.min((m.duration || m.currentTime + 15), m.currentTime + 15); return true; }
      if (action === 'prev') { m.currentTime = Math.max(0, m.currentTime - 15); return true; }
      return false;
    };
    if (!document.activeElement || document.activeElement === document.body) {
      var initItems = getFocusables();
      if (initItems.length) markFocus(initItems[0].el);
    }
  } catch (e) {}
})();"""
}
