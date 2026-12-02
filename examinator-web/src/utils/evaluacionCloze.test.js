import assert from "node:assert/strict";
import test from "node:test";
import {
  diagnosticarClaveCloze,
  evaluarCloze,
  separarRespuestasCloze,
} from "./evaluacionCloze.js";

test("grades each blank and awards partial credit without an AI evaluation", () => {
  const resultado = evaluarCloze(
    {
      tipo: "cloze",
      puntos: 6,
      metadata: { answers: ["higiene", ["inocuidad", "seguridad alimentaria"]] },
    },
    "Higiene|||seguridad alimentaria",
  );

  assert.equal(resultado.correcta, true);
  assert.equal(resultado.puntos, 6);
  assert.deepEqual(
    resultado.porHueco.map((hueco) => hueco.correcta),
    [true, true],
  );

  const parcial = evaluarCloze(
    { puntos: 6, metadata: { answers: ["higiene", "inocuidad"] } },
    "higiene|||contaminación",
  );
  assert.equal(parcial.correcta, false);
  assert.equal(parcial.puntos, 3);
  assert.equal(parcial.porHueco[1].correcta, false);
});

test("supports reading-cloze aliases and missing answers", () => {
  const resultado = evaluarCloze(
    { tipo: "reading_cloze", respuestas_correctas: ["agua", "lavado"] },
    "agua|||",
  );

  assert.equal(resultado.correctas, 1);
  assert.equal(resultado.porHueco[1].respuesta, "");
  assert.equal(resultado.porHueco[1].correcta, false);
});

test("accepts alternatives and reports invalid answer keys explicitly", () => {
  const resultado = evaluarCloze(
    { metadata: { answers: [{ answers: ["alimento", "comida"] }] } },
    "comida",
  );
  assert.equal(resultado.correcta, true);
  assert.equal(evaluarCloze({ metadata: { answers: [] } }, "algo"), null);
});

test("restores legacy comma-separated Cloze answers into their original blanks", () => {
  const resultado = evaluarCloze(
    { respuestas_correctas: ["there's", "it's", "there"] },
    "there's, wrong, there",
  );

  assert.deepEqual(
    resultado.porHueco.map(({ respuesta, correcta }) => ({
      respuesta,
      correcta,
    })),
    [
      { respuesta: "there's", correcta: true },
      { respuesta: "wrong", correcta: false },
      { respuesta: "there", correcta: true },
    ],
  );
});

test("refuses to color answers when the exercise blank count and answer key differ", () => {
  const pregunta = {
    tipo: "cloze",
    pregunta: "A ___ B ___ C ___",
    metadata: { answers: ["one", "two"] },
  };

  assert.deepEqual(diagnosticarClaveCloze(pregunta), {
    totalHuecos: 3,
    totalRespuestasEsperadas: 2,
    cantidadIncompatible: true,
  });
  assert.equal(evaluarCloze(pregunta, "one|||two|||three"), null);
});

test("keeps every saved answer in its exact position, including consecutive empty gaps", () => {
  assert.deepEqual(
    separarRespuestasCloze("first||||||third|||", 4),
    ["first", "", "third", ""],
  );
});

test("renders legacy comma-separated responses in their original positions", () => {
  assert.deepEqual(
    separarRespuestasCloze("first, second, third", 3),
    ["first", "second", "third"],
  );
});
