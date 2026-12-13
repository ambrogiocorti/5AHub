package it.fiveahub.proietta

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjection
import android.os.Build
import android.os.IBinder
import android.util.DisplayMetrics
import android.view.WindowManager
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import org.webrtc.*
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Proiezione dello schermo intero verso la Lavagna 5A (WebRTC + segnalazione Supabase Realtime,
 * stesso protocollo della pagina proietta.html). Servizio in primo piano: continua anche
 * quando si esce dall'app.
 *
 * Regole che evitano i crash:
 *  - TUTTO ciò che riguarda WebRTC e la segnalazione gira su un solo thread («rtc»);
 *    i callback di rete e di WebRTC passano da lì, mai in parallelo.
 *  - la cattura è ridotta a max 1280 px con lati multipli di 16 (gli encoder hardware di molti
 *    telefoni vanno in crash con risoluzioni come 1080×2400).
 *  - l'offerta parte subito; i candidati ICE seguono uno alla volta (trickle) dopo la risposta,
 *    così la lavagna non resta in «Collegamento in corso» mentre si contattano i server relay.
 */
class ProjectionService : Service() {
    companion object {
        const val ACTION_START = "it.fiveahub.proietta.START"
        const val ACTION_STOP = "it.fiveahub.proietta.STOP"
        const val EXTRA_RESULT_CODE = "resultCode"
        const val EXTRA_RESULT_DATA = "resultData"
        const val EXTRA_CODE = "boardCode"
        const val EXTRA_NAME = "senderName"
        private const val CHANNEL_ID = "screen_projection"
        private const val NOTIFICATION_ID = 5101
        private const val SUPABASE_URL = "https://jpnisxmmhmrfyhicwtbh.supabase.co"
        private const val SUPABASE_KEY = "sb_publishable_L7atuy2_4B1IDpnchNsGqA_Ig7HU_HD"
        private const val MAX_SIDE = 1280
        private const val FPS = 20
    }

    private val http = OkHttpClient.Builder().pingInterval(20, TimeUnit.SECONDS).build()
    private val rtc: ExecutorService = Executors.newSingleThreadExecutor { r -> Thread(r, "5ahub-rtc") }
    private val main = android.os.Handler(android.os.Looper.getMainLooper())
    private val refs = AtomicInteger(1)

