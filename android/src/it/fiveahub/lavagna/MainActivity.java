package it.fiveahub.lavagna;

import android.app.Activity;
import android.app.AlarmManager;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.util.Base64;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.io.InputStreamReader;

/**
 * Lavagna 5A: apre https://5ahub.it/lavagna.html a schermo intero.
 * Tutto il contenuto (strumenti, orario, video di sfondo) arriva dal sito,
 * quindi gli aggiornamenti non richiedono di reinstallare l'app.
 * I link esterni si aprono nel browser integrato (BrowserActivity), senza uscire dall'app.
 * All'accensione della lavagna l'app si apre da sola (BootReceiver).
 */
public class MainActivity extends Activity {
    private static final String HOST = "5ahub.it";
    private static final String START = "https://5ahub.it/lavagna.html";

    static final int VERSION_CODE = 7;
    private static final int PICK_FILE = 41;

    private WebView web;
    private ValueCallback<Uri[]> fileCb;

    /** Annota un problema dell'app: la pagina lo invia al registro errori (Supabase) appena può. */
    static void logCrash(Context c, String msg) {
        try {
            SharedPreferences p = prefs(c);
            JSONArray a = new JSONArray(p.getString("crashes", "[]"));
            a.put(new JSONObject().put("at", System.currentTimeMillis()).put("message", msg.length() > 1500 ? msg.substring(0, 1500) : msg));
            while (a.length() > 20) a.remove(0);
            p.edit().putString("crashes", a.toString()).commit();
        } catch (Exception ignored) { }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        final Thread.UncaughtExceptionHandler prev = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler(new Thread.UncaughtExceptionHandler() {
            @Override public void uncaughtException(Thread t, Throwable e) {
                StringBuilder b = new StringBuilder("Crash app: ").append(e);
                for (StackTraceElement el : e.getStackTrace()) { b.append("\n at ").append(el); if (b.length() > 1200) break; }
                logCrash(MainActivity.this, b.toString());
                if (prev != null) prev.uncaughtException(t, e);
            }
        });
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_FULLSCREEN
                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON      // la sveglia del mattino riaccende lo schermo
                | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD);

