const STORAGE_KEY = "examinator_api_base_url";
const DEFAULT_API_BASE_URL = "http://localhost:8000";

export function normalizeApiBaseUrl(value) {
  const input = String(value || "").trim();
  if (!input) {
    throw new Error("Escribe la dirección del servidor de Examinator.");
  }

  const url = new URL(input.includes("://") ? input : `http://${input}`);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "Usa una dirección HTTP o HTTPS con host y puerto, por ejemplo http://192.168.1.20:8000.",
    );
  }

  return url.origin;
}

export function exigirHttpsMovil(value) {
  const url = normalizeApiBaseUrl(value);
  if (new URL(url).protocol !== "https:") {
    throw new Error("La sincronización y las cuentas requieren HTTPS. Configura la autoridad local y actualiza el servidor de la PC.");
  }
  return url;
}

export function exigirHttpsRemoto(value) {
  const url = new URL(normalizeApiBaseUrl(value));
  if (url.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    throw new Error("La conexión remota requiere HTTPS.");
  }
  return url.origin;
}

export function getApiBaseUrl() {
  return localStorage.getItem(STORAGE_KEY) || DEFAULT_API_BASE_URL;
}

export function saveApiBaseUrl(value) {
  const normalized = normalizeApiBaseUrl(value);
  localStorage.setItem(STORAGE_KEY, normalized);
  return normalized;
}
