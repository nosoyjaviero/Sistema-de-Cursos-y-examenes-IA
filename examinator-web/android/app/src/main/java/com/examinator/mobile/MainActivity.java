package com.examinator.mobile;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LanDiscoveryPlugin.class);
        registerPlugin(SecuritySettingsPlugin.class);
        registerPlugin(SystemAiPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
