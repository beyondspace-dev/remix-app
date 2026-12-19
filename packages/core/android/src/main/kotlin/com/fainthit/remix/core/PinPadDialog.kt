package com.fainthit.remix.core

import android.app.Activity
import android.app.Dialog
import android.content.res.ColorStateList
import android.graphics.Color
import android.os.Build
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.ImageView
import android.widget.TextView
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import kotlin.math.min
import kotlin.math.roundToInt

/** Full-screen PIN keypad drawn over the running project. Closing it without a PIN cancels the dialog. */
internal class PinPadDialog(
    private val activity: Activity,
    private val onSubmit: (String) -> Unit,
) : Dialog(activity, android.R.style.Theme_Translucent_NoTitleBar) {
    private val pad = PinPadView()
    private var pin = ""

    init {
        setContentView(pad)
        updatePin("")
    }

    /** Clears the entered PIN and shows a small guide above it, or none when [guide] is null. */
    fun ask(guide: String?) {
        updatePin("")
        pad.guide.text = guide.orEmpty()
    }

    override fun show() {
        val window = window ?: return super.show()
        val activityInsets = ViewCompat.getRootWindowInsets(activity.window.decorView)
        val barsHidden = activityInsets?.isVisible(WindowInsetsCompat.Type.navigationBars()) == false ||
            activityInsets?.isVisible(WindowInsetsCompat.Type.statusBars()) == false

        window.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        if (Build.VERSION.SDK_INT < 35) {
            @Suppress("DEPRECATION")
            window.statusBarColor = Color.TRANSPARENT
            @Suppress("DEPRECATION")
            window.navigationBarColor = Color.TRANSPARENT
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }

        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.isAppearanceLightStatusBars = false
        controller.isAppearanceLightNavigationBars = false
        if (barsHidden) {
            controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            controller.hide(WindowInsetsCompat.Type.systemBars())
        }

        window.addFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE)
        super.show()
        window.clearFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE)
    }

    private fun updatePin(value: String) {
        pin = value
        pad.entered.text = "*".repeat(value.length)
        pad.entered.contentDescription = "${value.length}자리 입력"
    }

    private fun press(key: String) {
        when (key) {
            CLEAR -> updatePin("")
            ENTER -> onSubmit(pin)
            else -> if (pin.length < MAX_LENGTH) updatePin(pin + key)
        }
    }

    private inner class PinPadView : ViewGroup(activity) {
        val guide = label(14f, MUTED)
        val entered = label(28f, TEXT).apply { letterSpacing = 0.2f }
        private val keys = KEYS.map { key ->
            label(22f, if (key == ENTER) ACCENT else if (key == CLEAR) MUTED else TEXT).apply {
                text = key
                contentDescription = when (key) {
                    CLEAR -> "지우기"
                    ENTER -> "확인"
                    else -> key
                }
                isSoundEffectsEnabled = false
                setOnClickListener { press(key) }
            }
        }
        private val close = ImageView(activity).apply {
            setImageResource(R.drawable.remix_core_ic_close)
            scaleType = ImageView.ScaleType.CENTER
            contentDescription = "닫기"
            isSoundEffectsEnabled = false
            setOnClickListener { cancel() }
        }
        private var safe = Insets.NONE

        init {
            setBackgroundColor(BACKGROUND)
            isClickable = true
            isSoundEffectsEnabled = false
            (listOf(guide, entered) + keys + close).forEach(::addView)
            ViewCompat.setOnApplyWindowInsetsListener(this) { _, insets ->
                safe = insets.getInsets(
                    WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
                )
                requestLayout()
                insets
            }
        }

        override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
            setMeasuredDimension(
                MeasureSpec.getSize(widthMeasureSpec),
                MeasureSpec.getSize(heightMeasureSpec),
            )
        }

        override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
            if (height >= width) layoutPortrait() else layoutLandscape()

            val closeSize = dp(52)
            val closeRight = width - safe.right - dp(12)
            place(close, closeRight - closeSize, safe.top + dp(14), closeSize, closeSize)
        }

        private fun layoutPortrait() {
            val enteredTop = (height * ENTERED_TOP).roundToInt()
            val keysBottom = height - safe.bottom - dp(48)
            val keyWidth = min(dp(112), (width - safe.left - safe.right) / COLUMNS)
            val keyHeight = min(dp(84), (keysBottom - enteredTop - dp(ENTERED_HEIGHT + 16)) / ROWS)
            placeEntered(0, width, enteredTop)
            placeKeys((width - keyWidth * COLUMNS) / 2, keysBottom - keyHeight * ROWS, keyWidth, keyHeight)
        }

        private fun layoutLandscape() {
            val available = height - safe.top - safe.bottom
            val keyWidth = dp(88)
            val keyHeight = min(dp(76), available / ROWS)
            val keysLeft = width - safe.right - dp(76) - keyWidth * COLUMNS
            placeEntered(safe.left + dp(24), keysLeft, safe.top + (available - dp(ENTERED_HEIGHT)) / 2)
            placeKeys(keysLeft, safe.top + (available - keyHeight * ROWS) / 2, keyWidth, keyHeight)
        }

        private fun placeEntered(left: Int, right: Int, top: Int) {
            place(entered, left, top, right - left, dp(ENTERED_HEIGHT))
            place(guide, left, top - dp(40), right - left, dp(24))
        }

        private fun placeKeys(left: Int, top: Int, keyWidth: Int, keyHeight: Int) {
            keys.forEachIndexed { index, key ->
                place(
                    key,
                    left + index % COLUMNS * keyWidth,
                    top + index / COLUMNS * keyHeight,
                    keyWidth,
                    keyHeight,
                )
            }
        }

        private fun place(view: View, left: Int, top: Int, width: Int, height: Int) {
            view.measure(
                MeasureSpec.makeMeasureSpec(width.coerceAtLeast(0), MeasureSpec.EXACTLY),
                MeasureSpec.makeMeasureSpec(height.coerceAtLeast(0), MeasureSpec.EXACTLY),
            )
            view.layout(left, top, left + view.measuredWidth, top + view.measuredHeight)
        }

        private fun label(size: Float, color: Int) = TextView(activity).apply {
            gravity = Gravity.CENTER
            includeFontPadding = false
            maxLines = 1
            setTextSize(TypedValue.COMPLEX_UNIT_DIP, size)
            setTextColor(
                ColorStateList(
                    arrayOf(intArrayOf(android.R.attr.state_pressed), intArrayOf()),
                    intArrayOf(PRESSED, color),
                ),
            )
        }

        private fun dp(value: Int) = (value * resources.displayMetrics.density).roundToInt()
    }

    private companion object {
        const val CLEAR = "C"
        const val ENTER = "E"
        const val MAX_LENGTH = 12
        const val COLUMNS = 3
        const val ROWS = 4
        const val ENTERED_HEIGHT = 32
        const val ENTERED_TOP = 0.2725f
        val KEYS = listOf("1", "2", "3", "4", "5", "6", "7", "8", "9", CLEAR, "0", ENTER)
        val BACKGROUND = Color.argb(237, 26, 24, 22)
        val TEXT = Color.rgb(246, 241, 237)
        val MUTED = Color.rgb(186, 181, 173)
        val ACCENT = Color.rgb(255, 248, 144)
        val PRESSED = Color.rgb(139, 134, 126)
    }
}
