package com.examinator.mobile;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "SystemAi")
public class SystemAiPlugin extends Plugin {
    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("estado", "unavailable");
        call.resolve(result);
    }

    @PluginMethod
    public void download(PluginCall call) {
        call.reject("El modelo del sistema requiere la versión de Examinator para Android 8 o superior.");
    }

    @PluginMethod
    public void generate(PluginCall call) {
        call.reject("El modelo del sistema requiere la versión de Examinator para Android 8 o superior.");
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        call.resolve();
    }
}
