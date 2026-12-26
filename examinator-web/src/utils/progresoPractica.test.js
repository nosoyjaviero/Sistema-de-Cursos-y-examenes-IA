import assert from "node:assert/strict";
import test from "node:test";
import {
  copiarProgresosLocalesACuenta,
  guardarProgresoPractica,
  leerProgresoPractica,
  limpiarProgresoPractica,
} from "./progresoPractica.js";

const crearStorage = () => {
  const datos = new Map();
  return {
    get length() { return datos.size; },
    key: (index) => [...datos.keys()][index] ?? null,
    getItem: (clave) => datos.get(clave) ?? null,
    setItem: (clave, valor) => datos.set(clave, valor),
    removeItem: (clave) => datos.delete(clave),
  };
};

test("persists and restores answers independently for each practice", () => {
  const storage = crearStorage();
  guardarProgresoPractica(storage, "práctica 1", {
    0: "respuesta",
    1: "hueco|||resuelto",
  });

  guardarProgresoPractica(storage, "practica-2", { 0: "otra" });

  assert.deepEqual(leerProgresoPractica(storage, "práctica 1"), {
    0: "respuesta",
    1: "hueco|||resuelto",
  });
  assert.deepEqual(leerProgresoPractica(storage, "practica-2"), {
    0: "otra",
  });

  limpiarProgresoPractica(storage, "práctica 1");
  assert.deepEqual(leerProgresoPractica(storage, "práctica 1"), {});
  assert.deepEqual(leerProgresoPractica(storage, "practica-2"), {
    0: "otra",
  });
});

test("isolates drafts and copies the original only when requested", () => {
  const storage = crearStorage();
  guardarProgresoPractica(storage, "p1", { 0: "original" });
  copiarProgresosLocalesACuenta(storage, "javier-id");
  storage.setItem("examinator_cuenta_usuario", "javier");
  storage.setItem("examinator_cuenta_id", "javier-id");
  assert.deepEqual(leerProgresoPractica(storage, "p1"), { 0: "original" });
  guardarProgresoPractica(storage, "p1", { 0: "cambiado" });
  copiarProgresosLocalesACuenta(storage, "javier-id");
  assert.deepEqual(leerProgresoPractica(storage, "p1"), { 0: "cambiado" });
  limpiarProgresoPractica(storage, "p1");
  copiarProgresosLocalesACuenta(storage, "javier-id");
  assert.deepEqual(leerProgresoPractica(storage, "p1"), {});
  storage.setItem("examinator_cuenta_usuario", "ana");
  storage.setItem("examinator_cuenta_id", "ana-id");
  assert.deepEqual(leerProgresoPractica(storage, "p1"), {});
  storage.removeItem("examinator_cuenta_usuario");
  assert.deepEqual(leerProgresoPractica(storage, "p1"), { 0: "original" });
});

test("rejects malformed saved progress instead of applying it", () => {
  const storage = crearStorage();
  const key = "examinator:progreso-practica:practica";
  storage.setItem(key, "not-json");

  assert.throws(() => leerProgresoPractica(storage, "practica"), SyntaxError);
});
