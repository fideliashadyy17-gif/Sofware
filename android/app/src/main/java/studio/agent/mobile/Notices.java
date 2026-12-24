package studio.agent.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import androidx.core.app.NotificationCompat;

final class Notices {
    private static NotificationManager of(Context c) {
        NotificationManager m = c.getSystemService(NotificationManager.class);
        m.createNotificationChannel(new NotificationChannel("alertes", "Fin de travail et questions", NotificationManager.IMPORTANCE_HIGH));
        m.createNotificationChannel(new NotificationChannel("travail", "Travail en cours", NotificationManager.IMPORTANCE_LOW));
        return m;
    }
    private static NotificationCompat.Builder base(Context c, String channel, int tap) {
        Intent i = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK); if (tap > 0) i.putExtra("tap", tap);
        return new NotificationCompat.Builder(c, channel).setSmallIcon(R.drawable.ic_note).setColor(0xFF2B409F).setAutoCancel(true).setContentIntent(PendingIntent.getActivity(c, tap, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
    }
    static Notification working(Context c) { of(c); return base(c, "travail", 0).setOngoing(true).setContentTitle("L’agent travaille").setContentText("Touchez pour suivre ou mettre en pause.").build(); }
    static void show(Context c, int id, String title, String body) { of(c).notify(100 + id, base(c, "alertes", id).setContentTitle(title).setContentText(body).setPriority(NotificationCompat.PRIORITY_HIGH).build()); }
    static void hide(Context c, int id) { of(c).cancel(100 + id); }
}
