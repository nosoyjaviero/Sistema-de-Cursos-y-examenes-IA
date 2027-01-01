package com.examinator.mobile;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/**
 * Modelos descargables, definidos en assets/modelos.json (lo usa también instalar-en-dispositivo.ps1).
 * Cada URL apunta a una revisión fija y se verifica con SHA-256.
 */
final class CatalogoModelos {
    static final class Modelo {
        final String archivo;
        final String nombre;
        final String url;
        final long bytes;
        final String sha256;

        private Modelo(JSONObject json) throws JSONException {
            archivo = json.getString("archivo");
            nombre = json.getString("nombre");
            url = "https://huggingface.co/" + json.getString("repositorio") + "/resolve/" +
                json.getString("revision") + "/" + json.getString("remoto");
            bytes = json.getLong("bytes");
            sha256 = json.getString("sha256");
        }
    }

    private final JSONObject catalog;

    CatalogoModelos(Context context) {
        try (InputStream input = context.getAssets().open("modelos.json")) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) != -1) bytes.write(buffer, 0, count);
            catalog = new JSONObject(new String(bytes.toByteArray(), StandardCharsets.UTF_8));
        } catch (IOException | JSONException error) {
            throw new IllegalStateException("El catálogo de modelos no es válido.", error);
        }
    }

    /** Fabricante de la NPU según el chip, o null si LiteRT no tiene soporte para él. */
    static String fabricanteNpu(String soc) {
        String chip = soc.toUpperCase(Locale.ROOT);
        if (chip.startsWith("S5E9955") || chip.startsWith("S5E9965")) return "Samsung";
        if (chip.matches("SM8(550|650|750|850).*")) return "Qualcomm";
        if (chip.startsWith("MT69")) return "MediaTek";
        if (chip.startsWith("TENSOR")) return "GoogleTensor";
        return null;
    }

    /** Modelo general ("potente", "gpu" o "ligero"); null si no existe. */
    Modelo general(String variant) {
        JSONObject model = catalog.optJSONObject(variant);
        try {
            return model == null ? null : new Modelo(model);
        } catch (JSONException error) {
            throw new IllegalStateException("El catálogo de modelos no es válido.", error);
        }
    }

    /** Modelo NPU publicado sin registro para este chip; null si solo se puede importar. */
    Modelo npu(String soc) {
        String chip = soc.toUpperCase(Locale.ROOT);
        try {
            JSONArray models = catalog.getJSONArray("npu");
            for (int i = 0; i < models.length(); i++) {
                JSONObject model = models.getJSONObject(i);
                if (chip.matches(model.getString("soc"))) return new Modelo(model);
            }
            return null;
        } catch (JSONException error) {
            throw new IllegalStateException("El catálogo de modelos no es válido.", error);
        }
    }
}
