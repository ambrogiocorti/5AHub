package it.fiveahub.lavagna;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import java.net.URLEncoder;

/**
 * Browser integrato di Lavagna 5A: si naviga senza uscire dall'app.
 * Barra indirizzi con ricerca Google, avanti/indietro, ricarica, zoom con due dita,
 * modalità desktop (predefinita sulle lavagne), video a schermo intero, download e caricamento file.
 */
public class BrowserActivity extends Activity {
    private static final String EXTRA_URL = "url";
    private static final String HOME = "https://www.google.com/";
    private static final int FILE_REQUEST = 7, STORAGE_REQUEST = 8;
    private static final int BG = 0xFF0B1729, PANEL = 0xFF13243B, TEXT = 0xFFEEF4FB, AQUA = 0xFF3DD4C2;

    private WebView web;
    private EditText bar;
    private ProgressBar progress;
    private LinearLayout column;
    private FrameLayout fullHolder;
    private Button reloadBtn, deskBtn, backBtn, fwdBtn;
    private View customView;
    private WebChromeClient.CustomViewCallback customCb;
    private ValueCallback<Uri[]> fileCb;
    private String mobileUA, desktopUA;
    private boolean desktop;
    private String[] pendingDownload;

    public static void open(Activity from, String url) {
        Intent i = new Intent(from, BrowserActivity.class);
        if (url != null && !url.isEmpty()) i.putExtra(EXTRA_URL, url);
        from.startActivity(i);
    }

