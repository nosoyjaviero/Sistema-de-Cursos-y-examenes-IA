package com.examinator.mobile;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(name = "Transcripcion")
public class TranscripcionPlugin extends Plugin {
    @Override
    public void load() {
        Transcripciones.reanudar(getContext());
    }

    @PluginMethod
    public void estado(PluginCall call) {
        try {
            JSArray modelos = new JSArray();
            for (Transcripciones.Modelo modelo : Transcripciones.MODELOS) {
                modelos.put(new JSObject()
                    .put("id", modelo.id)
                    .put("nombre", modelo.nombre)
                    .put("descargado", Transcripciones.descargado(getContext(), modelo)));
            }
            JSObject datos = new JSObject();
            datos.put("trabajos", Transcripciones.resumen(getContext()));
            datos.put("carpeta", Transcripciones.nombreCarpeta(getContext()));
            datos.put("modelos", modelos);
            call.resolve(datos);
        } catch (Exception error) {
            call.reject(error.getMessage(), error);
        }
    }

    @PluginMethod
    public void elegirCarpeta(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "carpetaElegida");
    }

    @ActivityCallback
    private void carpetaElegida(PluginCall call, ActivityResult resultado) {
        if (call == null) return;
        Intent datos = resultado.getData();
        if (resultado.getResultCode() != Activity.RESULT_OK || datos == null || datos.getData() == null) {
            call.resolve();
            return;
        }
        Uri arbol = datos.getData();
        getContext().getContentResolver().takePersistableUriPermission(
            arbol, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        String nombre = nombre(DocumentsContract.buildDocumentUriUsingTree(
            arbol, DocumentsContract.getTreeDocumentId(arbol)), "Carpeta elegida");
        Transcripciones.fijarCarpeta(getContext(), arbol, nombre);
        call.resolve();
    }

    @PluginMethod
    public void elegirArchivos(PluginCall call) {
        SegundoPlanoService.pedirPermiso(getActivity());
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*")
            .putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "audio/*", "video/*", "application/ogg" })
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        startActivityForResult(call, intent, "archivosElegidos");
    }

    @ActivityCallback
    private void archivosElegidos(PluginCall call, ActivityResult resultado) {
        if (call == null) return;
        Intent datos = resultado.getData();
        if (resultado.getResultCode() != Activity.RESULT_OK || datos == null) {
            call.resolve();
            return;
        }
        List<Uri> archivos = new ArrayList<>();
        ClipData varios = datos.getClipData();
        if (varios != null) {
            for (int i = 0; i < varios.getItemCount(); i++) archivos.add(varios.getItemAt(i).getUri());
        } else if (datos.getData() != null) {
            archivos.add(datos.getData());
        }
        try {
            for (Uri uri : archivos) {
                try {
                    getContext().getContentResolver().takePersistableUriPermission(
                        uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                } catch (SecurityException sinPermisoPermanente) {
                    android.util.Log.w("Transcripcion", "Permiso solo mientras la app siga abierta.");
                }
                Transcripciones.agregar(getContext(), uri.toString(), nombre(uri, "audio"),
                    call.getString("modelo", "large-v3-turbo"), call.getString("idioma", "es"),
                    call.getString("servidor", ""));
            }
            call.resolve();
        } catch (Exception error) {
            call.reject(error.getMessage(), error);
        }
    }

    @PluginMethod
    public void descargarModelo(PluginCall call) {
        Transcripciones.Modelo modelo = Transcripciones.modelo(call.getString("modelo", ""));
        if (modelo == null) {
            call.reject("Modelo no válido.");
            return;
        }
        SegundoPlanoService.pedirPermiso(getActivity());
        try {
            Transcripciones.agregar(getContext(), "", "Modelo " + modelo.nombre, modelo.id, "es", "");
            call.resolve();
        } catch (Exception error) {
            call.reject(error.getMessage(), error);
        }
    }

    @PluginMethod
    public void borrarModelo(PluginCall call) {
        try {
            Transcripciones.borrarModelo(getContext(), call.getString("modelo", ""));
            call.resolve();
        } catch (IOException error) {
            call.reject(error.getMessage(), error);
        }
    }

    @PluginMethod
    public void guardar(PluginCall call) {
        try {
            Transcripciones.guardar(getContext(), call.getString("id", ""));
            call.resolve();
        } catch (IOException error) {
            call.reject(error.getMessage(), error);
        }
    }

    @PluginMethod
    public void quitar(PluginCall call) {
        Transcripciones.quitar(getContext(), call.getString("id", ""));
        call.resolve();
    }

    private String nombre(Uri uri, String alternativa) {
        try (Cursor cursor = getContext().getContentResolver().query(
                uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && cursor.getString(0) != null) {
                return cursor.getString(0);
            }
        } catch (RuntimeException error) {
            android.util.Log.w("Transcripcion", "No se pudo leer el nombre.", error);
        }
        return alternativa;
    }
}
