import assert from "node:assert/strict";
import test from "node:test";
import {
  anexarIntentoCorreccionLatex,
  ejercicioRequiereCorreccionLatex,
} from "./correccionesLatex.js";

test("enables LaTeX correction only for explicitly configured exercises", () => {
  assert.equal(
    ejercicioRequiereCorreccionLatex({
      tipo: "short_answer",
      metadata: { latex: true },
    }),
    true,
  );
  assert.equal(
    ejercicioRequiereCorreccionLatex({
      tipo: "mcq",
      pregunta: "Resuelve x^2 = 4",
      respuesta_correcta: "4",
    }),
    false,
  );
  assert.equal(
    ejercicioRequiereCorreccionLatex({
      tipo: "short_answer",
      pregunta: "Pregunta normal",
      respuesta_esperada_latex: "\\frac{1}{2}",
    }),
    false,
  );
});

test("appends corrections without replacing the original answer or solution", () => {
  const resultados = [
    {
      id: "pregunta-1",
      respuesta_usuario: "primera respuesta",
      respuesta_correcta: "\\frac{1}{2}",
      historial_correcciones_latex: [{ respuesta_latex: "intento previo" }],
    },
  ];
  const pregunta = {
    id: "pregunta-1",
    respuesta_usuario: "primera respuesta",
    respuesta_correcta: "\\frac{1}{2}",
  };
  const intento = { respuesta_latex: "x = 1", correcta: false };

  const { indice, intentoGuardado } = anexarIntentoCorreccionLatex(
    resultados,
    pregunta,
    intento,
  );

  assert.equal(indice, 0);
  assert.equal(resultados[0].respuesta_usuario, "primera respuesta");
  assert.equal(resultados[0].respuesta_correcta, "\\frac{1}{2}");
  assert.deepEqual(
    resultados[0].historial_correcciones_latex.map(
      (registro) => registro.respuesta_latex,
    ),
    ["intento previo", "x = 1"],
  );
  assert.equal(intentoGuardado.solucion_esperada_original, "\\frac{1}{2}");
  assert.equal(intentoGuardado.respuesta_inicial, "primera respuesta");
});

test("identifies a nested subquestion by source index and subindex", () => {
  const resultados = [
    { indice_original: 3, subindice: 0, pregunta: "Subpregunta A" },
    { indice_original: 3, subindice: 1, pregunta: "Subpregunta B" },
  ];

  const { indice } = anexarIntentoCorreccionLatex(
    resultados,
    {
      id: "synthetic-review-id",
      es_subpregunta: true,
      indice_original: 3,
      subindice: 1,
      pregunta: "Subpregunta B",
    },
    { respuesta_latex: "x=2" },
  );

  assert.equal(indice, 1);
  assert.equal(resultados[0].historial_correcciones_latex, undefined);
  assert.equal(
    resultados[1].historial_correcciones_latex[0].respuesta_latex,
    "x=2",
  );
});

test("refuses to append when the original result cannot be identified", () => {
  assert.throws(
    () =>
      anexarIntentoCorreccionLatex(
        [{ pregunta: "otra pregunta" }],
        { pregunta: "sin coincidencia" },
        { respuesta_latex: "x=2" },
      ),
    /No se pudo identificar/,
  );
});
