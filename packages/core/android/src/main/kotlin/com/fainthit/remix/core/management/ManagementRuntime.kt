package com.fainthit.remix.core.management

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/** Activity-independent connection. State, command dispatch and completion run on main. */
internal object ManagementRuntime {
    interface Host {
        fun state(): JSONObject
        fun mqtt(): JSONArray
        fun execute(channel: String, command: JSONObject)
    }
    private val main = Handler(Looper.getMainLooper())
    private var client: ManagementClient? = null
    private var host: Host? = null
    private val history = ArrayDeque<JSONObject>()
    private val results = linkedMapOf<String, JSONObject>()
    private val pending = mutableSetOf<String>()
    private var runtime = JSONObject().put("status","unavailable")
    private var project = JSONObject()
    private var caps = JSONObject()
    private var pulseAt = 0L
    private var lastState = ""
    private var lastRuntime = ""
    private var lastFull = 0L
    private val poll = object : Runnable {
        override fun run() {
            if (client == null) return
            runCatching { snapshot(SystemClock.elapsedRealtime() - lastFull >= 60000) }
                .onFailure { Log.w("Management", "Snapshot unavailable", it) }
            main.postDelayed(this, 5000)
        }
    }

    fun start(context: Context) {
        if (client != null) return
        try {
            val config = ManagementConfig.load(context) ?: return
            client = ManagementClient(config, { snapshot(true) }, ::receive).also { it.start() }
            main.post(poll)
        } catch (e: Exception) {
            Log.e("Management", "Cannot load registration", e)
        }
    }

    fun configure(context: Context, data: JSONObject) {
        ManagementConfig.save(context, data)
        main.post {
            stop()
            results.clear()
            history.clear()
            start(context)
        }
    }

    fun stop() {
        main.removeCallbacks(poll)
        pending.clear()
        client?.close()
        client = null
    }

    fun attach(value: Host) {
        host = value
        status("starting")
    }

    fun detach(value: Host) {
        if (host !== value) return
        host = null
        status("unavailable")
    }

    fun status(state: String, id: String? = null, version: String? = null, instance: String? = null) {
        runtime = JSONObject().put("activity",runtime.opt("activity")).put("status", state).put("projectId", id).put("version", version)
            .put("runtimeId", instance ?: UUID.randomUUID().toString())
        pulseAt = SystemClock.elapsedRealtime()
        project = JSONObject()
        caps = JSONObject()
        log(state)
        snapshot(true)
    }

    fun log(message: String) {
        val item = JSONObject().put("at", System.currentTimeMillis()).put("message", message.take(256))
        history.addLast(item)
        if (history.size > 100) history.removeFirst()
        client?.publish("logs", item)
    }

    fun activity(resumed: Boolean) {
        runtime.put("activity", if (resumed) "resumed" else "paused")
        snapshot()
    }

    fun update(data: JSONObject) {
        if (data.optString("runtimeId") != runtime.optString("runtimeId")) return
        pulseAt = SystemClock.elapsedRealtime()
        val c = client
        data.optJSONObject("event")?.let { c?.publish("events", it) }
        data.optJSONObject("state")?.let {
            project = it
            c?.publish("state/project", it, true)
        }
        data.optJSONObject("capabilities")?.let {
            caps = it
            c?.publish("capabilities", it, true)
        }
        if (data.has("sessionId")) {
            runtime.put("sessionId", data.opt("sessionId")).put("sessionState", data.opt("sessionState"))
                .put("sessionRevision", data.optInt("sessionRevision"))
                .put("flows", data.optJSONArray("flows"))
            snapshot()
        }
    }

