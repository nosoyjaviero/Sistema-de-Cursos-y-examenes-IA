import assert from "node:assert/strict";
import test from "node:test";
import {
  calificarPracticaMCQ,
  calificarRespuestaMCQ,
  obtenerIndiceOpcionMCQ,
  todasPreguntasMCQAutoCalificables,
} from "./evaluacionMCQ.js";

test("grades a selected letter against the correct-answer letter", () => {
  assert.deepEqual(
    calificarRespuestaMCQ(
      { opciones: ["Alfa", "Beta", "Gamma"], respuesta_correcta: "B" },
      "B",
    ),
    { correcta: true, indiceCorrecto: 1, indiceSeleccionado: 1 },
  );
});

test("returns the correct and selected option indexes for a wrong answer", () => {
  assert.deepEqual(
    calificarRespuestaMCQ(
      { opciones: ["Alfa", "Beta", "Gamma"], respuesta_correcta: "C" },
      "A",
    ),
    { correcta: false, indiceCorrecto: 2, indiceSeleccionado: 0 },
  );
});

test("matches full option text and labeled option objects", () => {
  const opciones = [
    { label: "A", texto: "Primera respuesta" },
    { label: "B", texto: "Respuesta correcta" },
  ];

  assert.equal(
    obtenerIndiceOpcionMCQ("Respuesta correcta", opciones),
    1,
  );
  assert.equal(
    calificarRespuestaMCQ(
      { opciones, respuesta_correcta: "B) Respuesta correcta" },
      "Respuesta correcta",
    )?.correcta,
    true,
  );
});

test("does not claim a grade when the answer key or selected option is invalid", () => {
  const pregunta = {
    opciones: ["Alfa", "Beta"],
    respuesta_correcta: "Z",
  };

  assert.equal(calificarRespuestaMCQ(pregunta, "A"), null);
  assert.equal(
    calificarRespuestaMCQ(
      { ...pregunta, respuesta_correcta: "A" },
      "",
    ),
    null,
  );
});

test("grades a complete MCQ practice including unanswered questions and weighted points", () => {
  const preguntas = [
    { id: "uno", tipo: "mcq", pregunta: "Primera", opciones: ["Alfa", "Beta"], respuesta_correcta: "Beta", puntos: 4, metadata: { tema: "A" } },
    { tipo: "multiple", opciones: ["Sí", "No"], respuesta_correcta: "A", puntos: 2 },
    { tipo: "mcq", opciones: ["X", "Y"], respuesta_correcta: "B" },
  ];
  const resultado = calificarPracticaMCQ(preguntas, { 0: "B", 1: "B" });

  assert.equal(resultado.puntos_obtenidos, 4);
  assert.equal(resultado.puntos_totales, 9);
  assert.equal(resultado.porcentaje, 400 / 9);
  assert.deepEqual(resultado.resultados.map((item) => item.correcto), [true, false, false]);
  assert.equal(resultado.resultados[0].metadata.tema, "A");
  assert.equal(resultado.resultados[2].feedback, "Sin responder.");
  assert.equal(resultado.resultados[2].puntos_maximos, 3);
});

test("rejects invalid keys, responses and point values instead of reporting a grade", () => {
  const pregunta = { tipo: "mcq", opciones: ["Alfa", "Beta"], respuesta_correcta: "B" };
  assert.equal(todasPreguntasMCQAutoCalificables([]), false);
  assert.equal(todasPreguntasMCQAutoCalificables([pregunta, { ...pregunta, tipo: "cloze" }]), false);
  assert.throws(() => calificarPracticaMCQ([{ ...pregunta, respuesta_correcta: "Z" }], { 0: "A" }), /clave válida/);
  assert.throws(() => calificarPracticaMCQ([pregunta], { 0: "Z" }), /pregunta 1/);
  assert.throws(() => calificarPracticaMCQ([{ ...pregunta, puntos: -1 }], { 0: "A" }), /puntos/);
});
