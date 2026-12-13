package it.fiveahub.proietta

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
import android.text.InputFilter
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts

class MainActivity : ComponentActivity() {
    private lateinit var code: EditText
    private lateinit var name: EditText
    private lateinit var status: TextView
    private lateinit var start: Button
    private lateinit var stop: Button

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
            setStatus("Richiesta inviata. Accetta la connessione sulla lavagna: poi puoi usare anche altre app.", true)
            start.isEnabled = false
            stop.isEnabled = true
        } else {
            setStatus("Autorizzazione annullata. Lo schermo non è stato condiviso.", false)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Diagnostics.install(this)
        window.statusBarColor = Color.rgb(9, 18, 35)
        window.navigationBarColor = Color.rgb(9, 18, 35)
        if (Build.VERSION.SDK_INT >= 23) window.decorView.systemUiVisibility = 0
        buildUi()
    }

    private fun buildUi() {
        val page = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(24), dp(28), dp(24), dp(28))
            background = gradient(intArrayOf(Color.rgb(9, 18, 35), Color.rgb(18, 39, 68)), 0)
        }
        val scroll = ScrollView(this).apply {
            isFillViewport = true
            addView(page, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        }

        val mark = TextView(this).apply {
            text = "5A"
            textSize = 25f
            setTextColor(Color.WHITE)
            typeface = Typeface.create("sans-serif", Typeface.BOLD)
            gravity = Gravity.CENTER
            background = gradient(intArrayOf(Color.rgb(37, 119, 235), Color.rgb(24, 83, 183)), dp(20))
            elevation = dp(8).toFloat()
        }
        page.addView(mark, LinearLayout.LayoutParams(dp(68), dp(68)).apply { bottomMargin = dp(18) })

        page.addView(label("5AHub Proietta", 29f, Color.WHITE, true).apply {
            gravity = Gravity.CENTER
        }, match())
        page.addView(label("La tua schermata, sulla lavagna.", 16f, Color.rgb(190, 207, 229)).apply {
            gravity = Gravity.CENTER
            setPadding(0, dp(8), 0, dp(26))
        }, match())

        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(22), dp(20), dp(20))
            background = rounded(Color.rgb(248, 250, 253), dp(24))
            elevation = dp(10).toFloat()
        }
        card.addView(label("COLLEGAMENTO", 11f, Color.rgb(76, 100, 130), true).apply {
            letterSpacing = .12f
        }, match())
        card.addView(label("Codice della lavagna", 15f, Color.rgb(25, 43, 66), true).apply {
            setPadding(0, dp(16), 0, dp(8))
        }, match())
        code = EditText(this).apply {
            hint = "000 000"
            inputType = InputType.TYPE_CLASS_NUMBER
            filters = arrayOf(InputFilter.LengthFilter(6))
            textSize = 25f
            letterSpacing = .16f
            gravity = Gravity.CENTER
            setSingleLine(true)
            setTextColor(Color.rgb(18, 39, 68))
            setHintTextColor(Color.rgb(151, 166, 185))
            background = rounded(Color.rgb(232, 239, 248), dp(14))
            setPadding(dp(14), dp(13), dp(14), dp(13))
        }
        card.addView(code, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(58)))
        card.addView(label("Il tuo nome (facoltativo)", 14f, Color.rgb(25, 43, 66), true).apply {
            setPadding(0, dp(18), 0, dp(8))
        }, match())
        name = EditText(this).apply {
            hint = "Es. Ambrogio"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_WORDS
            textSize = 16f
            setSingleLine(true)
            setTextColor(Color.rgb(18, 39, 68))
            setHintTextColor(Color.rgb(151, 166, 185))
            background = rounded(Color.rgb(232, 239, 248), dp(14))
            setPadding(dp(14), dp(12), dp(14), dp(12))
        }
        card.addView(name, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(52)))
        page.addView(card, match())

        start = Button(this).apply {
            text = "Condividi schermo"
            isAllCaps = false
            textSize = 17f
            typeface = Typeface.create("sans-serif", Typeface.BOLD)
            setTextColor(Color.WHITE)
            background = rounded(Color.rgb(35, 112, 226), dp(16))
            elevation = dp(5).toFloat()
            setOnClickListener {
                val pin = code.text.toString().filter(Char::isDigit)
                if (pin.length != 6) {
                    code.error = "Inserisci le 6 cifre mostrate sulla lavagna"
                    code.requestFocus()
                    return@setOnClickListener
                }
                val manager = getSystemService(MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
                projection.launch(manager.createScreenCaptureIntent())
            }
        }
        page.addView(start, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(58)).apply {
            topMargin = dp(20)
        })

        stop = Button(this).apply {
            text = "Interrompi condivisione"
            isAllCaps = false
            textSize = 15f
            setTextColor(Color.rgb(220, 231, 245))
            background = rounded(Color.rgb(35, 55, 81), dp(16))
            isEnabled = false
            setOnClickListener {
                startService(Intent(this@MainActivity, ProjectionService::class.java).setAction(ProjectionService.ACTION_STOP))
                start.isEnabled = true
                stop.isEnabled = false
                setStatus("Condivisione interrotta.", false)
            }
        }
        page.addView(stop, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(52)).apply {
            topMargin = dp(10)
        })

        status = label("Inserisci il codice della lavagna. Quando richiesto, autorizza la condivisione dello schermo.", 14f, Color.rgb(201, 216, 235))
        status.gravity = Gravity.CENTER
        status.setPadding(dp(8), dp(20), dp(8), dp(8))
        page.addView(status, match())

        val note = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(16), dp(16), dp(16))
            background = rounded(0x263B82D6, dp(18))
        }
        note.addView(label("COME FUNZIONA", 11f, Color.rgb(139, 190, 255), true).apply {
            letterSpacing = .12f
        }, match())
        note.addView(label("1. Inserisci il codice a 6 cifre.\n2. Premi Condividi schermo e conferma la richiesta Android.\n3. Sulla lavagna premi Accetta.\n4. Puoi uscire da questa app: la proiezione continua.", 14f, Color.rgb(222, 233, 247)).apply {
            setLineSpacing(dp(5).toFloat(), 1f)
            setPadding(0, dp(10), 0, 0)
        }, match())
        page.addView(note, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            topMargin = dp(18)
        })

        page.addView(label("La condivisione si interrompe dalla notifica o da questo pulsante.", 12f, Color.rgb(153, 174, 201)).apply {
            gravity = Gravity.CENTER
            setPadding(dp(10), dp(18), dp(10), 0)
        }, match())

        setContentView(scroll)
    }

    private fun setStatus(message: String, active: Boolean) {
        status.text = message
        status.setTextColor(if (active) Color.rgb(164, 220, 190) else Color.rgb(201, 216, 235))
    }

    private fun label(text: String, size: Float, color: Int, bold: Boolean = false) = TextView(this).apply {
        this.text = text
        textSize = size
        setTextColor(color)
        if (bold) typeface = Typeface.create("sans-serif", Typeface.BOLD)
    }

    private fun match() = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)

    private fun rounded(color: Int, radius: Int) = GradientDrawable().apply {
        setColor(color)
        cornerRadius = radius.toFloat()
    }

    private fun gradient(colors: IntArray, radius: Int) = GradientDrawable(
        GradientDrawable.Orientation.TL_BR, colors
    ).apply { cornerRadius = radius.toFloat() }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}
