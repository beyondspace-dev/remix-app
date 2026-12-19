package com.fainthit.remix.core.management

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.net.URI
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal class ManagementConfig(private val data: JSONObject) {
    val deviceId = data.getString("deviceId")
    val siteId = data.getString("siteId")
    val deviceName = data.getString("deviceName")
    val groupId = data.optString("groupId")
    val username = data.optString("username")
    val password = data.optString("password")
    val endpoint: String

    init {
        val id = Regex("[a-zA-Z0-9_.-]{1,128}")
        require(id.matches(deviceId) && id.matches(siteId) && (groupId.isEmpty() || id.matches(groupId))) { "Invalid management ID" }
        val uri = URI(data.getString("broker"))
        require(uri.host != null && uri.userInfo == null && uri.query == null && uri.fragment == null &&
            uri.path in listOf("", "/") && uri.scheme in setOf("mqtt", "mqtts")) { "Invalid MQTT endpoint" }
        val tls = uri.scheme == "mqtts"
        require(tls || (password.isEmpty() && username.isEmpty())) { "Credentials require mqtts://" }
        val port = if (uri.port == -1) (if (tls) 8883 else 1883) else uri.port
        require(port in 1..65535)
        endpoint = (if (tls) "ssl" else "tcp") + "://" + uri.host + ":" + port
    }

    companion object {
        private const val ALIAS = "remix-management-v1"
        private fun key(): SecretKey {
            val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
            return KeyGenerator.getInstance("AES", "AndroidKeyStore").run {
                init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes("GCM").setEncryptionPaddings("NoPadding").build())
                generateKey()
            }
        }

        @Synchronized
        fun save(context: Context, data: JSONObject) {
            val edit = context.getSharedPreferences(ALIAS, Context.MODE_PRIVATE).edit()
            if (data.optBoolean("enabled", true)) {
                ManagementConfig(data)
                val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(Cipher.ENCRYPT_MODE, key())
                val encrypted = cipher.iv + cipher.doFinal(data.toString().toByteArray())
                edit.putString("config", Base64.encodeToString(encrypted, Base64.NO_WRAP))
            } else edit.remove("config")
            check(edit.commit()) { "Management settings could not be persisted" }
        }

        @Synchronized
        fun load(context: Context): ManagementConfig? {
            val raw = context.getSharedPreferences(ALIAS, Context.MODE_PRIVATE).getString("config", null) ?: return null
            val bytes = Base64.decode(raw, Base64.NO_WRAP)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, 12))
            return ManagementConfig(JSONObject(String(cipher.doFinal(bytes, 12, bytes.size - 12), Charsets.UTF_8)))
        }
    }
}
