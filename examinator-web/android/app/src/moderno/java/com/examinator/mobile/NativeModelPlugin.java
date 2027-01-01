package com.examinator.mobile;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.Uri;
import android.os.Build;
import android.system.ErrnoException;
import android.system.Os;
import android.view.WindowManager;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.ai.edge.litertlm.Backend;
import com.google.ai.edge.litertlm.Conversation;
import com.google.ai.edge.litertlm.ConversationConfig;
import com.google.ai.edge.litertlm.Engine;
import com.google.ai.edge.litertlm.EngineConfig;
import com.google.ai.edge.litertlm.Message;

import org.json.JSONException;

import java.io.BufferedInputStream;
import java.io.DataInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "NativeModel")
public class NativeModelPlugin extends Plugin {
    private static final String IMPORTADO = "npu-importado.litertlm";
    // Si la app se cierra mientras la NPU carga un modelo, no se vuelve a intentar solo.
    static final String NPU_EN_CURSO = "npu-en-curso";
    private static final int MAX_TOKENS_RESPUESTA = 1536;
    private CatalogoModelos catalog;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean busy = new AtomicBoolean();
    private final AtomicBoolean cancelled = new AtomicBoolean();
    private final Object conversationLock = new Object();
    private Conversation activeConversation;
    // Cargar un modelo de varios GB tarda mucho: se reutiliza entre respuestas.
    private Engine engine;
    private String engineKey;

    private static final class Intento {
        final File archivo;
        final String backend;

        Intento(File archivo, String backend) {
            this.archivo = archivo;
            this.backend = backend;
        }
    }

    private File file(String name) {
        return new File(getContext().getNoBackupFilesDir(), name);
    }

