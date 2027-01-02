import test from "node:test";
import assert from "node:assert/strict";
import { calificarExamenLocal, todasPreguntasConCalificacionLocal } from "./evaluacionLocal.js";

test("califica una práctica mixta con claves y respuestas estimadas por IA", async () => {
  const preguntas = [
    { tipo: "mcq", opciones: ["Primera", "Segunda"], respuesta_correcta: "Segunda", puntos: 2 },
    { tipo: "true_false", respuesta_correcta: true, puntos: 1 },
    { tipo: "short_answer", pregunta: "Explica", respuesta_esperada: "Una respuesta", puntos: 4 },
    { tipo: "short_answer", pregunta: "Sin responder", puntos: 1 },
  ];
  const mensajes = [];
  const resultado = await calificarExamenLocal(preguntas, { 0: "B", 1: "Falso", 2: "Mi respuesta" }, async (entrada) => {
    mensajes.push(entrada);
    return '```json\n{"puntos": 3, "feedback": "Está parcialmente correcta."}\n```';
  });
  assert.equal(mensajes.length, 1);
  assert.match(mensajes[0][0].content, /aunque hablen de otro objeto o tema/);
  assert.match(mensajes[0][0].content, /No ignores errores reales ni requisitos explícitos/);
  assert.deepEqual(resultado.resultados.map((item) => item.puntos), [2, 0, 3, 0]);
  assert.equal(resultado.resultados[0].correcto, true);
  assert.match(resultado.resultados[2].feedback, /estimada por IA local/);
  assert.equal(resultado.puntos_obtenidos, 5);
  assert.equal(resultado.puntos_totales, 8);
});

test("rechaza resultados mal formados o fuera de rango sin presentar una nota", async () => {
  const preguntas = [{ tipo: "short_answer", pregunta: "Explica", puntos: 2 }];
  for (const salida of ["no es JSON", '{"puntos": 3, "feedback": "bien"}', '{"puntos": 1}']) {
    await assert.rejects(calificarExamenLocal(preguntas, { 0: "respuesta" }, async () => salida), /Pregunta 1/);
  }
});

test("rechaza preguntas multimedia sin enviarlas al modelo", async () => {
  let llamada = false;
  for (const imagen of ["data:image/png;base64,abc", "imagenes/foto.png"]) {
    await assert.rejects(calificarExamenLocal(
      [{ tipo: "short_answer", imagen }],
      { 0: "respuesta" },
      async () => { llamada = true; },
    ), /multimedia/);
  }
  assert.equal(llamada, false);
});

test("califica una práctica mixta con claves sin llamar al modelo", async () => {
  const preguntas = [
    { tipo: "mcq", opciones: ["A", "B"], respuesta_correcta: "B", puntos: 2 },
    { tipo: "true_false", respuesta_correcta: true, puntos: 1 },
    { tipo: "cloze", metadata: { answers: ["agua", "lavado"] }, puntos: 2 },
  ];
  assert.equal(todasPreguntasConCalificacionLocal(preguntas), true);
  assert.equal(todasPreguntasConCalificacionLocal([...preguntas, { tipo: "reading_matching" }]), false);
  const resultado = await calificarExamenLocal(preguntas, { 0: "B", 1: "true", 2: "agua|||error" }, () => {
    throw new Error("No debe usarse IA");
  });
  assert.equal(resultado.puntos_obtenidos, 4);
  assert.equal(resultado.puntos_totales, 5);
});

test("rechaza respuestas estructuradas que no tienen evaluador local", async () => {
  await assert.rejects(calificarExamenLocal(
    [{ tipo: "reading_matching", pregunta: "Relaciona" }],
    { 0: { a: 1 } },
    () => { throw new Error("No debe usarse IA"); },
  ), /respuesta estructurada/);
});

test("usa la evaluación de la PC para texto y conserva las claves locales", async () => {
  const preguntas = [
    { tipo: "true_false", respuesta_correcta: true, puntos: 1 },
    { tipo: "short_answer", pregunta: "Explica", puntos: 4 },
  ];
  const llamadas = [];
  const resultado = await calificarExamenLocal(preguntas, { 0: "true", 1: "respuesta" }, null, {
    origenIA: "de la PC",
    evaluarRespuesta: async (...argumentos) => {
      llamadas.push(argumentos);
      return { puntos: 3.6, feedback: "Correcta" };
    },
  });
  assert.deepEqual(llamadas, [[preguntas[1], "respuesta", 4]]);
  assert.equal(resultado.resultados[1].correcto, true);
  assert.match(resultado.resultados[1].feedback, /IA de la PC/);
  assert.equal(resultado.puntos_obtenidos, 4.6);
});

test("no acepta una calificación inválida de la PC", async () => {
  await assert.rejects(calificarExamenLocal(
    [{ tipo: "short_answer", pregunta: "Explica", puntos: 2 }],
    { 0: "respuesta" },
    null,
    { evaluarRespuesta: async () => ({ puntos: 3, feedback: "bien" }) },
  ), /Pregunta 1.*fuera de rango/);
});
