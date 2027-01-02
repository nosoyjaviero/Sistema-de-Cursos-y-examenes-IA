// Servidor de IA de la red local: no requiere cuenta ni emparejamiento.
import { conSegundoPlano } from "./segundoPlano.js";

export const SERVIDOR_IA = "servidor_ia";
const ESPERA_MAXIMA_MS = 15 * 60 * 1000;

const servidores = new Map();
const oyentes = new Set();
const CLAVE_SERVIDOR = "examinator_servidor_ia_elegido";
let listaServidores = [];
let elegido = globalThis.localStorage?.getItem(CLAVE_SERVIDOR) || "";

const avisar = () => {
  listaServidores = [...servidores.values()];
  oyentes.forEach((oyente) => oyente());
};

export function registrarServidorIA({ name, host, port, equipo }) {
  const urlHost = String(host).includes(":") ? `[${host}]` : host;
  const url = `http://${urlHost}:${Number(port)}`;
  const nombreEquipo = String(equipo || host);
  if (servidores.get(name)?.url === url && servidores.get(name)?.equipo === nombreEquipo) return;
  servidores.set(name, { name, url, equipo: nombreEquipo });
  avisar();
}

export function quitarServidorIA(name) {
  if (servidores.delete(name)) avisar();
}

export function limpiarServidoresIA() {
  servidores.clear();
  avisar();
}

export function servidorIA() {
  return servidores.get(elegido) || servidores.values().next().value || null;
}

export function servidoresIA() {
  return listaServidores;
}

export function elegirServidorIA(name) {
  if (!servidores.has(name)) throw new Error("El servidor de IA ya no está disponible.");
  elegido = name;
  globalThis.localStorage?.setItem(CLAVE_SERVIDOR, name);
  avisar();
}

export function suscribirServidorIA(oyente) {
  oyentes.add(oyente);
  return () => oyentes.delete(oyente);
}

export async function generarEnServidorIA(mensajes, { signal, esperaMs = ESPERA_MAXIMA_MS } = {}) {
  const servidor = servidorIA();
  if (!servidor) throw new Error("No se detecta el servidor de IA en la red.");
  const controlador = new AbortController();
  let agotado = false;
  const cancelar = () => controlador.abort();
  if (signal?.aborted) cancelar();
  signal?.addEventListener("abort", cancelar, { once: true });
  const reloj = setTimeout(() => {
    agotado = true;
    cancelar();
  }, esperaMs);
  try {
    // En streaming el servidor mantiene viva la conexión mientras el modelo piensa.
    const { ok, cuerpo } = await conSegundoPlano(async () => {
      const respuesta = await fetch(`${servidor.url}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "",
          messages: mensajes,
          stream: true,
          think: false,
          options: { num_ctx: 8192, num_predict: 2048 },
        }),
        signal: controlador.signal,
      });
      return { ok: respuesta.ok, cuerpo: await respuesta.text() };
    });
    const lineas = cuerpo.split("\n").filter((linea) => linea.trim());
    let texto = "";
    let completa = false;
    for (const linea of lineas) {
      const parte = JSON.parse(linea);
      if (parte.error) throw new Error(`El servidor de IA respondió: ${parte.error}`);
      texto += parte.message?.content || "";
      completa ||= parte.done === true;
    }
    if (!ok || !completa || !texto.trim()) {
      throw new Error("El servidor de IA no completó la respuesta. Inténtalo de nuevo.");
    }
    return texto.trim();
  } catch (error) {
    if (agotado) throw new Error("El servidor de IA tardó más de 15 minutos en responder.");
    if (error instanceof TypeError) {
      throw new Error("No se pudo conectar con el servidor de IA. Comprueba que siga encendido.");
    }
    throw error;
  } finally {
    clearTimeout(reloj);
    signal?.removeEventListener("abort", cancelar);
  }
}