    fun snapshot(full: Boolean = false) {
        val c = client ?: return
        val now = SystemClock.elapsedRealtime()
        if (full) {
            lastFull = now
            c.publish("state/project", project, true)
            c.publish("capabilities", caps, true)
        }
        val device = runCatching { host?.state() }.getOrNull() ?: JSONObject()
        device.put("deviceName", c.config.deviceName).put("groupId", c.config.groupId)
        if (full || lastState != device.toString()) {
            lastState = device.toString()
            c.publish("state/device", device, true)
        }
        runtime.put("mqtt", host?.mqtt())
            .put("webview", when {
                runtime.optString("status") != "mounted" -> "unavailable"
                now - pulseAt < 20000 -> "responsive"
                else -> "stale"
            })
        if (full || lastRuntime != runtime.toString()) {
            lastRuntime = runtime.toString()
            c.publish("state/runtime", runtime, true)
        }
    }

    private fun receive(topic: String, cmd: JSONObject) {
        val channel = if (topic == "admin") "host" else topic
        val id = cmd.optString("id")
        if (!id.matches(Regex("[A-Za-z0-9._-]{1,128}"))) return
        results[id]?.let { client?.publish("responses", it); return }
        if (!pending.add(id)) return
        try {
            val age = System.currentTimeMillis() - cmd.getLong("issuedAt")
            val ttl = cmd.getLong("expiresIn")
            require(ttl in 1..30000 && age in -3000 until ttl) { "Expired command or clock skew" }
            require(pending.size <= 64) { "Too many commands" }
            val type = cmd.getString("type")
            require(type.matches(Regex("[a-zA-Z0-9._-]{1,128}")))
            require(cmd.optJSONObject("args") != null)
            if (channel == "host") {
                val restricted = type in setOf(
                    "project.rollback", "project.constants.set", "project.reload", "device.adminPin.set", "device.adminPin.clear",
                )
                require(restricted == (topic == "admin")) { "Wrong command topic for permission level" }
            }
            if (channel != "host" || type !in setOf("project.getState", "host.diagnostics", "host.getLogs", "device.identify", "device.screen.wake")) {
                for (key in listOf("projectId", "runtimeId", "sessionId")) {
                    require(cmd.opt(key)?.takeUnless { it == JSONObject.NULL } == runtime.opt(key)?.takeUnless { it == JSONObject.NULL }) {
                        "Stale $key"
                    }
                }
                require(!runtime.isNull("runtimeId"))
                require(cmd.optInt("sessionRevision", 0) == runtime.optInt("sessionRevision")) { "Stale session revision" }
            }
            if (channel == "project") require(runtime.optString("status") == "mounted") { "No mounted project" }
            client?.publish("responses", JSONObject().put("id", id).put("status", "accepted"))
            log("$channel $type")
            main.postDelayed({ if (id in pending) complete(id, error = "Execution timeout") }, ttl - maxOf(age, 0))
            if (channel == "host" && type == "host.getLogs") {
                complete(id, JSONArray(history.toList()))
            } else if (channel == "host" && type in setOf("project.getState", "host.diagnostics")) {
                snapshot(true)
                complete(id, JSONObject().put("device", host?.state()).put("runtime", runtime).put("project", project))
            } else {
                checkNotNull(host) { "Host unavailable" }.execute(channel, cmd)
            }
        } catch (e: Exception) {
            complete(id, error = e.message ?: "Invalid command")
        }
    }

    fun complete(id: String, result: Any? = null, error: String? = null) {
        if (!pending.remove(id)) return
        val response = JSONObject().put("id", id)
            .put("status", if (error == null) "completed" else "failed")
            .put("result", result).put("error", error?.take(256))
        // Preserve duplicate suppression without retaining hundreds of screenshots.
        val size = response.toString().toByteArray().size
        if (size > 512 * 1024) {
            response.remove("result")
            response.put("status", "failed").put("error", "Result too large")
        }
        results[id] = if (size > 8192) JSONObject().put("id", id)
            .put("status", response.getString("status")).put("error", response.opt("error"))
        else response
        if (results.size > 512) results.remove(results.keys.first())
        client?.publish("responses", response)
        snapshot()
    }
}
