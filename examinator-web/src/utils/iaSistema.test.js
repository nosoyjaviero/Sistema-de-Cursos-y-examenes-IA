import test from "node:test";
import assert from "node:assert/strict";
import { Capacitor } from "@capacitor/core";

Capacitor.PluginHeaders = [{
  name: "SystemAi",
  methods: [{ name: "generate", rtype: "promise" }, { name: "cancel", rtype: "promise" }],
}];
const { generarConIASistema, prepararMensajesSistema, recortarHistorial } = await import("./iaSistema.js");

test("recorta el historial antiguo por tamaño y siempre conserva el último mensaje", () => {
  const turnos = [10, 10, 10].map((largo) => ({ role: "user", content: "a".repeat(largo) }));
  assert.deepEqual(recortarHistorial(turnos, 25), turnos.slice(1));
  assert.deepEqual(recortarHistorial(turnos, 5), turnos.slice(2));
  assert.equal(recortarHistorial(turnos, 100).length, 3);
});

test("adapta instrucciones y conserva los turnos para el modelo del sistema", () => {
  assert.deepEqual(prepararMensajesSistema([
    { role: "system", content: "Responde en español." },
    { role: "assistant", content: "Mensaje anterior recortado" },
    { role: "user", content: "Hola" },
    { role: "assistant", content: "Hola" },
    { role: "user", content: "¿Cuánto es 2+2?" },
  ]), [
    { role: "user", content: "Responde en español.\n\nHola" },
    { role: "assistant", content: "Hola" },
    { role: "user", content: "¿Cuánto es 2+2?" },
  ]);
});

test("rechaza historiales inválidos y une turnos consecutivos", () => {
  assert.deepEqual(prepararMensajesSistema([
    { role: "user", content: "Primero" }, { role: "user", content: "Segundo" },
  ]), [{ role: "user", content: "Primero\n\nSegundo" }]);
  assert.throws(() => prepararMensajesSistema([{ role: "assistant", content: "Hola" }]), /usuario/);
  assert.throws(() => prepararMensajesSistema([{ role: "user", content: "" }]), /vacío/);
});

test("al cancelar espera el cierre de la llamada nativa antes de liberar la operación", async () => {
  let terminarGeneracion;
  let confirmarCancelacion;
  const llamadas = [];
  Capacitor.nativePromise = (_plugin, metodo, opciones) => {
    llamadas.push({ metodo, id: opciones.id });
    return new Promise((resolve, reject) => {
      if (metodo === "generate") terminarGeneracion = reject;
      else confirmarCancelacion = resolve;
    });
  };
  const controlador = new AbortController();
  const generacion = generarConIASistema([{ role: "user", content: "Hola" }], { signal: controlador.signal });
  await Promise.resolve();
  controlador.abort();
  await Promise.resolve();
  assert.deepEqual(llamadas.map(({ metodo }) => metodo), ["generate", "cancel"]);
  assert.equal(llamadas[0].id, llamadas[1].id);

  let terminada = false;
  const resultado = generacion.catch((error) => { terminada = true; return error; });
  confirmarCancelacion();
  await Promise.resolve();
  assert.equal(terminada, false);
  terminarGeneracion(new Error("Cancelada por Android"));
  assert.equal((await resultado).name, "AbortError");
});
