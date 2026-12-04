package it.fiveahub.lavagna;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;

import java.io.BufferedReader;
import java.io.InputStreamReader;

/**
 * Lavagna 5A: apre https://5ahub.it/lavagna.html a schermo intero.
 * Tutto il contenuto (strumenti, orario, video di sfondo) arriva dal sito,
 * quindi gli aggiornamenti non richiedono di reinstallare l'app.
 */
public class MainActivity extends Activity {
    private static final String HOST = "5ahub.it";
    private static final String START = "https://5ahub.it/lavagna.html";

    private WebView web;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_FULLSCREEN);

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
        s.setUserAgentString(s.getUserAgentString() + " 5AHubLavagna/1.3");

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

        web.setWebChromeClient(new WebChromeClient());

        setContentView(web);
        if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) {
            web.loadUrl(START);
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

    /** Il sito della classe resta nell'app; gli altri link (Google, moduli, ...) si aprono nel browser. */
    private boolean openOutside(Uri uri) {
        String host = uri.getHost();
        if (host != null && (host.equals(HOST) || host.endsWith("." + HOST))) return false;
        if ("about".equals(uri.getScheme()) || "data".equals(uri.getScheme())) return false;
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
        else super.onBackPressed();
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
