import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import "fake-indexeddb/auto";
import { guardarDatoOffline, leerDatoOffline } from "./offlineStore.js";

function eliminarBase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase("examinator-mobile");
    request.onsuccess = resolve;
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("La base de prueba sigue abierta."));
  });
}

beforeEach(eliminarBase);

test("returns the default when a local value has not been saved", async () => {
  assert.deepEqual(await leerDatoOffline("datos:examenes", []), []);
});

test("persists and reads exam and practice arrays independently", async () => {
  const examenes = [{ id: "examen-1", preguntas: [{ tipo: "mcq" }] }];
  const practicas = [{ id: "practica-1", preguntas: [{ tipo: "cloze" }] }];

  await guardarDatoOffline("datos:examenes", examenes);
  await guardarDatoOffline("datos:practicas", practicas);

  assert.deepEqual(await leerDatoOffline("datos:examenes", []), examenes);
  assert.deepEqual(await leerDatoOffline("datos:practicas", []), practicas);
});

test("rejects explicitly when IndexedDB is unavailable", async () => {
  const currentIndexedDB = globalThis.indexedDB;
  globalThis.indexedDB = undefined;

  try {
    await assert.rejects(
      leerDatoOffline("datos:examenes", []),
      /no admite el almacenamiento local/i,
    );
  } finally {
    globalThis.indexedDB = currentIndexedDB;
  }
});
