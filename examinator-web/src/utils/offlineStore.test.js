import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import "fake-indexeddb/auto";
import {
  copiarDatosLocalesACuenta,
  guardarDatoOffline,
  leerDatoOffline,
} from "./offlineStore.js";

const valores = new Map();
globalThis.localStorage = {
  getItem: (key) => valores.get(key) ?? null,
  setItem: (key, value) => valores.set(key, String(value)),
  removeItem: (key) => valores.delete(key),
};

function eliminarBase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase("examinator-mobile");
    request.onsuccess = resolve;
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("La base de prueba sigue abierta."));
  });
}

beforeEach(async () => {
  valores.clear();
  await eliminarBase();
});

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

test("isolates accounts while retaining the anonymous data and device pairing", async () => {
  await guardarDatoOffline("datos:notas", [{ id: "original" }]);
  await guardarDatoOffline("sincronizacion:token:pc", "pairing");

  localStorage.setItem("examinator_cuenta_usuario", "javier");
  localStorage.setItem("examinator_cuenta_id", "id-javier");
  assert.deepEqual(await leerDatoOffline("datos:notas", []), []);
  await guardarDatoOffline("datos:notas", [{ id: "javier" }]);
  assert.equal(await leerDatoOffline("sincronizacion:token:pc", ""), "pairing");

  localStorage.setItem("examinator_cuenta_usuario", "ana");
  localStorage.setItem("examinator_cuenta_id", "id-ana");
  assert.deepEqual(await leerDatoOffline("datos:notas", []), []);
  await guardarDatoOffline("datos:notas", [{ id: "ana" }]);

  localStorage.setItem("examinator_cuenta_usuario", "javier");
  localStorage.setItem("examinator_cuenta_id", "id-javier");
  assert.deepEqual(await leerDatoOffline("datos:notas", []), [{ id: "javier" }]);
  localStorage.removeItem("examinator_cuenta_usuario");
  assert.deepEqual(await leerDatoOffline("datos:notas", []), [{ id: "original" }]);
});

test("copies legacy data once without copying sync state or overwriting either copy", async () => {
  await guardarDatoOffline("datos:practicas", [{ id: "p1" }]);
  await guardarDatoOffline("sincronizacion:baseline", { old: true });
  assert.equal(await copiarDatosLocalesACuenta("id-javier"), true);
  localStorage.setItem("examinator_cuenta_usuario", "javier");
  localStorage.setItem("examinator_cuenta_id", "id-javier");
  assert.deepEqual(await leerDatoOffline("datos:practicas", []), [{ id: "p1" }]);
  assert.equal(await leerDatoOffline("sincronizacion:baseline", null), null);
  await guardarDatoOffline("datos:practicas", [{ id: "editado" }]);
  assert.equal(await copiarDatosLocalesACuenta("id-javier"), false);
  assert.deepEqual(await leerDatoOffline("datos:practicas", []), [{ id: "editado" }]);
  localStorage.removeItem("examinator_cuenta_usuario");
  assert.deepEqual(await leerDatoOffline("datos:practicas", []), [{ id: "p1" }]);
});

test("does not copy into an account that already has local data", async () => {
  localStorage.setItem("examinator_cuenta_usuario", "javier");
  localStorage.setItem("examinator_cuenta_id", "id-javier");
  await guardarDatoOffline("datos:notas", [{ id: "existente" }]);
  await assert.rejects(copiarDatosLocalesACuenta("id-javier"), /ya tiene datos/i);
  assert.deepEqual(await leerDatoOffline("datos:notas", []), [{ id: "existente" }]);
});

test("rejects legacy logged-in sessions without a scoped account ID", async () => {
  localStorage.setItem("examinator_cuenta_usuario", "javier");
  await assert.rejects(leerDatoOffline("datos:notas", []), /vuelve a iniciar sesión/i);
});
