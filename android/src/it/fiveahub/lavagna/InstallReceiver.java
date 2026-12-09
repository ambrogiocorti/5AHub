package it.fiveahub.lavagna;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.widget.Toast;

/** Risposta dell'installatore: mostra la conferma «Aggiorna» o l'eventuale errore. */
public class InstallReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        int st = i.getIntExtra(PackageInstaller.EXTRA_STATUS, -999);
        if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = (Intent) i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) {
                confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                try { c.startActivity(confirm); } catch (Exception e) { MainActivity.logCrash(c, "Conferma installazione: " + e); }
            }
        } else if (st != PackageInstaller.STATUS_SUCCESS) {
            String msg = i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
            MainActivity.logCrash(c, "Installazione aggiornamento: stato " + st + " " + msg);
            Toast.makeText(c, "Aggiornamento non installato" + (msg != null ? ": " + msg : ""), Toast.LENGTH_LONG).show();
        }
    }
}
