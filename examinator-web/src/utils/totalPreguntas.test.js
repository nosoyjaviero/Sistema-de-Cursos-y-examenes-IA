import assert from "node:assert/strict";
import test from "node:test";
import { cantidadesParaFiltrar, contarPreguntas } from "./totalPreguntas.js";

test("cuenta también comprensión escrita, experimental y oraciones propias", () => {
  assert.equal(
    contarPreguntas({
      reading_written: 1,
      experimental_caso_descriptivo: 2,
      oraciones_propias: 3,
      reading_written_preguntas: 5,
    }),
    6,
  );
});

test("no pide filtrar al servidor si hay tipos que descartaría", () => {
  assert.deepEqual(cantidadesParaFiltrar({ mcq: 1, reading_written: 1 }), {});
  assert.equal(
    cantidadesParaFiltrar({ case_study: 1, experimental_caso_descriptivo: 2 }).case_study,
    3,
  );
});