        web = new WebView(this);
        web.setBackgroundColor(0xFF0B1729);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);          // elenco studenti e impostazioni (localStorage)
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false); // video di sfondo in autoplay
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setTextZoom(100);
        s.setAllowFileAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " 5AHubLavagna/1.6");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return openOutside(Uri.parse(url));
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (url != null && url.contains("/lavagna.html")) seedStudents(view);
            }

            @Override
            public void onReceivedError(WebView view, int code, String description, String failingUrl) {
                if (failingUrl != null && failingUrl.equals(view.getUrl())) showOffline(view);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showOffline(view);
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            // Disegna → «Importa»: scelta di foto e PDF dalla lavagna o da una chiavetta.
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCb != null) fileCb.onReceiveValue(null);
                fileCb = cb;
                try {
                    Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                    String[] types = params.getAcceptTypes();
                    if (types != null && types.length > 0 && types[0].length() > 0) {
                        java.util.ArrayList<String> mt = new java.util.ArrayList<String>();
                        for (String t : types) for (String x : t.split(",")) { x = x.trim(); if (x.contains("/")) mt.add(x); }
                        if (!mt.isEmpty()) i.putExtra(Intent.EXTRA_MIME_TYPES, mt.toArray(new String[0]));
                    }
                    startActivityForResult(Intent.createChooser(i, "Scegli un file"), PICK_FILE);
                } catch (Exception e) { fileCb = null; return false; }
                return true;
            }
        });
        // Funzioni dell'app per la pagina della lavagna (solo 5ahub.it viene caricato in questa WebView).
        web.addJavascriptInterface(new Bridge(), "Lavagna5A");

        setContentView(web);
        if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) {
            web.loadUrl(START);
        }
        askAutostart();
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == PICK_FILE && fileCb != null) {
            Uri[] r = null;
            if (res == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    r = new Uri[data.getClipData().getItemCount()];
                    for (int i = 0; i < r.length; i++) r[i] = data.getClipData().getItemAt(i).getUri();
                } else if (data.getData() != null) r = new Uri[]{data.getData()};
            }
            fileCb.onReceiveValue(r);
            fileCb = null;
            return;
        }
        super.onActivityResult(req, res, data);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent != null && intent.getBooleanExtra("wake", false) && web != null)
            web.evaluateJavascript("window.lavagnaWake && window.lavagnaWake()", null);
    }

    /** Riposo: schermo al minimo e niente «sempre acceso»; sveglia programmata per il mattino. */
    void setRest(boolean on, long wakeAt) {
        WindowManager.LayoutParams lp = getWindow().getAttributes();
        lp.screenBrightness = on ? 0.01f : WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;
        getWindow().setAttributes(lp);
        if (on) getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        AlarmManager am = (AlarmManager) getSystemService(ALARM_SERVICE);
        PendingIntent pi = PendingIntent.getBroadcast(this, 11, new Intent(this, WakeReceiver.class),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        if (on && wakeAt > System.currentTimeMillis()) {
            if (Build.VERSION.SDK_INT >= 23) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, wakeAt, pi);
            else am.set(AlarmManager.RTC_WAKEUP, wakeAt, pi);
        } else if (!on) am.cancel(pi);
    }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("lavagna", MODE_PRIVATE); }

    /** Da Android 10 un'app può aprirsi da sola all'avvio solo con il permesso «Mostra sopra altre app». */
    static boolean canAutostart(Context c) {
        return Build.VERSION.SDK_INT < 29 || Settings.canDrawOverlays(c);
    }

    void openOverlaySettings() {
        try {
            startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName())));
        } catch (Exception e) {
            try { startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION)); } catch (Exception ignored) { }
        }
    }

    /** L'app è la schermata Home scelta? (Android la apre da solo a ogni accensione) */
    boolean isHome() {
        Intent h = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME);
        ResolveInfo r = getPackageManager().resolveActivity(h, PackageManager.MATCH_DEFAULT_ONLY);
        return r != null && r.activityInfo != null && getPackageName().equals(r.activityInfo.packageName);
    }

    /** Rende disponibile la lavagna come «schermata Home» e apre la scelta di Android. */
    void becomeHome() {
        getPackageManager().setComponentEnabledSetting(new ComponentName(this, getPackageName() + ".HomeAlias"),
                PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
        try { startActivity(new Intent(Settings.ACTION_HOME_SETTINGS)); return; } catch (Exception ignored) { }
        // Senza la pagina «App predefinite»: premendo Home Android chiede quale usare.
        try { startActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception ignored) { }
    }

    /** Torna alla schermata Home originale della lavagna. */
    void leaveHome() {
        getPackageManager().setComponentEnabledSetting(new ComponentName(this, getPackageName() + ".HomeAlias"),
                PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
    }

    /**
     * Finché l'apertura automatica non è sistemata, a ogni avvio compare questa finestra
     * (non più una volta sola). «Non chiedere più» la spegne.
     */
    private void askAutostart() {
        final SharedPreferences p = prefs(this);
        if (!p.getBoolean("autostart", true) || p.getBoolean("noAsk", false) || isHome()) return;
        AlertDialog.Builder b = new AlertDialog.Builder(this)
                .setTitle("Aprire Lavagna 5A all'accensione?")
                .setMessage("Il modo più sicuro è usarla come «schermata Home» della lavagna: Android la apre da solo "
                        + "a ogni accensione. Le altre app restano nel pulsante «App» della barra laterale.\n\n"
                        + "Nella prossima schermata scegli «Lavagna 5A» (se chiede, tocca «Sempre»).")
                .setPositiveButton("Usa come Home", new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface d, int w) { becomeHome(); }
                })
                .setNeutralButton("Non chiedere più", new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface d, int w) { p.edit().putBoolean("noAsk", true).apply(); }
                });
        if (!canAutostart(this)) b.setNegativeButton("Altro metodo", new DialogInterface.OnClickListener() {
            @Override public void onClick(DialogInterface d, int w) { openOverlaySettings(); }
        });
        b.show();
    }

    /** Elenco delle app installate (nome, pacchetto, icona piccola) per il cassetto «App». */
    String appsJson() {
        PackageManager pm = getPackageManager();
        List<ResolveInfo> list = pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0);
        final PackageManager fpm = pm;
        Collections.sort(list, new Comparator<ResolveInfo>() {
            @Override public int compare(ResolveInfo a, ResolveInfo b) {
                return a.loadLabel(fpm).toString().compareToIgnoreCase(b.loadLabel(fpm).toString());
            }
        });
        JSONArray out = new JSONArray();
        for (ResolveInfo r : list) {
            if (getPackageName().equals(r.activityInfo.packageName)) continue;
            try {
                out.put(new JSONObject().put("label", r.loadLabel(pm).toString())
                        .put("pkg", r.activityInfo.packageName).put("cls", r.activityInfo.name)
                        .put("icon", iconData(r.loadIcon(pm))));
            } catch (Exception ignored) { }
        }
        return out.toString();
    }

    private static String iconData(Drawable d) {
        try {
            int n = 96;
            Bitmap bmp = Bitmap.createBitmap(n, n, Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(bmp);
            d.setBounds(0, 0, n, n);
            d.draw(c);
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            bmp.compress(Bitmap.CompressFormat.PNG, 100, o);
            bmp.recycle();
            return "data:image/png;base64," + Base64.encodeToString(o.toByteArray(), Base64.NO_WRAP);
        } catch (Exception e) { return ""; }
    }

    /** Ponte JavaScript → app. I metodi girano su un thread secondario: le azioni passano dal thread principale. */
    private class Bridge {
        @JavascriptInterface public void openBrowser(final String url) {
            runOnUiThread(new Runnable() { @Override public void run() { BrowserActivity.open(MainActivity.this, url); } });
        }
        @JavascriptInterface public String autostartInfo() {
            try {
                return new JSONObject().put("enabled", prefs(MainActivity.this).getBoolean("autostart", true))
                        .put("allowed", canAutostart(MainActivity.this))
                        .put("home", isHome())
                        .put("android", Build.VERSION.RELEASE).put("sdk", Build.VERSION.SDK_INT)
                        .put("device", Build.MANUFACTURER + " " + Build.MODEL)
                        .put("version", "1.6").toString();
            } catch (Exception e) { return "{}"; }
        }
        @JavascriptInterface public void setAutostart(boolean on) { prefs(MainActivity.this).edit().putBoolean("autostart", on).apply(); }
        @JavascriptInterface public void setHome(final boolean on) {
            runOnUiThread(new Runnable() { @Override public void run() {
                if (on) becomeHome();
                else { leaveHome(); try { startActivity(new Intent(Settings.ACTION_HOME_SETTINGS)); } catch (Exception ignored) { } }
            } });
        }
        @JavascriptInterface public String listApps() { return appsJson(); }
        @JavascriptInterface public int appVersion() { return VERSION_CODE; }
        @JavascriptInterface public void installUpdate(final String url) {
            runOnUiThread(new Runnable() { @Override public void run() { Updater.install(MainActivity.this, url); } });
        }
        @JavascriptInterface public String takeCrashes() {
            SharedPreferences p = prefs(MainActivity.this);
            String v = p.getString("crashes", "[]");
            p.edit().remove("crashes").apply();
            return v;
        }
        @JavascriptInterface public void setRest(final boolean on, final double wakeAt) {
            runOnUiThread(new Runnable() { @Override public void run() { MainActivity.this.setRest(on, (long) wakeAt); } });
        }
        @JavascriptInterface public void launchApp(final String pkg, final String cls) {
            runOnUiThread(new Runnable() { @Override public void run() {
                try {
                    Intent i = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
                            .setClassName(pkg, cls).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
                    startActivity(i);
                } catch (Exception e) {
                    Intent i = getPackageManager().getLaunchIntentForPackage(pkg);
                    if (i != null) try { startActivity(i); } catch (Exception ignored) { }
                }
            } });
        }
        @JavascriptInterface public void openSystemSettings() {
            runOnUiThread(new Runnable() { @Override public void run() {
                try { startActivity(new Intent(Settings.ACTION_SETTINGS)); } catch (Exception ignored) { }
            } });
        }
        @JavascriptInterface public void openAutostartPermission() {
            runOnUiThread(new Runnable() { @Override public void run() { openOverlaySettings(); } });
        }
    }

    /**
     * Se la lavagna non ha ancora l'elenco studenti, lo inserisce da assets/studenti.txt
     * (incluso solo nell'APK, così i nomi non finiscono sul sito pubblico). Non sovrascrive mai
     * un elenco già presente: le modifiche fatte dalle Impostazioni restano.
     */
    private void seedStudents(WebView view) {
        JSONArray names = new JSONArray();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(getAssets().open("studenti.txt"), "UTF-8"))) {
            String line;
            while ((line = r.readLine()) != null) { line = line.trim(); if (!line.isEmpty()) names.put(line); }
        } catch (Exception e) { return; }
        if (names.length() == 0) return;
        String js = "(function(){try{var k='5ahub.board.v1';var s=JSON.parse(localStorage.getItem(k)||'{}');"
                + "if((!s.students||!s.students.length)&&!sessionStorage.getItem('5ahub.seeded')){"
                + "sessionStorage.setItem('5ahub.seeded','1');s.students=" + names.toString() + ";"
                + "localStorage.setItem(k,JSON.stringify(s));location.reload();}}catch(e){}})();";
        view.evaluateJavascript(js, null);
    }

    /** Il sito della classe resta qui; le pagine web esterne si aprono nel browser integrato, il resto (mail, telefono) nelle app di sistema. */
    private boolean openOutside(Uri uri) {
        String host = uri.getHost(), scheme = uri.getScheme();
        if (host != null && (host.equals(HOST) || host.endsWith("." + HOST))) return false;
        if ("about".equals(scheme) || "data".equals(scheme)) return false;
        if ("http".equals(scheme) || "https".equals(scheme)) { BrowserActivity.open(this, uri.toString()); return true; }
        try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (Exception ignored) { }
        return true;
    }

    private void showOffline(WebView view) {
        String html = "<html><head><meta name='viewport' content='width=device-width,initial-scale=1'></head>"
                + "<body style='margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;"
                + "background:#0b1729;color:#eef4fb;font-family:sans-serif;text-align:center'>"
                + "<div style='font-size:64px;font-weight:800'>5A</div>"
                + "<h1 style='font-size:34px'>Nessuna connessione</h1>"
                + "<p style='font-size:20px;color:#a9bbd0'>La lavagna non riesce a raggiungere 5ahub.it.</p>"
                + "<a href='" + START + "' style='margin-top:24px;padding:18px 40px;border-radius:18px;background:#3dd4c2;"
                + "color:#06251f;font-size:24px;font-weight:800;text-decoration:none'>Riprova</a></body></html>";
        view.loadDataWithBaseURL(null, html, "text/html", "utf-8", START);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
        }
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else if (!isHome()) super.onBackPressed();   // come schermata Home non si chiude

    }

    @Override
    protected void onResume() { super.onResume(); web.onResume(); }

    @Override
    protected void onPause() { web.onPause(); super.onPause(); }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}
