import assert from "node:assert/strict";
import test from "node:test";
import { evaluarVerdaderoFalso } from "./evaluacionVerdaderoFalso.js";

test("grades true-false answers and awards the configured points", () => {
  assert.deepEqual(
    evaluarVerdaderoFalso(
      { tipo: "true_false", respuesta_correcta: "V", puntos: 3 },
      "verdadero",
    ),
    {
      correcta: true,
      respuestaCorrecta: "Verdadero",
      puntos: 3,
      puntosMaximos: 3,
    },
  );
});

test("identifies an incorrect answer and supports boolean answer keys", () => {
  const resultado = evaluarVerdaderoFalso(
    { tipo: "verdadero_falso", respuesta_correcta: false, puntos: 2 },
    "V",
  );
  assert.equal(resultado.correcta, false);
  assert.equal(resultado.respuestaCorrecta, "Falso");
  assert.equal(resultado.puntos, 0);
});

test("returns null when the question has no valid answer key", () => {
  assert.equal(evaluarVerdaderoFalso({ tipo: "true_false" }, "Falso"), null);
});
