import assert from "node:assert/strict";
import test from "node:test";
import {
  calificarRespuestaMCQ,
  obtenerIndiceOpcionMCQ,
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
