package com.fainthit.remix.core.management

import android.os.Handler
import android.os.Looper
import android.util.Log
import org.eclipse.paho.client.mqttv3.*
import org.eclipse.paho.client.mqttv3.persist.MemoryPersistence
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

internal interface ManagementTransport : AutoCloseable {
    fun publish(topic: String, data: JSONObject, retained: Boolean = false)
}

/** One serialized worker owns all blocking Paho operations. Never queue offline commands. */
internal class ManagementClient(
    val config: ManagementConfig,
    private val onReady: () -> Unit,
    private val onCommand: (ManagementClient, String, JSONObject) -> Unit,
) : ManagementTransport {
    private val base = "remixapp/v1/${config.siteId}/devices/${config.deviceId}/"
    private val topics = arrayOf(base + "commands/host", base + "commands/project", base + "commands/admin")
    private val worker = Executors.newSingleThreadScheduledExecutor()
    private val main = Handler(Looper.getMainLooper())
    @Volatile private var active = true
    @Volatile private var ready = false
    private val client = MqttAsyncClient(config.endpoint, "remix-${config.siteId}-${config.deviceId}", MemoryPersistence())
    private var boot = ""
    private fun heartbeat() = JSONObject().put("bootId", boot).put("time", System.currentTimeMillis()).toString().toByteArray()
    private fun presence(online: Boolean) = JSONObject().put("bootId", boot).put("online", online).toString().toByteArray()

    fun start() {
        client.setCallback(object : MqttCallback {
            override fun connectionLost(cause: Throwable?) { ready = false }
            override fun deliveryComplete(token: IMqttDeliveryToken?) = Unit
            override fun messageArrived(topic: String, message: MqttMessage) {
                if (!active || !ready || message.isRetained || topic !in topics || message.payload.size > 65536) return
                val data = runCatching { JSONObject(String(message.payload, Charsets.UTF_8)) }.getOrNull() ?: return
                main.post { if (active && ready) onCommand(this@ManagementClient, topic.substringAfterLast('/'), data) }
            }
        })
        worker.scheduleWithFixedDelay({
            if (!active) return@scheduleWithFixedDelay
            try {
                if (!ready || !client.isConnected) {
                    ready = false
                    if (client.isConnected) client.disconnectForcibly(0, 1000)
                    boot = UUID.randomUUID().toString()
                    client.connect(MqttConnectOptions().apply {
                        isCleanSession = true
                        maxInflight = 64
                        connectionTimeout = 8
                        keepAliveInterval = 15
                        if (config.username.isNotEmpty()) userName = config.username
                        if (config.password.isNotEmpty()) password = config.password.toCharArray()
                        setWill(base + "presence", presence(false), 1, true)
                    }).waitForCompletion(12000)
                    val sub = client.subscribe(topics, IntArray(topics.size) { 1 })
                    sub.waitForCompletion(8000)
                    check(sub.grantedQos.size == topics.size && sub.grantedQos.all { it == 1 })
                    ready = true
                    client.publish(base + "presence", presence(true), 1, true)
                    main.post { if (active) onReady() }
                }
                runCatching { client.publish(base + "heartbeat", heartbeat(), 0, false) }
                    .onFailure { Log.w("Management", "Heartbeat publish failed") }
            } catch (e: Exception) {
                ready = false
                Log.w("Management", "Broker unavailable or subscription refused: ${e.javaClass.simpleName}")
                runCatching { client.disconnectForcibly(0, 1000, false) }
            }
        }, 0, 5, TimeUnit.SECONDS)
    }

    override fun publish(topic: String, data: JSONObject, retained: Boolean) {
        if (!active || !ready) return
        val bytes = data.toString().toByteArray()
        if (bytes.size > 512 * 1024) return
        worker.execute {
            if (active && ready) runCatching { client.publish(base + topic, bytes, 1, retained) }
                .onFailure { Log.w("Management", "Publish failed: $topic") }
        }
    }

    override fun close() {
        active = false
        worker.execute {
            runCatching {
                if (client.isConnected) {
                    client.publish(base + "presence", presence(false), 1, true).waitForCompletion(1500)
                    client.disconnect().waitForCompletion(1500)
                }
            }
            runCatching { client.close(true) }
        }
        worker.shutdown()
    }
}
