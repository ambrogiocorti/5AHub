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
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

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
    }

    private val http = OkHttpClient.Builder().pingInterval(20, TimeUnit.SECONDS).build()
    private val refs = AtomicInteger(1)
    private var joinRef = "0"
    private var socket: WebSocket? = null
    private var boardCode = ""
    private var senderName = "Dispositivo Android"
    private var peerId = "a" + java.util.UUID.randomUUID().toString().replace("-", "").take(12)
    private var joined = false
    private var accepted = false
    private var offerSent = false
    private var remoteDescriptionSet = false
    private val pendingRemoteIce = mutableListOf<IceCandidate>()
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
    private var helloRunnable: Runnable? = null
    private val main = android.os.Handler(android.os.Looper.getMainLooper())

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) { stopProjection(); return START_NOT_STICKY }
        if (intent?.action != ACTION_START) return START_NOT_STICKY
        boardCode = intent.getStringExtra(EXTRA_CODE).orEmpty().filter(Char::isDigit)
        senderName = intent.getStringExtra(EXTRA_NAME).orEmpty().ifBlank { "Dispositivo Android" }
        val resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, 0)
        val data: Intent? = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(EXTRA_RESULT_DATA, Intent::class.java)
            else @Suppress("DEPRECATION") intent.getParcelableExtra(EXTRA_RESULT_DATA)
        if (boardCode.length != 6 || data == null || resultCode == 0) { stopSelf(); return START_NOT_STICKY }
        createNotificationChannel()
        startForeground(NOTIFICATION_ID, notification("Connessione alla lavagna…"))
        Thread {
            try {
                loadIceServers()
                startWebRtc(data)
                connectSignaling()
            } catch (e: Exception) {
                updateNotification("Errore: ${e.message ?: "avvio non riuscito"}")
                stopProjection()
            }
        }.start()
        return START_NOT_STICKY
    }

    private fun loadIceServers() {
        try {
            val req = Request.Builder().url("$SUPABASE_URL/functions/v1/lavagna-appunti?ice=1")
                .header("apikey", SUPABASE_KEY).build()
            http.newCall(req).execute().use { response ->
                if (!response.isSuccessful) return
                val root = JSONObject(response.body?.string().orEmpty())
                val arr = root.optJSONArray("iceServers") ?: return
                val parsed = mutableListOf<PeerConnection.IceServer>()
                for (i in 0 until arr.length()) {
                    val item = arr.getJSONObject(i)
                    val urls = item.opt("urls")
                    val builder = when (urls) {
                        is JSONArray -> PeerConnection.IceServer.builder((0 until urls.length()).map { urls.getString(it) })
                        else -> PeerConnection.IceServer.builder(urls.toString())
                    }
                    if (item.has("username")) builder.setUsername(item.getString("username"))
                    if (item.has("credential")) builder.setPassword(item.getString("credential"))
                    parsed += builder.createIceServer()
                }
                if (parsed.isNotEmpty()) iceServers = parsed
            }
        } catch (_: Exception) { }
    }

    private fun startWebRtc(permissionData: Intent) {
        PeerConnectionFactory.initialize(PeerConnectionFactory.InitializationOptions.builder(this).createInitializationOptions())
        egl = EglBase.create()
        factory = PeerConnectionFactory.builder()
            .setVideoEncoderFactory(DefaultVideoEncoderFactory(egl!!.eglBaseContext, true, true))
            .setVideoDecoderFactory(DefaultVideoDecoderFactory(egl!!.eglBaseContext))
            .createPeerConnectionFactory()
        videoSource = factory!!.createVideoSource(false)
        capturer = ScreenCapturerAndroid(permissionData, object : MediaProjection.Callback() {
            override fun onStop() { main.post { stopProjection() } }
        })
        surfaceHelper = SurfaceTextureHelper.create("5AHubScreenCapture", egl!!.eglBaseContext)
        capturer!!.initialize(surfaceHelper, this, videoSource!!.capturerObserver)
        val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        val metrics = DisplayMetrics()
        @Suppress("DEPRECATION") wm.defaultDisplay.getRealMetrics(metrics)
        capturer!!.startCapture(metrics.widthPixels, metrics.heightPixels, 24)
        videoTrack = factory!!.createVideoTrack("5ahub-screen", videoSource)
        videoTrack!!.setEnabled(true)
    }

    private fun connectSignaling() {
        val url = SUPABASE_URL.replace("https://", "wss://") +
            "/realtime/v1/websocket?apikey=$SUPABASE_KEY&vsn=1.0.0"
        val request = Request.Builder().url(url).build()
        socket = http.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                val topic = "realtime:proietta-$boardCode"
                joinRef = refs.getAndIncrement().toString()
                val payload = JSONObject().put("config", JSONObject()
                    .put("private", false)
                    .put("broadcast", JSONObject().put("ack", false).put("self", false))
                    .put("presence", JSONObject().put("enabled", false).put("key", ""))
                    .put("postgres_changes", JSONArray()))
                    .put("access_token", SUPABASE_KEY)
                webSocket.send(JSONObject().put("topic", topic).put("event", "phx_join")
                    .put("payload", payload).put("ref", refs.getAndIncrement().toString())
                    .put("join_ref", joinRef).toString())
                main.post { updateNotification("In attesa che la lavagna accetti…") }
            }
            override fun onMessage(webSocket: WebSocket, text: String) {
                try {
                    val msg = JSONObject(text)
                    when (msg.optString("event")) {
                        "phx_reply" -> if (msg.optJSONObject("payload")?.optString("status") == "ok" && !joined) {
                            joined = true
                            sendSignal(JSONObject().put("t", "hello").put("name", senderName).put("kind", "screen"))
                            startHelloLoop()
                        }
                        "broadcast" -> {
                            val p = msg.optJSONObject("payload")?.optJSONObject("payload") ?: return
                            handleSignal(p)
                        }
                    }
                } catch (_: Exception) { }
            }
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                main.post { updateNotification("Connessione persa: ${t.message ?: "rete non disponibile"}") }
            }
        })
        main.post(object : Runnable {
            override fun run() {
                if (socket == null) return
                socket?.send(JSONObject().put("topic", "phoenix").put("event", "heartbeat")
                    .put("payload", JSONObject()).put("ref", refs.getAndIncrement().toString()).toString())
                main.postDelayed(this, 25_000)
            }
        })
    }

    private fun startHelloLoop() {
        val task = object : Runnable {
            override fun run() {
                if (accepted || socket == null) return
                sendSignal(JSONObject().put("t", "hello").put("name", senderName).put("kind", "screen"))
                main.postDelayed(this, 3000)
            }
        }
        helloRunnable = task
        main.post(task)
    }

    private fun sendSignal(message: JSONObject) {
        val body = JSONObject().put("type", "broadcast").put("event", "sig")
            .put("payload", JSONObject(message.toString()).put("from", peerId).put("to", "board"))
        socket?.send(JSONObject().put("topic", "realtime:proietta-$boardCode").put("event", "broadcast")
            .put("payload", body).put("ref", refs.getAndIncrement().toString()).put("join_ref", joinRef).toString())
    }

    private fun handleSignal(message: JSONObject) {
        if (message.optString("from") != "board" || message.optString("to") != peerId) return
        when (message.optString("t")) {
            "accept" -> if (!accepted) {
                accepted = true
                helloRunnable?.let { main.removeCallbacks(it) }
                main.post { updateNotification("Lavagna collegata · schermo condiviso") }
                createOffer()
            }
            "reject" -> { main.post { updateNotification("La lavagna ha rifiutato la richiesta") }; stopProjection() }
            "busy" -> { main.post { updateNotification("La lavagna sta già mostrando un altro dispositivo") }; stopProjection() }
            "answer" -> {
                val sdp = SessionDescription(SessionDescription.Type.ANSWER, message.optString("sdp"))
                pc?.setRemoteDescription(object : SdpAdapter() {
                    override fun onSetSuccess() {
                        remoteDescriptionSet = true
                        synchronized(pendingRemoteIce) {
                            pendingRemoteIce.forEach { pc?.addIceCandidate(it) }
                            pendingRemoteIce.clear()
                        }
                    }
                    override fun onSetFailure(error: String?) {
                        main.post { updateNotification("Risposta WebRTC non valida: $error") }
                    }
                }, sdp)
            }
            "ice" -> message.optJSONObject("c")?.let { c ->
                val candidate = IceCandidate(c.optString("sdpMid"), c.optInt("sdpMLineIndex"), c.optString("candidate"))
                if (remoteDescriptionSet) pc?.addIceCandidate(candidate)
                else synchronized(pendingRemoteIce) { pendingRemoteIce.add(candidate) }
            }
            "bye" -> stopProjection()
        }
    }

    private fun createOffer() {
        val config = PeerConnection.RTCConfiguration(iceServers).apply {
            sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
        }
        pc = factory?.createPeerConnection(config, object : PeerConnection.Observer {
            override fun onSignalingChange(state: PeerConnection.SignalingState?) {}
            override fun onIceConnectionChange(state: PeerConnection.IceConnectionState?) {
                if (state == PeerConnection.IceConnectionState.CONNECTED) main.post { updateNotification("Proiezione attiva") }
                if (state == PeerConnection.IceConnectionState.FAILED) {
                    main.post { updateNotification("Connessione video non riuscita: controlla la rete e riprova") }
                }
                if (state == PeerConnection.IceConnectionState.DISCONNECTED) {
                    main.post { updateNotification("Rete instabile: tentativo di ripristino…") }
                }
            }
            override fun onIceConnectionReceivingChange(receiving: Boolean) {}
            override fun onIceGatheringChange(state: PeerConnection.IceGatheringState?) {
                if (state == PeerConnection.IceGatheringState.COMPLETE) sendOfferOnce()
            }
            // Non inviamo candidati ICE prima dell'offerta: il ricevitore della Lavagna
            // non ha ancora applicato la descrizione remota e scarterebbe quei candidati.
            // L'offerta viene inviata solo a gathering completato e contiene già tutti i candidate.
            override fun onIceCandidate(candidate: IceCandidate?) {}
            override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>?) {}
            override fun onAddStream(stream: MediaStream?) {}
            override fun onRemoveStream(stream: MediaStream?) {}
            override fun onDataChannel(channel: DataChannel?) {}
            override fun onRenegotiationNeeded() {}
            override fun onAddTrack(receiver: RtpReceiver?, streams: Array<out MediaStream>?) {}
            override fun onTrack(transceiver: RtpTransceiver?) {}
            override fun onConnectionChange(newState: PeerConnection.PeerConnectionState?) {
                if (newState == PeerConnection.PeerConnectionState.CONNECTED) main.post { updateNotification("Proiezione attiva") }
            }
        }) ?: run { stopProjection(); return }
        val track = videoTrack ?: run { stopProjection(); return }
        pc?.addTrack(track, listOf("5ahub-screen"))
        pc?.createOffer(object : SdpAdapter() {
            override fun onCreateSuccess(desc: SessionDescription?) {
                if (desc == null) return
                pc?.setLocalDescription(object : SdpAdapter() {
                    override fun onSetSuccess() {
                        if (pc?.iceGatheringState() == PeerConnection.IceGatheringState.COMPLETE) sendOfferOnce()
                    }
                }, desc)
            }
            override fun onCreateFailure(error: String?) { main.post { updateNotification("Errore WebRTC: $error") } }
        }, MediaConstraints())
    }

    private fun sendOfferOnce() {
        if (offerSent) return
        val local = pc?.localDescription ?: return
        offerSent = true
        sendSignal(JSONObject().put("t", "offer").put("sdp", local.description))
    }

    private fun stopProjection() {
        helloRunnable?.let { main.removeCallbacks(it) }
        helloRunnable = null
        try { sendSignal(JSONObject().put("t", "bye")) } catch (_: Exception) { }
        try { pc?.close() } catch (_: Exception) { }
        pc = null
        try { capturer?.stopCapture() } catch (_: Exception) { }
        try { capturer?.dispose() } catch (_: Exception) { }
        capturer = null
        videoTrack?.dispose(); videoTrack = null
        videoSource?.dispose(); videoSource = null
        surfaceHelper?.dispose(); surfaceHelper = null
        factory?.dispose(); factory = null
        egl?.release(); egl = null
        socket?.close(1000, "stop"); socket = null
        joined = false; accepted = false; offerSent = false; remoteDescriptionSet = false; pendingRemoteIce.clear()
        if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE) else stopForeground(true)
        stopSelf()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            val channel = NotificationChannel(CHANNEL_ID, "Condivisione schermo", NotificationManager.IMPORTANCE_LOW)
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
    }

    private fun notification(message: String): Notification {
        val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL_ID) else Notification.Builder(this)
        val stopIntent = Intent(this, ProjectionService::class.java).setAction(ACTION_STOP)
        val stopPending = PendingIntent.getService(this, 1, stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        return builder.setSmallIcon(android.R.drawable.ic_menu_view)
            .setContentTitle("5AHub Proietta").setContentText(message)
            .addAction(android.R.drawable.ic_media_pause, "Interrompi", stopPending)
            .setOngoing(true).build()
    }

    private fun updateNotification(message: String) {
        getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, notification(message))
    }

    override fun onDestroy() {
        super.onDestroy()
        try { socket?.close(1000, "service destroyed") } catch (_: Exception) { }
    }
}

open class SdpAdapter : SdpObserver {
    override fun onCreateSuccess(desc: SessionDescription?) {}
    override fun onSetSuccess() {}
    override fun onCreateFailure(error: String?) {}
    override fun onSetFailure(error: String?) {}
}
