package com.examinator.mobile;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Handler;
import android.os.Looper;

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
    private WifiManager.MulticastLock multicastLock;
    private final Queue<NsdServiceInfo> pendingResolves = new ArrayDeque<>();
    private final Set<String> discoveredNames = new HashSet<>();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private Runnable pendingRestart;
    private boolean resolving;
    private boolean stopping;
    private boolean wantDiscovery;

    @PluginMethod
    public void startDiscovery(PluginCall call) {
        wantDiscovery = true;
        if (pendingRestart != null) {
            mainHandler.removeCallbacks(pendingRestart);
            pendingRestart = null;
        }
        if (discoveryListener != null && !stopping) {
            call.resolve();
            return;
        }

        nsdManager = (NsdManager) getContext().getSystemService(Context.NSD_SERVICE);
        if (nsdManager == null) {
            call.reject("Android no permite descubrir servicios en esta red.");
            return;
        }

        if (stopping) {
            scheduleStartRetry(250);
            call.resolve();
            return;
        }

        beginDiscovery(call);
    }

    private void scheduleStartRetry(long delayMs) {
        if (pendingRestart != null) {
            mainHandler.removeCallbacks(pendingRestart);
        }
        pendingRestart = () -> {
            pendingRestart = null;
            if (wantDiscovery && discoveryListener == null && !stopping && nsdManager != null) {
                beginDiscovery(null);
            }
        };
        mainHandler.postDelayed(pendingRestart, delayMs);
    }

    private void acquireMulticastLock() {
        try {
            if (multicastLock == null) {
                WifiManager wifi = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wifi != null) {
                    multicastLock = wifi.createMulticastLock("ExaminatorLanDiscovery");
                    multicastLock.setReferenceCounted(false);
                }
            }
            if (multicastLock != null && !multicastLock.isHeld()) {
                multicastLock.acquire();
            }
        } catch (RuntimeException ignored) {
            // Continue with NsdManager even if MulticastLock cannot be acquired.
        }
    }

    private void releaseMulticastLock() {
        try {
            if (multicastLock != null && multicastLock.isHeld()) {
                multicastLock.release();
            }
        } catch (RuntimeException ignored) {
            // Ignore already-released lock.
        }
    }

    private void beginDiscovery(PluginCall call) {
        acquireMulticastLock();
        final NsdManager.DiscoveryListener listener = new NsdManager.DiscoveryListener() {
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
            public void onDiscoveryStopped(String serviceType) {
                boolean wasStopping = stopping;
                if (discoveryListener == this) {
                    discoveryListener = null;
                }
                stopping = false;
                if (wasStopping && wantDiscovery) {
                    scheduleStartRetry(100);
                }
            }

            @Override
            public void onStartDiscoveryFailed(String serviceType, int errorCode) {
                if (discoveryListener == this) {
                    discoveryListener = null;
                }
                stopping = false;
                releaseMulticastLock();
                if (errorCode == NsdManager.FAILURE_ALREADY_ACTIVE && wantDiscovery) {
                    scheduleStartRetry(400);
                    return;
                }
                notifyDiscoveryError("No se pudo buscar Examinator en la red.");
            }

            @Override
            public void onStopDiscoveryFailed(String serviceType, int errorCode) {
                boolean expectedStop = stopping;
                if (discoveryListener == this) {
                    discoveryListener = null;
                }
                stopping = false;
                releaseMulticastLock();
                if (!expectedStop) {
                    notifyDiscoveryError("No se pudo detener la búsqueda de Examinator.");
                } else if (wantDiscovery) {
                    scheduleStartRetry(250);
                }
            }
        };

        discoveryListener = listener;
        try {
            nsdManager.discoverServices(
                "_examinator._tcp.",
                NsdManager.PROTOCOL_DNS_SD,
                listener
            );
            if (call != null) {
                call.resolve();
            }
        } catch (IllegalArgumentException error) {
            discoveryListener = null;
            releaseMulticastLock();
            if (call != null) {
                call.reject("No se pudo iniciar la búsqueda de Examinator.", error);
            } else {
                notifyDiscoveryError("No se pudo iniciar la búsqueda de Examinator.");
            }
        }
    }

    @PluginMethod
    public void stopDiscovery(PluginCall call) {
        wantDiscovery = false;
        if (pendingRestart != null) {
            mainHandler.removeCallbacks(pendingRestart);
            pendingRestart = null;
        }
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
                    synchronized (pendingResolves) {
                        discoveredNames.remove(failedInfo.getServiceName());
                    }
                    if (errorCode != NsdManager.FAILURE_ALREADY_ACTIVE) {
                        notifyDiscoveryError(
                            "Se encontró Examinator, pero Android no pudo resolver su dirección en la red."
                        );
                    }
                    finishResolve();
                }

                @Override
                public void onServiceResolved(NsdServiceInfo resolvedInfo) {
                    if (resolvedInfo.getHost() == null) {
                        synchronized (pendingResolves) {
                            discoveredNames.remove(resolvedInfo.getServiceName());
                        }
                        notifyDiscoveryError(
                            "Android encontró Examinator, pero no recibió la dirección de la PC."
                        );
                        finishResolve();
                        return;
                    }
                    String hostAddress = resolvedInfo.getHost().getHostAddress();
                    if (hostAddress != null) {
                        int zoneIndex = hostAddress.indexOf('%');
                        if (zoneIndex > 0) {
                            hostAddress = hostAddress.substring(0, zoneIndex);
                        }
                    }
                    JSObject event = new JSObject();
                    event.put("name", resolvedInfo.getServiceName());
                    event.put("host", hostAddress);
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
                            if (attribute.getValue() == null) continue;
                            for (String key : new String[] { "scheme", "equipo", "rol" }) {
                                if (key.equalsIgnoreCase(attribute.getKey())) {
                                    event.put(key, new String(attribute.getValue(), StandardCharsets.UTF_8));
                                }
                            }
                        }
                    }
                    notifyListeners("serverFound", event);
                    finishResolve();
                }
            });
        } catch (IllegalArgumentException error) {
            synchronized (pendingResolves) {
                discoveredNames.remove(serviceInfo.getServiceName());
            }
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
            stopping = true;
            try {
                nsdManager.stopServiceDiscovery(discoveryListener);
            } catch (IllegalArgumentException ignored) {
                discoveryListener = null;
                stopping = false;
            }
        }
        releaseMulticastLock();
        synchronized (pendingResolves) {
            pendingResolves.clear();
            discoveredNames.clear();
            resolving = false;
        }
    }

    @Override
    protected void handleOnDestroy() {
        wantDiscovery = false;
        if (pendingRestart != null) {
            mainHandler.removeCallbacks(pendingRestart);
            pendingRestart = null;
        }
        stopDiscoveryInternal();
        super.handleOnDestroy();
    }
}
