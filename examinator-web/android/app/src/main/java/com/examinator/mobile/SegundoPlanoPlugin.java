package com.examinator.mobile;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "SegundoPlano")
public class SegundoPlanoPlugin extends Plugin {
    // Tareas creadas desde la WebView: mueren con ella.
    private final java.util.Set<String> tareas =
        java.util.Collections.newSetFromMap(new java.util.concurrent.ConcurrentHashMap<>());

    @PluginMethod
    public void actualizar(PluginCall call) {
        String id = call.getString("id", "");
        SegundoPlanoService.pedirPermiso(getActivity());
        tareas.add(id);
        SegundoPlanoService.actualizar(getContext(), id, call.getString("titulo", "Examinator"),
            call.getInt("porcentaje", -1));
        call.resolve();
    }

    @PluginMethod
    public void terminar(PluginCall call) {
        String id = call.getString("id", "");
        tareas.remove(id);
        SegundoPlanoService.terminar(getContext(), id);
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        for (String id : tareas) SegundoPlanoService.terminar(getContext(), id);
        super.handleOnDestroy();
    }
}
