import assert from "node:assert/strict";
import test from "node:test";
import { crearResumenNotificacionRepaso } from "./resumenNotificacionesRepaso.js";

test("summarizes due flashcards, exam successes, and practice corrections", () => {
  const resultado = crearResumenNotificacionRepaso({
    flashcards: 4,
    aciertos: [
      { tipo_item: "examen" },
      { tipo_item: "practica" },
      { es_practica: true },
    ],
    errores: [
      { tipo_item: "examen" },
      { tipo_item: "practica" },
      { es_practica: true },
    ],
  });

  assert.deepEqual(resultado.resumen, {
    flashcards: 4,
    examenes: { errores: 1, aciertos: 1 },
    practicas: { errores: 2, aciertos: 2 },
  });
  assert.equal(resultado.total, 10);
  assert.match(resultado.body, /Exámenes: 1 aciertos y 1 correcciones/);
  assert.match(resultado.body, /Prácticas: 2 aciertos y 2 correcciones/);
  assert.match(resultado.body, /Flashcards: 4/);
});

test("returns an empty body when no review is due", () => {
  assert.deepEqual(
    crearResumenNotificacionRepaso({
      errores: [],
      aciertos: [],
      flashcards: 0,
    }),
    {
      resumen: {
        flashcards: 0,
        examenes: { errores: 0, aciertos: 0 },
        practicas: { errores: 0, aciertos: 0 },
      },
      total: 0,
      body: "",
    },
  );
});
