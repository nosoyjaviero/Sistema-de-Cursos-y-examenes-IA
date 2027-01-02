package com.examinator.mobile;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LanDiscoveryPlugin.class);
        registerPlugin(SecuritySettingsPlugin.class);
        registerPlugin(SystemAiPlugin.class);
        registerPlugin(NativeModelPlugin.class);
        registerPlugin(SegundoPlanoPlugin.class);
        registerPlugin(TranscripcionPlugin.class);
        super.onCreate(savedInstanceState);
        getBridge().getWebView().getSettings().setSupportZoom(true);
        getBridge().getWebView().getSettings().setBuiltInZoomControls(true);
        getBridge().getWebView().getSettings().setDisplayZoomControls(false);
    }

    /** «Atrás» con una descarga o sincronización en marcha minimiza en lugar de cerrar. */
    @Override
    public void finish() {
        if (SegundoPlanoService.hayTareas()) moveTaskToBack(true);
        else super.finish();
    }
}
