package studio.agent.mobile;

import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.core.app.ServiceCompat;

/** Garde l'agent actif pendant une tâche, même si l'écran s'éteint ou si l'utilisateur ouvre une autre application. */
public class WorkService extends Service {
    private PowerManager.WakeLock lock;
    @Override public IBinder onBind(Intent i) { return null; }
    @Override public int onStartCommand(Intent i, int flags, int id) {
        ServiceCompat.startForeground(this, 1, Notices.working(this), android.os.Build.VERSION.SDK_INT >= 34 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE : 0);
        if (lock == null) { lock = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "mkdd:tache"); lock.acquire(2 * 3600_000L); }
        return START_NOT_STICKY;
    }
    @Override public void onDestroy() { if (lock != null && lock.isHeld()) lock.release(); lock = null; super.onDestroy(); }
}
