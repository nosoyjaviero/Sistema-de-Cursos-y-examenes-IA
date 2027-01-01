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

test("ordena por fecha de próximo repaso en ambos sentidos y deja fechas inválidas al final", () => {
  for (const tipo of ["errores", "repaso", "flashcards", "notas"]) {
    const items = [
      { id: 1, proximaRevision: "2026-03-10" },
      { id: 2, proxima_revision: "2026-01-10" },
      { id: 3, proximaRevision: "fecha inválida" },
      { id: 4 },
      { id: 5, proximaRevision: "2026-03-10" },
    ];
    const claves = items.map((item) => claveItemSesionRepaso(item, tipo));
    assert.deepEqual(
      ordenarSesionRepaso(items, tipo, "revision_asc", claves).map((item) => item.id),
      [2, 1, 5, 3, 4],
    );
    assert.deepEqual(
      ordenarSesionRepaso(items, tipo, "revision_desc", claves).map((item) => item.id),
      [1, 5, 2, 3, 4],
    );
  }
});

test("prioriza la fecha de revisión del error y conserva el elemento actual", () => {
  const items = [
    { id: 1, proximaRevisionError: "2026-05-01" },
    { id: 2, proximaRevision: "2026-01-01", proxima_revision_error: "2026-04-01" },
    { id: 3, proximaRevisionError: "2026-02-01" },
  ];
  const claves = items.map((item) => claveItemSesionRepaso(item, "errores"));
  const ordenados = ordenarSiguientesSesionRepaso(items, 0, "errores", "revision_asc", claves);
  assert.deepEqual(ordenados.map((item) => item.id), [1, 3, 2]);
  assert.deepEqual(
    ordenarSiguientesSesionRepaso(ordenados, 0, "errores", "original", claves).map((item) => item.id),
    [1, 2, 3],
  );
});
