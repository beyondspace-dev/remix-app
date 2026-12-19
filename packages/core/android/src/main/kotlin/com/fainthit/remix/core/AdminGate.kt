package com.fainthit.remix.core

import android.app.Activity
import android.content.Context
import android.util.Base64
import android.widget.Toast
import com.fainthit.remix.core.vibration.RemixVibrationController
import com.fainthit.remix.core.vibration.RemixVibrationEffect
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

/** Local operator lock on trusted devices. PIN input never crosses the web bridge. */
internal class AdminGate(private val activity:Activity) {
    private val prefs = activity.getSharedPreferences("remix-operator",Context.MODE_PRIVATE)
    private val vibration by lazy { RemixVibrationController(activity) }
    private var prompt:PinPadDialog? = null
    val enabled get()=prefs.contains("hash")
    private fun derive(pin:String, salt:ByteArray):ByteArray {
        val algorithm = if(android.os.Build.VERSION.SDK_INT >= 26) "PBKDF2WithHmacSHA256" else "PBKDF2WithHmacSHA1"
        return SecretKeyFactory.getInstance(prefs.getString("algorithm",algorithm))
            .generateSecret(PBEKeySpec(pin.toCharArray(),salt,120000,256)).encoded
    }

    private fun matches(pin:String):Boolean {
        val salt=Base64.decode(prefs.getString("salt",""),Base64.NO_WRAP)
        val expected=Base64.decode(prefs.getString("hash",""),Base64.NO_WRAP)
        return MessageDigest.isEqual(derive(pin,salt),expected)
    }

    private fun save(pin:String) {
        val salt=ByteArray(16).apply {SecureRandom().nextBytes(this)}
        val algorithm=if(android.os.Build.VERSION.SDK_INT >= 26) "PBKDF2WithHmacSHA256" else "PBKDF2WithHmacSHA1"
        val hash=derive(pin,salt)
        prefs.edit().remove("retry").putString("salt", Base64.encodeToString(salt,Base64.NO_WRAP))
            .putString("algorithm",prefs.getString("algorithm",algorithm))
            .putString("hash",Base64.encodeToString(hash,Base64.NO_WRAP)).apply()
    }

    /** Replaces the PIN, or removes it when [pin] is null. An open PIN screen is closed because its PIN is outdated. */
    fun update(pin:String?) {
        require(pin==null || pin.matches(Regex("[0-9]{4,12}"))) { "PIN must be 4 to 12 digits" }
        prompt?.dismiss()
        if(pin==null) prefs.edit().clear().apply() else save(pin)
    }

    private fun buzz()=vibration.play(RemixVibrationEffect.OneShot(100,1f))

    fun request(change:Boolean, result:(Boolean)->Unit) {
        if(prompt!=null) { result(false);return }
        if(!change && !enabled) { result(true);return }
        if(!change && prefs.getLong("retry",0)>System.currentTimeMillis()) { buzz();result(false);return }

        var granted=false
        var step=if(change) Step.NEW else Step.CURRENT
        var newPin=""
        lateinit var dialog:PinPadDialog

        fun reject(message:String?=null) {
            buzz()
            message?.let { Toast.makeText(activity,it,Toast.LENGTH_SHORT).show() }
            dialog.dismiss()
        }
        fun grant() { granted=true;dialog.dismiss() }
        fun ask(next:Step) {
            step=next
            dialog.ask(when(next) {
                Step.CURRENT -> null
                Step.NEW -> if(enabled) "PIN 설정 중 (비우면 해제)" else "PIN 설정 중"
                Step.REPEAT -> "PIN 설정 중 · 한 번 더 입력"
            })
        }
        fun submit(pin:String) {
            when(step) {
                Step.CURRENT -> when {
                    pin.isEmpty() -> return
                    !matches(pin) -> {
                        prefs.edit().putLong("retry",System.currentTimeMillis()+3000).apply()
                        reject()
                    }
                    else -> grant()
                }
                Step.NEW -> when {
                    pin.isEmpty() -> if(enabled) { prefs.edit().clear().apply();grant() }
                    pin.length<4 -> reject("PIN은 숫자 4~12자리로 입력하세요")
                    else -> { newPin=pin;ask(Step.REPEAT) }
                }
                Step.REPEAT -> when(pin) {
                    "" -> return
                    newPin -> { save(pin);grant() }
                    else -> reject("새 PIN이 일치하지 않습니다")
                }
            }
        }

        dialog=PinPadDialog(activity,::submit)
        prompt=dialog
        dialog.setOnDismissListener { prompt=null;result(granted) }
        ask(step)
        dialog.show()
    }

    private enum class Step { CURRENT, NEW, REPEAT }
}
