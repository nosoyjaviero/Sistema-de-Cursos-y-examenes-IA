import assert from "node:assert/strict";
import test from "node:test";
import { prepararPreguntasPractica } from "./prepararPractica.js";

const tiposDePracticaGenerables = [
  ["mcq", "mcq"],
  ["true_false", "true_false"],
  ["short_answer", "short_answer"],
  ["open_question", "open_question"],
  ["cloze", "cloze"],
  ["caso_estudio", "case_study"],
];

for (const [tipo, tipoEsperado] of tiposDePracticaGenerables) {
  test(`conserva la pregunta ${tipo} al guardar y reanudar`, () => {
    const practicaPausada = JSON.parse(
      JSON.stringify({
        preguntas: [
          {
            tipo,
            pregunta: `Enunciado de ${tipo}`,
            opciones: tipo === "mcq" ? ["A", "B"] : undefined,
            metadata: { contexto: "Contexto de prueba" },
          },
        ],
      }),
    );

    const preguntasReanudadas = prepararPreguntasPractica(
      practicaPausada.preguntas,
    );

    assert.equal(preguntasReanudadas.length, 1);
    assert.equal(preguntasReanudadas[0].tipo, tipoEsperado);
    assert.equal(preguntasReanudadas[0].pregunta, `Enunciado de ${tipo}`);
    assert.deepEqual(preguntasReanudadas[0].metadata, {
      contexto: "Contexto de prueba",
    });
    if (tipo === "mcq") {
      assert.deepEqual(preguntasReanudadas[0].opciones, ["A", "B"]);
    }
  });
}

test("recupera preguntas y opciones guardadas con nombres alternativos", () => {
  const preguntas = prepararPreguntasPractica([
    {
      type: "short_answer_item",
      question: "¿Cuál es la respuesta?",
    },
    {
      type: "multiple_choice",
      question: "Selecciona una opción",
      options: ["A", "B"],
    },
  ]);

  assert.equal(preguntas[0].tipo, "short_answer");
  assert.equal(preguntas[0].pregunta, "¿Cuál es la respuesta?");
  assert.equal(preguntas[1].tipo, "mcq");
  assert.equal(preguntas[1].pregunta, "Selecciona una opción");
  assert.deepEqual(preguntas[1].opciones, ["A", "B"]);
});

test("recupera preguntas desde resultados cuando el array principal está vacío", () => {
  const practica = {
    preguntas: [],
    resultado: {
      resultados: [
        {
          pregunta: "Traduce la oración.",
          tipo: "short_answer",
          respuesta_correcta: "A correct answer",
          metadata: { contexto: "Verbos irregulares" },
        },
        {
          pregunta: "Elige la respuesta correcta.",
          tipo: "mcq",
          opciones: ["A", "B"],
        },
      ],
    },
  };

  const preguntas = prepararPreguntasPractica(practica);

  assert.equal(preguntas.length, 2);
  assert.equal(preguntas[0].pregunta, "Traduce la oración.");
  assert.equal(preguntas[0].respuesta_correcta, "A correct answer");
  assert.deepEqual(preguntas[0].metadata, {
    contexto: "Verbos irregulares",
  });
  assert.equal(preguntas[1].tipo, "mcq");
  assert.deepEqual(preguntas[1].opciones, ["A", "B"]);
});

test("prefiere preguntas completas sobre resultados antiguos", () => {
  const preguntas = prepararPreguntasPractica({
    preguntas: [{ tipo: "short_answer", pregunta: "Pregunta vigente" }],
    resultado: {
      resultados: [{ pregunta: "Resultado histórico" }],
    },
  });

  assert.equal(preguntas.length, 1);
  assert.equal(preguntas[0].pregunta, "Pregunta vigente");
});