    private static String soc() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? Build.SOC_MODEL : "";
    }

    private boolean arm64() {
        return Arrays.asList(Build.SUPPORTED_ABIS).contains("arm64-v8a");
    }

    private File nativeDir() {
        return new File(getContext().getApplicationInfo().nativeLibraryDir);
    }

    private boolean npuSupported() {
        String vendor = CatalogoModelos.fabricanteNpu(soc());
        return arm64() && vendor != null && new File(nativeDir(), "libLiteRtDispatch_" + vendor + ".so").isFile();
    }

    @Override
    public void load() {
        catalog = new CatalogoModelos(getContext());
        DescargasModelos.escuchar(descarga -> notifyListeners("downloadProgress", descargaJson(descarga)));
    }

    private static JSObject descargaJson(DescargasModelos.Descarga descarga) {
        JSObject result = new JSObject();
        result.put("variante", descarga.variante);
        result.put("nombre", descarga.modelo.nombre);
        result.put("bytes", descarga.bytes);
        result.put("total", descarga.modelo.bytes);
        result.put("activa", descarga.activa);
        result.put("terminado", descarga.terminada);
        if (descarga.error != null) {
            result.put("error", descarga.error);
            result.put("cancelada", descarga.cancelada);
        }
        return result;
    }

    private CatalogoModelos.Modelo model(String variant) {
        if ("npu".equals(variant)) return npuSupported() ? catalog.npu(soc()) : null;
        return variant == null ? null : catalog.general(variant);
    }

    private long ramBytes() {
        ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
        ((ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE)).getMemoryInfo(info);
        return info.totalMem;
    }

    /** Android informa algo menos de la RAM comercial: 12 GB ≈ 11,5 y 6 GB ≈ 5,5. */
    private String recommended() {
        long ram = ramBytes();
        if (ram >= 10_000_000_000L) return "potente";
        return ram >= 5_000_000_000L ? "gpu" : "ligero";
    }

    private File modelFile(String variant) {
        if ("npu".equals(variant)) {
            if (!npuSupported()) return null;
            if (file(IMPORTADO).isFile()) return file(IMPORTADO);
        }
        CatalogoModelos.Modelo model = model(variant);
        if (model == null) return null;
        File target = file(model.archivo);
        return target.isFile() && target.length() == model.bytes ? target : null;
    }

    private boolean begin(PluginCall call) {
        if (!busy.compareAndSet(false, true)) {
            call.reject("El modelo nativo está ocupado.");
            return false;
        }
        cancelled.set(false);
        return true;
    }

    private JSObject variantStatus(String variant) {
        CatalogoModelos.Modelo model = model(variant);
        File installed = modelFile(variant);
        boolean imported = installed != null && IMPORTADO.equals(installed.getName());
        JSObject result = new JSObject();
        result.put("supported", "npu".equals(variant) ? npuSupported() : arm64());
        result.put("available", installed != null);
        result.put("descargable", model != null);
        result.put("nombre", imported ? "Modelo NPU importado" : model == null ? null : model.nombre);
        result.put("bytes", imported ? installed.length() : model == null ? 0 : model.bytes);
        return result;
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("supported", arm64());
        result.put("soc", soc());
        result.put("ramBytes", ramBytes());
        result.put("recomendado", arm64() ? recommended() : null);
        ConnectivityManager network = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
        result.put("redSinLimite", network.getActiveNetwork() != null && !network.isActiveNetworkMetered());
        for (String variant : new String[] { "npu", "potente", "gpu", "ligero" }) {
            result.put(variant, variantStatus(variant));
        }
        JSArray downloads = new JSArray();
        for (DescargasModelos.Descarga descarga : DescargasModelos.pendientes()) {
            downloads.put(descargaJson(descarga));
        }
        result.put("descargas", downloads);
        call.resolve(result);
    }

    private void keepScreenOn(boolean enabled) {
        Activity activity = getActivity();
        if (activity == null) return;
        activity.runOnUiThread(() -> {
            if (enabled) activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
    }

    private void copy(InputStream source, File target, long limit) throws IOException {
        long total = 0;
        try (InputStream input = new BufferedInputStream(source);
             FileOutputStream output = new FileOutputStream(target)) {
            byte[] buffer = new byte[65536];
            int count;
            while ((count = input.read(buffer)) != -1) {
                if (cancelled.get()) throw new IOException("Operación cancelada.");
                total += count;
                if (total > limit) throw new IOException("El archivo es demasiado grande.");
                output.write(buffer, 0, count);
            }
            output.getFD().sync();
        }
    }

    private void deleteTemporary(File temp) {
        DescargasModelos.borrar(temp);
    }

    @PluginMethod
    public void download(PluginCall call) {
        String variant = call.getString("variante");
        CatalogoModelos.Modelo model = model(variant);
        if (model == null) {
            call.reject("No hay un modelo descargable de este tipo para el chip " + soc() + ".");
            return;
        }
        SegundoPlanoService.pedirPermiso(getActivity());
        DescargasModelos.encolar(getContext(), variant, model, error -> {
            if (error == null) call.resolve();
            else call.reject("No se pudo descargar el modelo nativo: " + error);
        });
    }

    /** Para modelos NPU que exigen aceptar una licencia y no se pueden descargar desde la app. */
    @PluginMethod
    public void importModel(PluginCall call) {
        if (!npuSupported()) {
            call.reject("Este teléfono no tiene una NPU compatible.");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        startActivityForResult(call, intent, "importResult");
    }

    @ActivityCallback
    private void importResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        Uri uri = data == null ? null : data.getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            JSObject response = new JSObject();
            response.put("importado", false);
            call.resolve(response);
            return;
        }
        if (!begin(call)) return;
        keepScreenOn(true);
        executor.execute(() -> {
            File temp = file(IMPORTADO + ".download");
            Exception failure = null;
            try {
                closeEngine();
                try (InputStream source = getContext().getContentResolver().openInputStream(uri)) {
                    if (source == null) throw new IOException("No se pudo abrir el archivo.");
                    copy(source, temp, temp.getParentFile().getUsableSpace() - DescargasModelos.MARGEN_LIBRE);
                }
                byte[] header = new byte[8];
                try (DataInputStream input = new DataInputStream(new FileInputStream(temp))) {
                    input.readFully(header);
                }
                if (!"LITERTLM".equals(new String(header, StandardCharsets.US_ASCII))) {
                    throw new IOException("El archivo no es un modelo .litertlm.");
                }
                if (!temp.renameTo(file(IMPORTADO))) throw new IOException("No se pudo guardar el modelo.");
                deleteTemporary(file(NPU_EN_CURSO));
            } catch (IOException | RuntimeException error) {
                failure = error;
            } finally {
                deleteTemporary(temp);
                keepScreenOn(false);
                busy.set(false);
            }
            if (failure == null) {
                JSObject response = new JSObject();
                response.put("importado", true);
                call.resolve(response);
            } else {
                call.reject("No se pudo importar el modelo: " + failure.getMessage(), failure);
            }
        });
    }

    /**
     * LiteRT carga el primer libLiteRtDispatch*.so de la carpeta, así que solo se
     * enlazan las librerías del fabricante de este chip.
     */
    private String npuDirectory() throws IOException, ErrnoException {
        String vendor = CatalogoModelos.fabricanteNpu(soc());
        File directory = new File(getContext().getFilesDir(), "npu-dispatch");
        if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("No se pudo preparar la NPU.");
        // La ruta de las librerías cambia al actualizar la app: se rehacen los enlaces.
        File[] old = directory.listFiles();
        if (old != null) {
            for (File link : old) {
                if (!link.delete()) throw new IOException("No se pudo preparar la NPU.");
            }
        }
        File[] libraries = nativeDir().listFiles();
        if (libraries == null) throw new IOException("No se encontraron las librerías de la NPU.");
        for (File library : libraries) {
            String name = library.getName();
            if (name.equals("libLiteRtDispatch_" + vendor + ".so") ||
                ("Qualcomm".equals(vendor) && name.startsWith("libQnn"))) {
                Os.symlink(library.getAbsolutePath(), new File(directory, name).getAbsolutePath());
            }
        }
        if ("Qualcomm".equals(vendor)) Os.setenv("ADSP_LIBRARY_PATH", nativeDir().getAbsolutePath(), true);
        return directory.getAbsolutePath();
    }

    private synchronized void closeEngine() {
        if (engine == null) return;
        try {
            engine.close();
        } catch (RuntimeException error) {
            android.util.Log.w("NativeModel", "No se pudo cerrar el motor.", error);
        }
        engine = null;
        engineKey = null;
    }

    private synchronized Engine loadEngine(Intento attempt) throws IOException, ErrnoException {
        String key = attempt.backend + ":" + attempt.archivo.getAbsolutePath();
        if (key.equals(engineKey)) return engine;
        closeEngine();
        boolean npu = "NPU".equals(attempt.backend);
        Backend backend;
        if (npu) backend = new Backend.NPU(npuDirectory());
        else if ("GPU".equals(attempt.backend)) backend = new Backend.GPU();
        else backend = new Backend.CPU();
        // Los modelos compilados para NPU traen fijo su tamaño de contexto.
        Integer context = npu ? null : ramBytes() >= 5_000_000_000L ? 4096 : 2048;
        Engine loading = new Engine(new EngineConfig(attempt.archivo.getAbsolutePath(), backend,
            null, null, context, null, getContext().getCacheDir().getAbsolutePath()));
        try {
            loading.initialize();
        } catch (RuntimeException | LinkageError error) {
            try {
                loading.close();
            } catch (RuntimeException closeError) {
                error.addSuppressed(closeError);
            }
            throw error;
        }
        engine = loading;
        engineKey = key;
        return engine;
    }

    private String respond(Intento attempt, List<Message> history, String last)
            throws IOException, ErrnoException {
        Engine loaded = loadEngine(attempt);
        if (cancelled.get()) throw new IllegalStateException("Operación cancelada.");
        ConversationConfig config = new ConversationConfig(null, history,
            Collections.emptyList(), null, true, null, Collections.singletonMap("enable_thinking", false),
            null, false, MAX_TOKENS_RESPUESTA);
        try (Conversation conversation = loaded.createConversation(config)) {
            synchronized (conversationLock) {
                activeConversation = conversation;
            }
            try {
                if (cancelled.get()) throw new IllegalStateException("Operación cancelada.");
                String text = conversation.sendMessage(last).getContents().toString();
                if (cancelled.get()) throw new IllegalStateException("Operación cancelada.");
                if (text.trim().isEmpty()) throw new IllegalStateException("El modelo no devolvió texto.");
                return text;
            } finally {
                synchronized (conversationLock) {
                    activeConversation = null;
                }
            }
        }
    }

    /** NPU y, si falla, el mejor modelo general en GPU y después en CPU. */
    private List<Intento> attempts(String variant) {
        List<Intento> attempts = new ArrayList<>();
        File requested = modelFile(variant);
        if (requested == null) return attempts;
        File general = requested;
        if ("npu".equals(variant)) {
            attempts.add(new Intento(requested, "NPU"));
            general = modelFile("potente");
            if (general == null) general = modelFile("gpu");
        }
        if (general != null) {
            attempts.add(new Intento(general, "GPU"));
            attempts.add(new Intento(general, "CPU"));
        }
        return attempts;
    }

    @PluginMethod
    public void generate(PluginCall call) {
        JSArray input = call.getArray("mensajes");
        if (input == null || input.length() == 0) {
            call.reject("Faltan mensajes para el modelo nativo.");
            return;
        }
        List<Intento> attempts = attempts(call.getString("variante"));
        if (attempts.isEmpty()) {
            call.reject("Descarga el modelo nativo antes de usarlo.");
            return;
        }
        if (!begin(call)) return;
        boolean retryNpu = Boolean.TRUE.equals(call.getBoolean("reintentarNpu", false));
        executor.execute(() -> {
            String resultText = null;
            String backend = null;
            StringBuilder failures = new StringBuilder();
            try {
                List<Message> history = new ArrayList<>();
                String last = null;
                for (int i = 0; i < input.length(); i++) {
                    JSObject entry = JSObject.fromJSONObject(input.getJSONObject(i));
                    String role = entry.getString("role");
                    String text = entry.getString("content");
                    if (text == null || text.trim().isEmpty() ||
                        !("user".equals(role) || "assistant".equals(role))) {
                        throw new IllegalArgumentException("El historial no es válido.");
                    }
                    if (i == input.length() - 1) {
                        if (!"user".equals(role)) throw new IllegalArgumentException("El historial debe terminar con un mensaje del usuario.");
                        last = text;
                    } else {
                        history.add("user".equals(role) ? Message.Companion.user(text) : Message.Companion.model(text));
                    }
                }
                for (Intento attempt : attempts) {
                    if (cancelled.get()) break;
                    boolean npu = "NPU".equals(attempt.backend);
                    File marker = file(NPU_EN_CURSO);
                    if (npu && marker.exists() && !retryNpu) {
                        failures.append("NPU: se omite porque la app se cerró al usarla. Pulsa «Probar» para reintentar.");
                        continue;
                    }
                    try {
                        if (npu && !marker.exists() && !marker.createNewFile()) {
                            throw new IOException("No se pudo preparar la NPU.");
                        }
                        resultText = respond(attempt, history, last);
                        backend = attempt.backend;
                        break;
                    } catch (IOException | ErrnoException | RuntimeException | LinkageError | OutOfMemoryError error) {
                        android.util.Log.w("NativeModel", "Falló " + attempt.backend, error);
                        closeEngine();
                        if (failures.length() > 0) failures.append(" · ");
                        failures.append(attempt.backend).append(": ").append(error.getMessage());
                    } finally {
                        if (npu) deleteTemporary(marker);
                    }
                }
            } catch (JSONException | RuntimeException error) {
                failures.append(error.getMessage());
            } finally {
                busy.set(false);
            }
            if (cancelled.get()) {
                call.reject("Operación cancelada.");
            } else if (resultText == null) {
                call.reject("No se pudo ejecutar el modelo. " + failures);
            } else {
                JSObject result = new JSObject();
                result.put("texto", resultText);
                result.put("backend", backend);
                if (failures.length() > 0) result.put("aviso", failures.toString());
                call.resolve(result);
            }
        });
    }

    private void cancelActive() {
        cancelled.set(true);
        synchronized (conversationLock) {
            if (activeConversation != null) activeConversation.cancelProcess();
        }
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        try {
            cancelActive();
            call.resolve();
        } catch (RuntimeException error) {
            call.reject("No se pudo cancelar el modelo nativo: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        DescargasModelos.cancelar(getContext(), call.getString("variante"));
        call.resolve();
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String variant = call.getString("variante");
        if (!("npu".equals(variant) || "potente".equals(variant) || "gpu".equals(variant) || "ligero".equals(variant))) {
            call.reject("Modelo desconocido.");
            return;
        }
        CatalogoModelos.Modelo model = model(variant);
        if (model != null && DescargasModelos.incluye(model.archivo)) {
            call.reject("Cancela la descarga antes de eliminar el modelo.");
            return;
        }
        if (!begin(call)) return;
        try {
            closeEngine();
            List<String> names = new ArrayList<>();
            if (model != null) {
                names.add(model.archivo);
                names.add(model.archivo + ".download");
            }
            if ("npu".equals(variant)) names.add(IMPORTADO);
            for (String name : names) {
                File target = file(name);
                if (target.exists() && !target.delete()) throw new IOException("No se pudo eliminar " + name + ".");
            }
            call.resolve();
        } catch (IOException error) {
            call.reject(error.getMessage(), error);
        } finally {
            busy.set(false);
        }
    }

    @Override
    protected void handleOnStop() {
        // Libera varios GB de RAM al pasar a segundo plano.
        if (!executor.isShutdown()) executor.execute(this::closeEngine);
    }

    @Override
    protected void handleOnDestroy() {
        cancelActive();
        DescargasModelos.desconectar();
        executor.execute(this::closeEngine);
        executor.shutdown();
    }
}
