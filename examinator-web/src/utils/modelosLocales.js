import { consultarIASistema, generarConIASistema } from "./iaSistema.js";
import { estadoIANativa, ejecutarIANativa, IANativa } from "./iaNativa.js";
import { SERVIDOR_IA, generarEnServidorIA, servidorIA } from "./servidorIA.js";

export const MODELOS_LOCALES = {
  npu: {
    nombre: "Chat en NPU (modelo según el chip)",
    tamano: "según el chip",
    nativo: true,
  },
  potente: {
    nombre: "Chat potente en GPU (Gemma 4 E4B)",
    tamano: "aprox. 3,5 GB",
    nativo: true,
  },
  gpu: {
    nombre: "Chat en GPU (Gemma 4 E2B)",
    tamano: "aprox. 2,5 GB",
    nativo: true,
  },
  ligero: {
    nombre: "Chat ligero en GPU (Qwen3 0.6B)",
    tamano: "aprox. 614 MB",
    nativo: true,
  },
  chat: {
    id: "onnx-community/Qwen2.5-0.5B-Instruct",
    nombre: "Chat básico (Qwen 0.5B)",
    tamano: "aprox. 800 MB",
    tarea: "text-generation",
    dtype: "q4",
    bytes: 800e6,
    revision: "22942cb7d7ba4cc81bb4673549ca4d4614469b5e",
  },
  chatGrande: {
    id: "onnx-community/Qwen2.5-1.5B-Instruct",
    nombre: "Chat más capaz (Qwen 1.5B)",
    tamano: "aprox. 1,8 GB",
    tarea: "text-generation",
    dtype: "q4",
    bytes: 1.8e9,
    revision: "d54957e3af1be04546436e874a60fe386041b244",
  },
  embeddings: {
    id: "Xenova/paraphrase-multilingual-MiniLM-L12-v2",
    nombre: "Búsqueda semántica multilingüe",
    tamano: "aprox. 120 MB",
    tarea: "feature-extraction",
    dtype: "int8",
    bytes: 120e6,
    revision: "2c4055b12046f11709e9df2c122e59ffbdc2f900",
  },
};

const PREFIJO_CACHE = "examinator-modelo-v1-";
const trabajadores = new Map();
let siguienteId = 0;
let sistemaEnUso = false;
let nativoActivo = null;
const descargasNativas = new Map();

export function cacheModelo(clave) {
  if (!MODELOS_LOCALES[clave]) throw new Error("Modelo desconocido.");
  return `${PREFIJO_CACHE}${clave}`;
}

function obtenerTrabajador(clave) {
  if (!trabajadores.has(clave)) {
    const worker = new Worker(new URL("./modelosLocales.worker.js", import.meta.url), {
      type: "module",
    });
    const pendientes = new Map();
    worker.onmessage = ({ data }) => {
      const pendiente = pendientes.get(data.id);
      if (!pendiente) return;
      if (data.progreso) {
        pendiente.progreso?.(data.progreso);
      } else {
        pendientes.delete(data.id);
        pendiente.limpiar();
        if (data.error) {
          const detalle = String(data.error);
          pendiente.reject(new Error(/bad_alloc|out of memory/i.test(detalle)
            ? `No hay memoria suficiente para este modelo. Prueba uno más pequeño. Detalle: ${detalle}`
            : detalle));
        }
        else pendiente.resolve(data.resultado);
      }
    };
    worker.onerror = (error) => {
      for (const pendiente of pendientes.values()) {
        pendiente.limpiar();
        pendiente.reject(new Error(`No se pudo iniciar el motor local: ${error.message}`));
      }
      pendientes.clear();
      worker.terminate();
      trabajadores.delete(clave);
    };
    trabajadores.set(clave, { worker, pendientes });
  }
  return trabajadores.get(clave);
}

export function detenerModelo(clave) {
  if (MODELOS_LOCALES[clave]?.nativo) {
    if (nativoActivo?.clave === clave) nativoActivo.controlador.abort();
    else descargasNativas.get(clave)?.controlador.abort();
    return;
  }
  const instancia = trabajadores.get(clave);
  if (!instancia) return;
  instancia.worker.terminate();
  for (const pendiente of instancia.pendientes.values()) {
    pendiente.limpiar();
    pendiente.reject(new DOMException("Operación cancelada.", "AbortError"));
  }
  trabajadores.delete(clave);
}

