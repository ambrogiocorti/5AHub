package it.fiveahub.lavagna;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** All'accensione della lavagna apre Lavagna 5A (se l'avvio automatico è attivo nelle impostazioni). */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        String a = intent.getAction();
        if (a == null) return;
        if (!a.equals(Intent.ACTION_BOOT_COMPLETED) && !a.endsWith(".QUICKBOOT_POWERON") && !a.equals("android.intent.action.REBOOT")
                && !a.equals(Intent.ACTION_MY_PACKAGE_REPLACED)) return;
        if (!MainActivity.prefs(ctx).getBoolean("autostart", true)) return;
        Intent open = new Intent(ctx, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
        try { ctx.startActivity(open); } catch (Exception ignored) { }
    }
}