    // Stato: letto e scritto solo sul thread «rtc».
    private var joinRef = "0"
    private var socket: WebSocket? = null
    private var boardCode = ""
    private var senderName = "Dispositivo Android"
    private val peerId = "a" + java.util.UUID.randomUUID().toString().replace("-", "").take(12)
    private var joined = false
    private var accepted = false
    private var answered = false
    private var stopped = false
    private val pendingRemoteIce = mutableListOf<IceCandidate>()
    private val pendingLocalIce = mutableListOf<IceCandidate>()
    private var pc: PeerConnection? = null
    private var factory: PeerConnectionFactory? = null
    private var egl: EglBase? = null
    private var capturer: ScreenCapturerAndroid? = null
    private var videoSource: VideoSource? = null
    private var videoTrack: VideoTrack? = null
    private var surfaceHelper: SurfaceTextureHelper? = null
    private var iceServers: List<PeerConnection.IceServer> = listOf(
        PeerConnection.IceServer.builder("stun:stun.cloudflare.com:3478").createIceServer(),
        PeerConnection.IceServer.builder("stun:stun.l.google.com:19302").createIceServer()
    )
    private var relay = false
    private var helloRunnable: Runnable? = null
    private var heartbeat: Runnable? = null
    private var connectTimeout: Runnable? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        Diagnostics.install(this)
    }

    /** Esegue sul thread «rtc»; un errore ferma la proiezione invece di chiudere l'app. */
    private fun onRtc(what: String, block: () -> Unit) {
        if (rtc.isShutdown) return
        try {
            rtc.execute {
                try { block() } catch (e: Throwable) {
                    Diagnostics.report("proietta", "Errore in «$what»: ${e.message ?: e.javaClass.simpleName}",
                        android.util.Log.getStackTraceString(e).take(1200) + "\n\nPassaggi:\n" + Diagnostics.stepsText())
                    notify("Errore: ${e.message ?: "proiezione interrotta"}")
                    stopNow()
                }
            }
        } catch (_: Exception) { }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) { onRtc("stop") { stopNow() }; return START_NOT_STICKY }
        if (intent?.action != ACTION_START) return START_NOT_STICKY
        val code = intent.getStringExtra(EXTRA_CODE).orEmpty().filter(Char::isDigit)
        val name = intent.getStringExtra(EXTRA_NAME).orEmpty().ifBlank { "Dispositivo Android" }
        val resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, 0)
        val data: Intent? = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(EXTRA_RESULT_DATA, Intent::class.java)
            else @Suppress("DEPRECATION") intent.getParcelableExtra(EXTRA_RESULT_DATA)
        // startForeground va chiamato subito (prima di qualsiasi return) per rispettare le regole di Android.
        createNotificationChannel()
        startForeground(NOTIFICATION_ID, notification("Connessione alla lavagna…"))
        if (code.length != 6 || data == null || resultCode == 0) { onRtc("dati") { stopNow() }; return START_NOT_STICKY }
        onRtc("avvio") {
            boardCode = code; senderName = name
            Diagnostics.step("avvio, codice ${code.take(3)}***")
            Diagnostics.report("proietta", "Telefono: avvio condivisione", "")
            loadIceServers()
            startCapture(data)
            connectSignaling()
        }
        return START_NOT_STICKY
    }

    private fun loadIceServers() {
        try {
            val req = Request.Builder().url("$SUPABASE_URL/functions/v1/lavagna-appunti?ice=1")
                .header("apikey", SUPABASE_KEY).build()
            http.newBuilder().callTimeout(6, TimeUnit.SECONDS).build().newCall(req).execute().use { response ->
                if (!response.isSuccessful) { Diagnostics.step("ice: HTTP ${response.code}"); return }
                val root = JSONObject(response.body?.string().orEmpty())
                relay = root.optBoolean("relay")
                val arr = root.optJSONArray("iceServers") ?: return
                val parsed = mutableListOf<PeerConnection.IceServer>()
                for (i in 0 until arr.length()) {
                    val item = arr.getJSONObject(i)
                    val urls = item.opt("urls")
                    val list = when (urls) {
                        is JSONArray -> (0 until urls.length()).map { urls.getString(it) }
                        null -> emptyList()
                        else -> listOf(urls.toString())
                    }.filter { it.startsWith("stun:") || it.startsWith("turn:") || it.startsWith("turns:") }
                    if (list.isEmpty()) continue
                    val builder = PeerConnection.IceServer.builder(list)
                    if (item.has("username")) builder.setUsername(item.getString("username"))
                    if (item.has("credential")) builder.setPassword(item.getString("credential"))
                    parsed += builder.createIceServer()
                }
                if (parsed.isNotEmpty()) iceServers = parsed
                Diagnostics.step("ice: ${parsed.size} server, relay=$relay")
            }
        } catch (e: Exception) { Diagnostics.step("ice non disponibili: ${e.message}") }
    }

    private fun perm(name: String) = checkSelfPermission(name) == android.content.pm.PackageManager.PERMISSION_GRANTED

    /** Dimensioni di cattura: lato lungo ≤ 1280, entrambi i lati multipli di 16. */
    private fun captureSize(): Pair<Int, Int> {
        val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        val m = DisplayMetrics()
        @Suppress("DEPRECATION") wm.defaultDisplay.getRealMetrics(m)
        val scale = minOf(1.0, MAX_SIDE.toDouble() / max(m.widthPixels, m.heightPixels))
        val w = max(16, ((m.widthPixels * scale) / 16).roundToInt() * 16)
        val h = max(16, ((m.heightPixels * scale) / 16).roundToInt() * 16)
        return w to h
    }

    private fun startCapture(permissionData: Intent) {
        Diagnostics.step("permessi rete: stato=${perm("android.permission.ACCESS_NETWORK_STATE")}, wifi=${perm("android.permission.ACCESS_WIFI_STATE")}")
        PeerConnectionFactory.initialize(PeerConnectionFactory.InitializationOptions.builder(applicationContext).createInitializationOptions())
        val e = EglBase.create().also { egl = it }
        factory = PeerConnectionFactory.builder()
            // Solo VP8 software: creando l'offerta WebRTC chiedeva al telefono i codificatori hardware
            // e su alcuni Android recenti (es. moto g85, Android 16) questo chiudeva l'app (crash nativo).
            .setVideoEncoderFactory(Vp8EncoderFactory())
            .setVideoDecoderFactory(Vp8DecoderFactory())
            .createPeerConnectionFactory()
        val source = factory!!.createVideoSource(true).also { videoSource = it }   // true = contenuto «schermo»
        val cap = ScreenCapturerAndroid(permissionData, object : MediaProjection.Callback() {
            override fun onStop() { onRtc("fine cattura") { Diagnostics.step("cattura fermata dal sistema"); stopNow() } }
        }).also { capturer = it }
        surfaceHelper = SurfaceTextureHelper.create("5AHubScreenCapture", e.eglBaseContext)
        cap.initialize(surfaceHelper, applicationContext, source.capturerObserver)
        val (w, h) = captureSize()
        cap.startCapture(w, h, FPS)
        videoTrack = factory!!.createVideoTrack("5ahub-screen", source).also { it.setEnabled(true) }
        Diagnostics.step("cattura avviata ${w}x$h@$FPS")
    }

    private fun connectSignaling() {
        val url = SUPABASE_URL.replace("https://", "wss://") + "/realtime/v1/websocket?apikey=$SUPABASE_KEY&vsn=1.0.0"
        socket = http.newWebSocket(Request.Builder().url(url).build(), object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                onRtc("join") {
                    joinRef = refs.getAndIncrement().toString()
                    val payload = JSONObject().put("config", JSONObject()
                        .put("private", false)
                        .put("broadcast", JSONObject().put("ack", false).put("self", false))
                        .put("presence", JSONObject().put("enabled", false).put("key", ""))
                        .put("postgres_changes", JSONArray()))
                        .put("access_token", SUPABASE_KEY)
                    webSocket.send(JSONObject().put("topic", topic()).put("event", "phx_join")
                        .put("payload", payload).put("ref", refs.getAndIncrement().toString())
                        .put("join_ref", joinRef).toString())
                    Diagnostics.step("segnalazione aperta")
                    notify("In attesa che la lavagna accetti…")
                }
            }
            override fun onMessage(webSocket: WebSocket, text: String) {
                onRtc("messaggio") {
                    val msg = JSONObject(text)
                    when (msg.optString("event")) {
                        "phx_reply" -> if (!joined && msg.optJSONObject("payload")?.optString("status") == "ok") {
                            joined = true
                            Diagnostics.step("canale collegato")
                            startHelloLoop()
                        }
                        "broadcast" -> msg.optJSONObject("payload")?.optJSONObject("payload")?.let { handleSignal(it) }
                        "phx_error", "phx_close" -> Diagnostics.step("canale: ${msg.optString("event")}")
                    }
                }
            }
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                onRtc("rete") {
                    Diagnostics.step("segnalazione persa: ${t.message}")
                    if (!stopped && pc?.connectionState() != PeerConnection.PeerConnectionState.CONNECTED)
                        notify("Connessione persa: ${t.message ?: "rete non disponibile"}")
                }
            }
        })
        val hb = object : Runnable {
            override fun run() {
                onRtc("heartbeat") {
                    socket?.send(JSONObject().put("topic", "phoenix").put("event", "heartbeat")
                        .put("payload", JSONObject()).put("ref", refs.getAndIncrement().toString()).toString())
                }
                if (!stopped) main.postDelayed(this, 25_000)
            }
        }
        heartbeat = hb
        main.postDelayed(hb, 25_000)
    }

    private fun topic() = "realtime:proietta-$boardCode"

    private fun startHelloLoop() {
        val task = object : Runnable {
            override fun run() {
                onRtc("hello") {
                    if (!accepted && !stopped && socket != null) {
                        sendSignal(JSONObject().put("t", "hello").put("name", senderName).put("kind", "screen"))
                    }
                }
                if (!accepted && !stopped) main.postDelayed(this, 3000)
            }
        }
        helloRunnable = task
        main.post(task)
    }

    private fun sendSignal(message: JSONObject) {
        val inner = JSONObject(message.toString()).put("from", peerId).put("to", "board")
        val body = JSONObject().put("type", "broadcast").put("event", "sig").put("payload", inner)
        socket?.send(JSONObject().put("topic", topic()).put("event", "broadcast")
            .put("payload", body).put("ref", refs.getAndIncrement().toString()).put("join_ref", joinRef).toString())
    }

    private fun handleSignal(message: JSONObject) {
        if (stopped || message.optString("from") != "board" || message.optString("to") != peerId) return
        when (message.optString("t")) {
            "accept" -> if (!accepted) {
                accepted = true
                helloRunnable?.let { main.removeCallbacks(it) }
                Diagnostics.step("accettato dalla lavagna")
                Diagnostics.report("proietta", "Telefono: accettato dalla lavagna", Diagnostics.stepsText())
                notify("Lavagna collegata · avvio video…")
                createOffer()
            }
            "reject" -> { Diagnostics.step("rifiutato"); notify("La lavagna ha rifiutato la richiesta"); stopNow(sendBye = false) }
            "busy" -> { Diagnostics.step("lavagna occupata"); notify("La lavagna sta già mostrando un altro dispositivo"); stopNow(sendBye = false) }
            "answer" -> {
                val p = pc ?: return
                Diagnostics.step("risposta ricevuta")
                p.setRemoteDescription(object : SdpAdapter() {
                    override fun onSetSuccess() {
                        onRtc("risposta applicata") {
                            answered = true
                            pendingRemoteIce.forEach { pc?.addIceCandidate(it) }
                            pendingRemoteIce.clear()
                            pendingLocalIce.forEach { sendCandidate(it) }
                            pendingLocalIce.clear()
                            Diagnostics.step("risposta applicata")
                        }
                    }
                    override fun onSetFailure(error: String?) {
                        onRtc("risposta non valida") {
                            Diagnostics.report("proietta", "Risposta WebRTC non valida: $error", Diagnostics.stepsText())
                            notify("Risposta WebRTC non valida")
                            stopNow()
                        }
                    }
                }, SessionDescription(SessionDescription.Type.ANSWER, message.optString("sdp")))
            }
            "ice" -> message.optJSONObject("c")?.let { c ->
                val cand = c.optString("candidate")
                if (cand.isEmpty()) return
                val candidate = IceCandidate(c.optString("sdpMid", "0"), c.optInt("sdpMLineIndex", 0), cand)
                if (answered) pc?.addIceCandidate(candidate) else pendingRemoteIce.add(candidate)
            }
            "bye" -> { Diagnostics.step("la lavagna ha chiuso"); notify("La lavagna ha interrotto la proiezione"); stopNow(sendBye = false) }
        }
    }

    private fun sendCandidate(c: IceCandidate) {
        sendSignal(JSONObject().put("t", "ice").put("c", JSONObject()
            .put("candidate", c.sdp).put("sdpMid", c.sdpMid).put("sdpMLineIndex", c.sdpMLineIndex)))
    }

    private fun createOffer() {
        val config = PeerConnection.RTCConfiguration(iceServers).apply {
            sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
            continualGatheringPolicy = PeerConnection.ContinualGatheringPolicy.GATHER_CONTINUALLY
        }
        val p = factory?.createPeerConnection(config, object : PeerConnection.Observer {
            override fun onSignalingChange(state: PeerConnection.SignalingState?) {}
            override fun onIceConnectionChange(state: PeerConnection.IceConnectionState?) {
                onRtc("ice stato") { Diagnostics.step("ice: $state") }
            }
            override fun onConnectionChange(newState: PeerConnection.PeerConnectionState?) {
                onRtc("connessione") {
                    Diagnostics.step("connessione: $newState")
                    when (newState) {
                        PeerConnection.PeerConnectionState.CONNECTED -> {
                            connectTimeout?.let { main.removeCallbacks(it) }
                            notify("Proiezione attiva · puoi usare altre app")
                            Diagnostics.report("proietta", "Telefono: video collegato", Diagnostics.stepsText())
                        }
                        PeerConnection.PeerConnectionState.DISCONNECTED -> notify("Rete instabile: ripristino…")
                        PeerConnection.PeerConnectionState.FAILED -> {
                            Diagnostics.report("proietta", "Connessione video non riuscita (relay=$relay)", Diagnostics.stepsText())
                            notify(if (relay) "Connessione video non riuscita: riprova" else "Connessione non riuscita: usa la stessa rete Wi-Fi della lavagna")
                            stopNow()
                        }
                        else -> {}
                    }
                }
            }
            override fun onIceConnectionReceivingChange(receiving: Boolean) {}
            override fun onIceGatheringChange(state: PeerConnection.IceGatheringState?) {}
            override fun onIceCandidate(candidate: IceCandidate?) {
                if (candidate == null) return
                onRtc("candidato") { if (answered) sendCandidate(candidate) else pendingLocalIce.add(candidate) }
            }
            override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>?) {}
            override fun onAddStream(stream: MediaStream?) {}
            override fun onRemoveStream(stream: MediaStream?) {}
            override fun onDataChannel(channel: DataChannel?) {}
            override fun onRenegotiationNeeded() {}
            override fun onAddTrack(receiver: RtpReceiver?, streams: Array<out MediaStream>?) {}
            override fun onTrack(transceiver: RtpTransceiver?) {}
        }) ?: throw IllegalStateException("PeerConnection non creata")
        pc = p
        val track = videoTrack ?: throw IllegalStateException("Nessuna traccia video")
        // Solo invio: il telefono non riceve video, quindi niente decodificatori da preparare.
        val transceiver = p.addTransceiver(track, RtpTransceiver.RtpTransceiverInit(
            RtpTransceiver.RtpTransceiverDirection.SEND_ONLY, listOf("5ahub-screen")))
        val sender = transceiver.sender
        // Testo leggibile: si sacrificano i fotogrammi, non la nitidezza.
        try {
            val params = sender.parameters
            params.degradationPreference = RtpParameters.DegradationPreference.MAINTAIN_RESOLUTION
            params.encodings.firstOrNull()?.maxBitrateBps = 2_500_000
            sender.setParameters(params)
        } catch (e: Exception) { Diagnostics.step("parametri video non applicati: ${e.message}") }
        Diagnostics.step("peer creato, creo l'offerta")
        p.createOffer(object : SdpAdapter() {
            override fun onCreateSuccess(desc: SessionDescription?) {
                if (desc == null) return
                Diagnostics.step("offerta creata")
                onRtc("offerta") {
                    val cur = pc ?: return@onRtc
                    Diagnostics.step("applico la descrizione locale (inizia la ricerca di rete)")
                    cur.setLocalDescription(object : SdpAdapter() {
                        override fun onSetSuccess() {
                            Diagnostics.step("descrizione locale applicata")
                            onRtc("invio offerta") {
                                val local = pc?.localDescription ?: return@onRtc
                                sendSignal(JSONObject().put("t", "offer").put("sdp", local.description))
                                Diagnostics.step("offerta inviata")
                                // Se dopo 30 s non c'è video, lo si dice invece di restare in attesa.
                                val t = Runnable {
                                    onRtc("timeout") {
                                        if (!stopped && pc?.connectionState() != PeerConnection.PeerConnectionState.CONNECTED) {
                                            Diagnostics.report("proietta", "Nessuna connessione video dopo 30 s (relay=$relay)", Diagnostics.stepsText())
                                            notify("La lavagna non riceve il video: riprova")
                                            stopNow()
                                        }
                                    }
                                }
                                connectTimeout = t
                                main.postDelayed(t, 30_000)
                            }
                        }
                        override fun onSetFailure(error: String?) {
                            onRtc("offerta locale") { throw IllegalStateException("Offerta locale non applicata: $error") }
                        }
                    }, desc)
                }
            }
            override fun onCreateFailure(error: String?) {
                onRtc("crea offerta") { throw IllegalStateException("Offerta non creata: $error") }
            }
        }, MediaConstraints())
    }

    /** Ferma tutto; solo sul thread «rtc». */
    private fun stopNow(sendBye: Boolean = true) {
        if (stopped) return
        stopped = true
        Diagnostics.step("stop")
        Diagnostics.report("proietta", "Telefono: fine sessione", Diagnostics.stepsText())
        helloRunnable?.let { main.removeCallbacks(it) }
        heartbeat?.let { main.removeCallbacks(it) }
        connectTimeout?.let { main.removeCallbacks(it) }
        if (sendBye && accepted) try { sendSignal(JSONObject().put("t", "bye")) } catch (_: Exception) { }
        try { pc?.close() } catch (_: Exception) { }
        try { pc?.dispose() } catch (_: Exception) { }
        pc = null
        try { capturer?.stopCapture() } catch (_: Exception) { }
        try { capturer?.dispose() } catch (_: Exception) { }
        capturer = null
        try { videoTrack?.dispose() } catch (_: Exception) { }
        videoTrack = null
        try { videoSource?.dispose() } catch (_: Exception) { }
        videoSource = null
        try { surfaceHelper?.dispose() } catch (_: Exception) { }
        surfaceHelper = null
        try { factory?.dispose() } catch (_: Exception) { }
        factory = null
        try { egl?.release() } catch (_: Exception) { }
        egl = null
        try { socket?.close(1000, "stop") } catch (_: Exception) { }
        socket = null
        main.post {
            if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_DETACH) else @Suppress("DEPRECATION") stopForeground(false)
            stopSelf()
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            val channel = NotificationChannel(CHANNEL_ID, "Condivisione schermo", NotificationManager.IMPORTANCE_LOW)
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
    }

    private fun notification(message: String): Notification {
        val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL_ID) else @Suppress("DEPRECATION") Notification.Builder(this)
        val stopIntent = Intent(this, ProjectionService::class.java).setAction(ACTION_STOP)
        val stopPending = PendingIntent.getService(this, 1, stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val open = PendingIntent.getActivity(this, 2, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val b = builder.setSmallIcon(android.R.drawable.ic_menu_view)
            .setContentTitle("5AHub Proietta").setContentText(message)
            .setContentIntent(open)
            .setOngoing(!stopped)
        if (!stopped) b.addAction(android.R.drawable.ic_media_pause, "Interrompi", stopPending)
        return b.build()
    }

    private fun notify(message: String) {
        main.post {
            try { getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, notification(message)) } catch (_: Exception) { }
        }
    }

    override fun onDestroy() {
        onRtc("distruzione") { stopNow() }
        rtc.shutdown()
        super.onDestroy()
    }
}

/** Codificatore VP8 software di WebRTC, senza interrogare MediaCodec (vedi startCapture). */
class Vp8EncoderFactory : VideoEncoderFactory {
    private val sw = SoftwareVideoEncoderFactory()
    override fun createEncoder(info: VideoCodecInfo): VideoEncoder? = sw.createEncoder(info)
    override fun getSupportedCodecs(): Array<VideoCodecInfo> =
        sw.supportedCodecs.filter { it.name.equals("VP8", ignoreCase = true) }.toTypedArray()
}

class Vp8DecoderFactory : VideoDecoderFactory {
    private val sw = SoftwareVideoDecoderFactory()
    override fun createDecoder(info: VideoCodecInfo): VideoDecoder? = sw.createDecoder(info)
    override fun getSupportedCodecs(): Array<VideoCodecInfo> =
        sw.supportedCodecs.filter { it.name.equals("VP8", ignoreCase = true) }.toTypedArray()
}

open class SdpAdapter : SdpObserver {
    override fun onCreateSuccess(desc: SessionDescription?) {}
    override fun onSetSuccess() {}
    override fun onCreateFailure(error: String?) {}
    override fun onSetFailure(error: String?) {}
}
