package it.fiveahub.proietta

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.content.SharedPreferences
import android.os.Build
import android.util.Log
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Registro diagnostico: i passaggi della proiezione e gli eventuali crash (anche quelli nativi
 * di WebRTC, letti al riavvio successivo) finiscono nel registro errori della lavagna
 * (Impostazioni → Registro errori), con modello del telefono e versione di Android.
 */
object Diagnostics {
    const val APP = "proietta 1.3"
    private const val TAG = "5AHubProietta"
    private const val LOG_URL = "https://jpnisxmmhmrfyhicwtbh.supabase.co/rest/v1/rpc/hub_board_log"
    private const val KEY = "sb_publishable_L7atuy2_4B1IDpnchNsGqA_Ig7HU_HD"
    private val http = OkHttpClient()
    private var prefs: SharedPreferences? = null
    private val steps = ArrayDeque<String>()
    private val time = SimpleDateFormat("HH:mm:ss.SSS", Locale.ITALY)

    fun device() = "${Build.MANUFACTURER} ${Build.MODEL} · Android ${Build.VERSION.RELEASE}"

    /** Da chiamare all'avvio di attività e servizio. */
    fun install(ctx: Context) {
        val p = ctx.applicationContext.getSharedPreferences("diagnostica", Context.MODE_PRIVATE)
        if (prefs != null) return
        prefs = p
        // Crash Java/Kotlin della volta precedente
        p.getString("crash", null)?.let {
            report("app", "Crash di 5AHub Proietta", it + "\n\nUltimi passaggi:\n" + p.getString("steps", ""))
            p.edit().remove("crash").apply()
        }
        if (Build.VERSION.SDK_INT >= 30) reportExitReasons(ctx, p)
        val prev = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { t, e ->
            try {
                p.edit().putString("crash", "Thread ${t.name}: ${Log.getStackTraceString(e)}".take(1800)).commit()
            } catch (_: Exception) { }
            prev?.uncaughtException(t, e)
        }
    }

    /** Passaggio della proiezione: resta salvato, così dopo un crash nativo si sa dove si era. */
    fun step(msg: String) {
        Log.i(TAG, msg)
        synchronized(steps) {
            steps.addLast("${time.format(Date())} $msg")
            while (steps.size > 25) steps.removeFirst()
            try { prefs?.edit()?.putString("steps", steps.joinToString("\n"))?.commit() } catch (_: Exception) { }
        }
    }

    fun stepsText(): String = synchronized(steps) { steps.joinToString("\n") }

    fun report(kind: String, message: String, detail: String = "") {
        Log.w(TAG, "$kind: $message\n$detail")
        try {
            val entry = JSONObject().put("kind", kind).put("message", message.take(500)).put("detail", detail.take(2000))
                .put("device", device()).put("app", APP).put("view", "app proietta")
            val body = JSONObject().put("p_entries", JSONArray().put(entry)).toString()
                .toRequestBody("application/json".toMediaType())
            http.newCall(Request.Builder().url(LOG_URL).header("apikey", KEY).post(body).build())
                .enqueue(object : Callback {
                    override fun onFailure(call: Call, e: IOException) {}
                    override fun onResponse(call: Call, response: Response) { response.close() }
                })
        } catch (_: Exception) { }
    }

    /** Android 11+: motivi delle chiusure precedenti (crash nativi, ANR, sistema). */
    private fun reportExitReasons(ctx: Context, p: SharedPreferences) {
        try {
            val am = ctx.getSystemService(ActivityManager::class.java) ?: return
            val seen = p.getLong("exitSeen", 0L)
            var newest = seen
            for (info in am.getHistoricalProcessExitReasons(null, 0, 5)) {
                if (info.timestamp <= seen) continue
                if (info.timestamp > newest) newest = info.timestamp
                val name = when (info.reason) {
                    ApplicationExitInfo.REASON_CRASH -> "crash"
                    ApplicationExitInfo.REASON_CRASH_NATIVE -> "crash nativo (WebRTC/sistema)"
                    ApplicationExitInfo.REASON_ANR -> "app bloccata (ANR)"
                    ApplicationExitInfo.REASON_LOW_MEMORY -> "memoria esaurita"
                    ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE -> "troppe risorse"
                    ApplicationExitInfo.REASON_INITIALIZATION_FAILURE -> "avvio non riuscito"
                    else -> null
                } ?: continue
                val trace = if (info.reason == ApplicationExitInfo.REASON_ANR) try {
                    info.traceInputStream?.bufferedReader()?.use { it.readText().take(1200) }
                } catch (_: Exception) { null } else null
                report("app", "Chiusura: $name", listOfNotNull(info.description, trace, "Ultimi passaggi:\n" + p.getString("steps", "")).joinToString("\n"))
            }
            p.edit().putLong("exitSeen", newest).apply()
        } catch (_: Exception) { }
    }
}
