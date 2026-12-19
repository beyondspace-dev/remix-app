package com.fainthit.remix.core.management

import android.net.LocalSocket
import android.os.Handler
import android.os.Looper
import android.util.Log
import org.json.JSONObject
import java.io.BufferedOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** Carries the broker topics over one ADB socket as length-prefixed JSON frames. */
internal class ManagementLink(
    private val socket: LocalSocket,
    private val onCommand: (ManagementLink, String, JSONObject) -> Unit,
    private val onClosed: (ManagementLink) -> Unit,
) : ManagementTransport {
    private val worker = Executors.newSingleThreadScheduledExecutor()
    private val main = Handler(Looper.getMainLooper())
    private val output = DataOutputStream(BufferedOutputStream(socket.outputStream))
    private val boot = UUID.randomUUID().toString()
    @Volatile private var active = true

    fun start() {
        publish("presence", JSONObject().put("bootId", boot).put("online", true))
        worker.scheduleWithFixedDelay({
            write("heartbeat", JSONObject().put("bootId", boot).put("time", System.currentTimeMillis()).toString())
        }, 0, 5, TimeUnit.SECONDS)
        Thread(::read, "remix-management-link").apply {
            isDaemon = true
            start()
        }
    }

    private fun read() {
        try {
            socket.soTimeout = IDLE_TIMEOUT_MS
            val input = DataInputStream(socket.inputStream)
            while (active) {
                val length = input.readInt()
                require(length in 1..MAX_COMMAND_BYTES) { "Invalid frame length" }
                val bytes = ByteArray(length)
                input.readFully(bytes)
                val frame = JSONObject(String(bytes, Charsets.UTF_8))
                val topic = frame.getString("topic")
                if (topic !in COMMAND_TOPICS) continue
                val command = frame.getJSONObject("data")
                main.post { if (active) onCommand(this, topic, command) }
            }
        } catch (error: Exception) {
            if (active) Log.i("Management", "USB link closed: ${error.javaClass.simpleName}")
        } finally {
            close()
        }
    }

    override fun publish(topic: String, data: JSONObject, retained: Boolean) {
        val text = data.toString()
        if (active) runCatching { worker.execute { write(topic, text) } }
    }

    private fun write(topic: String, data: String) {
        if (!active) return
        val bytes = "{\"topic\":\"$topic\",\"data\":$data}".toByteArray()
        if (bytes.size > MAX_MESSAGE_BYTES) return
        try {
            output.writeInt(bytes.size)
            output.write(bytes)
            output.flush()
        } catch (_: Exception) {
            close()
        }
    }

    override fun close() {
        if (!active) return
        active = false
        worker.shutdownNow()
        runCatching { socket.shutdownInput() }
        runCatching { socket.shutdownOutput() }
        runCatching { socket.close() }
        main.post { onClosed(this) }
    }

    private companion object {
        val COMMAND_TOPICS = setOf("host", "project", "admin")
        const val IDLE_TIMEOUT_MS = 20_000
        const val MAX_COMMAND_BYTES = 70_000
        const val MAX_MESSAGE_BYTES = 512 * 1024 + 64
    }
}
