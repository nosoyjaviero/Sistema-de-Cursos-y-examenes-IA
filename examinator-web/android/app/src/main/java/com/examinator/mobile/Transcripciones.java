package com.examinator.mobile;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Cola de transcripciones del proceso: sigue aunque se cierre la actividad.
 * Los trabajos se guardan para reanudarlos si Android mata la aplicación.
 */
final class Transcripciones {
    private static final String PREFERENCIAS = "transcripciones";
    private static final int SEGUNDOS_BLOQUE = 300;
    private static final String[] FINALES = { "listo", "error", "cancelado" };

    static final class Modelo {
        final String id;
        final String nombre;
        final long bytes;
        final String sha256;

        private Modelo(String id, String nombre, long bytes, String sha256) {
            this.id = id;
            this.nombre = nombre;
            this.bytes = bytes;
            this.sha256 = sha256;
        }

        String archivo() {
            return "ggml-" + id + (id.equals("tiny") || id.equals("base") || id.equals("small")
                ? "-q5_1.bin" : "-q5_0.bin");
        }
    }

    static final List<Modelo> MODELOS = Arrays.asList(
        new Modelo("large-v3-turbo", "Large v3 Turbo · 574 MB (recomendado)", 574041195L,
            "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2"),
        new Modelo("medium", "Medium · 539 MB", 539212467L,
            "19fea4b380c3a618ec4723c3eef2eb785ffba0d0538cf43f8f235e7b3b34220f"),
        new Modelo("large-v3", "Large v3 · 1.1 GB (lento)", 1081140203L,
            "d75795ecff3f83b5faa89d1900604ad8c780abd5739fae406de19f23ecd98ad1"),
        new Modelo("small", "Small · 190 MB", 190085487L,
            "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb"),
        new Modelo("base", "Base · 60 MB", 59707625L,
            "422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898"),
        new Modelo("tiny", "Tiny · 32 MB", 32152673L,
            "818710568da3ca15689e31a743197b520007872ff9576237bda97bd1b469c3d7"));

    // Uno para el teléfono y otro para la PC: enviar no espera a la transcripción local.
    private static final ExecutorService LOCAL = Executors.newSingleThreadExecutor();
    private static final ExecutorService REMOTO = Executors.newSingleThreadExecutor();
    private static final Set<String> EN_MARCHA = new HashSet<>();
    private static final Set<String> CANCELADOS = new HashSet<>();
    private static JSONArray trabajos;
    private static volatile String localActual = "";

    private Transcripciones() {}

    private static final class Cancelado extends Exception {}

    private static SharedPreferences preferencias(Context context) {
        return context.getSharedPreferences(PREFERENCIAS, Context.MODE_PRIVATE);
    }

    private static synchronized JSONArray trabajos(Context context) {
        if (trabajos == null) {
            try {
                trabajos = new JSONArray(preferencias(context).getString("trabajos", "[]"));
            } catch (JSONException error) {
                trabajos = new JSONArray();
            }
        }
        return trabajos;
    }

    private static synchronized void persistir(Context context) {
        preferencias(context).edit().putString("trabajos", trabajos(context).toString()).apply();
    }

    private static synchronized JSONObject buscar(Context context, String id) {
        JSONArray lista = trabajos(context);
        for (int i = 0; i < lista.length(); i++) {
            JSONObject trabajo = lista.optJSONObject(i);
            if (trabajo.optString("id").equals(id)) return trabajo;
        }
        return null;
    }

    private static synchronized void cambiar(Context context, String id, String clave, Object valor) {
        JSONObject trabajo = buscar(context, id);
        if (trabajo == null) return;
        try {
            trabajo.put(clave, valor);
        } catch (JSONException error) {
            throw new IllegalStateException(error);
        }
        if (!clave.equals("progreso")) persistir(context);
    }

    /** Copia para la interfaz. */
    static synchronized JSONArray resumen(Context context) throws JSONException {
        return new JSONArray(trabajos(context).toString());
    }

    static String carpeta(Context context) {
        return preferencias(context).getString("carpeta", "");
    }

