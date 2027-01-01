package com.examinator.mobile;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NativeModel")
public class NativeModelPlugin extends Plugin {
    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("available", false);
        result.put("supported", false);
        call.resolve(result);
    }

    @PluginMethod
    public void download(PluginCall call) {
        call.reject("El modelo nativo requiere Android 8 o superior.");
    }

    @PluginMethod
    public void importModel(PluginCall call) {
        call.reject("El modelo nativo requiere Android 8 o superior.");
    }

    @PluginMethod
    public void generate(PluginCall call) {
        call.reject("El modelo nativo requiere Android 8 o superior.");
    }

    @PluginMethod
    public void remove(PluginCall call) {
        call.reject("El modelo nativo requiere Android 8 o superior.");
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        call.resolve();
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        call.resolve();
    }
}
