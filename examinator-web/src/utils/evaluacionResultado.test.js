import assert from "node:assert/strict";
import test from "node:test";
import { determinarResultadoCorrecto } from "./evaluacionResultado.js";

test("derives correctness when the API returns only a full score", () => {
  assert.equal(
    determinarResultadoCorrecto(
      { tipo: "short_answer", puntos: 2, puntos_maximos: 2 },
      { puntos: 2 },
    ),
    true,
  );
});

test("verifies multiple-choice answers instead of trusting their score", () => {
  assert.equal(
    determinarResultadoCorrecto({
      tipo: "mcq",
      respuesta_usuario: "B) opción",
      respuesta_correcta: "B",
      puntos: 0,
      puntos_maximos: 2,
    }),
    true,
  );
  assert.equal(
    determinarResultadoCorrecto({
      tipo: "mcq",
      respuesta_usuario: "A",
      respuesta_correcta: "B",
      puntos: 2,
      puntos_maximos: 2,
    }),
    false,
  );
});

test("uses the established 70 percent threshold for holistic writing exercises", () => {
  assert.equal(
    determinarResultadoCorrecto({
      tipo: "writing_essay",
      puntos: 69,
      puntos_maximos: 100,
    }),
    false,
  );
  assert.equal(
    determinarResultadoCorrecto({
      tipo: "writing_essay",
      puntos: 70,
      puntos_maximos: 100,
    }),
    true,
  );
});
