import {
  AutoModel,
  AutoModelForCausalLM,
  AutoTokenizer,
  FeatureExtractionPipeline,
  TextGenerationPipeline,
  env,
} from "@huggingface/transformers";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import wasmModuleUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url";
import { buscarArchivoModelo } from "./modelosLocalesCache.js";

env.backends.onnx.wasm.wasmPaths = { wasm: wasmUrl, mjs: wasmModuleUrl };
env.backends.onnx.wasm.numThreads = 1;
env.useWasmCache = false;
env.allowLocalModels = true;
env.localModelPath = "/__examinator_modelos_no_empaquetados__/";
env.fetch = (url, options) => String(url).startsWith(env.localModelPath)
  ? Promise.resolve(new Response(null, { status: 404 }))
  : fetch(url, options);
env.useBrowserCache = false;
env.useCustomCache = true;

let tuberia;
let cadena = Promise.resolve();
const cancelados = new Set();
let errorCache;

self.onmessage = ({ data }) => {
  if (data.cancelar) {
    cancelados.add(data.cancelar);
    return;
  }
  cadena = cadena.then(() => procesar(data)).catch((error) => {
    self.postMessage({ id: data.id, error: error.message || String(error) });
  }).finally(() => cancelados.delete(data.id));
};

async function procesar({ id, accion, datos, modelo, cache: nombreCache }) {
  if (cancelados.has(id)) return;
  const cache = await caches.open(nombreCache);
  errorCache = null;
  env.customCache = {
    match: (url) => buscarArchivoModelo(cache, url, modelo),
    put: async (url, response) => {
      try {
        await cache.put(url, response);
      } catch (error) {
        errorCache = error;
        throw error;
      }
    },
  };
  if (!tuberia) {
    const descarga = accion === "descargar";
    env.allowRemoteModels = descarga;
    const opciones = {
      dtype: modelo.dtype,
      revision: modelo.revision,
      device: "wasm",
      local_files_only: !descarga,
      progress_callback: (progreso) => {
        if (progreso.status === "progress") {
          self.postMessage({ id, progreso: {
            archivo: progreso.file,
            porcentaje: progreso.progress,
            bytes: progreso.loaded,
            total: progreso.total,
          } });
        }
      },
    };
    const claseModelo = modelo.tarea === "feature-extraction" ? AutoModel : AutoModelForCausalLM;
    const claseTuberia = modelo.tarea === "feature-extraction" ? FeatureExtractionPipeline : TextGenerationPipeline;
    const [tokenizer, model] = await Promise.all([
      AutoTokenizer.from_pretrained(modelo.id, opciones),
      claseModelo.from_pretrained(modelo.id, opciones),
    ]);
    tuberia = new claseTuberia({ task: modelo.tarea, tokenizer, model });
    env.allowRemoteModels = false;
    if (errorCache) {
      await tuberia.dispose();
      tuberia = null;
      throw new Error(`No se pudo guardar el modelo: ${errorCache.message}`);
    }
  }
  if (cancelados.has(id)) return;
  let resultado;
  if (accion === "descargar") {
    resultado = true;
  } else if (accion === "generar") {
    const salida = await tuberia(datos.mensajes, {
      max_new_tokens: 300,
      do_sample: false,
    });
    const mensajes = salida[0]?.generated_text;
    resultado = Array.isArray(mensajes) ? mensajes.at(-1)?.content : null;
    if (!resultado) throw new Error("El modelo no generó una respuesta.");
  } else if (accion === "embeddings") {
    const salida = await tuberia(datos.texto, { pooling: "mean", normalize: true });
    resultado = Array.from(salida.data);
  } else {
    throw new Error("Operación de modelo desconocida.");
  }
  if (!cancelados.has(id)) self.postMessage({ id, resultado });
}
