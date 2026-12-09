package it.fiveahub.lavagna;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.widget.Toast;

import java.io.InputStream;
import java.io.OutputStream;
import java.lang.reflect.Method;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Aggiornamento con un tocco: scarica il nuovo APK (firmato con la stessa chiave) e lo passa
 * all'installatore di Android. L'utente conferma solo con «Aggiorna».
 */
final class Updater {
    private Updater() { }

    /** Da Android 8 serve il permesso «Installa app sconosciute» per questa app. */
    static boolean canInstall(Activity a) {
        if (Build.VERSION.SDK_INT < 26) return true;
        try {
            Method m = a.getPackageManager().getClass().getMethod("canRequestPackageInstalls");
            return (Boolean) m.invoke(a.getPackageManager());
        } catch (Exception e) { return true; }
    }

    static void openInstallPermission(Activity a) {
        try {
            a.startActivity(new Intent("android.settings.MANAGE_UNKNOWN_APP_SOURCES", Uri.parse("package:" + a.getPackageName())));
        } catch (Exception e) {
            try { a.startActivity(new Intent(android.provider.Settings.ACTION_SECURITY_SETTINGS)); } catch (Exception ignored) { }
        }
    }

    static void install(final Activity a, final String url) {
        if (!url.startsWith("https://5ahub.it/")) return;             // solo dal sito della classe
        if (!canInstall(a)) {
            Toast.makeText(a, "Consenti «Installa app sconosciute» per Lavagna 5A, poi torna indietro e tocca di nuovo Aggiorna.", Toast.LENGTH_LONG).show();
            openInstallPermission(a);
            return;
        }
        Toast.makeText(a, "Scarico l'aggiornamento…", Toast.LENGTH_SHORT).show();
        new Thread(new Runnable() {
            @Override public void run() {
                String err = null;
                PackageInstaller.Session session = null;
                try {
                    PackageInstaller pi = a.getPackageManager().getPackageInstaller();
                    PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                    p.setAppPackageName(a.getPackageName());
                    int id = pi.createSession(p);
                    session = pi.openSession(id);
                    HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                    c.setConnectTimeout(15000); c.setReadTimeout(30000); c.setUseCaches(false);
                    if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
                    InputStream in = c.getInputStream();
                    OutputStream out = session.openWrite("lavagna.apk", 0, -1);
                    byte[] buf = new byte[65536]; int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                    session.fsync(out); out.close(); in.close();
                    Intent cb = new Intent(a, InstallReceiver.class);
                    // FLAG_MUTABLE (Android 12+): l'installatore aggiunge lo stato all'intent.
                    int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? 0x02000000 : 0);
                    PendingIntent pend = PendingIntent.getBroadcast(a, 7, cb, flags);
                    session.commit(pend.getIntentSender());
                    session.close();
                } catch (Exception e) {
                    err = e.getMessage();
                    if (session != null) try { session.abandon(); } catch (Exception ignored) { }
                    MainActivity.logCrash(a, "Aggiornamento non riuscito: " + e);
                }
                final String fe = err;
                a.runOnUiThread(new Runnable() { @Override public void run() {
                    if (fe != null) Toast.makeText(a, "Aggiornamento non riuscito: " + fe, Toast.LENGTH_LONG).show();
                } });
            }
        }).start();
    }
}
