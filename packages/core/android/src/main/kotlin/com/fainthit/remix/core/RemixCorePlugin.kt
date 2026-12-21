package com.fainthit.remix.core

import com.fainthit.remix.core.management.ManagementRuntime
import org.json.JSONObject
import org.json.JSONArray
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Build
import android.util.Base64
import android.util.Log
import android.view.KeyEvent
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import androidx.activity.result.ActivityResult
import com.fainthit.remix.core.mqtt.RemixMqttMessage
import com.fainthit.remix.core.mqtt.RemixMqttRuntime
import com.fainthit.remix.core.mqtt.RemixMqttStatus
import com.fainthit.remix.core.actions.RemixNativeActionRegistry
import com.fainthit.remix.core.nativeevents.RemixNativeEventConfigLoader
import com.fainthit.remix.core.nativeevents.RemixNativeEventEngine
import com.fainthit.remix.core.project.ProjectSlots
import com.fainthit.remix.core.project.RemixProjectConfigRepository
import com.fainthit.remix.core.project.RemixProjectConfiguration
import com.fainthit.remix.core.vibration.RemixVibrationController
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.WebViewListener
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import androidx.core.view.ViewCompat

@CapacitorPlugin(name = "RemixCore")
class RemixCorePlugin : Plugin() {
    private val webViewPackage by lazy {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WebView.getCurrentWebViewPackage()
        } else {
            null
        }
    }

    private val management = object : ManagementRuntime.Host {
        override fun state(): JSONObject {
            val screen = implementation.getScreenStatus()
            val battery = implementation.getBatteryStatus()
            val policy = implementation.getDevicePolicyState()
            val network = context.getSystemService(ConnectivityManager::class.java)
            val link = network?.getLinkProperties(network.activeNetwork)
            val ip = link?.linkAddresses?.firstOrNull { it.address is java.net.Inet4Address }?.address?.hostAddress
            return JSONObject()
                .put("battery", battery.level).put("charging", battery.charging)
                .put("interactive", screen.interactive).put("brightness", screen.brightness)
                .put("volume", implementation.getMediaVolume().volume)
                .put("hostVersion", context.packageManager.getPackageInfo(context.packageName, 0).versionName)
                .put("webViewVersion", webViewPackage?.versionName)
                .put("webViewPackage", webViewPackage?.packageName)
                .put("androidVersion", android.os.Build.VERSION.RELEASE)
                .put("model", android.os.Build.MODEL).put("ip", ip)
                .put("network", implementation.getNetworkStatus().type)
                .put("adminPin", adminGate.enabled)
                .put("deviceOwner", policy.deviceOwner).put("kiosk", policy.lockTaskActive)
                .put("freeBytes", context.filesDir.usableSpace)
                .apply {
                    if (android.os.Build.VERSION.SDK_INT >= 29) {
                        network?.getNetworkCapabilities(network.activeNetwork)?.signalStrength?.let {
                            if (it != Int.MIN_VALUE) put("signalDbm", it)
                        }
                    }
                }
        }

        override fun mqtt() = JSONArray(RemixMqttRuntime.getStatuses().map(::mqttStatusObject))

        override fun execute(channel: String, command: JSONObject) {
            val id = command.getString("id")
            val type = command.getString("type")
            val args = command.getJSONObject("args")
            if (channel == "host") {
                when (type) {
                    "device.screen.sleep" -> implementation.sleepScreen()
                    "device.adminPin.set" -> adminGate.update(args.getString("pin"))
                    "device.adminPin.clear" -> adminGate.update(null)
                    "device.identify" -> {
                        implementation.wakeScreen()
                        android.widget.Toast.makeText(context, "remixApp · " + android.os.Build.MODEL, android.widget.Toast.LENGTH_LONG).show()
                        nativeActions.execute("device.vibration.play", JSONObject().put("kind","oneShot").put("duration",800)) {}
                    }
                    "device.screen.wake", "device.screen.setBrightness", "device.audio.setVolume",
                    "device.vibration.play", "device.vibration.stop" -> {
                        nativeActions.execute(type, args) { error ->
                            activity.runOnUiThread { ManagementRuntime.complete(id, error = error?.message) }
                        }
                        return
                    }
                    "project.constants.get" -> {
                        val config = projectConfigurationObject(RemixProjectConfigRepository.loadActiveConfiguration(context))
                        config.remove("manifest")
                        val overrides=JSONObject()
                        val fields = config.getJSONArray("constants")
                        for (i in 0 until fields.length()) {
                            val f = fields.getJSONObject(i)
                            if (f.optJSONObject("metadata")?.optBoolean("sensitive") == true) {
                                f.remove("value")
                                f.remove("default")
                            } else if(f.optBoolean("hasOverride")) overrides.put(f.getString("id"), f.getString("value"))
                        }
                        ManagementRuntime.complete(id, config.put("overrides",overrides))
                        return
                    }
                    "host.preview" -> {
                        check(projectRuntimeMounted)
                        check(!adminVisible) { "Operator panel hidden from previews" }
                        val view = bridge.webView
                        check(view.width > 0 && view.height > 0)
                        val scale = minOf(1f, 640f / maxOf(view.width, view.height))
                        val bitmap = android.graphics.Bitmap.createBitmap(
                            (view.width * scale).toInt(), (view.height * scale).toInt(), android.graphics.Bitmap.Config.ARGB_8888)
                        try {
                            val canvas = android.graphics.Canvas(bitmap)
                            canvas.scale(scale, scale)
                            view.draw(canvas)
                            val stream = java.io.ByteArrayOutputStream()
                            bitmap.compress(android.graphics.Bitmap.CompressFormat.JPEG, 65, stream)
                            ManagementRuntime.complete(id, JSONObject().put("jpeg", Base64.encodeToString(stream.toByteArray(), Base64.NO_WRAP)))
                        } finally { bitmap.recycle() }
                        return
                    }
                    "project.reset", "project.reload", "project.rollback", "project.constants.set", "session.start", "session.end" -> {
                        sendCommand(channel, command)
                        return
                    }
                    else -> error("Unknown host command")
                }
                ManagementRuntime.complete(id)
            } else sendCommand(channel, command)
        }
    }

    private fun sendCommand(channel: String, command: JSONObject) {
        notifyListeners("managementCommand", JSObject(command.toString()).apply { put("channel", channel) })
    }

    @PluginMethod
    fun managementUpdate(call: PluginCall) {
        activity.runOnUiThread {
            if(call.data.has("adminVisible")) {
                adminVisible=call.data.optBoolean("adminVisible")
                implementation.setHostUiVisible(adminVisible)
            }
            call.getString("log")?.let(ManagementRuntime::log)
            if(call.data.has("runtimeId")) lastPulse=android.os.SystemClock.elapsedRealtime()
            ManagementRuntime.update(call.data)
            call.resolve()
        }
    }

    @PluginMethod
    fun managementComplete(call: PluginCall) {
        activity.runOnUiThread {
            ManagementRuntime.complete(call.data.optString("id"), call.data.opt("result"), call.getString("error"))
            call.resolve()
        }
    }

    private var adminVisible=false
    private var resumed=false
    private var lastPulse=0L
    private val watchdogHandler=android.os.Handler(android.os.Looper.getMainLooper())
    private val watchdog=object:Runnable {
        override fun run(){
            if(activePlugin!==this@RemixCorePlugin) return
            val now=android.os.SystemClock.elapsedRealtime()
            if(resumed && projectRuntimeMounted && !adminVisible && now-lastPulse>60000 &&
               now-lastRecovery>300000 && operatorSettings.getBoolean("watchdog",false)){
                lastRecovery=now
                ManagementRuntime.log("Unresponsive WebView: restarting Activity")
                restartWebView()
                return
            }
            watchdogHandler.postDelayed(this,10000)
        }
    }

    /** A recreated Activity reuses the renderer process, so a blocked one has to be killed first. */
    private fun restartWebView() {
        val renderer = if (Build.VERSION.SDK_INT >= 29) bridge.webView.webViewRenderProcess else null
        if (renderer?.terminate() != true) activity.recreate()
    }

    private val rendererListener = object : WebViewListener() {
        override fun onRenderProcessGone(webView: WebView, detail: RenderProcessGoneDetail): Boolean {
            val now = android.os.SystemClock.elapsedRealtime()
            if (now - lastRendererLoss < 30000) return false
            lastRendererLoss = now
            ManagementRuntime.log("WebView renderer stopped: restarting Activity")
            activity.recreate()
            return true
        }
    }
    private val operatorSettings get()=context.getSharedPreferences("remix-operator-settings", Context.MODE_PRIVATE)

    @PluginMethod
    fun recoveryOptions(call:PluginCall){
        val edit=operatorSettings.edit()
        call.getBoolean("watchdog")?.let {edit.putBoolean("watchdog",it)}
        call.getBoolean("boot")?.let {edit.putBoolean("boot",it)}
        edit.apply()
        call.resolve(JSObject().apply{
            put("watchdog",operatorSettings.getBoolean("watchdog",false))
            put("boot",operatorSettings.getBoolean("boot",false))
        })
    }
    private val adminGate by lazy { AdminGate(activity) }
    @PluginMethod
    fun adminAccess(call:PluginCall) {
        activity.runOnUiThread {
            adminGate.request(call.getBoolean("change",false)==true) { granted ->
                call.resolve(JSObject().apply {put("granted",granted)})
            }
        }
    }

    private lateinit var implementation: RemixCore
    private lateinit var vibration: RemixVibrationController
    private var batteryReceiver: BroadcastReceiver? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null
    private var screenReceiver: BroadcastReceiver? = null
    private var screenWasHeld = false
    private val screenPowerReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == Intent.ACTION_SCREEN_OFF) {
                screenWasHeld = implementation.handleScreenOff()
                emitScreenPower(RemixEventNames.DEVICE_SCREEN_OFF)
            } else {
                emitScreenPower(RemixEventNames.DEVICE_SCREEN_ON)
                vibration.restoreAfterScreenOff(screenWasHeld)
                screenWasHeld = false
            }
        }
    }
    private var keyboardStatusUpdateCount = 0
    private var batteryStatusRequestedByJs = false
    private var networkStatusRequestedByJs = false
    private var screenStatusRequestedByJs = false
    private var batteryStatusRequiredByNativeEvents = false
    private var networkStatusRequiredByNativeEvents = false
    private var screenStatusRequiredByNativeEvents = false
    private var keyboardStatusRequiredByNativeEvents = false
    private lateinit var nativeActions: RemixNativeActionRegistry
    private lateinit var nativeEventEngine: RemixNativeEventEngine
    private var projectRuntimeMounted = false
    private val mqttListener = object : RemixMqttRuntime.Listener {
        override fun onStatus(status: RemixMqttStatus) {
            activity.runOnUiThread { ManagementRuntime.snapshot() }
            val payload = mqttStatusObject(status)
            nativeEventEngine.onEvent(RemixEventNames.MQTT_STATUS, payload)
            notifyListeners(RemixEventNames.MQTT_STATUS, payload)
        }

        override fun onMessage(message: RemixMqttMessage) {
            val payload = mqttMessageObject(message)
            nativeEventEngine.onEvent(RemixEventNames.MQTT_MESSAGE, payload)
            notifyListeners(RemixEventNames.MQTT_MESSAGE, payload)
        }
    }

    override fun load() {
        implementation = RemixCore(activity)
        context.registerReceiver(
            screenPowerReceiver,
            IntentFilter().apply {
                addAction(Intent.ACTION_SCREEN_ON)
                addAction(Intent.ACTION_SCREEN_OFF)
            },
        )
        implementation.installKeyboardInsets(bridge.webView)
        bridge.webView.settings.textZoom = 100
        bridge.webView.isHapticFeedbackEnabled = false
        runCatching { if(ProjectSlots.recover(context)) RemixDeployServer.markDeployment("rolledBack") }.onFailure { Log.e(TAG,"Recovery failed",it) }
        vibration = RemixVibrationController(context)
        nativeActions = RemixNativeActionRegistry(
            core = implementation,
            vibration = vibration,
            setCaptureBack = { captureBack = it },
            setCapturedKeys = { capturedKeys = it },
            onScreenChanged = {
                activity.runOnUiThread { notifyScreenStatus() }
            },
        )
        nativeEventEngine = RemixNativeEventEngine(
            actions = nativeActions,
            listener = object : RemixNativeEventEngine.Listener {
                override fun onWebActionRequested(request: RemixNativeEventEngine.WebActionRequest) {
                    activity.runOnUiThread { emitNativeActionRequest(request) }
                }

                override fun onActionFailed(type: String, error: Throwable) {
                    Log.e(TAG, "Native event action failed: $type", error)
                }
            },
        )
        reloadNativeEventConfig()
        activePlugin = this
        watchdogHandler.post(watchdog)
        watchdogHandler.post { bridge.addWebViewListener(rendererListener) }
        ManagementRuntime.attach(management)
        exitAppScheduled = false
        RemixMqttRuntime.addListener(mqttListener)
        RemixForegroundService.syncActiveProject(context)
        ensureDeployServer(context.applicationContext)
    }

    @PluginMethod
    fun executeAction(call: PluginCall) {
        val type = call.getString("type")
        if (type.isNullOrBlank()) {
            call.reject("Action type is required")
            return
        }

        nativeActions.execute(type, call.getObject("args") ?: JSObject()) { error ->
            if (error == null) {
                call.resolve()
            } else {
                call.reject(
                    "Failed to execute action $type",
                    error as? Exception ?: Exception(error),
                )
            }
        }
    }

    @PluginMethod
    fun setProjectRuntimeState(call: PluginCall) {
        val mounted = call.getBoolean("mounted", false) == true
        projectRuntimeMounted = mounted
        if (mounted) reloadNativeEventConfig()
        nativeEventEngine.setProjectMounted(mounted)
        syncNativeEventSources(mounted)
        activity.runOnUiThread {
            val status = call.getString("status") ?: if (mounted) "mounted" else "stopped"
            if(status=="needsConfiguration") RemixDeployServer.markDeployment(status)
            ManagementRuntime.status(status, call.getString("projectId"), call.getString("version"), call.getString("runtimeId"))
            call.resolve()
        }
    }

    @PluginMethod
    fun completeWebAction(call: PluginCall) {
        val requestId = call.getString("requestId")
        if (requestId.isNullOrBlank()) {
            call.reject("Web action requestId is required")
            return
        }
        val error = if (call.getString("status") == "failed") {
            call.getString("error") ?: "WebView action failed"
        } else {
            null
        }
        nativeEventEngine.completeWebAction(requestId, error)
        call.resolve()
    }

    @PluginMethod
    fun setScreenHold(call: PluginCall) {
        implementation.setScreenHold(call.getBoolean("enabled", false) == true)
        emitScreenStatusIfActive()
        call.resolve()
    }

    @PluginMethod
    fun setSystemUiMode(call: PluginCall) {
        implementation.setSystemUiMode(
            immersive = call.getBoolean("immersive", false) == true,
            hideSystemBars = call.getBoolean("hideSystemBars", false) == true,
            blockSystemBars = call.getBoolean("blockSystemBars", false) == true,
        )
        call.resolve()
    }

    @PluginMethod
    fun setSoftInputMode(call: PluginCall) {
        implementation.setSoftInputMode(
            adjust = call.getString("adjust", "resize") ?: "resize",
            state = call.getString("state", "unspecified") ?: "unspecified",
        )
        emitKeyboardStatusIfActive()
        call.resolve()
    }

    @PluginMethod
    fun setKioskMode(call: PluginCall) {
        try {
            val state = implementation.setKioskMode(call.getBoolean("enabled", false) == true)
            call.resolve(JSObject().apply {
                put("active", state.active)
                put("permitted", state.permitted)
            })
        } catch (error: Exception) {
            call.reject("Failed to change kiosk mode", error)
        }
    }

    @PluginMethod
    fun getDevicePolicyState(call: PluginCall) {
        val state = implementation.getDevicePolicyState()
        call.resolve(JSObject().apply {
            put("deviceOwner", state.deviceOwner)
            put("adminActive", state.adminActive)
            put("lockTaskPermitted", state.lockTaskPermitted)
            put("lockTaskActive", state.lockTaskActive)
        })
    }

    @PluginMethod
    fun getHostInfo(call: PluginCall) {
        val host = context.packageManager.getPackageInfo(context.packageName, 0)
        call.resolve(JSObject().apply {
            put("hostVersion", host.versionName)
            put("webViewVersion", webViewPackage?.versionName)
            put("webViewPackage", webViewPackage?.packageName)
        })
    }

    @PluginMethod
    fun getBatteryStatus(call: PluginCall) {
        call.resolve(batteryStatusObject(implementation.getBatteryStatus()))
    }

    @PluginMethod
    fun getNetworkStatus(call: PluginCall) {
        call.resolve(networkStatusObject(implementation.getNetworkStatus()))
    }

    @PluginMethod
    fun getScreenStatus(call: PluginCall) {
        call.resolve(screenStatusObject(implementation.getScreenStatus()))
    }

    @PluginMethod
    fun getKeyboardStatus(call: PluginCall) {
        call.resolve(keyboardStatusObject(implementation.getKeyboardStatus()))
    }

    @PluginMethod
    fun startBatteryStatusUpdates(call: PluginCall) {
        batteryStatusRequestedByJs = true
        ensureBatteryStatusUpdates()
        emitBatteryStatus()
        call.resolve()
    }

    @PluginMethod
    fun stopBatteryStatusUpdates(call: PluginCall) {
        batteryStatusRequestedByJs = false
        if (!batteryStatusRequiredByNativeEvents) stopBatteryStatusUpdatesSilently()
        call.resolve()
    }

    @PluginMethod
    fun startNetworkStatusUpdates(call: PluginCall) {
        networkStatusRequestedByJs = true
        ensureNetworkStatusUpdates()
        emitNetworkStatus()
        call.resolve()
    }

    @PluginMethod
    fun stopNetworkStatusUpdates(call: PluginCall) {
        networkStatusRequestedByJs = false
        if (!networkStatusRequiredByNativeEvents) stopNetworkStatusUpdatesSilently()
        call.resolve()
    }

    @PluginMethod
    fun startScreenStatusUpdates(call: PluginCall) {
        screenStatusRequestedByJs = true
        ensureScreenStatusUpdates()
        emitScreenStatus()
        call.resolve()
    }

    @PluginMethod
    fun stopScreenStatusUpdates(call: PluginCall) {
        screenStatusRequestedByJs = false
        if (!screenStatusRequiredByNativeEvents) stopScreenStatusUpdatesSilently()
        call.resolve()
    }

    @PluginMethod
    fun startKeyboardStatusUpdates(call: PluginCall) {
        keyboardStatusUpdateCount += 1
        ensureKeyboardStatusUpdates()
        emitKeyboardStatus()
        call.resolve()
    }

    @PluginMethod
    fun stopKeyboardStatusUpdates(call: PluginCall) {
        keyboardStatusUpdateCount = (keyboardStatusUpdateCount - 1).coerceAtLeast(0)

        if (keyboardStatusUpdateCount == 0 && !keyboardStatusRequiredByNativeEvents) {
            activity.runOnUiThread {
                ViewCompat.setOnApplyWindowInsetsListener(activity.window.decorView, null)
            }
        }

        call.resolve()
    }

    @PluginMethod
    fun getMediaVolume(call: PluginCall) {
        val volume = implementation.getMediaVolume()
        call.resolve(JSObject().apply {
            put("volume", volume.volume)
        })
    }

    @PluginMethod
    fun getCameras(call: PluginCall) {
        val cameras = JSArray()
        implementation.getCameras().forEach { camera ->
            cameras.put(JSObject().apply {
                put("id", camera.id)
                camera.facing?.let { put("facing", it) }
                put("autoFocus", camera.autoFocus)
                put("label", camera.label)
            })
        }
        call.resolve(JSObject().apply { put("cameras", cameras) })
    }

    @PluginMethod
    fun getMqttStatus(call: PluginCall) {
        val connection = call.getString("connection")

        if (connection.isNullOrBlank()) {
            call.reject("MQTT connection name is required")
            return
        }

        RemixMqttRuntime.reload(context)
        val status = RemixMqttRuntime.getStatus(connection)

        if (status == null) {
            call.reject("Unknown MQTT connection: $connection")
            return
        }

        call.resolve(mqttStatusObject(status))
    }

    @PluginMethod
    fun getMqttStatuses(call: PluginCall) {
        RemixMqttRuntime.reload(context)
        call.resolve(JSObject().apply {
            put("statuses", JSArray(RemixMqttRuntime.getStatuses().map(::mqttStatusObject)))
        })
    }

    @PluginMethod
    fun installProjectPackage(call: PluginCall) {
        val path = call.getString("path")

        if (path.isNullOrBlank()) {
            call.reject("Project package path is required")
            return
        }

        try {
            val project = implementation.installProjectPackage(path)
            call.resolve(projectObject(project))
        } catch (error: Exception) {
            call.reject("Failed to install project package", error)
        }
    }

    @PluginMethod
    fun projectSlot(call: PluginCall) {
        try {
            val operation = call.getString("operation")
            val restored = when (operation) {
                "begin" -> { ProjectSlots.begin(context); false }
                "confirm" -> { ProjectSlots.confirm(context); false }
                "failed", "rollback" -> ProjectSlots.rollback(context, operation == "failed")
                "status" -> false
                else -> error("Invalid slot operation")
            }
            if (operation=="confirm") RemixDeployServer.markDeployment("mounted")
            if (operation=="failed") RemixDeployServer.markDeployment(if(restored) "rolledBack" else "failed")
            if (restored) RemixForegroundService.syncActiveProject(context)
            call.resolve(JSObject().apply {
                put("restored", restored)
                put("available", java.io.File(context.filesDir,"remix/projects/previous").isDirectory)
            })
        } catch (e: Exception) { call.reject(e.message, e) }
    }

    @PluginMethod
    fun getActiveProject(call: PluginCall) {
        val project = implementation.getActiveProject()
        call.resolve(projectObject(project))
    }

    @PluginMethod
    fun getActiveProjectConfiguration(call: PluginCall) {
        try {
            call.resolve(projectConfigurationObject(
                RemixProjectConfigRepository.loadActiveConfiguration(context),
            ))
        } catch (error: Exception) {
            call.reject("Failed to load active project configuration", error)
        }
    }

    @PluginMethod
    fun setActiveProjectConstants(call: PluginCall) {
        val projectId = call.getString("projectId")
        val revision = call.getInt("revision")
        val overrideValues = call.getObject("overrides")
        if (projectId.isNullOrEmpty() || revision == null || overrideValues == null) {
            call.reject("Project ID, revision, and overrides are required")
            return
        }

        try {
            val overrides = linkedMapOf<String, String>()
            val ids = overrideValues.keys()
            while (ids.hasNext()) {
                val id = ids.next()
                val value = overrideValues.opt(id)
                require(value is String) { "Project constant $id must be a string" }
                overrides[id] = value
            }
            val configuration = RemixProjectConfigRepository.saveActiveConstants(
                context,
                projectId,
                revision,
                overrides,
                preserveSensitive = call.getBoolean("preserveSensitive", false) == true,
            )
            RemixMqttRuntime.reload(context)
            reloadNativeEventConfig()
            syncNativeEventSources(projectRuntimeMounted)
            call.resolve(projectConfigurationObject(configuration))
        } catch (error: Exception) {
            call.reject("Failed to save active project constants", error)
        }
    }

    @PluginMethod
    fun consumeLaunchProjectInstall(call: PluginCall) {
        val intent = activity.intent
        val path = launchProjectInstallPath(intent)

        intent.removeExtra("remix.install")
        intent.removeExtra("install")
        intent.data = null

        call.resolve(JSObject().apply {
            if (!path.isNullOrBlank()) {
                put("path", path)
            }
        })
    }

    @PluginMethod
    fun pickProjectPackage(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            addFlags(
                Intent.FLAG_GRANT_READ_URI_PERMISSION or
                    Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION,
            )
        }

        try {
            startActivityForResult(call, intent, "handlePickProjectPackage")
        } catch (error: ActivityNotFoundException) {
            call.reject("No document picker is available", error)
        }
    }

    @PluginMethod
    fun exitApp(call: PluginCall) {
        try {
            implementation.exitApp()
            call.resolve()
        } catch (error: Exception) {
            call.reject("Failed to exit app", error)
        }
    }

    @ActivityCallback
    private fun handlePickProjectPackage(call: PluginCall, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK) {
            call.resolve(JSObject().apply {
                put("canceled", true)
            })
            return
        }

        val uri = result.data?.data

        if (uri == null) {
            call.reject("Project package picker returned no URI")
            return
        }

        val flags = result.data?.flags ?: 0
        val readFlag = flags and Intent.FLAG_GRANT_READ_URI_PERMISSION

        if (readFlag != 0) {
            try {
                context.contentResolver.takePersistableUriPermission(uri, readFlag)
            } catch (_: SecurityException) {
                // Some providers grant transient read access only; install immediately still works.
            }
        }

        call.resolve(JSObject().apply {
            put("canceled", false)
            put("path", uri.toString())
        })
    }

    override fun handleOnResume() {
        resumed=true
        lastPulse=android.os.SystemClock.elapsedRealtime()
        ManagementRuntime.activity(true)
        nativeEventEngine.setActivityResumed(true)
        implementation.applySystemUiMode()
        emitScreenStatusIfActive()
        emitKeyboardStatusIfActive()
        emitNetworkStatusIfActive()
        emitLifecycle("resumed")
        super.handleOnResume()
    }

    override fun handleOnPause() {
        resumed=false
        ManagementRuntime.activity(false)
        nativeEventEngine.setActivityResumed(false)
        emitLifecycle("paused")
        super.handleOnPause()
    }

    override fun handleOnDestroy() {
        watchdogHandler.removeCallbacks(watchdog)
        ManagementRuntime.detach(management)
        vibration.close()
        nativeEventEngine.close()
        stopBatteryStatusUpdatesSilently()
        stopNetworkStatusUpdatesSilently()
        stopScreenStatusUpdatesSilently()
        context.unregisterReceiver(screenPowerReceiver)
        stopKeyboardStatusUpdatesSilently()
        RemixMqttRuntime.removeListener(mqttListener)
        implementation.destroy()
        if (activePlugin === this) {
            activePlugin = null
        }
        super.handleOnDestroy()
    }

    private fun emitKey(key: String, event: KeyEvent) {
        val payload = JSObject().apply {
            put("key", key)
            put("action", if (event.action == KeyEvent.ACTION_DOWN) "down" else "up")
        }
        nativeEventEngine.onEvent(RemixEventNames.DEVICE_KEY, payload)
        notifyListeners(RemixEventNames.DEVICE_KEY, payload)
    }

    private fun emitBatteryStatus() {
        val payload = batteryStatusObject(implementation.getBatteryStatus())
        nativeEventEngine.onEvent(RemixEventNames.DEVICE_STATUS_BATTERY, payload)
        notifyListeners(RemixEventNames.DEVICE_STATUS_BATTERY, payload)
    }

    private fun emitNetworkStatus() {
        val payload = networkStatusObject(implementation.getNetworkStatus())
        nativeEventEngine.onEvent(RemixEventNames.DEVICE_STATUS_NETWORK, payload)
        notifyListeners(RemixEventNames.DEVICE_STATUS_NETWORK, payload)
    }

    private fun emitScreenStatus() {
        val payload = screenStatusObject(implementation.getScreenStatus())
        nativeEventEngine.onEvent(RemixEventNames.DEVICE_STATUS_SCREEN, payload)
        notifyListeners(RemixEventNames.DEVICE_STATUS_SCREEN, payload)
    }

    private fun emitScreenPower(event: String) {
        val payload = JSObject().apply {
            put("held", screenWasHeld)
        }
        nativeEventEngine.onEvent(event, payload)
        notifyListeners(event, payload)
    }

    private fun notifyScreenStatus() {
        notifyListeners(
            RemixEventNames.DEVICE_STATUS_SCREEN,
            screenStatusObject(implementation.getScreenStatus()),
        )
    }

    private fun emitKeyboardStatus() {
        val payload = keyboardStatusObject(implementation.getKeyboardStatus())
        nativeEventEngine.onEvent(RemixEventNames.DEVICE_STATUS_KEYBOARD, payload)
        notifyListeners(RemixEventNames.DEVICE_STATUS_KEYBOARD, payload)
    }

    private fun emitLifecycle(state: String) {
        val payload = JSObject().apply {
            put("state", state)
        }
        nativeEventEngine.onEvent(RemixEventNames.PROJECT_LIFECYCLE, payload)
        notifyListeners(RemixEventNames.PROJECT_LIFECYCLE, payload)
    }

    private fun emitProjectInstallRequested(path: String) {
        notifyListeners("projectInstallRequested", JSObject().apply {
            put("path", path)
        })
    }

    private fun emitNetworkStatusIfActive() {
        if (networkCallback != null) {
            emitNetworkStatus()
        }
    }

    private fun emitScreenStatusIfActive() {
        if (screenReceiver != null) {
            emitScreenStatus()
        }
    }

    private fun emitKeyboardStatusIfActive() {
        if (keyboardStatusUpdateCount > 0) {
            emitKeyboardStatus()
        }
    }

    private fun batteryStatusObject(status: BatteryStatus): JSObject {
        return JSObject().apply {
            put("level", status.level)
            put("charging", status.charging)
        }
    }

    private fun networkStatusObject(status: NetworkStatus): JSObject {
        return JSObject().apply {
            put("connected", status.connected)
            put("type", status.type)
        }
    }

    private fun screenStatusObject(status: ScreenStatus): JSObject {
        return JSObject().apply {
            put("interactive", status.interactive)
            put("keepOn", status.keepOn)
            put("autoBrightness", status.autoBrightness)
            status.brightness?.let { put("brightness", it) }
            status.timeout?.let { put("timeout", it) }
            put("orientation", status.orientation)
        }
    }

    private fun keyboardStatusObject(status: KeyboardStatus): JSObject {
        return JSObject().apply {
            put("visible", status.visible)
            put("height", status.height)
        }
    }

    private fun mqttStatusObject(status: RemixMqttStatus): JSObject {
        return JSObject().apply {
            put("connection", status.connection)
            put("state", status.state)
            put("subscriptionState", status.subscriptionState)
            put("ready",status.ready)
            put("revision", status.revision)
            status.reason?.let { put("reason", it) }
        }
    }

    private fun mqttMessageObject(message: RemixMqttMessage): JSObject {
        return JSObject().apply {
            put("connection", message.connection)
            put("topic", message.topic)
            put("payloadBase64", Base64.encodeToString(message.payload, Base64.NO_WRAP))
            put("qos", message.qos)
            put("retained", message.retained)
            put("duplicate", message.duplicate)
            put("receivedAt", message.receivedAt)
        }
    }

    private fun projectObject(project: InstalledProject): JSObject {
        return JSObject().apply {
            put("installed", project.installed)
            project.directory?.let { put("directory", it) }
            project.url?.let { put("url", it) }
        }
    }

    private fun projectConfigurationObject(configuration: RemixProjectConfiguration): JSObject {
        return JSObject().apply {
            put("status", configuration.status)
            put("project", configuration.project)
            put("projectId", configuration.projectId)
            put("revision", configuration.revision)
            put("missing", JSArray(configuration.missing))
            put("constants", JSArray(configuration.constants.map { constant ->
                JSObject().apply {
                    put("metadata", constant.metadata)
                    put("id", constant.id)
                    put("required", constant.required)
                    put("hasDefault", constant.hasDefault)
                    constant.defaultValue?.let { put("default", it) }
                    put("hasOverride", constant.hasOverride)
                    constant.value?.let { put("value", it) }
                }
            }))
            configuration.manifest?.let { put("manifest", it) }
        }
    }

    private fun reloadNativeEventConfig() {
        try {
            nativeEventEngine.applyConfig(RemixNativeEventConfigLoader.load(context))
        } catch (error: Exception) {
            Log.e(TAG, "Failed to load active project nativeEvents configuration", error)
            nativeEventEngine.applyConfig(
                com.fainthit.remix.core.nativeevents.RemixNativeEventConfig(emptyList()),
            )
        }
    }

    private fun syncNativeEventSources(mounted: Boolean) {
        val eventTypes = if (mounted) nativeEventEngine.eventTypes() else emptySet()
        batteryStatusRequiredByNativeEvents = RemixEventNames.DEVICE_STATUS_BATTERY in eventTypes
        networkStatusRequiredByNativeEvents = RemixEventNames.DEVICE_STATUS_NETWORK in eventTypes
        screenStatusRequiredByNativeEvents = RemixEventNames.DEVICE_STATUS_SCREEN in eventTypes
        keyboardStatusRequiredByNativeEvents = RemixEventNames.DEVICE_STATUS_KEYBOARD in eventTypes

        if (batteryStatusRequiredByNativeEvents) ensureBatteryStatusUpdates()
        else if (!batteryStatusRequestedByJs) stopBatteryStatusUpdatesSilently()

        if (networkStatusRequiredByNativeEvents) ensureNetworkStatusUpdates()
        else if (!networkStatusRequestedByJs) stopNetworkStatusUpdatesSilently()

        if (screenStatusRequiredByNativeEvents) ensureScreenStatusUpdates()
        else if (!screenStatusRequestedByJs) stopScreenStatusUpdatesSilently()

        if (keyboardStatusRequiredByNativeEvents) ensureKeyboardStatusUpdates()
        else if (keyboardStatusUpdateCount == 0) stopKeyboardStatusUpdatesSilently()
    }

    private fun emitNativeActionRequest(request: RemixNativeEventEngine.WebActionRequest) {
        notifyListeners("nativeActionRequested", JSObject().apply {
            put("requestId", request.requestId)
            put("type", request.type)
            put("args", request.args)
        })
    }

    private fun ensureBatteryStatusUpdates() {
        if (batteryReceiver != null) return
        batteryReceiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                emitBatteryStatus()
            }
        }
        context.registerReceiver(
            batteryReceiver,
            IntentFilter(Intent.ACTION_BATTERY_CHANGED),
        )
    }

    private fun ensureNetworkStatusUpdates() {
        if (networkCallback != null) return
        val connectivityManager =
            context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        networkCallback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) = emitNetworkStatus()
            override fun onLost(network: Network) = emitNetworkStatus()
            override fun onCapabilitiesChanged(
                network: Network,
                networkCapabilities: NetworkCapabilities,
            ) = emitNetworkStatus()
        }
        connectivityManager.registerDefaultNetworkCallback(networkCallback!!)
    }

    private fun ensureScreenStatusUpdates() {
        if (screenReceiver != null) return
        screenReceiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                emitScreenStatus()
            }
        }
        context.registerReceiver(
            screenReceiver,
            IntentFilter().apply {
                addAction(Intent.ACTION_SCREEN_ON)
                addAction(Intent.ACTION_SCREEN_OFF)
                addAction(Intent.ACTION_USER_PRESENT)
            },
        )
    }

    private fun ensureKeyboardStatusUpdates() {
        activity.runOnUiThread {
            val decorView = activity.window.decorView
            ViewCompat.setOnApplyWindowInsetsListener(decorView) { _, insets ->
                emitKeyboardStatus()
                insets
            }
            ViewCompat.requestApplyInsets(decorView)
        }
    }

    private fun stopBatteryStatusUpdatesSilently() {
        batteryReceiver?.let {
            try {
                context.unregisterReceiver(it)
            } catch (_: IllegalArgumentException) {
                // Already unregistered.
            }
        }
        batteryReceiver = null
    }

    private fun stopNetworkStatusUpdatesSilently() {
        networkCallback?.let {
            try {
                val connectivityManager =
                    context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
                connectivityManager.unregisterNetworkCallback(it)
            } catch (_: IllegalArgumentException) {
                // Already unregistered.
            }
        }
        networkCallback = null
    }

    private fun stopScreenStatusUpdatesSilently() {
        screenReceiver?.let {
            try {
                context.unregisterReceiver(it)
            } catch (_: IllegalArgumentException) {
                // Already unregistered.
            }
        }
        screenReceiver = null
    }

    private fun stopKeyboardStatusUpdatesSilently() {
        keyboardStatusUpdateCount = 0
        activity.runOnUiThread {
            ViewCompat.setOnApplyWindowInsetsListener(activity.window.decorView, null)
        }
    }

    companion object {
        // ADB polling must survive activity.recreate(). Do not hold an old Activity here.
        private var lastRecovery = -300001L
        private var lastRendererLoss = -30001L
        private var server: RemixDeployServer? = null

        @Synchronized
        private fun ensureDeployServer(application: Context) {
            if(server!=null) return
            server = RemixDeployServer(
                context = application,
                install = { path ->
                    checkNotNull(activePlugin) { "Host is restarting" }.implementation.installProjectPackage(path)
                },
                onInstalled = {
                    android.os.Handler(android.os.Looper.getMainLooper()).post {
                        activePlugin?.activity?.let { if(!it.isFinishing && !it.isDestroyed) it.recreate() }
                    }
                },
            ).also { it.start() }
        }

        private const val TAG = "RemixCorePlugin"

        @Volatile
        private var activePlugin: RemixCorePlugin? = null

        @Volatile
        private var captureBack = false

        @Volatile
        private var capturedKeys: Set<String> = emptySet()

        @Volatile
        private var exitAppScheduled = false

        private val exitKeySequence = FastAlternatingVolumeKeySequence()

        @JvmStatic
        fun reapplySystemUiMode() {
            activePlugin?.implementation?.applySystemUiMode()
        }

        @JvmStatic
        fun handleNewIntent(intent: Intent) {
            val path = launchProjectInstallPath(intent) ?: return
            val plugin = activePlugin ?: return

            intent.removeExtra("remix.install")
            intent.removeExtra("install")
            intent.data = null
            plugin.emitProjectInstallRequested(path)
        }

        @JvmStatic
        fun handleKeyEvent(event: KeyEvent): Boolean {
            if (event.action != KeyEvent.ACTION_DOWN && event.action != KeyEvent.ACTION_UP) {
                return false
            }

            val key = keyName(event.keyCode) ?: return false
            val shouldExitApp = exitKeySequence.handle(key, event)

            val shouldCapture = if (key == "BACK") {
                captureBack || key in capturedKeys
            } else {
                key in capturedKeys || key == "VOLUME_UP" || key == "VOLUME_DOWN"
            }

            if (shouldExitApp) {
                scheduleExitApp()
            }

            if (!shouldCapture) {
                return false
            }

            activePlugin?.emitKey(key, event)
            return true
        }

        private fun scheduleExitApp() {
            if (exitAppScheduled) {
                return
            }

            val plugin = activePlugin ?: return
            exitAppScheduled = true
            plugin.activity.window.decorView.post {
                plugin.adminGate.request(false) { granted ->
                    if(granted) plugin.implementation.exitApp() else exitAppScheduled=false
                }
            }
        }

        private fun keyName(keyCode: Int): String? {
            return when (keyCode) {
                KeyEvent.KEYCODE_BACK -> "BACK"
                KeyEvent.KEYCODE_VOLUME_UP -> "VOLUME_UP"
                KeyEvent.KEYCODE_VOLUME_DOWN -> "VOLUME_DOWN"
                KeyEvent.KEYCODE_POWER -> "POWER"
                KeyEvent.KEYCODE_HOME -> "HOME"
                KeyEvent.KEYCODE_MENU -> "MENU"
                else -> null
            }
        }

        private fun launchProjectInstallPath(intent: Intent): String? {
            return intent.getStringExtra("remix.install")
                ?: intent.getStringExtra("install")
                ?: intent.dataString
        }
    }
}

private class FastAlternatingVolumeKeySequence {
    private var lastKey: String? = null
    private var lastEventTime = 0L
    private var count = 0

    fun handle(key: String, event: KeyEvent): Boolean {
        if (key != "VOLUME_UP" && key != "VOLUME_DOWN") {
            reset()
            return false
        }

        if (event.action != KeyEvent.ACTION_DOWN) {
            return false
        }

        if (event.repeatCount > 0) {
            return false
        }

        val eventTime = event.eventTime
        val previousKey = lastKey
        val isAlternating = previousKey != null && previousKey != key
        val isFastEnough = lastEventTime > 0L && eventTime - lastEventTime <= MAX_INTERVAL_MS

        count = if (isAlternating && isFastEnough) {
            count + 1
        } else {
            1
        }

        lastKey = key
        lastEventTime = eventTime

        if (count < REQUIRED_INPUTS) {
            return false
        }

        reset()
        return true
    }

    private fun reset() {
        lastKey = null
        lastEventTime = 0L
        count = 0
    }

    private companion object {
        const val REQUIRED_INPUTS = 10
        const val MAX_INTERVAL_MS = 200L
    }
}
