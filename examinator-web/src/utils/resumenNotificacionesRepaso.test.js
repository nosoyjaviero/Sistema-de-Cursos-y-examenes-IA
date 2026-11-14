import assert from "node:assert/strict";
import test from "node:test";
import {
  crearResumenNotificacionRepaso,
  notaPendienteParaRepaso,
} from "./resumenNotificacionesRepaso.js";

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
    notas: 2,
  });

  assert.deepEqual(resultado.resumen, {
    flashcards: 4,
    notas: 2,
    examenes: { errores: 1, aciertos: 1 },
    practicas: { errores: 2, aciertos: 2 },
  });
  assert.equal(resultado.total, 12);
  assert.match(resultado.body, /Exámenes: 1 aciertos y 1 correcciones/);
  assert.match(resultado.body, /Prácticas: 2 aciertos y 2 correcciones/);
  assert.match(resultado.body, /Flashcards: 4/);
  assert.match(resultado.body, /Notas: 2/);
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
        notas: 0,
        examenes: { errores: 0, aciertos: 0 },
        practicas: { errores: 0, aciertos: 0 },
      },
      total: 0,
      body: "",
    },
  );
});

test("detects notes due for review and excludes notes reviewed today", () => {
  const ahora = new Date("2026-10-06T12:00:00-06:00");

  assert.equal(notaPendienteParaRepaso({}, ahora), true);
  assert.equal(
    notaPendienteParaRepaso(
      { proximaRevision: "2026-10-06T08:00:00-06:00" },
      ahora,
    ),
    true,
  );
  assert.equal(
    notaPendienteParaRepaso(
      { proximaRevision: "2026-10-07T08:00:00-06:00" },
      ahora,
    ),
    false,
  );
  assert.equal(
    notaPendienteParaRepaso(
      {
        ultima_revision: "2026-10-06T08:00:00-06:00",
        proximaRevision: "2026-10-05T08:00:00-06:00",
      },
      ahora,
    ),
    false,
  );
});
