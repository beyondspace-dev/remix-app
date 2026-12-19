package com.fainthit.remix.core

import android.app.Activity
import android.graphics.Insets
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsAnimationControlListener
import android.view.WindowInsetsAnimationController
import android.view.WindowInsetsController
import android.webkit.WebView
import androidx.annotation.RequiresApi
import androidx.core.view.ViewCompat

/**
 * Hides the system bars again as soon as an edge swipe reveals them.
 *
 * The window must keep `BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE`. With
 * `BEHAVIOR_DEFAULT` Android hands a swipe from the top edge over to the status
 * bar, and the WebView receives `touchcancel` instead of `touchend`.
 */
@RequiresApi(31)
internal class SystemBarBlocker(
    private val activity: Activity,
    private val webView: WebView,
    private val isActive: () -> Boolean,
) {
    private val container = webView.parent as View
    private val bars = WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars()
    private var claiming = false
    private var hiding = false

    private val listener = WindowInsetsController.OnControllableInsetsChangedListener { controller, _ ->
        val keyboardVisible = container.rootWindowInsets?.isVisible(WindowInsets.Type.ime()) == true
        if (!keyboardVisible && !claiming && !hiding && isActive()) {
            claiming = true
            controller.show(bars)
            container.postDelayed({ claiming = false }, CLAIM_TIMEOUT_MS)
        }
    }

    init {
        activity.window.insetsController?.addOnControllableInsetsChangedListener(listener)
    }

    /** A recreated Activity keeps the same window, so the listener has to be removed explicitly. */
    fun detach() {
        activity.window.insetsController?.removeOnControllableInsetsChangedListener(listener)
    }

    /** Returns whether the visible bars are being hidden, so that the project never sees their insets. */
    fun hide(insets: WindowInsets): Boolean {
        val visible = insets.isVisible(WindowInsets.Type.statusBars()) ||
            insets.isVisible(WindowInsets.Type.navigationBars())
        if (!visible || insets.isVisible(WindowInsets.Type.ime()) || !isActive()) return false
        if (hiding) return true

        val controller = activity.window.insetsController ?: return false
        hiding = true
        controller.controlWindowInsetsAnimation(
            bars,
            0,
            null,
            null,
            object : WindowInsetsAnimationControlListener {
                override fun onReady(animation: WindowInsetsAnimationController, types: Int) {
                    keepTransparent(animation, HIDDEN_FRAMES)
                }

                override fun onFinished(animation: WindowInsetsAnimationController) = release()

                override fun onCancelled(animation: WindowInsetsAnimationController?) {
                    container.post {
                        release()
                        ViewCompat.requestApplyInsets(container)
                    }
                }
            },
        )
        return true
    }

    private fun release() {
        hiding = false
        claiming = false
    }

    /** Redraws with every frame, because the new bar state is only applied together with a drawn frame. */
    private fun keepTransparent(animation: WindowInsetsAnimationController, frames: Int) {
        if (animation.isCancelled || animation.isFinished) return
        animation.setInsetsAndAlpha(Insets.NONE, 0f, 1f)
        if (frames == 0) {
            animation.finish(false)
        } else {
            container.postOnAnimation { keepTransparent(animation, frames - 1) }
        }
        container.invalidate()
        webView.invalidate()
    }

    private companion object {
        const val CLAIM_TIMEOUT_MS = 300L
        const val HIDDEN_FRAMES = 8
    }
}
