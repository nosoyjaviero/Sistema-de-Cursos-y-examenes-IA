// const STORAGE_KEY = "examinator_api_base_url";
// const DEFAULT_API_BASE_URL = "https://localhost:8000";

// export function normalizeApiBaseUrl(value) {
//   const input = String(value || "").trim();
//   if (!input) {
//     throw new Error("Escribe la dirección del servidor de Examinator.");
//   }

//   const url = new URL(input.includes("://") ? input : `https://${input}`);
//   if (
//     !["http:", "https:"].includes(url.protocol) ||
//     url.username ||
//     url.password ||
//     url.pathname !== "/" ||
//     url.search ||
//     url.hash
//   ) {
//     throw new Error(
//       "Usa una dirección HTTP o HTTPS con host y puerto, por ejemplo http://192.168.1.20:8000.",
//     );
//   }

//   return url.origin;
// }

// export function exigirHttpsMovil(value) {
//   const url = normalizeApiBaseUrl(value);
//   if (new URL(url).protocol !== "https:") {
//     throw new Error("La sincronización y las cuentas requieren HTTPS. Configura la autoridad local y actualiza el servidor de la PC.");
//   }
//   return url;
// }

// export function exigirHttpsRemoto(value) {
//   const url = new URL(normalizeApiBaseUrl(value));
//   if (url.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
//     throw new Error("La conexión remota requiere HTTPS.");
//   }
//   return url.origin;
// }

// export function getApiBaseUrl() {
//   return localStorage.getItem(STORAGE_KEY) || DEFAULT_API_BASE_URL;
// }

// export function saveApiBaseUrl(value) {
//   const normalized = normalizeApiBaseUrl(value);
//   localStorage.setItem(STORAGE_KEY, normalized);
//   return normalized;
// }


const STORAGE_KEY = "examinator_api_base_url";
const DEFAULT_API_BASE_URL = "https://localhost:8000";

export function normalizeApiBaseUrl(value) {
  const input = String(value || "").trim();
  if (!input) {
    throw new Error("Escribe la dirección del servidor de Examinator.");
  }

  const url = new URL(input.includes("://") ? input : `https://${input}`);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "Usa una dirección HTTP o HTTPS con host y puerto, por ejemplo https://192.168.1.20:8000.",
    );
  }

  return url.origin;
}

export function exigirHttpsMovil(value) {
  const url = normalizeApiBaseUrl(value);
  if (new URL(url).protocol !== "https:") {
    throw new Error(
      "La sincronización y las cuentas requieren HTTPS. Configura la autoridad local y actualiza el servidor de la PC.",
    );
  }
  return url;
}

export function exigirHttpsRemoto(value) {
  const url = new URL(normalizeApiBaseUrl(value));
  if (
    url.protocol !== "https:" &&
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  ) {
    throw new Error("La conexión remota requiere HTTPS.");
  }
  return url.origin;
}

export function getApiBaseUrl() {
  // 1. Si el usuario guardó una URL manualmente en localStorage, tiene prioridad
  const guardada = localStorage.getItem(STORAGE_KEY);
  if (guardada) {
    return guardada;
  }

  // 2. Si iniciar.bat pasó VITE_API_URL (http o https), usa esa
  if (import.meta?.env?.VITE_API_URL) {
    return import.meta.env.VITE_API_URL;
  }

  // 3. Fallback: usa el protocolo y host actual del navegador si existe, o el valor por defecto
  if (typeof window !== "undefined" && window.location?.hostname) {
    const protocolo = window.location.protocol === "https:" ? "https:" : "https:";
    return `${protocolo}//${window.location.hostname}:8000`;
  }

  return DEFAULT_API_BASE_URL;
}

export function saveApiBaseUrl(value) {
  const normalized = normalizeApiBaseUrl(value);
  localStorage.setItem(STORAGE_KEY, normalized);
  return normalized;
}