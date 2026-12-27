package com.examinator.mobile;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.provider.Settings;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "SecuritySettings")
public class SecuritySettingsPlugin extends Plugin {
    @PluginMethod
    public void openSecuritySettings(PluginCall call) {
        try {
            getActivity().startActivity(new Intent(Settings.ACTION_SECURITY_SETTINGS));
            call.resolve();
        } catch (ActivityNotFoundException | SecurityException error) {
            call.reject("Android no permitió abrir los ajustes de seguridad.", error);
        }
    }
}
