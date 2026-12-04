import assert from "node:assert/strict";
import test from "node:test";
import {
  crearPromptReparacionCloze,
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

test("reads answer keys from the reading-cloze metadata field", () => {
  const resultado = evaluarCloze(
    {
      tipo: "reading_cloze",
      metadata: {
        texto_con_huecos: "Yesterday I ___(1)___ to the park.",
        respuestas_correctas: ["went"],
      },
    },
    "went",
  );

  assert.equal(resultado.correcta, true);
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

test("keeps all 45 saved blank positions when a 45-to-43 key is invalid", () => {
  const pregunta = {
    tipo: "cloze",
    pregunta: Array(45).fill("___").join(" "),
    metadata: { answers: Array(43).fill("answer") },
  };
  const respuesta = Array(45).fill("").join("|||");

  assert.deepEqual(diagnosticarClaveCloze(pregunta), {
    totalHuecos: 45,
    totalRespuestasEsperadas: 43,
    cantidadIncompatible: true,
  });
  assert.equal(evaluarCloze(pregunta, respuesta), null);
  assert.equal(separarRespuestasCloze(respuesta, 45).length, 45);
});

test("builds a repair prompt with the current blank and answer counts", () => {
  const textWithGaps = Array(48).fill("{}").join(" ");
  const prompt = crearPromptReparacionCloze({
    tipo: "cloze",
    pregunta: textWithGaps,
    metadata: {
      text_with_gaps: textWithGaps,
      answers: Array(47).fill("answer"),
      prompt_generador_imagen: "Do not include unrelated metadata",
    },
  });

  assert.match(prompt, /48 huecos y la clave contiene 47 respuestas/);
  assert.match(prompt, /exactamente una respuesta por cada hueco/);
  assert.doesNotMatch(prompt, /prompt_generador_imagen/);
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
