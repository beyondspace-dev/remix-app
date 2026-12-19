package com.fainthit.remix.core

import com.fainthit.remix.core.project.ProjectSlots
import android.app.Activity
import android.app.ActivityManager
import android.app.KeyguardManager
import android.app.admin.DevicePolicyManager
import android.media.AudioManager
import android.os.BatteryManager
import android.os.Build
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CameraMetadata
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.view.View
import android.view.WindowManager
import android.webkit.WebView
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import java.util.zip.ZipInputStream

private const val TAG = "RemixCore"

class RemixCore(private val activity: Activity) {
    private val context = activity.applicationContext
    private val devicePolicyManager =
        context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
    private val keyguardManager = context.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
    private val powerManager = context.getSystemService(Context.POWER_SERVICE) as PowerManager
    private val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private val connectivityManager =
        context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private var systemUiMode = SystemUiMode(immersive = false, hideSystemBars = false, blockSystemBars = false)
    private var keepScreenOn = false
    private var screenHoldReceiver: BroadcastReceiver? = null
    private var sleepRequested = false
    private var autoBrightness = false
    private var screenBrightness = 1f
    private var screenOrientation = "unspecified"
    private var screenTimeout: Int? = null
    private var previousScreenTimeout: Int? = null
    private var softInputAdjust = "resize"
    private var hostUiVisible = false
    private var keyboardContainer: View? = null
    private var systemBarBlocker: SystemBarBlocker? = null
    private var softInputState = "unspecified"

    @Suppress("DEPRECATION")
    fun wakeScreen() {
        activity.runOnUiThread {
            activity.window.addFlags(
                WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
                    WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED,
            )
        }

        val wakeLock = powerManager.newWakeLock(
            PowerManager.FULL_WAKE_LOCK or
                PowerManager.ACQUIRE_CAUSES_WAKEUP or
                PowerManager.ON_AFTER_RELEASE,
            "remixApp:screenWake",
        )
        wakeLock.acquire(3_000)
    }

    fun setKeepScreenOn(enabled: Boolean) {
        keepScreenOn = enabled
        activity.runOnUiThread { applyKeepScreenOn() }
    }

    fun setScreenHold(enabled: Boolean) {
        runOnUiThreadBlocking {
            if (enabled == (screenHoldReceiver != null)) return@runOnUiThreadBlocking

            if (enabled) {
                sleepRequested = false
                val receiver = object : BroadcastReceiver() {
                    override fun onReceive(context: Context, intent: Intent) {
                        if (!sleepRequested) wakeScreen()
                        sleepRequested = false
                    }
                }
                context.registerReceiver(receiver, IntentFilter(Intent.ACTION_SCREEN_OFF))
                screenHoldReceiver = receiver
                if (!powerManager.isInteractive) wakeScreen()
            } else {
                context.unregisterReceiver(screenHoldReceiver)
                screenHoldReceiver = null
            }
            applyKeepScreenOn()
        }
    }

    fun sleepScreen() {
        runOnUiThreadBlocking {
            val interactive = powerManager.isInteractive
            devicePolicyManager.lockNow()
            sleepRequested = screenHoldReceiver != null && interactive
        }
    }

