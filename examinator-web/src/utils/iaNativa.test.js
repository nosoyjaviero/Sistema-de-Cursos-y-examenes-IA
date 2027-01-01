import test from "node:test";
import assert from "node:assert/strict";
import { Capacitor } from "@capacitor/core";

Capacitor.PluginHeaders = [{
  name: "NativeModel",
  methods: [
    { name: "status", rtype: "promise" },
    { name: "generate", rtype: "promise" },
    { name: "cancel", rtype: "promise" },
    { name: "download", rtype: "promise" },
    { name: "cancelDownload", rtype: "promise" },
    { name: "addListener" },
    { name: "removeListener", rtype: "promise" },
    { name: "remove", rtype: "promise" },
  ],
}];
Capacitor.nativeCallback = () => "escucha";
const { ejecutarModelo, detenerModelo, modeloDescargado } = await import("./modelosLocales.js");
const { modelosPendientes } = await import("./primeraInstalacion.js");

test("el modelo nativo conserva el historial e informa el backend usado", async () => {
  const llamadas = [];
  Capacitor.nativePromise = async (_plugin, metodo, opciones) => {
    llamadas.push({ metodo, opciones });
    if (metodo === "status") return { supported: true, npu: { available: true }, gpu: { available: false } };
    if (metodo === "generate") return { texto: "Hola", backend: "NPU" };
    throw new Error(`Llamada inesperada: ${metodo}`);
  };
  assert.equal(await modeloDescargado("npu"), true);
  assert.equal(await modeloDescargado("gpu"), false);
  let informe;
  assert.equal(await ejecutarModelo("npu", "generar", { mensajes: [
    { role: "system", content: "En español" },
    { role: "user", content: "Saluda" },
  ] }, { alResponder: (valor) => { informe = valor; } }), "Hola");
  assert.equal(informe.backend, "NPU");
  assert.equal(llamadas[2].opciones.variante, "npu");
  assert.deepEqual(llamadas[2].opciones.mensajes, [
    { role: "user", content: "En español\n\nSaluda" },
  ]);
});

test("cancelar la GPU espera a que termine el motor y bloquea otros modelos", async () => {
  let terminar;
  const llamadas = [];
  Capacitor.nativePromise = (_plugin, metodo) => {
    llamadas.push(metodo);
    if (metodo === "generate") return new Promise((resolve) => { terminar = resolve; });
    if (metodo === "cancel") return Promise.resolve();
    throw new Error(`Llamada inesperada: ${metodo}`);
  };
  const operacion = ejecutarModelo("gpu", "generar", { mensajes: [{ role: "user", content: "Hola" }] });
  detenerModelo("gpu");
  await assert.rejects(ejecutarModelo("chat", "generar"), /Otro modelo local/);
  terminar({ texto: "Respuesta tardía" });
  await assert.rejects(operacion, { name: "AbortError" });
  assert.deepEqual(llamadas, ["generate", "cancel"]);
});

test("las descargas nativas no bloquean la generación, se encolan y se cancelan por separado", async () => {
  const llamadas = [];
  const pendientes = {};
  Capacitor.nativePromise = (_plugin, metodo, opciones) => {
    llamadas.push(metodo);
    if (metodo === "download") {
      return new Promise((resolve, reject) => { pendientes[opciones.variante] = { resolve, reject }; });
    }
    if (metodo === "cancelDownload") {
      pendientes[opciones.variante].reject(new Error("cancelada"));
      return Promise.resolve();
    }
    if (metodo === "generate") return Promise.resolve({ texto: "Hola", backend: "GPU" });
    if (metodo === "removeListener") return Promise.resolve();
    throw new Error(`Llamada inesperada: ${metodo}`);
  };
  const descarga = ejecutarModelo("potente", "descargar");
  assert.equal(ejecutarModelo("potente", "descargar"), descarga);
  const otra = ejecutarModelo("ligero", "descargar");
  assert.equal(await ejecutarModelo("gpu", "generar", { mensajes: [{ role: "user", content: "Hola" }] }), "Hola");
  await new Promise((resolve) => setImmediate(resolve));
  detenerModelo("potente");
  await assert.rejects(descarga, { name: "AbortError" });
  pendientes.ligero.resolve();
  assert.equal(await otra, true);
  assert.equal(llamadas.filter((metodo) => metodo === "cancelDownload").length, 1);
  assert.ok(!llamadas.includes("cancel"));
});

test("la primera instalación solo pide el modelo recomendado y el de NPU que falten", () => {
  const modelo = (extra) => ({ supported: true, descargable: true, available: false, nombre: "m", bytes: 1, ...extra });
  const claves = (estado) => modelosPendientes(estado).map(({ clave }) => clave);
  const estado = { supported: true, recomendado: "potente", potente: modelo(), gpu: modelo(), npu: modelo() };
  assert.deepEqual(claves(estado), ["potente", "npu"]);
  assert.deepEqual(claves({ ...estado, potente: modelo({ available: true }), npu: modelo({ descargable: false }) }), []);
  assert.deepEqual(claves({ supported: false }), []);
});

test("no oculta un error del backend GPU", async () => {
  Capacitor.nativePromise = async () => { throw new Error("GPU no compatible"); };
  await assert.rejects(
    ejecutarModelo("gpu", "generar", { mensajes: [{ role: "user", content: "Hola" }] }),
    /GPU no compatible/,
  );
});
