import test from "node:test";
import assert from "node:assert/strict";
import {
  cacheModelo,
  descargarModelo,
  detenerModelo,
  eliminarModelo,
  ejecutarModelo,
  modeloDescargado,
} from "./modelosLocales.js";
import { similitudEmbeddings, textoParaEmbedding } from "./busquedaSemanticaLocal.js";
import { buscarArchivoModelo } from "./modelosLocalesCache.js";

class CacheFalsa {
  constructor() { this.datos = new Map(); }
  async match(clave) { return this.datos.get(clave); }
  async put(clave, valor) { this.datos.set(clave, valor); }
  async delete(clave) { return this.datos.delete(clave); }
}

const cachesPrueba = new Map();
globalThis.caches = {
  async open(nombre) {
    if (!cachesPrueba.has(nombre)) cachesPrueba.set(nombre, new CacheFalsa());
    return cachesPrueba.get(nombre);
  },
  async delete(nombre) { return cachesPrueba.delete(nombre); },
};

class WorkerFalso {
  static instancias = [];
  constructor() {
    this.mensajes = [];
    WorkerFalso.instancias.push(this);
  }
  postMessage(mensaje) { this.mensajes.push(mensaje); }
  terminate() { this.terminado = true; }
  responder(data) { this.onmessage({ data }); }
}
globalThis.Worker = WorkerFalso;

test("una descarga solo se marca completa después de terminar y se puede eliminar", async () => {
  const promesa = descargarModelo("chat");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(await modeloDescargado("chat"), false);
  const worker = WorkerFalso.instancias.at(-1);
  const { id } = worker.mensajes[0];
  worker.responder({ id, resultado: true });
  await promesa;
  assert.equal(await modeloDescargado("chat"), true);
  await eliminarModelo("chat");
  assert.equal(worker.terminado, true);
  assert.equal(cachesPrueba.has(cacheModelo("chat")), false);
});

test("una descarga cancelada no se presenta como completa", async () => {
  const promesa = descargarModelo("embeddings");
  await new Promise((resolve) => setTimeout(resolve, 0));
  detenerModelo("embeddings");
  await assert.rejects(promesa, { name: "AbortError" });
  assert.equal(await modeloDescargado("embeddings"), false);
});

test("cancelar una consulta rechaza su resultado sin detener otras consultas", async () => {
  const controller = new AbortController();
  const primera = ejecutarModelo("embeddings", "embeddings", { texto: "uno" }, { signal: controller.signal });
  const segunda = ejecutarModelo("embeddings", "embeddings", { texto: "dos" });
  const worker = WorkerFalso.instancias.at(-1);
  controller.abort();
  await assert.rejects(primera, { name: "AbortError" });
  worker.responder({ id: worker.mensajes[1].id, resultado: [1, 0] });
  assert.deepEqual(await segunda, [1, 0]);
  detenerModelo("embeddings");
});

test("libera el modelo anterior y evita cargar dos modelos a la vez", async () => {
  const primera = ejecutarModelo("chat", "generar", { mensajes: [] });
  const workerChat = WorkerFalso.instancias.at(-1);
  await assert.rejects(ejecutarModelo("embeddings", "embeddings", { texto: "hola" }), /Otro modelo local/);
  workerChat.responder({ id: workerChat.mensajes[0].id, resultado: "hola" });
  await primera;
  const segunda = ejecutarModelo("embeddings", "embeddings", { texto: "hola" });
  assert.equal(workerChat.terminado, true);
  const workerBusqueda = WorkerFalso.instancias.at(-1);
  workerBusqueda.responder({ id: workerBusqueda.mensajes[0].id, resultado: [1] });
  await segunda;
  detenerModelo("embeddings");
});

test("explica cuando el teléfono no tiene memoria suficiente", async () => {
  const operacion = ejecutarModelo("chatGrande", "generar", { mensajes: [] });
  const worker = WorkerFalso.instancias.at(-1);
  worker.responder({ id: worker.mensajes[0].id, error: "ERROR_MESSAGE: std::bad_alloc" });
  await assert.rejects(operacion, /No hay memoria suficiente/);
  detenerModelo("chatGrande");
});

test("extrae texto limitado y compara solo vectores válidos", () => {
  const texto = textoParaEmbedding({ titulo: "<b>Hola</b>", adjunto: "data:image/png;base64,xyz", contenido: "a".repeat(2000) });
  assert.equal(texto.length, 1200);
  assert.match(texto, /^Hola/);
  assert.doesNotMatch(texto, /base64/);
  assert.equal(similitudEmbeddings([1, 0], [1, 0]), 1);
  assert.throws(() => similitudEmbeddings([1], [1, 2]), /incompatibles/);
  assert.throws(() => similitudEmbeddings([NaN], [1]), /inválidos/);
});

test("resuelve los metadatos de main desde la revisión fijada sin mezclar modelos", async () => {
  const cache = new CacheFalsa();
  const modelo = { id: "organizacion/modelo", revision: "revision-fijada" };
  await cache.put("https://huggingface.co/organizacion/modelo/resolve/revision-fijada/tokenizer_config.json", "config");
  assert.equal(await buscarArchivoModelo(cache, "https://huggingface.co/organizacion/modelo/resolve/main/tokenizer_config.json", modelo), "config");
  assert.equal(await buscarArchivoModelo(cache, "https://huggingface.co/organizacion/otro/resolve/main/tokenizer_config.json", modelo), undefined);
});