    private fun applyKeepScreenOn() {
        if (keepScreenOn || screenHoldReceiver != null) {
            activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else {
            activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

    fun setAutoBrightness(enabled: Boolean) {
        autoBrightness = enabled

        val mode = if (enabled) {
            Settings.System.SCREEN_BRIGHTNESS_MODE_AUTOMATIC
        } else {
            Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL
        }

        setSystemSetting(Settings.System.SCREEN_BRIGHTNESS_MODE, mode.toString())
    }

    fun setScreenBrightness(brightness: Float) {
        val clamped = brightness.coerceIn(0f, 1f)
        screenBrightness = clamped

        activity.runOnUiThread {
            val attributes = activity.window.attributes
            attributes.screenBrightness = clamped
            activity.window.attributes = attributes
        }

        setSystemSetting(
            Settings.System.SCREEN_BRIGHTNESS,
            (clamped * 255).toInt().coerceIn(0, 255).toString(),
        )
    }

    fun setScreenTimeout(timeout: Int?) {
        if (timeout == null) {
            previousScreenTimeout?.let {
                setSystemSetting(Settings.System.SCREEN_OFF_TIMEOUT, it.toString())
            }
            previousScreenTimeout = null
            screenTimeout = null
            return
        }

        if (previousScreenTimeout == null) {
            previousScreenTimeout = readScreenTimeout()
        }

        val clamped = timeout.coerceAtLeast(0)
        screenTimeout = clamped
        setSystemSetting(Settings.System.SCREEN_OFF_TIMEOUT, clamped.toString())
    }

    fun setSystemUiMode(immersive: Boolean, hideSystemBars: Boolean, blockSystemBars: Boolean) {
        systemUiMode = SystemUiMode(immersive, hideSystemBars, blockSystemBars)
        applySystemUiMode()
    }

    fun setScreenOrientation(orientation: String) {
        screenOrientation = normalizeOrientation(orientation)

        activity.runOnUiThread {
            activity.requestedOrientation = when (screenOrientation) {
                "portrait" -> ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
                "landscape" -> ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
                "reversePortrait" -> ActivityInfo.SCREEN_ORIENTATION_REVERSE_PORTRAIT
                "reverseLandscape" -> ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE
                "sensor" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR
                "fullSensor" -> ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR
                "locked" -> ActivityInfo.SCREEN_ORIENTATION_LOCKED
                "unspecified" -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                else -> ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            }
        }
    }

    fun setSoftInputMode(adjust: String, state: String) {
        softInputAdjust = normalizeKeyboardAdjust(adjust)
        softInputState = normalizeKeyboardState(state)

        applySoftInputMode()
    }

    fun setHostUiVisible(visible: Boolean) {
        hostUiVisible = visible
        applySoftInputMode()
    }

    private fun applySoftInputMode() {
        activity.runOnUiThread {
            activity.window.setSoftInputMode(
                softInputAdjustFlag(activeKeyboardAdjust()) or softInputStateFlag(softInputState),
            )
            keyboardContainer?.let(ViewCompat::requestApplyInsets)
        }
    }

    private fun activeKeyboardAdjust(): String {
        return if (hostUiVisible) "resize" else softInputAdjust
    }

    /**
     * Applies the keyboard policy before the WebView receives window insets.
     *
     * `resize` pads the WebView container with the keyboard height. Only `pan`
     * forwards the keyboard inset, because the WebView needs it to reveal the
     * focused input and would otherwise adjust a second time.
     */
    fun installKeyboardInsets(webView: WebView) {
        val container = webView.parent as View
        keyboardContainer = container
        if (Build.VERSION.SDK_INT >= 31) {
            systemBarBlocker = SystemBarBlocker(activity, webView, ::shouldBlockSystemBars)
        }
        ViewCompat.setOnApplyWindowInsetsListener(container) { view, received ->
            val insets = withoutBlockedBars(received)
            val adjust = activeKeyboardAdjust()
            val keyboardHeight = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
            view.setPadding(0, 0, 0, if (adjust == "resize") keyboardHeight else 0)
            publishSafeArea(webView, insets)

            if (adjust == "pan") {
                insets
            } else {
                WindowInsetsCompat.Builder(insets)
                    .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                    .build()
            }
        }
        setSoftInputMode(adjust = "resize", state = "unspecified")
    }

    private fun shouldBlockSystemBars(): Boolean {
        val (immersive, hideSystemBars, blockSystemBars) = systemUiMode
        return immersive && hideSystemBars && blockSystemBars && !hostUiVisible && isLockTaskActive()
    }

    private fun withoutBlockedBars(insets: WindowInsetsCompat): WindowInsetsCompat {
        val platformInsets = insets.toWindowInsets()
        if (Build.VERSION.SDK_INT < 31 || platformInsets == null || systemBarBlocker?.hide(platformInsets) != true) {
            return insets
        }
        return WindowInsetsCompat.Builder(insets)
            .setInsets(WindowInsetsCompat.Type.systemBars(), Insets.NONE)
            .build()
    }

    /** Reports the system bars to the Host page, because WebView before 140 leaves them out of `env()`. */
    private fun publishSafeArea(webView: WebView, insets: WindowInsetsCompat) {
        val safeArea = insets.getInsets(
            WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
        )
        val bottom = if (insets.isVisible(WindowInsetsCompat.Type.ime())) 0 else safeArea.bottom
        val density = activity.resources.displayMetrics.density
        webView.evaluateJavascript(
            "document.documentElement.style.setProperty('--host-safe-top', '${safeArea.top / density}px');" +
                "document.documentElement.style.setProperty('--host-safe-bottom', '${bottom / density}px')",
            null,
        )
    }

    fun applySystemUiMode() {
        activity.runOnUiThread {
            val decorView = activity.window.decorView
            val controller = WindowCompat.getInsetsController(activity.window, decorView)

            if (Build.VERSION.SDK_INT < 35) {
                @Suppress("DEPRECATION")
                activity.window.statusBarColor = Color.TRANSPARENT
                @Suppress("DEPRECATION")
                activity.window.navigationBarColor = Color.TRANSPARENT
            }
            WindowCompat.setDecorFitsSystemWindows(activity.window, false)
            controller.isAppearanceLightStatusBars = false
            controller.isAppearanceLightNavigationBars = false

            if (systemUiMode.hideSystemBars) {
                controller.hide(WindowInsetsCompat.Type.systemBars())
            } else {
                controller.show(WindowInsetsCompat.Type.systemBars())
            }

            controller.systemBarsBehavior = if (systemUiMode.immersive) {
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            } else {
                WindowInsetsControllerCompat.BEHAVIOR_DEFAULT
            }

            @Suppress("DEPRECATION")
            decorView.systemUiVisibility = if (systemUiMode.hideSystemBars || systemUiMode.immersive) {
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or
                    View.SYSTEM_UI_FLAG_FULLSCREEN or
                    View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
                    View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or
                    View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            } else {
                0
            }
        }
    }

    fun setKioskMode(enabled: Boolean): KioskState {
        if (enabled) {
            setShowOverLockScreen(true)
            val deviceOwner = devicePolicyManager.isDeviceOwnerApp(context.packageName)
            if (deviceOwner) {
                setKeyguardDisabled(true)
                allowOwnLockTaskPackage()
            } else {
                Log.w(
                    TAG,
                    "Kiosk degraded because Device Owner is unavailable; " +
                        "keyguard control and self-allowlisting were skipped",
                )
            }
            wakeScreen()
            val permitted = devicePolicyManager.isLockTaskPermitted(context.packageName)

            if (!permitted) {
                return KioskState(isLockTaskActive(), false)
            }

            if (!isLockTaskActive()) {
                runOnUiThreadBlocking {
                    activity.startLockTask()
                }
            }

            return KioskState(waitForLockTaskState(true), permitted)
        }

        if (isLockTaskActive()) {
            runOnUiThreadBlocking {
                activity.stopLockTask()
            }
        }

        setKeyguardDisabled(false)
        setShowOverLockScreen(false)
        return KioskState(
            waitForLockTaskState(false),
            devicePolicyManager.isLockTaskPermitted(context.packageName),
        )
    }

    fun getDevicePolicyState(): DevicePolicyState {
        return DevicePolicyState(
            deviceOwner = devicePolicyManager.isDeviceOwnerApp(context.packageName),
            adminActive = findOwnAdmin() != null,
            lockTaskPermitted = devicePolicyManager.isLockTaskPermitted(context.packageName),
            lockTaskActive = isLockTaskActive(),
        )
    }

    fun getBatteryStatus(): BatteryStatus {
        val intent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = intent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = intent?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
        val status = intent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val normalizedLevel = if (level >= 0 && scale > 0) {
            (level.toFloat() / scale.toFloat()).coerceIn(0f, 1f)
        } else {
            0f
        }

        return BatteryStatus(
            level = normalizedLevel,
            charging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
                status == BatteryManager.BATTERY_STATUS_FULL,
        )
    }

    fun getNetworkStatus(): NetworkStatus {
        val network = connectivityManager.activeNetwork ?: return NetworkStatus(false, "none")
        val capabilities = connectivityManager.getNetworkCapabilities(network)
            ?: return NetworkStatus(false, "unknown")

        return NetworkStatus(
            connected = capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET),
            type = when {
                capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
                capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
                capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
                else -> "unknown"
            },
        )
    }

    fun getScreenStatus(): ScreenStatus {
        return ScreenStatus(
            interactive = powerManager.isInteractive,
            keepOn = keepScreenOn || screenHoldReceiver != null,
            autoBrightness = readAutoBrightness(),
            brightness = readScreenBrightness(),
            timeout = screenTimeout ?: readScreenTimeout(),
            orientation = screenOrientation,
        )
    }

    fun getKeyboardStatus(): KeyboardStatus {
        val status = AtomicReference(KeyboardStatus(false, 0))

        runOnUiThreadBlocking {
            status.set(readKeyboardStatus())
        }

        return status.get()
    }

    private fun readKeyboardStatus(): KeyboardStatus {
        val decorView = activity.window.decorView
        val rootInsets = decorView.rootWindowInsets ?: return KeyboardStatus(false, 0)
        val insets = WindowInsetsCompat.toWindowInsetsCompat(rootInsets, decorView)
        val visible = insets.isVisible(WindowInsetsCompat.Type.ime())
        val imeInsets = insets.getInsets(WindowInsetsCompat.Type.ime())
        val density = context.resources.displayMetrics.density.takeIf { it > 0f } ?: 1f
        val height = if (visible) {
            (imeInsets.bottom / density).toInt().coerceAtLeast(0)
        } else {
            0
        }

        return KeyboardStatus(visible, height)
    }

    /** Cameras in Android's order, which puts the main camera of each side first. */
    fun getCameras(): List<CameraInfo> {
        val manager = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
        return manager.cameraIdList.map { id ->
            val details = manager.getCameraCharacteristics(id)
            val facing = when (details.get(CameraCharacteristics.LENS_FACING)) {
                CameraCharacteristics.LENS_FACING_BACK -> "back"
                CameraCharacteristics.LENS_FACING_FRONT -> "front"
                else -> null
            }
            val focusModes = details.get(CameraCharacteristics.CONTROL_AF_AVAILABLE_MODES)
            CameraInfo(
                id = id,
                facing = facing,
                autoFocus = focusModes?.any { it != CameraMetadata.CONTROL_AF_MODE_OFF } == true,
                label = "Camera $id" + (facing?.let { " ($it)" } ?: ""),
            )
        }
    }

    fun getMediaVolume(): MediaVolume {
        val max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        val current = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC)
        val volume = if (max > 0) {
            (current.toFloat() / max.toFloat()).coerceIn(0f, 1f)
        } else {
            0f
        }

        return MediaVolume(volume)
    }

    fun setMediaVolume(volume: Float) {
        val max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        val target = (volume.coerceIn(0f, 1f) * max).toInt().coerceIn(0, max)
        audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0)
    }

