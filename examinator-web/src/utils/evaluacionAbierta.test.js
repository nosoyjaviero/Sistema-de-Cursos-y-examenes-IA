import assert from "node:assert/strict";
import test from "node:test";
import { resultadoEsAciertoRepaso, resultadoEsErrorRepaso } from "./carpetasRepaso.js";
import {
  evaluarConModeloLocal,
  formatearRetroalimentacion,
  interpretarSalidaModelo,
} from "./evaluacionAbierta.js";
import { evaluarUltimaRespuestaCloze } from "./evaluacionCloze.js";

test("approval depends on the score, not on the model's verdict", () => {
  const baja = interpretarSalidaModelo(
    '{"puntuacion": 8.9, "aprobada": true, "deficiencias": "falta el ejemplo"}',
  );
  assert.equal(baja.aprobada, false);
  const alta = interpretarSalidaModelo('{"puntuacion": 9, "aprobada": false}');
  assert.equal(alta.aprobada, true);
  assert.match(
    formatearRetroalimentacion(baja, { respuesta_esperada: "Con ejemplo" }),
    /falta el ejemplo[\s\S]*Con ejemplo/,
  );
});

test("an answer matching the expected one does not need the model", async () => {
  const evaluacion = await evaluarConModeloLocal(
    { respuesta_correcta: "La célula" },
    "la celula.",
    () => assert.fail("no debe llamar al modelo"),
  );
  assert.equal(evaluacion.puntaje, 100);
});

test("90 is the minimum to leave errors for successful review", () => {
  const resultado = (puntos) => ({
    tipo: "short_answer",
    puntos,
    puntos_maximos: 100,
    correcto: true,
  });
  assert.equal(resultadoEsErrorRepaso(resultado(89)), true);
  assert.equal(resultadoEsAciertoRepaso(resultado(89)), false);
  assert.equal(resultadoEsErrorRepaso(resultado(90)), false);
  assert.equal(resultadoEsAciertoRepaso(resultado(90)), true);
});

test("a failed review returns to successes once corrected", () => {
  const fallado = {
    tipo: "mcq",
    puntos: 2,
    puntos_maximos: 2,
    correcto: true,
    estado_repaso: "fallo",
  };
  assert.equal(resultadoEsErrorRepaso(fallado), true);
  const corregido = { ...fallado, corregido: true, estado_error: "ok" };
  assert.equal(resultadoEsErrorRepaso(corregido), false);
  assert.equal(resultadoEsAciertoRepaso(corregido), true);
});

test("reports which cloze blanks failed in the last answer", () => {
  const item = {
    metadata: { text_with_gaps: "___ y ___", answers: ["sol", "luna"] },
    historial_respuestas: [{ respuesta: "sol|||mar" }],
  };
  assert.deepEqual(
    evaluarUltimaRespuestaCloze(item).porHueco.map((h) => h.correcta),
    [true, false],
  );
});