    static String nombreCarpeta(Context context) {
        return preferencias(context).getString("nombreCarpeta", "");
    }

    static void fijarCarpeta(Context context, Uri arbol, String nombre) {
        preferencias(context).edit()
            .putString("carpeta", arbol.toString())
            .putString("nombreCarpeta", nombre)
            .apply();
    }

    private static File archivoModelo(Context context, Modelo modelo) {
        File carpeta = new File(context.getNoBackupFilesDir(), "whisper");
        if (!carpeta.isDirectory() && !carpeta.mkdirs()) Log.w("Transcripcion", "Sin carpeta de modelos.");
        return new File(carpeta, modelo.archivo());
    }

    static boolean descargado(Context context, Modelo modelo) {
        return archivoModelo(context, modelo).length() == modelo.bytes;
    }

    static Modelo modelo(String id) {
        for (Modelo modelo : MODELOS) {
            if (modelo.id.equals(id)) return modelo;
        }
        return null;
    }

    static void borrarModelo(Context context, String id) throws IOException {
        Modelo modelo = modelo(id);
        if (modelo == null) return;
        if (!localActual.isEmpty()) throw new IOException("Espera a que termine la transcripción en curso.");
        File archivo = archivoModelo(context, modelo);
        if (archivo.exists() && !archivo.delete()) throw new IOException("No se pudo borrar el modelo.");
    }

    /** uri vacía: solo descarga el modelo. servidor vacío: transcribe en el teléfono. */
    static synchronized void agregar(Context context, String uri, String nombre, String modelo,
            String idioma, String servidor) throws JSONException {
        JSONObject trabajo = new JSONObject()
            .put("id", UUID.randomUUID().toString())
            .put("uri", uri)
            .put("nombre", nombre)
            .put("modelo", modelo)
            .put("idioma", idioma)
            .put("servidor", servidor)
            .put("estado", "en_cola")
            .put("progreso", 0)
            .put("texto", "");
        JSONArray anteriores = trabajos(context);
        JSONArray nuevos = new JSONArray().put(trabajo);
        for (int i = 0; i < anteriores.length(); i++) nuevos.put(anteriores.get(i));
        trabajos = nuevos;
        persistir(context);
        encolar(context, trabajo);
    }

    /** Al abrir la app, retoma lo que quedó a medias. */
    static synchronized void reanudar(Context context) {
        JSONArray lista = trabajos(context);
        for (int i = lista.length() - 1; i >= 0; i--) {
            JSONObject trabajo = lista.optJSONObject(i);
            if (!terminado(trabajo)) encolar(context, trabajo);
        }
    }

    private static boolean terminado(JSONObject trabajo) {
        return Arrays.asList(FINALES).contains(trabajo.optString("estado"));
    }

    private static void encolar(Context context, JSONObject trabajo) {
        Context app = context.getApplicationContext();
        String id = trabajo.optString("id");
        if (!EN_MARCHA.add(id)) return;
        boolean remoto = !trabajo.optString("servidor").isEmpty();
        SegundoPlanoService.actualizar(app, tarea(id), "En cola: " + trabajo.optString("nombre"), -1);
        (remoto ? REMOTO : LOCAL).execute(() -> procesar(app, id));
    }

    static synchronized void quitar(Context context, String id) {
        JSONObject trabajo = buscar(context, id);
        if (trabajo == null) return;
        if (EN_MARCHA.contains(id)) {
            CANCELADOS.add(id);
            if (id.equals(localActual)) MotorWhisper.cancelar(true);
        }
        SegundoPlanoService.terminar(context, tarea(id));
        JSONArray lista = trabajos(context);
        for (int i = 0; i < lista.length(); i++) {
            if (lista.optJSONObject(i) == trabajo) {
                lista.remove(i);
                break;
            }
        }
        persistir(context);
        liberarPermiso(context, trabajo.optString("uri"));
    }

    private static synchronized boolean cancelado(String id) {
        return CANCELADOS.contains(id);
    }

    private static void comprobar(String id) throws Cancelado {
        if (cancelado(id)) throw new Cancelado();
    }