    private fun setSystemSetting(name: String, value: String) {
        val admin = findOwnAdmin()

        if (admin != null && devicePolicyManager.isDeviceOwnerApp(context.packageName)) {
            devicePolicyManager.setSystemSetting(admin, name, value)
            return
        }

        if (!Settings.System.canWrite(context)) {
            Log.w(TAG, "System setting skipped because WRITE_SETTINGS is not granted: $name")
            return
        }

        try {
            if (!Settings.System.putString(context.contentResolver, name, value)) {
                Log.w(TAG, "System setting update was rejected: $name")
            }
        } catch (exception: SecurityException) {
            Log.w(TAG, "System setting skipped because WRITE_SETTINGS is unavailable: $name", exception)
        }
    }

    private fun readAutoBrightness(): Boolean {
        return try {
            Settings.System.getInt(
                context.contentResolver,
                Settings.System.SCREEN_BRIGHTNESS_MODE,
            ) == Settings.System.SCREEN_BRIGHTNESS_MODE_AUTOMATIC
        } catch (_: Settings.SettingNotFoundException) {
            autoBrightness
        } catch (_: SecurityException) {
            autoBrightness
        }
    }

    private fun readScreenBrightness(): Float {
        return try {
            (Settings.System.getInt(
                context.contentResolver,
                Settings.System.SCREEN_BRIGHTNESS,
            ).toFloat() / 255f).coerceIn(0f, 1f)
        } catch (_: Settings.SettingNotFoundException) {
            screenBrightness
        } catch (_: SecurityException) {
            screenBrightness
        }
    }

