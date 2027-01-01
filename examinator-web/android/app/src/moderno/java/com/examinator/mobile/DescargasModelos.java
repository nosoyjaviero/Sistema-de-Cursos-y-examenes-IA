package com.examinator.mobile;

import android.content.Context;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;

/**
 * Cola de descargas del proceso: sigue aunque se cierre la actividad.
 * Descarga de una en una; cada modelo se reanuda desde lo ya recibido.
 */
final class DescargasModelos {
    static final long MARGEN_LIBRE = 500L * 1024 * 1024;

    interface Espera {
        void terminar(String error);
    }

    static final class Descarga {
        final String variante;
        final CatalogoModelos.Modelo modelo;
        final List<Espera> esperas = new ArrayList<>();
        volatile long bytes;
        volatile boolean activa;
        volatile boolean cancelada;
        volatile boolean terminada;
        volatile String error;
        private int porcentajeAvisado = -1;

        private Descarga(String variante, CatalogoModelos.Modelo modelo, long bytes) {
            this.variante = variante;
            this.modelo = modelo;
            this.bytes = bytes;
        }
    }

    private static final Map<String, Descarga> COLA = new LinkedHashMap<>();
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();
    private static volatile Consumer<Descarga> oyente;

    private DescargasModelos() {}

    static void escuchar(Consumer<Descarga> nuevo) {
        oyente = nuevo;
    }

    /** La actividad se destruye: las descargas siguen, pero ya nadie espera la respuesta. */
    static synchronized void desconectar() {
        oyente = null;
        for (Descarga descarga : COLA.values()) descarga.esperas.clear();
    }

    static synchronized List<Descarga> pendientes() {
        return new ArrayList<>(COLA.values());
    }

    static synchronized boolean incluye(String archivo) {
        for (Descarga descarga : COLA.values()) {
            if (descarga.modelo.archivo.equals(archivo)) return true;
        }
        return false;
    }

    static void encolar(Context context, String variante, CatalogoModelos.Modelo modelo, Espera espera) {
        Context app = context.getApplicationContext();
        Descarga descarga;
        boolean nueva = false;
        synchronized (DescargasModelos.class) {
            descarga = COLA.get(variante);
            if (descarga == null) {
                descarga = new Descarga(variante, modelo, parcial(app, modelo).length());
                COLA.put(variante, descarga);
                nueva = true;
            }
            descarga.esperas.add(espera);
        }
        publicar(descarga);
        if (!nueva) return;
        Descarga encolada = descarga;
        SegundoPlanoService.actualizar(app, tarea(variante), "En cola: " + modelo.nombre, -1);
        EXECUTOR.execute(() -> ejecutar(app, encolada));
    }

    /** variante null: cancela todas. */
    static void cancelar(Context context, String variante) {
        for (Descarga descarga : pendientes()) {
            if (variante != null && !variante.equals(descarga.variante)) continue;
            descarga.cancelada = true;
            finalizar(context.getApplicationContext(), descarga, "Descarga cancelada.");
        }
    }

    private static String tarea(String variante) {
        return "descarga:" + variante;
    }

    private static File archivo(Context context, String nombre) {
        return new File(context.getNoBackupFilesDir(), nombre);
    }

    private static File parcial(Context context, CatalogoModelos.Modelo modelo) {
        return archivo(context, modelo.archivo + ".download");
    }

    private static void publicar(Descarga descarga) {
        Consumer<Descarga> actual = oyente;
        if (actual != null) actual.accept(descarga);
    }

    private static void finalizar(Context context, Descarga descarga, String error) {
        List<Espera> esperas;
        synchronized (DescargasModelos.class) {
            // Una descarga cancelada ya se retiró; puede haber otra nueva con la misma variante.
            if (COLA.get(descarga.variante) != descarga) return;
            COLA.remove(descarga.variante);
            esperas = new ArrayList<>(descarga.esperas);
            descarga.esperas.clear();
        }
        descarga.terminada = true;
        descarga.error = error;
        SegundoPlanoService.terminar(context, tarea(descarga.variante));
        publicar(descarga);
        for (Espera espera : esperas) espera.terminar(error);
    }

