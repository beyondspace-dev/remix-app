package com.fainthit.remix.core.project

import android.content.Context
import org.json.JSONObject
import java.io.File

/** Keep the last mounted package intact until its replacement is confirmed. */
internal object ProjectSlots {
    private const val TRIAL = ".remix-trial"
    private const val STARTING = ".remix-starting"
    private const val SAVED = ".remix-settings"
    private fun root(context: Context) = File(context.filesDir, "remix/projects")
    private fun prefs(context: Context) = context.getSharedPreferences("remix-project-constants", Context.MODE_PRIVATE)
    private fun manifest(directory: File) = JSONObject(File(directory, "project.json").readText())
    private fun id(directory: File): String = manifest(directory).let { it.optString("projectId", it.getString("name")) }

    private fun save(context: Context, dir: File) {
        val key = id(dir)
        val value = prefs(context).getString(key, null)
        File(dir, SAVED).writeText(JSONObject().put("id",key).put("value",value).toString())
    }

    private fun restore(context: Context, dir: File) {
        val file = File(dir, SAVED)
        if (!file.isFile) return
        val stored = JSONObject(file.readText())
        val key = id(dir)
        check(stored.getString("id") == key)
        check(prefs(context).edit().putString(key, if (stored.has("value")) stored.getString("value") else null).commit())
        file.delete()
    }

    @Synchronized
    fun install(context: Context, unpack: (File) -> Unit) {
        val root = root(context)
        val staging = File(root,"staging")
        val active = File(root,"active")
        val previous = File(root,"previous")
        check(staging.deleteRecursively() && staging.mkdirs())
        try {
            unpack(staging)
            val json = manifest(staging)
            require(json.getString("name").isNotBlank() && json.getString("version").isNotBlank())
            require(json.getString("entry") == "src/index.js" && json.getJSONArray("styles").length() == 1 &&
                json.getJSONArray("styles").getString(0) == "src/style.css" &&
                File(staging,"src/index.js").isFile && File(staging,"src/style.css").isFile) { "Incomplete project" }
            require(json.optInt("formatVersion",1) == 1 && json.optInt("runtimeApiVersion",1) in 2..8) {
                "Incompatible project format or runtime API"
            }
            require(staging.listFiles()?.none { it.name.startsWith(".remix-") } == true)
            save(context, staging)
            check(File(staging,TRIAL).createNewFile())
            recover(context)
            if (active.exists()) {
                if (File(active,TRIAL).exists()) {
                    restore(context,active)
                    check(active.deleteRecursively())
                } else {
                    save(context,active)
                    check(previous.deleteRecursively() && active.renameTo(previous))
                }
            }
            if (!staging.renameTo(active)) {
                recover(context)
                error("Cannot activate package")
            }
        } finally {
            staging.deleteRecursively()
        }
    }

    @Synchronized
    fun recover(context: Context): Boolean {
        val active = File(root(context),"active")
        val previous = File(root(context),"previous")
        if (File(active,STARTING).exists() && File(active,TRIAL).exists()) return rollback(context, true)
        if (!active.exists() && previous.exists()) {
            check(previous.renameTo(active))
            restore(context,active)
            return true
        }
        return false
    }

    @Synchronized
    fun begin(context: Context) {
        val dir = File(root(context),"active")
        if (File(dir,TRIAL).exists()) check(File(dir,STARTING).createNewFile()) { "Overlapping startup" }
    }

    @Synchronized
    fun confirm(context: Context) {
        val dir = File(root(context),"active")
        val marker = File(dir,TRIAL)
        if (marker.exists()) check(marker.delete())
        File(dir,STARTING).delete()
        File(dir,SAVED).delete()
    }

    @Synchronized
    fun rollback(context: Context, automatic: Boolean): Boolean {
        val active = File(root(context),"active")
        val previous = File(root(context),"previous")
        val failed = File(root(context),"failed")
        if (automatic && !File(active,TRIAL).exists()) return false
        if (!previous.isDirectory) {
            File(active,STARTING).delete()
            return false
        }
        check(failed.deleteRecursively())
        if (File(active,TRIAL).exists()) restore(context,active)
        check(active.renameTo(failed))
        if (!previous.renameTo(active)) {
            check(failed.renameTo(active))
            error("Failed to restore previous project")
        }
        restore(context,active)
        failed.deleteRecursively()
        return true
    }
}