    private fun readScreenTimeout(): Int? {
        return try {
            Settings.System.getInt(
                context.contentResolver,
                Settings.System.SCREEN_OFF_TIMEOUT,
            )
        } catch (_: Settings.SettingNotFoundException) {
            screenTimeout
        } catch (_: SecurityException) {
            screenTimeout
        }
    }

    private fun normalizeOrientation(orientation: String): String {
        return when (orientation) {
            "portrait",
            "landscape",
            "reversePortrait",
            "reverseLandscape",
            "sensor",
            "fullSensor",
            "locked",
            "unspecified",
            -> orientation
            else -> "portrait"
        }
    }

    private fun normalizeKeyboardAdjust(adjust: String): String {
        return when (adjust) {
            "resize",
            "pan",
            "nothing",
            -> adjust
            else -> "resize"
        }
    }

    private fun normalizeKeyboardState(state: String): String {
        return when (state) {
            "unspecified",
            "hidden",
            "alwaysHidden",
            "visible",
            "alwaysVisible",
            -> state
            else -> "unspecified"
        }
    }

    @Suppress("DEPRECATION")
    private fun softInputAdjustFlag(adjust: String): Int {
        return when (adjust) {
            "pan" -> WindowManager.LayoutParams.SOFT_INPUT_ADJUST_PAN
            "nothing" -> WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING
            else -> WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
        }
    }

