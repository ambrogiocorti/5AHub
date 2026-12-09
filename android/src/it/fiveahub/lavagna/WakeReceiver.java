package it.fiveahub.lavagna;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.PowerManager;

/** Sveglia del mattino: riaccende lo schermo e riporta in primo piano la lavagna. */
public class WakeReceiver extends BroadcastReceiver {
    @Override
    @SuppressWarnings("deprecation")
    public void onReceive(Context c, Intent i) {
        try {
            PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
            PowerManager.WakeLock wl = pm.newWakeLock(PowerManager.FULL_WAKE_LOCK
                    | PowerManager.ACQUIRE_CAUSES_WAKEUP | PowerManager.ON_AFTER_RELEASE, "lavagna5a:sveglia");
            wl.acquire(60000);
        } catch (Exception e) { MainActivity.logCrash(c, "Sveglia: " + e); }
        try {
            c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT).putExtra("wake", true));
        } catch (Exception ignored) { }
    }
}
