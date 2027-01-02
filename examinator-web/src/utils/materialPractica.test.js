import assert from "node:assert/strict";
import test from "node:test";
import { cantidadesGenerables, serializarPreguntasGeneradas } from "./materialPractica.js";

test("envía todos los tipos seleccionados y combina alias del mismo tipo", () => {
  assert.deepEqual(
    cantidadesGenerables({
      mcq: 3,
      true_false: 0,
      cloze: "2",
      reading_cloze: 4,
      case_study: 1,
      experimental_caso_descriptivo: 2,
      codigo_mcq: 1,
    }),
    { mcq: 3, cloze: 2, reading_cloze: 4, case_study: 3, code_mcq: 1 },
  );
});

test("las comillas tipográficas no rompen el JSON al normalizarlas", () => {
  const json = serializarPreguntasGeneradas([{ pregunta: "El “núcleo” es" }], "Célula");
  const [pregunta] = JSON.parse(json.replace(/[“”]/g, '"'));
  assert.equal(pregunta.pregunta, 'El "núcleo" es');
  assert.equal(pregunta.nombre_practica, "Célula");
});