    private fun softInputStateFlag(state: String): Int {
        return when (state) {
            "hidden" -> WindowManager.LayoutParams.SOFT_INPUT_STATE_HIDDEN
            "alwaysHidden" -> WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN
            "visible" -> WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE
            "alwaysVisible" -> WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE
            "unspecified" -> WindowManager.LayoutParams.SOFT_INPUT_STATE_UNSPECIFIED
            else -> WindowManager.LayoutParams.SOFT_INPUT_STATE_UNSPECIFIED
        }
    }

    fun installProjectPackage(path: String): InstalledProject {
        ProjectSlots.install(context) { directory ->
            openProjectPackage(path).use { unzipProject(it, directory) }
        }
        val activeDirectory = activeProjectDirectory()
        RemixForegroundService.syncActiveProject(context)
        return InstalledProject(true, activeDirectory.absolutePath, directoryUrl(activeDirectory))
    }

    fun getActiveProject(): InstalledProject {
        val activeDirectory = activeProjectDirectory()

        if (!activeDirectory.isDirectory) {
            return InstalledProject(false, null, null)
        }

        return InstalledProject(true, activeDirectory.absolutePath, directoryUrl(activeDirectory))
    }

    fun exitApp() {
        destroy()
        RemixForegroundService.stop(context)

        if (isLockTaskActive()) {
            runOnUiThreadBlocking {
                activity.stopLockTask()
            }
        }

        runOnUiThreadBlocking {
            activity.finishAndRemoveTask()
        }
    }

    fun destroy() {
        setScreenOrientation("unspecified")
        setSoftInputMode(adjust = "resize", state = "unspecified")
        setKeyguardDisabled(false)
        setShowOverLockScreen(false)
        setScreenHold(false)
        setKeepScreenOn(false)
        setScreenTimeout(null)
        setSystemUiMode(immersive = false, hideSystemBars = false, blockSystemBars = false)
        if (Build.VERSION.SDK_INT >= 31) systemBarBlocker?.detach()
    }

    private fun allowOwnLockTaskPackage() {
        if (!devicePolicyManager.isDeviceOwnerApp(context.packageName)) {
            return
        }

        val admin = findOwnAdmin() ?: return
        devicePolicyManager.setLockTaskPackages(admin, arrayOf(context.packageName))
    }

    private fun setKeyguardDisabled(disabled: Boolean) {
        if (!devicePolicyManager.isDeviceOwnerApp(context.packageName)) {
            return
        }

        val admin = findOwnAdmin() ?: return
        devicePolicyManager.setKeyguardDisabled(admin, disabled)
    }