    private static void ejecutar(Context context, Descarga descarga) {
        if (descarga.cancelada) return;
        descarga.activa = true;
        progreso(context, descarga, descarga.bytes);
        String failure = null;
        CatalogoModelos.Modelo model = descarga.modelo;
        File temp = parcial(context, model);
        try {
            for (int attempt = 1; ; attempt++) {
                try {
                    fetch(context, descarga, temp);
                    break;
                } catch (IOException error) {
                    if (descarga.cancelada || attempt >= 5) throw error;
                    android.util.Log.w("NativeModel", "Reintentando la descarga", error);
                    Thread.sleep(3000L * attempt);
                }
            }
            SegundoPlanoService.actualizar(context, tarea(descarga.variante), "Verificando " + model.nombre, -1);
            if (!model.sha256.equals(sha256(temp))) {
                borrar(temp);
                throw new IOException("El modelo descargado no coincide con la versión esperada.");
            }
            if (!temp.renameTo(archivo(context, model.archivo))) throw new IOException("No se pudo guardar el modelo.");
            if (model.archivo.startsWith("npu-")) borrar(archivo(context, NativeModelPlugin.NPU_EN_CURSO));
        } catch (IOException | NoSuchAlgorithmException | RuntimeException error) {
            failure = error.getMessage();
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            failure = "Descarga interrumpida.";
        }
        if (descarga.cancelada) return;
        SegundoPlanoService.avisar(context, tarea(descarga.variante),
            failure == null ? "Modelo descargado" : "No se pudo descargar el modelo",
            failure == null ? model.nombre : model.nombre + ": " + failure);
        finalizar(context, descarga, failure);
    }

    private static void progreso(Context context, Descarga descarga, long bytes) {
        descarga.bytes = bytes;
        if (descarga.cancelada) return;
        publicar(descarga);
        int porcentaje = (int) (bytes * 100 / descarga.modelo.bytes);
        if (porcentaje == descarga.porcentajeAvisado) return;
        descarga.porcentajeAvisado = porcentaje;
        SegundoPlanoService.actualizar(context, tarea(descarga.variante),
            "Descargando " + descarga.modelo.nombre, porcentaje);
    }

    /** Descarga lo que falte del archivo; lo ya recibido se conserva si se corta la conexión. */
    private static void fetch(Context context, Descarga descarga, File temp) throws IOException {
        CatalogoModelos.Modelo model = descarga.modelo;
        long offset = temp.isFile() ? temp.length() : 0;
        if (offset == model.bytes) return;
        if (offset > model.bytes) offset = 0;
        if (temp.getParentFile().getUsableSpace() < model.bytes - offset + MARGEN_LIBRE) {
            throw new IOException("No hay espacio libre suficiente en el teléfono.");
        }
        HttpURLConnection connection = (HttpURLConnection) new URL(model.url).openConnection();
        try {
            connection.setConnectTimeout(30000);
            connection.setReadTimeout(30000);
            connection.setInstanceFollowRedirects(true);
            if (offset > 0) connection.setRequestProperty("Range", "bytes=" + offset + "-");
            int code = connection.getResponseCode();
            if (code == HttpURLConnection.HTTP_OK) offset = 0;
            else if (code != HttpURLConnection.HTTP_PARTIAL) {
                throw new IOException("El servidor devolvió HTTP " + code);
            }
            long total = offset;
            long lastProgress = offset;
            try (InputStream input = new BufferedInputStream(connection.getInputStream());
                 FileOutputStream output = new FileOutputStream(temp, offset > 0)) {
                byte[] buffer = new byte[65536];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    if (descarga.cancelada) throw new IOException("Operación cancelada.");
                    total += count;
                    if (total > model.bytes) throw new IOException("El archivo es demasiado grande.");
                    output.write(buffer, 0, count);
                    if (total - lastProgress >= 4 * 1024 * 1024) {
                        progreso(context, descarga, total);
                        lastProgress = total;
                    }
                }
                output.getFD().sync();
            }
            if (total != model.bytes) throw new IOException("La descarga quedó incompleta.");
        } finally {
            connection.disconnect();
        }
    }

    private static String sha256(File file) throws IOException, NoSuchAlgorithmException {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream input = new FileInputStream(file)) {
            byte[] buffer = new byte[1 << 20];
            int count;
            while ((count = input.read(buffer)) != -1) digest.update(buffer, 0, count);
        }
        StringBuilder hash = new StringBuilder();
        for (byte value : digest.digest()) hash.append(String.format("%02x", value & 0xff));
        return hash.toString();
    }

    static void borrar(File temp) {
        if (temp.exists() && !temp.delete()) {
            android.util.Log.w("NativeModel", "No se pudo borrar el archivo incompleto.");
        }
    }
}