    private int dp(float v) { return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics())); }

    private Button toolButton(String label, String description) {
        Button b = new Button(this);
        b.setText(label);
        b.setTextColor(TEXT);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
        b.setAllCaps(false);
        b.setContentDescription(description);
        b.setMinWidth(dp(56)); b.setMinimumWidth(dp(56));
        b.setPadding(dp(14), 0, dp(14), 0);
        GradientDrawable g = new GradientDrawable(); g.setColor(PANEL); g.setCornerRadius(dp(14));
        b.setBackground(g);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(52));
        lp.setMargins(dp(4), 0, dp(4), 0);
        b.setLayoutParams(lp);
        return b;
    }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_FULLSCREEN);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        root.addView(column, new FrameLayout.LayoutParams(-1, -1));

        // Barra in alto
        LinearLayout toolbar = new LinearLayout(this);
        toolbar.setOrientation(LinearLayout.HORIZONTAL);
        toolbar.setGravity(Gravity.CENTER_VERTICAL);
        toolbar.setPadding(dp(10), dp(8), dp(10), dp(8));
        toolbar.setBackgroundColor(BG);

        Button home = toolButton("✕  Lavagna", "Torna alla lavagna");
        home.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        GradientDrawable hg = new GradientDrawable(); hg.setColor(AQUA); hg.setCornerRadius(dp(14)); home.setBackground(hg);
        home.setTextColor(0xFF06251F);
        backBtn = toolButton("‹", "Indietro");
        fwdBtn = toolButton("›", "Avanti");
        reloadBtn = toolButton("⟳", "Ricarica");
        backBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 30); fwdBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 30);

        bar = new EditText(this);
        bar.setSingleLine(true);
        bar.setTextColor(TEXT);
        bar.setHintTextColor(0xFF6F86A3);
        bar.setHint("Cerca con Google o scrivi un indirizzo");
        bar.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        bar.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        bar.setImeOptions(EditorInfo.IME_ACTION_GO);
        bar.setSelectAllOnFocus(true);
        bar.setPadding(dp(18), 0, dp(18), 0);
        GradientDrawable bg = new GradientDrawable(); bg.setColor(PANEL); bg.setCornerRadius(dp(26)); bg.setStroke(dp(1), 0xFF263F5F);
        bar.setBackground(bg);
        LinearLayout.LayoutParams barLp = new LinearLayout.LayoutParams(0, dp(52), 1f);
        barLp.setMargins(dp(8), 0, dp(8), 0);
        bar.setLayoutParams(barLp);

        Button homePage = toolButton("⌂", "Pagina iniziale");
        deskBtn = toolButton("", "Versione desktop o mobile dei siti");
        deskBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);

        toolbar.addView(home); toolbar.addView(backBtn); toolbar.addView(fwdBtn); toolbar.addView(reloadBtn);
        toolbar.addView(bar); toolbar.addView(homePage); toolbar.addView(deskBtn);
        column.addView(toolbar, new LinearLayout.LayoutParams(-1, ViewGroup.LayoutParams.WRAP_CONTENT));

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        progress.setIndeterminate(false);
        column.addView(progress, new LinearLayout.LayoutParams(-1, dp(4)));

        web = new WebView(this);
        column.addView(web, new LinearLayout.LayoutParams(-1, 0, 1f));

        fullHolder = new FrameLayout(this);
        fullHolder.setBackgroundColor(Color.BLACK);
        fullHolder.setVisibility(View.GONE);
        root.addView(fullHolder, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);

        // WebView
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        s.setSupportMultipleWindows(false);           // i link "in una nuova scheda" restano qui
        s.setAllowFileAccess(false);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);   // accesso a piattaforme ebook, Classroom, ...

        mobileUA = s.getUserAgentString();
        desktopUA = mobileUA.replaceAll("\\(Linux; Android[^)]*\\)", "(X11; Linux x86_64)")
                .replace(" Mobile", "").replace("Version/4.0 ", "");
        SharedPreferences p = MainActivity.prefs(this);
        desktop = p.getBoolean("desktopSites", true);
        applyUA();

        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, String url) { return handleUrl(url); }
            @Override public void onPageStarted(WebView v, String url, Bitmap icon) {
                if (!bar.hasFocus()) bar.setText(url);
                reloadBtn.setText("✕"); reloadBtn.setContentDescription("Ferma");
                progress.setVisibility(View.VISIBLE);
                updateNav();
            }
            @Override public void onPageFinished(WebView v, String url) {
                if (!bar.hasFocus()) bar.setText(url);
                reloadBtn.setText("⟳"); reloadBtn.setContentDescription("Ricarica");
                progress.setVisibility(View.INVISIBLE);
                updateNav();
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView v, int pct) { progress.setProgress(pct); }
            @Override public void onShowCustomView(View view, CustomViewCallback cb) {    // video a schermo intero (YouTube, ...)
                if (customView != null) { cb.onCustomViewHidden(); return; }
                customView = view; customCb = cb;
                fullHolder.addView(view, new FrameLayout.LayoutParams(-1, -1));
                fullHolder.setVisibility(View.VISIBLE);
                column.setVisibility(View.GONE);
            }
            @Override public void onHideCustomView() { exitFullscreen(); }
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCb != null) fileCb.onReceiveValue(null);
                fileCb = cb;
                try { startActivityForResult(params.createIntent(), FILE_REQUEST); }
                catch (Exception e) { fileCb = null; Toast.makeText(BrowserActivity.this, "Nessuna app per scegliere i file", Toast.LENGTH_SHORT).show(); return false; }
                return true;
            }
            @Override public void onPermissionRequest(PermissionRequest r) { r.deny(); }   // niente microfono/videocamera ai siti
        });
        web.setDownloadListener(new DownloadListener() {
            @Override public void onDownloadStart(String url, String ua, String disposition, String mime, long len) {
                download(url, ua, disposition, mime);
            }
        });

        home.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { finish(); } });
        backBtn.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { if (web.canGoBack()) web.goBack(); } });
        fwdBtn.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { if (web.canGoForward()) web.goForward(); } });
        reloadBtn.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) {
            if (progress.getVisibility() == View.VISIBLE) web.stopLoading(); else web.reload(); } });
        homePage.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { web.loadUrl(HOME); } });
        deskBtn.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) {
            desktop = !desktop;
            MainActivity.prefs(BrowserActivity.this).edit().putBoolean("desktopSites", desktop).apply();
            applyUA(); web.reload();
            Toast.makeText(BrowserActivity.this, desktop ? "Siti in versione desktop" : "Siti in versione mobile", Toast.LENGTH_SHORT).show(); } });
        bar.setOnEditorActionListener(new TextView.OnEditorActionListener() {
            @Override public boolean onEditorAction(TextView v, int action, KeyEvent ev) {
                if (action == EditorInfo.IME_ACTION_GO || (ev != null && ev.getKeyCode() == KeyEvent.KEYCODE_ENTER && ev.getAction() == KeyEvent.ACTION_DOWN)) {
                    go(bar.getText().toString()); return true;
                }
                return false;
            }
        });

        String start = getIntent().getStringExtra(EXTRA_URL);
        if (saved != null && web.restoreState(saved) != null) return;
        web.loadUrl(start == null || start.isEmpty() ? HOME : start);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String url = intent.getStringExtra(EXTRA_URL);
        if (url != null && !url.isEmpty()) web.loadUrl(url);
    }

    private void applyUA() {
        web.getSettings().setUserAgentString((desktop ? desktopUA : mobileUA) + " 5AHubLavagna/1.6");
        deskBtn.setText(desktop ? "Desktop" : "Mobile");
    }

    private void updateNav() {
        backBtn.setAlpha(web.canGoBack() ? 1f : .35f);
        fwdBtn.setAlpha(web.canGoForward() ? 1f : .35f);
    }

    private void go(String text) {
        String t = text.trim();
        if (t.isEmpty()) return;
        String url;
        if (t.matches("^[a-zA-Z][a-zA-Z0-9+.-]*://.*")) url = t;
        else if (!t.contains(" ") && t.matches("^[^\\s]+\\.[a-zA-Z]{2,}(/.*)?(:\\d+)?.*$")) url = "https://" + t;
        else {
            try { url = "https://www.google.com/search?q=" + URLEncoder.encode(t, "UTF-8"); } catch (Exception e) { return; }
        }
        web.loadUrl(url);
        bar.clearFocus();
        InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
        if (imm != null) imm.hideSoftInputFromWindow(bar.getWindowToken(), 0);
        web.requestFocus();
    }

    /** Pagine web restano qui; intent:// e mail/telefono/store vanno alle app di sistema. */
    private boolean handleUrl(String url) {
        Uri u = Uri.parse(url);
        String scheme = u.getScheme();
        if ("http".equals(scheme) || "https".equals(scheme)) return false;
        try {
            if ("intent".equals(scheme)) {
                Intent i = Intent.parseUri(url, Intent.URI_INTENT_SCHEME);
                try { startActivity(i); }
                catch (Exception e) { String fb = i.getStringExtra("browser_fallback_url"); if (fb != null) web.loadUrl(fb); }
            } else startActivity(new Intent(Intent.ACTION_VIEW, u));
        } catch (Exception ignored) { }
        return true;
    }

    private void download(String url, String ua, String disposition, String mime) {
        if (Build.VERSION.SDK_INT < 29 && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            pendingDownload = new String[]{url, ua, disposition, mime};
            requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, STORAGE_REQUEST);
            return;
        }
        try {
            String name = URLUtil.guessFileName(url, disposition, mime);
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            r.setMimeType(mime);
            String cookies = CookieManager.getInstance().getCookie(url);
            if (cookies != null) r.addRequestHeader("Cookie", cookies);
            r.addRequestHeader("User-Agent", ua);
            r.setTitle(name);
            r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(r);
            Toast.makeText(this, "Download avviato: " + name + " (cartella Download)", Toast.LENGTH_LONG).show();
        } catch (Exception e) {
            Toast.makeText(this, "Download non riuscito", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        if (code == STORAGE_REQUEST && pendingDownload != null) {
            String[] d = pendingDownload; pendingDownload = null;
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) download(d[0], d[1], d[2], d[3]);
        }
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        if (code == FILE_REQUEST && fileCb != null) {
            fileCb.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            fileCb = null;
            return;
        }
        super.onActivityResult(code, result, data);
    }

    private void exitFullscreen() {
        if (customView == null) return;
        fullHolder.removeView(customView);
        fullHolder.setVisibility(View.GONE);
        column.setVisibility(View.VISIBLE);
        customView = null;
        if (customCb != null) customCb.onCustomViewHidden();
        customCb = null;
    }

    @Override
    public void onBackPressed() {
        if (customView != null) exitFullscreen();
        else if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
        }
    }

    @Override protected void onResume() { super.onResume(); web.onResume(); }
    @Override protected void onPause() { web.onPause(); super.onPause(); }
    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }
    @Override protected void onDestroy() { if (fileCb != null) fileCb.onReceiveValue(null); web.destroy(); super.onDestroy(); }
}