    private static String tarea(String id) {
        return "transcripcion:" + id;
    }

    private static void avance(Context context, String id, String estado, int porcentaje) {
        JSONObject trabajo = buscar(context, id);
        if (trabajo == null) return;
        boolean igual = trabajo.optString("estado").equals(estado) && trabajo.optInt("progreso") == porcentaje;
        if (igual) return;
        cambiar(context, id, "progreso", porcentaje);
        cambiar(context, id, "estado", estado);
        String titulo = estado.equals("descargando_modelo") ? "Descargando modelo"
            : estado.equals("subiendo") ? "Enviando a la PC" : "Transcribiendo";
        SegundoPlanoService.actualizar(context, tarea(id), titulo + ": " + trabajo.optString("nombre"),
            porcentaje > 0 ? porcentaje : -1);
    }

    private static void procesar(Context context, String id) {
        JSONObject trabajo = buscar(context, id);
        String error = null;
        String texto = null;
        try {
            comprobar(id);
            if (trabajo == null) return;
            if (!trabajo.optString("servidor").isEmpty()) {
                texto = transcribirEnPC(context, id, trabajo);
            } else {
                MotorWhisper.cargarLibreria();
                MotorWhisper.cancelar(false);
                localActual = id;
                comprobar(id);
                Modelo modelo = modelo(trabajo.optString("modelo"));
                if (modelo == null) throw new IOException("Modelo no disponible en este teléfono.");
                descargar(context, id, modelo);
                texto = trabajo.optString("uri").isEmpty() ? null
                    : transcribirAqui(context, id, trabajo, modelo);
            }
            comprobar(id);
        } catch (Cancelado cancelado) {
            texto = null;
        } catch (OutOfMemoryError sinMemoria) {
            error = "El teléfono no tiene memoria para este modelo. Usa uno más pequeño o la PC.";
        } catch (UnsatisfiedLinkError sinLibreria) {
            error = "Este teléfono no puede transcribir por sí mismo. Usa la opción «PC en la red».";
        } catch (Exception fallo) {
            Log.w("Transcripcion", "Falló " + id, fallo);
            error = fallo.getMessage() == null ? "No se pudo transcribir." : fallo.getMessage();
        } finally {
            if (id.equals(localActual)) localActual = "";
        }
        finalizar(context, id, trabajo, texto, error);
    }

    private static void finalizar(Context context, String id, JSONObject trabajo, String texto, String error) {
        synchronized (Transcripciones.class) {
            EN_MARCHA.remove(id);
            if (CANCELADOS.remove(id)) return;
        }
        if (trabajo == null) return;
        SegundoPlanoService.terminar(context, tarea(id));
        String nombre = trabajo.optString("nombre");
        if (error != null) {
            cambiar(context, id, "error", error);
            cambiar(context, id, "estado", "error");
            SegundoPlanoService.avisar(context, tarea(id), "No se pudo transcribir", nombre + ": " + error);
        } else {
            cambiar(context, id, "progreso", 100);
            if (texto != null) {
                cambiar(context, id, "texto", texto);
                try {
                    guardar(context, id);
                } catch (IOException fallo) {
                    cambiar(context, id, "error", fallo.getMessage());
                }
            }
            cambiar(context, id, "estado", "listo");
            SegundoPlanoService.avisar(context, tarea(id),
                texto == null ? "Modelo descargado" : "Transcripción lista", nombre);
        }
        // El audio ya no hace falta; solo queda el texto.
        if (error == null) liberarPermiso(context, trabajo.optString("uri"));
    }

