import assert from "node:assert/strict";
import test from "node:test";
import {
  claveItemSesionRepaso,
  contarFallosSesionRepaso,
  ordenarSesionRepaso,
  ordenarSiguientesSesionRepaso,
} from "./ordenSesionRepaso.js";

test("ordena los siguientes por fallos sin cambiar el actual y recupera el orden original", () => {
  const items = [
    { id: 1 },
    { id: 2, historial_respuestas: [{ correcta: false }] },
    { id: 3, veces_fallada: 3 },
    { id: 4, veces_fallada: 3 },
  ];
  const claves = items.map((item) => claveItemSesionRepaso(item, "repaso"));
  const ordenados = ordenarSiguientesSesionRepaso(items, 0, "repaso", "fallos", claves);
  assert.deepEqual(ordenados.map((item) => item.id), [1, 3, 4, 2]);
  assert.deepEqual(
    ordenarSiguientesSesionRepaso(ordenados, 0, "repaso", "original", claves).map((item) => item.id),
    [1, 2, 3, 4],
  );
  assert.deepEqual(items.map((item) => item.id), [1, 2, 3, 4]);
});

test("cuenta fallos en historiales de revisión sin duplicar alias ni contar aciertos", () => {
  const historial = [{ correcta: false, evaluacion: "dificil" }, { evaluacion: "dificil" }, { correcta: true }];
  for (const tipo of ["notas", "flashcards"]) {
    assert.equal(contarFallosSesionRepaso({ historial_revisiones: historial, historialRevisiones: historial }, tipo), 2);
    assert.equal(contarFallosSesionRepaso({ historialRevisiones: historial }, tipo), 2);
    assert.equal(contarFallosSesionRepaso({}, tipo), 0);
  }
});

test("ordena tarjetas recargadas usando el orden original y distingue carpetas", () => {
  const items = [
    { id: 1, carpeta: "A", historial_revisiones: [] },
    { id: 1, carpeta: "B", historial_revisiones: [{ correcta: false }] },
  ];
  const claves = items.map((item) => claveItemSesionRepaso(item, "flashcards"));
  const ordenados = ordenarSesionRepaso(items, "flashcards", "fallos", claves);
  assert.deepEqual(ordenados.map((item) => item.carpeta), ["B", "A"]);
  assert.deepEqual(
    ordenarSesionRepaso(ordenados, "flashcards", "original", claves).map((item) => item.carpeta),
    ["A", "B"],
  );
});

test("mantiene los elementos anteriores y el actual al cambiar el orden", () => {
  const items = [
    { id: 1, veces_fallada: 8 },
    { id: 2 },
    { id: 3, veces_fallada: 1 },
    { id: 4, veces_fallada: 5 },
  ];
  const claves = items.map((item) => claveItemSesionRepaso(item, "errores"));
  assert.deepEqual(
    ordenarSiguientesSesionRepaso(items, 1, "errores", "fallos", claves).map((item) => item.id),
    [1, 2, 4, 3],
  );
});
