import assert from "node:assert/strict";
import test from "node:test";
import { calificarExamenConPC, evaluarRespuestaConPC } from "./evaluacionPC.js";

test("califica una práctica mixta con la cuenta y sin guardar en el servidor", async () => {
  const original = globalThis.fetch;
  const solicitudes = [];
  const conexion = { url: "https://pc:8000", headers: { Authorization: "Bearer cuenta" } };
  const preguntas = [
    { tipo: "true_false", respuesta_correcta: true, puntos: 1 },
    { tipo: "short_answer", pregunta: "¿Cuánto es 2+2?", respuesta_esperada: "4", puntos: 2, metadata: { criterio: "expresar el resultado" } },
  ];
  try {
    globalThis.fetch = async (url, opciones) => {
      solicitudes.push({ url, opciones });
      assert.equal(opciones.headers.Authorization, "Bearer cuenta");
      if (url.endsWith("/api/config")) {
        return Response.json({ modelo_activo: true, tipo_motor: "ollama", modelo_cargado: "modelo" });
      }
      assert.equal(url, "https://pc:8000/api/evaluar-respuesta-textual");
      const cuerpo = JSON.parse(opciones.body);
      assert.equal(cuerpo.modelo, "modelo");
      assert.deepEqual(cuerpo.contexto_y_criterios, preguntas[1].metadata);
      assert.deepEqual(JSON.parse(cuerpo.pregunta), preguntas[1]);
      assert.equal(cuerpo.respuesta_usuario, "cuatro");
      return Response.json({ evaluacion: { puntuacion: 9, feedback: "Correcto" } });
    };
    const resultado = await calificarExamenConPC(conexion, preguntas, { 0: "true", 1: "cuatro" });
    assert.equal(solicitudes.length, 2);
    assert.equal(resultado.resultados[1].correcto, true);
    assert.equal(resultado.puntos_obtenidos, 2.8);
    assert.match(resultado.resultados[1].feedback, /IA de la PC/);
  } finally {
    globalThis.fetch = original;
  }
});

test("no acepta errores o respuestas incompletas como calificaciones", async () => {
  const original = globalThis.fetch;
  const conexion = { url: "https://pc:8000", headers: {} };
  try {
    globalThis.fetch = async () => Response.json({ detail: "Sesión inválida" }, { status: 401 });
    await assert.rejects(evaluarRespuestaConPC(conexion, { pregunta: "Pregunta" }, "respuesta", [], "modelo"), /Sesión inválida/);
    globalThis.fetch = async () => Response.json({ evaluacion: { puntuacion: 10 } });
    await assert.rejects(evaluarRespuestaConPC(conexion, { pregunta: "Pregunta" }, "respuesta", [], "modelo"), /retroalimentación válida/);
  } finally {
    globalThis.fetch = original;
  }
});
