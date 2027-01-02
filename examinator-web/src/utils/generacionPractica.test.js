import assert from "node:assert/strict";
import test from "node:test";
import { contenidoDocumentoPractica, crearSolicitudPractica, generarPracticaLocal } from "./generacionPractica.js";
import { calificarRespuestaMCQ } from "./evaluacionMCQ.js";
import { evaluarVerdaderoFalso } from "./evaluacionVerdaderoFalso.js";

test("incluye el material seleccionado y las instrucciones del formato", () => {
  const solicitud = crearSolicitudPractica({
    tipo: "mcq",
    dificultad: "media",
    numeroPreguntas: 3,
    material: "La fotosíntesis ocurre en los cloroplastos.",
  });

  assert.match(solicitud.prompt, /La fotosíntesis ocurre en los cloroplastos/);
  assert.match(solicitud.prompt, /exactamente 3 preguntas/);
  assert.match(solicitud.prompt, /cuatro opciones/);
  assert.equal(solicitud.total_preguntas, 3);
  assert.deepEqual(solicitud.cantidades_por_tipo, { mcq: 3 });
});

test("mapea los casos de estudio al tipo que espera el generador", () => {
  const solicitud = crearSolicitudPractica({
    tipo: "caso_estudio",
    dificultad: "difícil",
    numeroPreguntas: 5,
    material: "Contenido de estudio",
  });

  assert.deepEqual(solicitud.cantidades_por_tipo, { case_study: 5 });
  assert.match(solicitud.prompt, /"tipo": "case_study"/);
});

test("genera un prompt por bloques con una distribución mixta y sin repeticiones", () => {
  const solicitud = crearSolicitudPractica({
    dificultad: "media",
    cantidadesPorTipo: {
      mcq: 2,
      true_false: 1,
      cloze: 1,
      short_answer: 0,
      open_question: 1,
      caso_estudio: 1,
    },
    nombre: "Biología celular",
    material: "La fotosíntesis ocurre en los cloroplastos.",
  });

  assert.equal(solicitud.total_preguntas, 6);
  assert.deepEqual(solicitud.cantidades_por_tipo, {
    mcq: 2,
    true_false: 1,
    cloze: 1,
    open_question: 1,
    case_study: 1,
  });
  assert.match(solicitud.prompt, /progresión coherente/);
  assert.match(solicitud.prompt, /no repitas ni reformules/);
  assert.match(solicitud.prompt, /Biología celular/);
  assert.match(solicitud.prompt, /Respeta estos formatos de salida/);
});

test("rechaza material vacío en lugar de generar ejercicios genéricos", () => {
  assert.throws(
    () =>
      crearSolicitudPractica({
        tipo: "mcq",
        dificultad: "media",
        numeroPreguntas: 3,
        material: "  ",
      }),
    /No se pudo cargar el contenido/,
  );
});

test("genera una pregunta local a la vez con material y claves calificables", async () => {
  const llamadas = [];
  const progreso = [];
  const salida = [
    { tipo: "mcq", pregunta: "¿Dónde ocurre la fotosíntesis?", opciones: ["Cloroplasto", "Núcleo", "Vacuola", "Pared"], respuesta_correcta: "A" },
    { tipo: "mcq", pregunta: "¿Qué orgánulo capta luz?", opciones: ["Núcleo", "Cloroplasto", "Vacuola", "Pared"], respuesta_correcta: "B" },
  ];
  const preguntas = await generarPracticaLocal(
    { tipo: "mcq", dificultad: "media", numeroPreguntas: 2, material: "La fotosíntesis ocurre en los cloroplastos." },
    async (mensajes) => { llamadas.push(mensajes); return `\`\`\`json\n${JSON.stringify(salida[llamadas.length - 1])}\n\`\`\``; },
    (actual, total) => progreso.push([actual, total]),
  );
  assert.equal(preguntas.length, 2);
  assert.match(llamadas[0][1].content, /fotosíntesis ocurre/);
  assert.match(llamadas[1][1].content, /Dónde ocurre/);
  assert.deepEqual(progreso, [[1, 2], [2, 2]]);
  assert.equal(calificarRespuestaMCQ(preguntas[0], "Cloroplasto").correcta, true);
});

test("acepta verdadero/falso booleano y se puede calificar", async () => {
  const preguntas = await generarPracticaLocal(
    { tipo: "true_false", dificultad: "facil", numeroPreguntas: 1, material: "La Tierra gira." },
    async () => JSON.stringify({ tipo: "true_false", pregunta: "La Tierra gira.", respuesta_correcta: false }),
  );
  assert.equal(evaluarVerdaderoFalso(preguntas[0], "Falso").correcta, true);
});

test("lee el documento sincronizado y explica si falta o no tiene texto", () => {
  const archivos = [{ ruta: "Curso/tema.txt", contenido: "Texto sincronizado" }, { ruta: "Curso/imagen.png", contenido: "" }];
  assert.equal(contenidoDocumentoPractica(archivos, "Curso/tema.txt"), "Texto sincronizado");
  assert.throws(() => contenidoDocumentoPractica(archivos, "Curso/ausente.txt"), /Sincronízalo/);
  assert.throws(() => contenidoDocumentoPractica(archivos, "Curso/imagen.png"), /no contiene texto legible/);
});

test("rechaza resultados inválidos o repetidos y material excesivo", async () => {
  const solicitud = { tipo: "mcq", dificultad: "media", numeroPreguntas: 2, material: "Texto" };
  await assert.rejects(generarPracticaLocal(solicitud, async () => "no es JSON"), /Pregunta 1.*JSON válido/);
  await assert.rejects(generarPracticaLocal(solicitud, async () => JSON.stringify({
    tipo: "mcq", pregunta: "¿Ejemplo?", opciones: ["A", "B"], respuesta_correcta: "A",
  })), /Pregunta 1.*datos necesarios/);
  await assert.rejects(generarPracticaLocal(solicitud, async () => JSON.stringify({
    tipo: "mcq", pregunta: "¿Ejemplo?", opciones: ["Uno", "Dos", "Tres", "Cuatro"], respuesta_correcta: "A",
  })), /Pregunta 2.*repitió/);
  await assert.rejects(generarPracticaLocal({ ...solicitud, material: "x".repeat(6001) }, async () => ""), /máximo 6000/);
  await assert.rejects(generarPracticaLocal({ ...solicitud, tipo: "cloze" }, async () => ""), /solo permite resolver/);
});
