package com.examinator.mobile;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.HashSet;
import java.util.Map;
import java.util.Queue;
import java.util.Set;

@CapacitorPlugin(name = "LanDiscovery")
public class LanDiscoveryPlugin extends Plugin {
    private NsdManager nsdManager;
    private NsdManager.DiscoveryListener discoveryListener;
    private final Queue<NsdServiceInfo> pendingResolves = new ArrayDeque<>();
    private final Set<String> discoveredNames = new HashSet<>();
    private boolean resolving;

    @PluginMethod
    public void startDiscovery(PluginCall call) {
        if (discoveryListener != null) {
            call.resolve();
            return;
        }

        nsdManager = (NsdManager) getContext().getSystemService(Context.NSD_SERVICE);
        if (nsdManager == null) {
            call.reject("Android no permite descubrir servicios en esta red.");
            return;
        }

        discoveryListener = new NsdManager.DiscoveryListener() {
            @Override
            public void onDiscoveryStarted(String serviceType) {}

            @Override
            public void onServiceFound(NsdServiceInfo serviceInfo) {
                String serviceType = serviceInfo.getServiceType();
                if (serviceType == null || !serviceType.contains("_examinator._tcp")) {
                    return;
                }
                synchronized (pendingResolves) {
                    if (discoveredNames.add(serviceInfo.getServiceName())) {
                        pendingResolves.add(serviceInfo);
                    }
                }
                resolveNext();
            }

            @Override
            public void onServiceLost(NsdServiceInfo serviceInfo) {
                synchronized (pendingResolves) {
                    discoveredNames.remove(serviceInfo.getServiceName());
                }
                JSObject event = new JSObject();
                event.put("name", serviceInfo.getServiceName());
                notifyListeners("serverLost", event);
            }

            @Override
            public void onDiscoveryStopped(String serviceType) {}

            @Override
            public void onStartDiscoveryFailed(String serviceType, int errorCode) {
                stopDiscoveryInternal();
                notifyDiscoveryError("No se pudo buscar Examinator en la red.");
            }

            @Override
            public void onStopDiscoveryFailed(String serviceType, int errorCode) {
                stopDiscoveryInternal();
                notifyDiscoveryError("No se pudo detener la búsqueda de Examinator.");
            }
        };

        try {
            nsdManager.discoverServices(
                "_examinator._tcp.",
                NsdManager.PROTOCOL_DNS_SD,
                discoveryListener
            );
            call.resolve();
        } catch (IllegalArgumentException error) {
            discoveryListener = null;
            call.reject("No se pudo iniciar la búsqueda de Examinator.", error);
        }
    }

    @PluginMethod
    public void stopDiscovery(PluginCall call) {
        stopDiscoveryInternal();
        call.resolve();
    }

    private void resolveNext() {
        NsdServiceInfo serviceInfo;
        synchronized (pendingResolves) {
            if (resolving || pendingResolves.isEmpty() || nsdManager == null) {
                return;
            }
            resolving = true;
            serviceInfo = pendingResolves.remove();
        }

        try {
            nsdManager.resolveService(serviceInfo, new NsdManager.ResolveListener() {
                @Override
                public void onResolveFailed(NsdServiceInfo failedInfo, int errorCode) {
                    notifyDiscoveryError(
                        "Se encontró Examinator, pero Android no pudo resolver su dirección en la red."
                    );
                    finishResolve();
                }

                @Override
                public void onServiceResolved(NsdServiceInfo resolvedInfo) {
                    if (resolvedInfo.getHost() == null) {
                        notifyDiscoveryError(
                            "Android encontró Examinator, pero no recibió la dirección de la PC."
                        );
                        finishResolve();
                        return;
                    }
                    JSObject event = new JSObject();
                    event.put("name", resolvedInfo.getServiceName());
                    event.put("host", resolvedInfo.getHost().getHostAddress());
                    event.put("port", resolvedInfo.getPort());
                    Map<String, byte[]> attributes = resolvedInfo.getAttributes();
                    byte[] serverId = attributes == null ? null : attributes.get("serverId");
                    if (serverId == null && attributes != null) {
                        for (Map.Entry<String, byte[]> attribute : attributes.entrySet()) {
                            if ("serverId".equalsIgnoreCase(attribute.getKey())) {
                                serverId = attribute.getValue();
                                break;
                            }
                        }
                    }
                    if (serverId != null) {
                        event.put("serverId", new String(serverId, StandardCharsets.UTF_8));
                    }
                    if (attributes != null) {
                        for (Map.Entry<String, byte[]> attribute : attributes.entrySet()) {
                            if ("scheme".equalsIgnoreCase(attribute.getKey()) && attribute.getValue() != null) {
                                event.put("scheme", new String(attribute.getValue(), StandardCharsets.UTF_8));
                                break;
                            }
                        }
                    }
                    notifyListeners("serverFound", event);
                    finishResolve();
                }
            });
        } catch (IllegalArgumentException error) {
            notifyDiscoveryError(
                "Android no pudo resolver Examinator en la red local."
            );
            finishResolve();
        }
    }

    private void finishResolve() {
        synchronized (pendingResolves) {
            resolving = false;
        }
        resolveNext();
    }

    private void notifyDiscoveryError(String message) {
        JSObject event = new JSObject();
        event.put("message", message);
        notifyListeners("discoveryError", event);
    }

    private void stopDiscoveryInternal() {
        if (nsdManager != null && discoveryListener != null) {
            try {
                nsdManager.stopServiceDiscovery(discoveryListener);
            } catch (IllegalArgumentException ignored) {
                // Discovery may already have stopped after a platform error.
            }
        }
        discoveryListener = null;
        synchronized (pendingResolves) {
            pendingResolves.clear();
            discoveredNames.clear();
            resolving = false;
        }
    }

    @Override
    protected void handleOnDestroy() {
        stopDiscoveryInternal();
        super.handleOnDestroy();
    }
}
