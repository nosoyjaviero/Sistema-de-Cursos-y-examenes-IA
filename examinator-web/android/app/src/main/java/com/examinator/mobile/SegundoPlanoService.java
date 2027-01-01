package com.examinator.mobile;

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import java.util.LinkedHashMap;
import java.util.Map;

/** Mantiene vivas las descargas y la sincronización al salir de la app y muestra su progreso. */
public class SegundoPlanoService extends Service {
    private static final String CANAL = "segundo-plano";
    private static final int ID_PROGRESO = 4100;
    private static final Handler PRINCIPAL = new Handler(Looper.getMainLooper());
    // Solo se tocan desde el hilo principal.
    private static final Map<String, Tarea> TAREAS = new LinkedHashMap<>();
    private static SegundoPlanoService instancia;
    private static boolean solicitado;
    private static volatile boolean activo;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;

    private static final class Tarea {
        final String titulo;
        final int porcentaje;

        Tarea(String titulo, int porcentaje) {
            this.titulo = titulo;
            this.porcentaje = porcentaje;
        }
    }

    /** porcentaje negativo: progreso desconocido o en cola. */
    public static void actualizar(Context context, String id, String titulo, int porcentaje) {
        Context app = context.getApplicationContext();
        activo = true;
        PRINCIPAL.post(() -> {
            TAREAS.put(id, new Tarea(titulo, porcentaje));
            if (instancia != null) {
                manager(app).notify(ID_PROGRESO, notificacion(app));
            } else if (!solicitado) {
                try {
                    ContextCompat.startForegroundService(app, new Intent(app, SegundoPlanoService.class));
                    solicitado = true;
                } catch (RuntimeException error) {
                    // Android 12+ no deja iniciarlo si la app ya está en segundo plano.
                    android.util.Log.w("SegundoPlano", "No se pudo iniciar el servicio.", error);
                }
            }
        });
    }

    public static void terminar(Context context, String id) {
        Context app = context.getApplicationContext();
        PRINCIPAL.post(() -> {
            TAREAS.remove(id);
            activo = !TAREAS.isEmpty();
            if (instancia == null) return;
            if (TAREAS.isEmpty()) instancia.stopSelf();
            else manager(app).notify(ID_PROGRESO, notificacion(app));
        });
    }

    /** Aviso final, para quien ya salió de la app. */
    public static void avisar(Context context, String id, String titulo, String texto) {
        Context app = context.getApplicationContext();
        PRINCIPAL.post(() -> manager(app).notify(id.hashCode(), base(app)
            .setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setContentTitle(titulo)
            .setContentText(texto)
            .setAutoCancel(true)
            .build()));
    }

    public static boolean hayTareas() {
        return activo;
    }

    public static void pedirPermiso(Activity activity) {
        if (activity != null && Build.VERSION.SDK_INT >= 33 &&
                ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(activity,
                new String[] { Manifest.permission.POST_NOTIFICATIONS }, ID_PROGRESO);
        }
    }

    private static NotificationManager manager(Context context) {
        NotificationManager manager =
            (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(new NotificationChannel(
                CANAL, "Descargas y sincronización", NotificationManager.IMPORTANCE_LOW));
        }
        return manager;
    }

    private static NotificationCompat.Builder base(Context context) {
        Intent open = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        return new NotificationCompat.Builder(context, CANAL)
            .setContentIntent(PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE));
    }

    private static Notification notificacion(Context context) {
        // Se muestra el avance de la primera tarea en marcha; las demás, como texto.
        Tarea principal = null;
        for (Tarea tarea : TAREAS.values()) {
            if (principal == null || principal.porcentaje < 0 && tarea.porcentaje >= 0) principal = tarea;
        }
        int porcentaje = principal == null ? -1 : principal.porcentaje;
        String detalle = porcentaje >= 0 ? porcentaje + " %" : "En curso";
        if (TAREAS.size() > 1) detalle += " · " + (TAREAS.size() - 1) + " más pendiente(s)";
        return base(context)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle(principal == null ? "Examinator" : principal.titulo)
            .setContentText(detalle)
            .setProgress(100, Math.max(porcentaje, 0), porcentaje < 0)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .build();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        PowerManager power = (PowerManager) getSystemService(Context.POWER_SERVICE);
        wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "examinator:segundo-plano");
        wakeLock.acquire(6 * 60 * 60 * 1000L);
        WifiManager wifi = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wifi != null) {
            wifiLock = wifi.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "examinator:segundo-plano");
            wifiLock.acquire();
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        manager(this);
        Notification notification = notificacion(this);
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(ID_PROGRESO, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } else {
            startForeground(ID_PROGRESO, notification);
        }
        instancia = this;
        solicitado = false;
        if (TAREAS.isEmpty()) stopSelf();
        return START_NOT_STICKY;
    }

    @Override
    public void onTimeout(int startId, int fgsType) {
        stopSelf();
    }

    @Override
    public void onDestroy() {
        instancia = null;
        if (wakeLock.isHeld()) wakeLock.release();
        if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
