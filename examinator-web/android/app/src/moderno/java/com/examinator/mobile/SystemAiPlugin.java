package com.examinator.mobile;

import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.common.util.concurrent.FutureCallback;
import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.mlkit.genai.common.DownloadCallback;
import com.google.mlkit.genai.common.FeatureStatus;
import com.google.mlkit.genai.prompt.Content;
import com.google.mlkit.genai.prompt.GenerateContentRequest;
import com.google.mlkit.genai.prompt.GenerateContentResponse;
import com.google.mlkit.genai.prompt.Generation;
import com.google.mlkit.genai.prompt.TextPart;
import com.google.mlkit.genai.prompt.java.GenerativeModelFutures;

import org.json.JSONException;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@CapacitorPlugin(name = "SystemAi")
public class SystemAiPlugin extends Plugin {
    private GenerativeModelFutures model;
    private final Map<String, ListenableFuture<GenerateContentResponse>> active = new ConcurrentHashMap<>();

    private synchronized GenerativeModelFutures model() {
        if (model == null) {
            model = GenerativeModelFutures.from(Generation.INSTANCE.getClient());
        }
        return model;
    }

    @PluginMethod
    public void status(PluginCall call) {
        ListenableFuture<Integer> future;
        try {
            future = model().checkStatus();
        } catch (RuntimeException error) {
            call.reject("No se pudo consultar la IA del sistema: " + error.getMessage(), error);
            return;
        }
        Futures.addCallback(future, new FutureCallback<Integer>() {
            @Override
            public void onSuccess(Integer value) {
                String state;
                switch (value) {
                    case FeatureStatus.AVAILABLE: state = "available"; break;
                    case FeatureStatus.DOWNLOADABLE: state = "downloadable"; break;
                    case FeatureStatus.DOWNLOADING: state = "downloading"; break;
                    case FeatureStatus.UNAVAILABLE: state = "unavailable"; break;
                    default:
                        call.reject("Android devolvió un estado de IA desconocido.");
                        return;
                }
                JSObject result = new JSObject();
                result.put("estado", state);
                call.resolve(result);
            }

            @Override
            public void onFailure(@NonNull Throwable error) {
                call.reject("No se pudo consultar la IA del sistema: " + error.getMessage());
            }
        }, ContextCompat.getMainExecutor(getContext()));
    }

    @PluginMethod
    public void download(PluginCall call) {
        ListenableFuture<Void> future;
        try {
            future = model().download(new DownloadCallback() {
                @Override
                public void onDownloadProgress(long bytes) {
                    JSObject progress = new JSObject();
                    progress.put("bytes", bytes);
                    notifyListeners("downloadProgress", progress);
                }
            });
        } catch (RuntimeException error) {
            call.reject("No se pudo descargar la IA del sistema: " + error.getMessage(), error);
            return;
        }
        Futures.addCallback(future, new FutureCallback<Void>() {
            @Override
            public void onSuccess(Void unused) {
                call.resolve();
            }

            @Override
            public void onFailure(@NonNull Throwable error) {
                call.reject("No se pudo descargar la IA del sistema: " + error.getMessage());
            }
        }, ContextCompat.getMainExecutor(getContext()));
    }

    @PluginMethod
    public void generate(PluginCall call) {
        String id = call.getString("id");
        JSArray input = call.getArray("mensajes");
        if (id == null || id.isEmpty() || input == null || input.length() == 0) {
            call.reject("Faltan los mensajes para la IA del sistema.");
            return;
        }
        List<Content> messages = new ArrayList<>();
        try {
            for (int i = 0; i < input.length(); i++) {
                JSObject entry = JSObject.fromJSONObject(input.getJSONObject(i));
                String role = entry.getString("role");
                String text = entry.getString("content");
                if (text == null || text.trim().isEmpty() || !("user".equals(role) || "assistant".equals(role))) {
                    call.reject("El historial enviado a la IA del sistema no es válido.");
                    return;
                }
                messages.add(new Content.Builder()
                    .role("user".equals(role) ? Content.Role.USER : Content.Role.MODEL)
                    .addPart(new TextPart(text))
                    .build());
            }
        } catch (JSONException | RuntimeException error) {
            call.reject("No se pudieron leer los mensajes para la IA del sistema.", error);
            return;
        }
        ListenableFuture<GenerateContentResponse> future;
        try {
            GenerateContentRequest.Builder builder = new GenerateContentRequest.Builder(messages);
            builder.setMaxOutputTokens(300);
            builder.setTemperature(0.2f);
            future = model().generateContent(builder.build());
        } catch (RuntimeException error) {
            call.reject("No se pudo iniciar la IA del sistema: " + error.getMessage(), error);
            return;
        }
        active.put(id, future);
        Futures.addCallback(future, new FutureCallback<GenerateContentResponse>() {
            @Override
            public void onSuccess(GenerateContentResponse response) {
                active.remove(id, future);
                String text = response.getCandidates().isEmpty() ? "" : response.getCandidates().get(0).getText();
                if (text.trim().isEmpty()) {
                    call.reject("La IA del sistema no devolvió texto.");
                    return;
                }
                JSObject result = new JSObject();
                result.put("texto", text);
                call.resolve(result);
            }

            @Override
            public void onFailure(@NonNull Throwable error) {
                active.remove(id, future);
                call.reject("La IA del sistema no pudo responder: " + error.getMessage());
            }
        }, ContextCompat.getMainExecutor(getContext()));
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        String id = call.getString("id");
        ListenableFuture<GenerateContentResponse> future = id == null ? null : active.remove(id);
        if (future != null) future.cancel(true);
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        for (ListenableFuture<GenerateContentResponse> future : active.values()) future.cancel(true);
        active.clear();
        if (model != null) model.getGenerativeModel().close();
    }
}
