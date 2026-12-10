package it.fiveahub.proietta

import android.app.Activity
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity

class MainActivity : AppCompatActivity() {
    private lateinit var code: EditText
    private lateinit var name: EditText
    private lateinit var status: TextView
    private lateinit var start: Button

    private val projection = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (result.resultCode == Activity.RESULT_OK && result.data != null) {
            val service = Intent(this, ProjectionService::class.java).apply {
                action = ProjectionService.ACTION_START
                putExtra(ProjectionService.EXTRA_RESULT_CODE, result.resultCode)
                putExtra(ProjectionService.EXTRA_RESULT_DATA, result.data)
                putExtra(ProjectionService.EXTRA_CODE, code.text.toString().filter(Char::isDigit))
                putExtra(ProjectionService.EXTRA_NAME, name.text.toString().trim().ifBlank { "Dispositivo Android" })
            }
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(service) else startService(service)
            status.text = "Richiesta di proiezione avviata. Puoi passare ad altre app: la condivisione continuerà in background."
            start.isEnabled = false
        } else {
            status.text = "Condivisione annullata: non è stato condiviso nulla."
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        buildUi()
    }

    private fun buildUi() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(28, 32, 28, 28)
            setBackgroundColor(0xFF0B1729.toInt())
        }
        fun heading(text: String, size: Float, color: Int = 0xFFEAF2FF.toInt()) =
            TextView(this).apply { this.text = text; textSize = size; setTextColor(color) }
        root.addView(heading("5AHub Proietta", 28f))
        root.addView(heading("Condividi lo schermo del telefono sulla lavagna 5A.", 16f).apply {
            gravity = Gravity.CENTER; setPadding(0, 10, 0, 22)
        })
        code = EditText(this).apply {
            hint = "Codice lavagna (6 cifre)"; inputType = 2; textSize = 22f
            setSingleLine(true); setTextColor(0xFFFFFFFF.toInt()); setHintTextColor(0xFF9FB1C9.toInt())
        }
        name = EditText(this).apply {
            hint = "Il tuo nome (facoltativo)"; textSize = 17f
            setSingleLine(true); setTextColor(0xFFFFFFFF.toInt()); setHintTextColor(0xFF9FB1C9.toInt())
        }
        root.addView(code, matchWrap())
        root.addView(name, matchWrap())
        start = Button(this).apply {
            text = "Condividi schermo"
            setOnClickListener {
                val pin = code.text.toString().filter(Char::isDigit)
                if (pin.length != 6) { status.text = "Inserisci il codice di 6 cifre mostrato sulla lavagna."; return@setOnClickListener }
                val manager = getSystemService(MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
                projection.launch(manager.createScreenCaptureIntent())
            }
        }
        root.addView(start, matchWrap())
        val stop = Button(this).apply {
            text = "Interrompi condivisione"
            setOnClickListener { startService(Intent(this@MainActivity, ProjectionService::class.java).setAction(ProjectionService.ACTION_STOP)); start.isEnabled = true; status.text = "Condivisione interrotta." }
        }
        root.addView(stop, matchWrap())
        status = heading("Inserisci il codice visualizzato sulla lavagna, quindi autorizza Android.", 14f, 0xFFB7C7DC.toInt()).apply {
            gravity = Gravity.CENTER; setPadding(0, 18, 0, 0)
        }
        root.addView(status, matchWrap())
        setContentView(root)
    }

    private fun matchWrap() = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
    ).apply { bottomMargin = 10 }
}