    @Suppress("DEPRECATION")
    private fun setShowOverLockScreen(enabled: Boolean) {
        activity.runOnUiThread {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                activity.setShowWhenLocked(enabled)
                activity.setTurnScreenOn(enabled)
                if (enabled && keyguardManager.isKeyguardLocked) {
                    keyguardManager.requestDismissKeyguard(activity, null)
                }
            }

            if (enabled) {
                activity.window.addFlags(
                    WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                        WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
                        WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD,
                )
            } else {
                activity.window.clearFlags(
                    WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                        WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
                        WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD,
                )
            }
        }
    }

    private fun findOwnAdmin(): ComponentName? {
        return devicePolicyManager.activeAdmins?.firstOrNull {
            it.packageName == context.packageName
        }
    }

    private fun isLockTaskActive(): Boolean {
        val activityManager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        return activityManager.lockTaskModeState != ActivityManager.LOCK_TASK_MODE_NONE
    }

    private fun runOnUiThreadBlocking(action: () -> Unit) {
        if (activity.mainLooper.isCurrentThread) {
            action()
            return
        }

        val latch = CountDownLatch(1)
        val error = AtomicReference<Throwable?>()

        activity.runOnUiThread {
            try {
                action()
            } catch (throwable: Throwable) {
                error.set(throwable)
            } finally {
                latch.countDown()
            }
        }

        if (!latch.await(2, TimeUnit.SECONDS)) {
            throw IllegalStateException("Timed out while running Android UI action")
        }

        error.get()?.let { throw it }
    }

    private fun waitForLockTaskState(active: Boolean): Boolean {
        val deadline = SystemClock.uptimeMillis() + 1_000

        while (SystemClock.uptimeMillis() < deadline) {
            val current = isLockTaskActive()

            if (current == active) {
                return current
            }

            Thread.sleep(50)
        }

        return isLockTaskActive()
    }

    private fun activeProjectDirectory(): File {
        return File(context.filesDir, "remix/projects/active")
    }

    private fun openProjectPackage(path: String): InputStream {
        val uri = Uri.parse(path)

        return when (uri.scheme) {
            "content" -> context.contentResolver.openInputStream(uri)
                ?: throw IllegalArgumentException("Cannot open project package URI: $path")
            "file" -> FileInputStream(
                File(uri.path ?: throw IllegalArgumentException("Invalid file URI: $path")),
            )
            else -> FileInputStream(File(path))
        }
    }

    private fun unzipProject(input: InputStream, targetDirectory: File) {
        val targetRoot = targetDirectory.canonicalFile

        var remaining = 1024L * 1024 * 1024
        var entries = 0
        val buffer = ByteArray(64 * 1024)
        ZipInputStream(input).use { zip ->
            while (true) {
                val entry = zip.nextEntry ?: break

                require(++entries <= 20000) { "Too many package entries" }
                if (entry.name.isBlank()) {
                    zip.closeEntry()
                    continue
                }

                val target = File(targetRoot, entry.name).canonicalFile

                require(isInsideDirectory(targetRoot, target)) { "Invalid package path" }

                if (entry.isDirectory) {
                    target.mkdirs()
                } else {
                    target.parentFile?.mkdirs()
                    FileOutputStream(target).use { output ->
                        while (true) {
                            val n = zip.read(buffer)
                            if (n < 0) break
                            remaining -= n
                            require(remaining >= 0) { "Unpacked package exceeds 1 GiB" }
                            output.write(buffer, 0, n)
                        }
                    }
                }

                zip.closeEntry()
            }
        }
    }

    private fun isInsideDirectory(root: File, target: File): Boolean {
        val rootPath = root.path
        val targetPath = target.path
        return targetPath == rootPath || targetPath.startsWith(rootPath + File.separator)
    }

    private fun directoryUrl(directory: File): String {
        return Uri.fromFile(directory).toString().trimEnd('/') + "/"
    }
}

data class KioskState(val active: Boolean, val permitted: Boolean)

data class DevicePolicyState(
    val deviceOwner: Boolean,
    val adminActive: Boolean,
    val lockTaskPermitted: Boolean,
    val lockTaskActive: Boolean,
)

data class BatteryStatus(
    val level: Float,
    val charging: Boolean,
)

data class NetworkStatus(
    val connected: Boolean,
    val type: String,
)

data class ScreenStatus(
    val interactive: Boolean,
    val keepOn: Boolean,
    val autoBrightness: Boolean,
    val brightness: Float?,
    val timeout: Int?,
    val orientation: String,
)

data class KeyboardStatus(
    val visible: Boolean,
    val height: Int,
)

data class CameraInfo(
    val id: String,
    val facing: String?,
    val autoFocus: Boolean,
    val label: String,
)

data class MediaVolume(
    val volume: Float,
)

data class InstalledProject(
    val installed: Boolean,
    val directory: String?,
    val url: String?,
)

private data class SystemUiMode(
    val immersive: Boolean,
    val hideSystemBars: Boolean,
    val blockSystemBars: Boolean,
)
