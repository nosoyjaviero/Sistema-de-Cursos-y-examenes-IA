import test from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import { guardarDatoOffline, leerDatoOffline } from "./offlineStore.js";
import { contenidoArchivoChatOffline, explorarArchivosChatOffline, leerArchivosChatOffline } from "./archivosChatOffline.js";

test("el explorador del chat lee datos de la cuenta local y navega carpetas sin servidor", async () => {
  const valores = new Map([
    ["examinator_cuenta_usuario", "alumno"],
    ["examinator_cuenta_id", "cuenta-chat-test"],
  ]);
  globalThis.localStorage = { getItem: (clave) => valores.get(clave) || null };
  await guardarDatoOffline("datos:notas", [{ id: "n1", titulo: "Nota", contenido: "Texto", carpeta: "Curso/Sub", fecha: "2026-01-02" }]);
  await guardarDatoOffline("datos:practicas", [{ id: "p1", titulo: "Práctica", carpeta: "Curso", preguntas: [{ pregunta: "¿Por qué?" }], fecha: "2026-01-01" }]);
  await guardarDatoOffline("archivos:locales", [
    { ruta: "Curso/guia.txt", nombre: "guia.txt", contenido: "Guía" },
    { ruta: "Curso/imagen.png", nombre: "imagen.png", contenido: "", blob: new Blob(["imagen"]) },
  ]);
  const datos = await leerArchivosChatOffline(leerDatoOffline);
  const recientes = explorarArchivosChatOffline(datos, "recientes").archivos;
  assert.equal(recientes[0].nombre, "Nota");
  assert.equal(contenidoArchivoChatOffline(recientes[0]), "# Nota\n\nTexto");
  assert.deepEqual(explorarArchivosChatOffline(datos, "notas", "").carpetas.map((c) => c.ruta), ["Curso"]);
  const notas = explorarArchivosChatOffline(datos, "notas", "Curso/Sub").archivos;
  assert.equal(notas.length, 1);
  const practica = explorarArchivosChatOffline(datos, "practicas", "Curso").archivos[0];
  assert.equal(JSON.parse(contenidoArchivoChatOffline(practica)).preguntas[0].pregunta, "¿Por qué?");
  const documentos = explorarArchivosChatOffline(datos, "cursos", "Curso").archivos;
  assert.equal(contenidoArchivoChatOffline(documentos[0]), "Guía");
  assert.throws(() => contenidoArchivoChatOffline(documentos[1]), /no contiene texto legible/);

  valores.set("examinator_cuenta_id", "otra-cuenta-chat-test");
  assert.equal((await leerArchivosChatOffline(leerDatoOffline)).archivos.length, 0);
  delete globalThis.localStorage;
});

test("archivos recientes se limitan a 30 y los errores de almacenamiento se propagan", async () => {
  const items = Array.from({ length: 35 }, (_, id) => ({ id, titulo: `${id}`, fecha: `2026-01-${String((id % 28) + 1).padStart(2, "0")}` }));
  const datos = await leerArchivosChatOffline(async (clave) => clave === "datos:notas" ? items : []);
  assert.equal(explorarArchivosChatOffline(datos, "recientes").archivos.length, 30);
  await assert.rejects(leerArchivosChatOffline(async () => { throw new Error("Almacenamiento inaccesible"); }), /Almacenamiento inaccesible/);
});
