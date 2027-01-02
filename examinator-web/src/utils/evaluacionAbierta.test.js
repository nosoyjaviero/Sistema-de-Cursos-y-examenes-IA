import assert from "node:assert/strict";
import test from "node:test";
import { resultadoEsAciertoRepaso, resultadoEsErrorRepaso } from "./carpetasRepaso.js";
import {
  evaluarConModeloLocal,
  crearMensajesEvaluacionAbierta,
  formatearRetroalimentacion,
  interpretarSalidaModelo,
  normalizarEvaluacion,
  resultadoEvaluacionRespuesta,
} from "./evaluacionAbierta.js";
import { contarFallosPorHuecoCloze } from "./evaluacionCloze.js";

test("local grading instructions accept brief and specific valid answers", () => {
  const [sistema] = crearMensajesEvaluacionAbierta(
    { pregunta: "Forma una oración negativa en plural." },
    "There aren't any cars",
  );
  assert.match(sistema.content, /una respuesta breve puede estar completa/);
  assert.match(sistema.content, /un ejemplo específico es válido/);
});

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
    "La célula",
    () => assert.fail("no debe llamar al modelo"),
  );
  assert.equal(evaluacion.puntaje, 100);
});

test("meaningful punctuation, signs and accents are not ignored by the exact-match shortcut", async () => {
  for (const [esperada, respuesta] of [
    ["-5", "5"],
    ["2+3", "2-3"],
    ["año", "ano"],
    ["x", "X"],
  ]) {
    let invocado = false;
    const evaluacion = await evaluarConModeloLocal(
      { pregunta: "Responde", respuesta_esperada: esperada },
      respuesta,
      async () => {
        invocado = true;
        return '{"puntuacion": 0, "feedback": "Incorrecta"}';
      },
    );
    assert.equal(invocado, true);
    assert.equal(evaluacion.aprobada, false);
  }
});

test("rejects malformed or out-of-range scores and does not round up to approval", () => {
  for (const puntuacion of [-1, 11, 90, "9/10", "texto 9", null]) {
    assert.throws(() => normalizarEvaluacion({ puntuacion }), /puntuación válida/);
  }
  assert.equal(normalizarEvaluacion({ puntuacion: 8.99 }).aprobada, false);
  assert.equal(normalizarEvaluacion({ puntuacion: "9,0" }).aprobada, true);
  assert.throws(
    () => interpretarSalidaModelo('{"puntuacion": -1, "feedback": "9/10"}'),
    /puntuación válida/,
  );
  assert.throws(() => interpretarSalidaModelo("Calificación: 9/10"), /JSON válida/);
});

test("review result uses the evaluation of the selected answer", () => {
  const feedback = { respuesta: "mi respuesta", puntaje: 90, esSuficiente: false };
  assert.equal(resultadoEvaluacionRespuesta(feedback, "mi respuesta"), true);
  assert.equal(resultadoEvaluacionRespuesta({ ...feedback, puntaje: 89 }, "mi respuesta"), false);
  assert.equal(resultadoEvaluacionRespuesta(feedback, "otra respuesta"), null);
  assert.equal(resultadoEvaluacionRespuesta({ puntaje: 90 }, "mi respuesta"), null);
});

test("local evaluation rejects oversized input rather than grading truncated answers", async () => {
  await assert.rejects(
    evaluarConModeloLocal(
      { pregunta: "x".repeat(6001), respuesta_esperada: "correcta" },
      "incorrecta",
      () => assert.fail("no debe llamar al modelo"),
    ),
    /demasiado largas/,
  );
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

test("counts failures per cloze blank across the whole history", () => {
  const item = {
    metadata: { text_with_gaps: "___ y ___", answers: ["sol", "luna"] },
    respuesta_usuario: "mar|||mar",
    historial_respuestas: [
      { respuesta: "mar|||mar", correcta: false, contexto: "practica_inicial" },
      { respuesta: "sol|||mar", correcta: false, contexto: "corrigiendo_errores" },
      { respuesta: "sol|||luna", correcta: true, contexto: "repaso_aciertos" },
    ],
  };
  assert.deepEqual(contarFallosPorHuecoCloze(item), [1, 2]);
  // Sin el intento inicial en el historial se usa la respuesta original.
  assert.deepEqual(
    contarFallosPorHuecoCloze({
      ...item,
      historial_respuestas: item.historial_respuestas.slice(1),
    }),
    [1, 2],
  );
});
