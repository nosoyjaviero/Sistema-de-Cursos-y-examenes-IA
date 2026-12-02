import assert from "node:assert/strict";
import test from "node:test";
import {
  guardarProgresoPractica,
  leerProgresoPractica,
  limpiarProgresoPractica,
} from "./progresoPractica.js";

const crearStorage = () => {
  const datos = new Map();
  return {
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

test("rejects malformed saved progress instead of applying it", () => {
  const storage = crearStorage();
  const key = "examinator:progreso-practica:practica";
  storage.setItem(key, "not-json");

  assert.throws(() => leerProgresoPractica(storage, "practica"), SyntaxError);
});
