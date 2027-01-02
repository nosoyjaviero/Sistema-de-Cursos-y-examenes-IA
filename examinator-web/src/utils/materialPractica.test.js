import assert from "node:assert/strict";
import test from "node:test";
import { cantidadesGenerables, serializarPreguntasGeneradas } from "./materialPractica.js";

test("solo envía tipos generables con cantidad positiva", () => {
  assert.deepEqual(
    cantidadesGenerables({ mcq: 3, true_false: 0, cloze: "2", reading_cloze: 4 }),
    { mcq: 3, cloze: 2 },
  );
});

test("las comillas tipográficas no rompen el JSON al normalizarlas", () => {
  const json = serializarPreguntasGeneradas([{ pregunta: "El “núcleo” es" }], "Célula");
  const [pregunta] = JSON.parse(json.replace(/[“”]/g, '"'));
  assert.equal(pregunta.pregunta, 'El "núcleo" es');
  assert.equal(pregunta.nombre_practica, "Célula");
});
