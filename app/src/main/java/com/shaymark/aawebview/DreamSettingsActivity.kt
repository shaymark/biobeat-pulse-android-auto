package com.shaymark.aawebview

import android.app.Activity
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/**
 * TV D-pad friendly settings screen opened from Android TV Settings -> Screen saver -> Settings.
 * Lets the user choose the default Virtual Window scene, clock overlay, and auto-cycle option.
 */
class DreamSettingsActivity : Activity() {
    private var selectedScene: String = DreamPrefs.DEFAULT_SCENE
    private var showClock: Boolean = true
    private var autoCycle: Boolean = false

    private val sceneButtons = mutableMapOf<String, Button>()
    private lateinit var btnClock: Button
    private lateinit var btnCycle: Button

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val cfg = DreamPrefs.load(this)
        selectedScene = cfg.scene
        showClock = cfg.showClock
        autoCycle = cfg.autoCycle

        val scroll = ScrollView(this).apply {
            setBackgroundColor(Color.parseColor("#0B0F17"))
            layoutDirection = View.LAYOUT_DIRECTION_RTL
        }
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_RTL
            val padH = dp(48)
            val padV = dp(32)
            setPadding(padH, padV, padH, padV)
        }

        val title = TextView(this).apply {
            text = "🪟 הגדרות חלון וירטואלי – שומר מסך"
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 26f)
            setPadding(0, 0, 0, dp(6))
        }
        val subtitle = TextView(this).apply {
            text = "בחרו את הסצנה שתופיע אוטומטית כשהטלוויזיה נכנסת למצב שינה"
            setTextColor(Color.parseColor("#94A3B8"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            setPadding(0, 0, 0, dp(22))
        }
        container.addView(title)
        container.addView(subtitle)

        for ((id, label) in DreamPrefs.SCENE_OPTIONS) {
            val btn = makeOptionButton(label) {
                selectedScene = id
                persistAndRefresh()
            }
            sceneButtons[id] = btn
            container.addView(btn, optionLp())
        }

        val optHeader = TextView(this).apply {
            text = "אפשרויות תצוגה"
            setTextColor(Color.parseColor("#CBD5E1"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
            setPadding(0, dp(18), 0, dp(10))
        }
        container.addView(optHeader)

        btnClock = makeOptionButton("") {
            showClock = !showClock
            persistAndRefresh()
        }
        container.addView(btnClock, optionLp())

        btnCycle = makeOptionButton("") {
            autoCycle = !autoCycle
            persistAndRefresh()
        }
        container.addView(btnCycle, optionLp())

        val btnDone = makeOptionButton("✓ שמור וסגור", primary = true) {
            DreamPrefs.save(this, selectedScene, showClock, autoCycle)
            finish()
        }
        val doneLp = optionLp().apply { topMargin = dp(20) }
        container.addView(btnDone, doneLp)

        scroll.addView(
            container,
            ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ),
        )
        setContentView(scroll)
        refreshUi()
        sceneButtons[selectedScene]?.requestFocus()
    }

    private fun persistAndRefresh() {
        DreamPrefs.save(this, selectedScene, showClock, autoCycle)
        refreshUi()
    }

    private fun refreshUi() {
        for ((id, label) in DreamPrefs.SCENE_OPTIONS) {
            val active = id == selectedScene
            val b = sceneButtons[id] ?: continue
            b.text = if (active) "✓  $label" else "    $label"
            b.background = makeButtonBg(active = active, primary = false)
        }
        btnClock.text = if (showClock) "🕒 הצגת שעון בפינה: פעיל ✓" else "🕒 הצגת שעון בפינה: כבוי"
        btnClock.background = makeButtonBg(active = showClock, primary = false)

        btnCycle.text = if (autoCycle) "🔄 החלפת סצנות אוטומטית (כל 90 שנ׳): פעיל ✓" else "🔄 החלפת סצנות אוטומטית (כל 90 שנ׳): כבוי"
        btnCycle.background = makeButtonBg(active = autoCycle, primary = false)
    }

    private fun makeOptionButton(label: String, primary: Boolean = false, onClick: () -> Unit): Button =
        Button(this).apply {
            text = label
            isAllCaps = false
            gravity = Gravity.CENTER_VERTICAL or Gravity.START
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
            setPadding(dp(22), dp(14), dp(22), dp(14))
            isFocusable = true
            isFocusableInTouchMode = false
            background = makeButtonBg(active = false, primary = primary)
            setOnClickListener { onClick() }
        }

    private fun makeButtonBg(active: Boolean, primary: Boolean): StateListDrawable {
        val baseFill = when {
            primary -> Color.parseColor("#0284C7")
            active -> Color.parseColor("#1D4ED8")
            else -> Color.parseColor("#1E293B")
        }
        val focusFill = when {
            primary -> Color.parseColor("#0EA5E9")
            active -> Color.parseColor("#2563EB")
            else -> Color.parseColor("#334155")
        }
        val normal = GradientDrawable().apply {
            cornerRadius = dp(14).toFloat()
            setColor(baseFill)
            setStroke(dp(2), if (active || primary) Color.parseColor("#7DD3FC") else Color.parseColor("#334155"))
        }
        val focused = GradientDrawable().apply {
            cornerRadius = dp(14).toFloat()
            setColor(focusFill)
            setStroke(dp(4), Color.parseColor("#38BDF8"))
        }
        return StateListDrawable().apply {
            addState(intArrayOf(android.R.attr.state_focused), focused)
            addState(intArrayOf(android.R.attr.state_pressed), focused)
            addState(intArrayOf(), normal)
        }
    }

    private fun optionLp(): LinearLayout.LayoutParams =
        LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
        ).apply { bottomMargin = dp(10) }

    private fun dp(v: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()
}
