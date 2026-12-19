package com.fainthit.remix.core

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.text.InputType
import android.util.Base64
import android.widget.EditText
import android.widget.Toast
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

/** Local operator lock on trusted devices. PIN input never crosses the web bridge. */
internal class AdminGate(private val activity:Activity) {
    private val prefs = activity.getSharedPreferences("remix-operator",Context.MODE_PRIVATE)
    private var prompting = false
    val enabled get()=prefs.contains("hash")
    private fun derive(pin:String, salt:ByteArray):ByteArray {
        val algorithm = if(android.os.Build.VERSION.SDK_INT >= 26) "PBKDF2WithHmacSHA256" else "PBKDF2WithHmacSHA1"
        return SecretKeyFactory.getInstance(prefs.getString("algorithm",algorithm))
            .generateSecret(PBEKeySpec(pin.toCharArray(),salt,120000,256)).encoded
    }

    fun request(change:Boolean, result:(Boolean)->Unit) {
        if (prompting || prefs.getLong("retry",0)>System.currentTimeMillis()) {
            Toast.makeText(activity,"잠시 후 다시 시도하세요",Toast.LENGTH_SHORT).show()
            result(false)
            return
        }
        prompting=true
        fun finish(ok:Boolean){ prompting=false;result(ok) }
        fun prompt(title:String, next:(String)->Unit) {
            val field=EditText(activity).apply {
                inputType=InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD
            }
            AlertDialog.Builder(activity).setTitle(title).setView(field)
                .setPositiveButton("확인"){ _,_-> next(field.text.toString()) }
                .setNegativeButton("취소"){ _,_->finish(false) }
                .setOnCancelListener {finish(false)}.show()
        }
        fun authorized() {
            if(!change) { finish(true);return }
            prompt("새 PIN (숫자 4~12자리, 비우면 해제)") { pin ->
                if(pin.isEmpty()) {prefs.edit().clear().apply();finish(true)}
                else if(!pin.matches(Regex("[0-9]{4,12}"))) {
                    Toast.makeText(activity,"PIN은 숫자 4~12자리로 입력하세요",Toast.LENGTH_SHORT).show()
                    finish(false)
                }
                else prompt("새 PIN 다시 입력") { again ->
                    if(again!=pin) {
                        Toast.makeText(activity,"새 PIN이 일치하지 않습니다",Toast.LENGTH_SHORT).show()
                        finish(false)
                    }
                    else {
                        val salt=ByteArray(16).apply {SecureRandom().nextBytes(this)}
                        val algorithm=if(android.os.Build.VERSION.SDK_INT >= 26) "PBKDF2WithHmacSHA256" else "PBKDF2WithHmacSHA1"
                        val hash=derive(pin,salt)
                        prefs.edit().putString("salt", Base64.encodeToString(salt,Base64.NO_WRAP))
                            .putString("algorithm",prefs.getString("algorithm",algorithm))
                            .putString("hash",Base64.encodeToString(hash,Base64.NO_WRAP)).apply()
                        finish(true)
                    }
                }
            }
        }
        if(!enabled) { authorized(); return }
        prompt("운영자 PIN") { pin ->
            val salt=Base64.decode(prefs.getString("salt",""),Base64.NO_WRAP)
            val expected=Base64.decode(prefs.getString("hash",""),Base64.NO_WRAP)
            if(MessageDigest.isEqual(derive(pin,salt),expected)) authorized()
            else {
                Toast.makeText(activity,"PIN이 틀렸습니다. 3초 후 다시 시도하세요",Toast.LENGTH_SHORT).show()
                prefs.edit().putLong("retry",System.currentTimeMillis()+3000).apply()
                finish(false)
            }
        }
    }
}