export function ejecutarModelo(clave, accion, datos = {}, { signal, progreso, alResponder } = {}) {
  // No usa el motor del teléfono, así que no compite con los modelos locales.
  if (clave === SERVIDOR_IA && accion === "generar") return generarEnServidorIA(datos.mensajes, { signal });
  if (!MODELOS_LOCALES[clave] && clave !== "sistema") return Promise.reject(new Error("Modelo desconocido."));
  if (signal?.aborted) return Promise.reject(new DOMException("Operación cancelada.", "AbortError"));
  // Una descarga nativa dura mucho y no ocupa el motor: no bloquea a los demás modelos.
  // Android las pone en cola; pedir otra vez la misma devuelve la descarga en marcha.
  if (MODELOS_LOCALES[clave]?.nativo && accion === "descargar") {
    const enMarcha = descargasNativas.get(clave);
    if (enMarcha) return enMarcha.promesa;
    const controlador = new AbortController();
    const descarga = { controlador };
    descargasNativas.set(clave, descarga);
    const cancelar = () => controlador.abort();
    signal?.addEventListener("abort", cancelar, { once: true });
    descarga.promesa = ejecutarIANativa(accion, datos, { variante: clave, signal: controlador.signal, progreso })
      .finally(() => {
        signal?.removeEventListener("abort", cancelar);
        descargasNativas.delete(clave);
      });
    return descarga.promesa;
  }
  if (sistemaEnUso || nativoActivo) return Promise.reject(new Error("Otro modelo local está en uso. Espera a que termine."));
  if (clave === "sistema" && accion !== "generar") {
    return Promise.reject(new Error("La IA del sistema solo admite generación de texto."));
  }
  for (const [otraClave, instancia] of trabajadores) {
    if (otraClave === clave) continue;
    if (instancia.pendientes.size) {
      return Promise.reject(new Error("Otro modelo local está en uso. Espera a que termine antes de usar este modelo."));
    }
    detenerModelo(otraClave);
  }
  if (clave === "sistema") {
    sistemaEnUso = true;
    return generarConIASistema(datos.mensajes, { signal }).finally(() => { sistemaEnUso = false; });
  }
  if (MODELOS_LOCALES[clave]?.nativo) {
    const controlador = new AbortController();
    nativoActivo = { clave, controlador };
    const cancelar = () => controlador.abort();
    signal?.addEventListener("abort", cancelar, { once: true });
    return ejecutarIANativa(accion, datos, {
      variante: clave, signal: controlador.signal, progreso, alResponder,
    }).finally(() => {
      signal?.removeEventListener("abort", cancelar);
      nativoActivo = null;
    });
  }
  const instancia = obtenerTrabajador(clave);
  const id = ++siguienteId;
  return new Promise((resolve, reject) => {
    const cancelar = () => {
      instancia.worker.postMessage({ cancelar: id });
      instancia.pendientes.delete(id);
      reject(new DOMException("Operación cancelada.", "AbortError"));
    };
    signal?.addEventListener("abort", cancelar, { once: true });
    instancia.pendientes.set(id, {
      resolve,
      reject,
      progreso,
      limpiar: () => signal?.removeEventListener("abort", cancelar),
    });
    instancia.worker.postMessage({
      id, accion, datos, modelo: MODELOS_LOCALES[clave], cache: cacheModelo(clave),
    });
  });
}

export async function eliminarModelo(clave) {
  if (MODELOS_LOCALES[clave]?.nativo) {
    if (nativoActivo || descargasNativas.has(clave)) {
      throw new Error("El modelo nativo está en uso. Espera a que termine.");
    }
    await IANativa.remove({ variante: clave });
    return;
  }
  detenerModelo(clave);
  if (!globalThis.caches) throw new Error("El almacenamiento de modelos no está disponible.");
  await caches.delete(cacheModelo(clave));
}

export async function modeloDescargado(clave) {
  if (clave === SERVIDOR_IA) return Boolean(servidorIA());
  if (clave === "sistema") return await consultarIASistema() === "available";
  if (MODELOS_LOCALES[clave]?.nativo) return Boolean((await estadoIANativa())[clave]?.available);
  if (!globalThis.caches) return false;
  const cache = await caches.open(cacheModelo(clave));
  return Boolean(await cache.match(`https://examinator.local/modelo-completo/${clave}`));
}

export async function descargarModelo(clave, opciones = {}) {
  if (MODELOS_LOCALES[clave]?.nativo) return ejecutarModelo(clave, "descargar", {}, opciones);
  if (!globalThis.caches) throw new Error("Este dispositivo no admite almacenamiento de modelos.");
  detenerModelo(clave);
  const cache = await caches.open(cacheModelo(clave));
  await cache.delete(`https://examinator.local/modelo-completo/${clave}`);
  try {
    await ejecutarModelo(clave, "descargar", {}, opciones);
    await cache.put(`https://examinator.local/modelo-completo/${clave}`, new Response("1"));
  } finally {
    if (trabajadores.get(clave)?.pendientes.size === 0) detenerModelo(clave);
  }
}

