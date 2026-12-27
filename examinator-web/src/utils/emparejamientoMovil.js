import { guardarDatoOffline, leerDatoOffline } from "./offlineStore.js";

const DURACION_SOLICITUD_MS = 5 * 60 * 1000;
const INTERVALO_ESTADO_MS = 2500;

function esperar(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", cancelar);
      resolve();
    }, ms);
    const cancelar = () => {
      clearTimeout(timer);
      reject(new DOMException("La solicitud fue cancelada.", "AbortError"));
    };
    if (signal?.aborted) {
      cancelar();
      return;
    }
    signal?.addEventListener("abort", cancelar, { once: true });
  });
}

async function fetchConTimeout(url, options = {}, parentSignal) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  const cancelar = () => controller.abort();
  parentSignal?.addEventListener("abort", cancelar, { once: true });
  if (parentSignal?.aborted) controller.abort();
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
    parentSignal?.removeEventListener("abort", cancelar);
  }
}

async function leerRespuesta(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.detail || `El servidor respondió HTTP ${response.status}.`);
  }
  return data;
}

function crearSecreto() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export async function invalidarTokenEmparejado(serverId) {
  if (!serverId) return;
  await guardarDatoOffline(`sincronizacion:token:${serverId}`, null);
  await guardarDatoOffline(`sincronizacion:solicitud:${serverId}`, null);
}

export async function obtenerTokenEmparejado(
  baseUrl,
  serverId,
  { signal, onPending, accountToken = "" } = {},
) {
  if (!serverId) {
    throw new Error("No se pudo identificar el servidor de Examinator.");
  }
  const tokenKey = `sincronizacion:token:${serverId}`;
  const tokenGuardado = await leerDatoOffline(tokenKey, "");
  if (tokenGuardado) return tokenGuardado;

  const requestKey = `sincronizacion:solicitud:${serverId}`;
  const url = String(baseUrl || "").replace(/\/+$/, "");

  while (!signal?.aborted) {
    let solicitud = await leerDatoOffline(requestKey, null);
    if (
      !solicitud?.requestId ||
      !solicitud?.requestSecret ||
      Date.now() - solicitud.createdAt > DURACION_SOLICITUD_MS
    ) {
      const requestSecret = crearSecreto();
      const response = await fetchConTimeout(
        `${url}/api/mobile-sync/pair/request`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(accountToken ? { Authorization: `Bearer ${accountToken}` } : {}),
          },
          body: JSON.stringify({
            deviceName: "Examinator Android",
            requestSecret,
          }),
        },
        signal,
      );
      const result = await leerRespuesta(response);
      if (result.serverId !== serverId) {
        throw new Error("El servidor detectado cambió durante el emparejamiento.");
      }
      if (result.status === "approved" && result.token) {
        await guardarDatoOffline(tokenKey, result.token);
        await guardarDatoOffline(requestKey, null);
        return result.token;
      }
      solicitud = {
        requestId: result.requestId,
        requestSecret,
        createdAt: Date.now(),
      };
      await guardarDatoOffline(requestKey, solicitud);
      if (!accountToken) {
        onPending?.();
      }
    }

    while (!signal?.aborted) {
      const response = await fetchConTimeout(
        `${url}/api/mobile-sync/pair/status/${encodeURIComponent(solicitud.requestId)}`,
        {
          headers: { Authorization: `Bearer ${solicitud.requestSecret}` },
          cache: "no-store",
        },
        signal,
      );
      if (response.status === 404) {
        await guardarDatoOffline(requestKey, null);
        break;
      }
      const result = await leerRespuesta(response);
      if (result.status === "rejected") {
        await guardarDatoOffline(requestKey, null);
        const error = new Error(
          "La solicitud de sincronización fue rechazada en la PC.",
        );
        error.code = "PAIRING_REJECTED";
        throw error;
      }
      if (result.status === "approved") {
        if (!result.token || result.serverId !== serverId) {
          throw new Error("El servidor devolvió datos de emparejamiento inválidos.");
        }
        await guardarDatoOffline(tokenKey, result.token);
        await guardarDatoOffline(requestKey, null);
        return result.token;
      }
      onPending?.();
      await esperar(INTERVALO_ESTADO_MS, signal);
    }
  }

  return "";
}