    /** Escribe el .txt en la carpeta elegida; Android añade un número si ya existe. */
    static void guardar(Context context, String id) throws IOException {
        JSONObject trabajo = buscar(context, id);
        String texto = trabajo == null ? "" : trabajo.optString("texto");
        if (texto.isEmpty()) return;
        if (carpeta(context).isEmpty()) throw new IOException("Elige una carpeta para guardar el .txt.");
        String nombre = trabajo.optString("nombre").replaceFirst("\\.[^.]*$", "")
            .replaceAll("[\\\\/:*?\"<>|]+", "_") + ".txt";
        try {
            Uri arbol = Uri.parse(carpeta(context));
            Uri raiz = DocumentsContract.buildDocumentUriUsingTree(
                arbol, DocumentsContract.getTreeDocumentId(arbol));
            Uri documento = DocumentsContract.createDocument(
                context.getContentResolver(), raiz, "text/plain", nombre);
            if (documento == null) throw new IOException("Android no permitió crear el archivo.");
            try (OutputStream salida = context.getContentResolver().openOutputStream(documento, "wt")) {
                salida.write(texto.getBytes(StandardCharsets.UTF_8));
            }
            try (Cursor creado = context.getContentResolver().query(documento,
                    new String[] { DocumentsContract.Document.COLUMN_DISPLAY_NAME }, null, null, null)) {
                if (creado != null && creado.moveToFirst()) nombre = creado.getString(0);
            }
        } catch (SecurityException | IllegalArgumentException | IOException error) {
            throw new IOException("No se pudo guardar en la carpeta. Vuelve a elegirla.", error);
        }
        cambiar(context, id, "guardado", nombre);
        cambiar(context, id, "error", "");
    }

    private static void liberarPermiso(Context context, String uri) {
        if (uri.isEmpty()) return;
        synchronized (Transcripciones.class) {
            JSONArray lista = trabajos(context);
            for (int i = 0; i < lista.length(); i++) {
                JSONObject otro = lista.optJSONObject(i);
                if (otro.optString("uri").equals(uri) && !terminado(otro)) return;
            }
        }
        try {
            context.getContentResolver().releasePersistableUriPermission(
                Uri.parse(uri), Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (SecurityException ignorado) {
            // El proveedor no concedió un permiso permanente.
        }
    }

    /** Reanuda la descarga desde lo ya recibido y comprueba la integridad. */
    private static void descargar(Context context, String id, Modelo modelo) throws Exception {
        if (descargado(context, modelo)) return;
        File destino = archivoModelo(context, modelo);
        File parcial = new File(destino.getPath() + ".download");
        if (parcial.length() > modelo.bytes && !parcial.delete()) {
            throw new IOException("No se pudo reiniciar la descarga.");
        }
        for (int intento = 1; parcial.length() < modelo.bytes; intento++) {
            long recibido = parcial.length();
            if (destino.getParentFile().getUsableSpace() < modelo.bytes - recibido + (200L << 20)) {
                throw new IOException("No hay espacio libre suficiente en el teléfono.");
            }
            HttpURLConnection conexion = (HttpURLConnection) new URL(
                "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/" + modelo.archivo()).openConnection();
            try {
                conexion.setConnectTimeout(30000);
                conexion.setReadTimeout(30000);
                if (recibido > 0) conexion.setRequestProperty("Range", "bytes=" + recibido + "-");
                int codigo = conexion.getResponseCode();
                if (codigo == HttpURLConnection.HTTP_OK) recibido = 0;
                else if (codigo != HttpURLConnection.HTTP_PARTIAL) {
                    throw new IOException("La descarga devolvió HTTP " + codigo);
                }
                try (InputStream entrada = conexion.getInputStream();
                     FileOutputStream salida = new FileOutputStream(parcial, recibido > 0)) {
                    byte[] buffer = new byte[65536];
                    int leidos;
                    while ((leidos = entrada.read(buffer)) != -1) {
                        comprobar(id);
                        salida.write(buffer, 0, leidos);
                        recibido += leidos;
                        avance(context, id, "descargando_modelo", (int) (recibido * 100 / modelo.bytes));
                    }
                }
            } catch (IOException error) {
                if (intento >= 5) throw new IOException("No se pudo descargar el modelo. Revisa internet.", error);
                Thread.sleep(3000L * intento);
            } finally {
                conexion.disconnect();
            }
        }
        MessageDigest resumen = MessageDigest.getInstance("SHA-256");
        try (InputStream entrada = new FileInputStream(parcial)) {
            byte[] buffer = new byte[1 << 20];
            int leidos;
            while ((leidos = entrada.read(buffer)) != -1) resumen.update(buffer, 0, leidos);
        }
        StringBuilder hash = new StringBuilder();
        for (byte valor : resumen.digest()) hash.append(String.format("%02x", valor & 0xff));
        if (!hash.toString().equals(modelo.sha256)) {
            if (!parcial.delete()) Log.w("Transcripcion", "No se pudo borrar la descarga dañada.");
            throw new IOException("El modelo descargado está dañado. Inténtalo de nuevo.");
        }
        if (!parcial.renameTo(destino)) throw new IOException("No se pudo guardar el modelo.");
    }

    private static String transcribirAqui(Context context, String id, JSONObject trabajo, Modelo modelo)
            throws Exception {
        avance(context, id, "cargando_modelo", 0);
        long motor = MotorWhisper.abrir(archivoModelo(context, modelo).getPath(),
            context.getApplicationInfo().nativeLibraryDir);
        if (motor == 0) throw new IOException("No se pudo cargar el modelo. Prueba uno más pequeño.");
        try {
            avance(context, id, "transcribiendo", 0);
            String idioma = trabajo.optString("idioma", "auto");
            int hilos = Math.max(2, Math.min(6, Runtime.getRuntime().availableProcessors() - 2));
            StringBuilder texto = new StringBuilder();
            int[] porcentaje = { 0, 0 }; // inicio del bloque actual y posición leída
            BloquesAudio bloques = new BloquesAudio(SEGUNDOS_BLOQUE, 30, (muestras, cantidad) -> {
                comprobar(id);
                int desde = porcentaje[0];
                int hasta = porcentaje[1];
                Thread vigilante = new Thread(() -> {
                    while (!Thread.currentThread().isInterrupted()) {
                        int total = desde + (hasta - desde) * MotorWhisper.progreso() / 100;
                        avance(context, id, "transcribiendo", Math.min(99, total));
                        try {
                            Thread.sleep(1000);
                        } catch (InterruptedException fin) {
                            return;
                        }
                    }
                });
                vigilante.start();
                byte[] parte;
                try {
                    parte = MotorWhisper.transcribir(motor, muestras, cantidad, idioma, hilos);
                } finally {
                    vigilante.interrupt();
                    vigilante.join();
                }
                comprobar(id);
                if (parte == null) throw new IOException("Whisper no pudo procesar el audio.");
                texto.append(new String(parte, StandardCharsets.UTF_8));
                porcentaje[0] = hasta;
            });
            DecodificadorAudio.decodificar(context, Uri.parse(trabajo.optString("uri")), bloques, posicion -> {
                comprobar(id);
                porcentaje[1] = Math.max(porcentaje[1], Math.min(100, posicion));
            });
            porcentaje[1] = 100;
            bloques.terminar();
            return texto.toString().trim();
        } finally {
            MotorWhisper.cerrar(motor);
        }
    }

    private static JSONObject responder(HttpURLConnection conexion) throws Exception {
        int codigo = conexion.getResponseCode();
        InputStream flujo = codigo < 400 ? conexion.getInputStream() : conexion.getErrorStream();
        ByteArrayOutputStream cuerpo = new ByteArrayOutputStream();
        if (flujo != null) {
            try (InputStream entrada = flujo) {
                byte[] buffer = new byte[8192];
                int leidos;
                while ((leidos = entrada.read(buffer)) != -1) cuerpo.write(buffer, 0, leidos);
            }
        }
        JSONObject datos;
        try {
            datos = new JSONObject(cuerpo.toString("UTF-8"));
        } catch (JSONException error) {
            datos = new JSONObject();
        }
        if (codigo >= 400) {
            throw new IllegalStateException(datos.optString("error", "La PC respondió " + codigo));
        }
        return datos;
    }

    private static HttpURLConnection conectar(String url) throws IOException {
        HttpURLConnection conexion = (HttpURLConnection) new URL(url).openConnection();
        conexion.setConnectTimeout(15000);
        conexion.setReadTimeout(60000);
        return conexion;
    }

    private static String subir(Context context, String id, JSONObject trabajo) throws Exception {
        Uri uri = Uri.parse(trabajo.optString("uri"));
        long total;
        try (android.content.res.AssetFileDescriptor archivo =
                 context.getContentResolver().openAssetFileDescriptor(uri, "r")) {
            total = archivo.getLength();
        }
        String url = trabajo.optString("servidor") + "/api/transcripcion?nombre="
            + Uri.encode(trabajo.optString("nombre")) + "&modelo=" + Uri.encode(trabajo.optString("modelo"))
            + "&idioma=" + Uri.encode(trabajo.optString("idioma"));
        // El servidor necesita el tamaño; si el proveedor no lo da, se copia primero.
        File copia = null;
        try {
            if (total <= 0) {
                copia = File.createTempFile("envio", null, context.getCacheDir());
                try (InputStream entrada = context.getContentResolver().openInputStream(uri);
                     OutputStream salida = new FileOutputStream(copia)) {
                    byte[] buffer = new byte[65536];
                    int leidos;
                    while ((leidos = entrada.read(buffer)) != -1) salida.write(buffer, 0, leidos);
                }
                total = copia.length();
            }
            HttpURLConnection conexion = conectar(url);
            try (InputStream entrada = copia != null ? new FileInputStream(copia)
                     : context.getContentResolver().openInputStream(uri)) {
                conexion.setRequestMethod("POST");
                conexion.setDoOutput(true);
                conexion.setRequestProperty("Content-Type", "application/octet-stream");
                conexion.setFixedLengthStreamingMode(total);
                try (OutputStream salida = conexion.getOutputStream()) {
                    byte[] buffer = new byte[65536];
                    long enviados = 0;
                    int leidos;
                    while ((leidos = entrada.read(buffer)) != -1) {
                        comprobar(id);
                        salida.write(buffer, 0, leidos);
                        enviados += leidos;
                        avance(context, id, "subiendo", (int) (enviados * 100 / total));
                    }
                }
                return responder(conexion).getString("id");
            } finally {
                conexion.disconnect();
            }
        } finally {
            if (copia != null && !copia.delete()) Log.w("Transcripcion", "Quedó una copia temporal.");
        }
    }

    /** La PC sigue trabajando aunque se corte la red: se vuelve a preguntar. */
    private static String transcribirEnPC(Context context, String id, JSONObject trabajo) throws Exception {
        String remoto = trabajo.optString("remoto");
        if (remoto.isEmpty()) {
            avance(context, id, "subiendo", 0);
            try {
                remoto = subir(context, id, trabajo);
            } catch (IOException error) {
                throw new IOException("No se pudo enviar a la PC. Comprueba que el servidor siga abierto.", error);
            }
            cambiar(context, id, "remoto", remoto);
        }
        String url = trabajo.optString("servidor") + "/api/transcripcion/" + remoto;
        long ultimaRespuesta = System.currentTimeMillis();
        while (true) {
            if (cancelado(id)) {
                HttpURLConnection conexion = conectar(url);
                try {
                    conexion.setRequestMethod("DELETE");
                    conexion.getResponseCode();
                } finally {
                    conexion.disconnect();
                }
                throw new Cancelado();
            }
            HttpURLConnection conexion = conectar(url);
            try {
                JSONObject datos = responder(conexion);
                ultimaRespuesta = System.currentTimeMillis();
                String estado = datos.getString("estado");
                if (estado.equals("listo")) return datos.optString("texto");
                if (estado.equals("error")) throw new IllegalStateException(datos.optString("error"));
                if (estado.equals("cancelado")) throw new IllegalStateException("La PC canceló el trabajo.");
                avance(context, id, estado, datos.optInt("progreso"));
            } catch (IOException error) {
                if (System.currentTimeMillis() - ultimaRespuesta > 30 * 60 * 1000L) {
                    throw new IOException("La PC lleva 30 minutos sin responder.", error);
                }
            } finally {
                conexion.disconnect();
            }
            Thread.sleep(2000);
        }
    }
}
