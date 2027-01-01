import assert from "node:assert/strict";
import test from "node:test";
import {
  carpetaDesactivadaEnRepaso,
  convertirFechaRepasoALocal,
  errorTieneRevisionVencida,
  filtrarItemsActivosRepaso,
  itemPerteneceACarpetaSesion,
  normalizarRutaRepaso,
  obtenerClaveUnicaErrorRepaso,
  obtenerFechaRevisionErrorRepaso,
  obtenerResultadosEvaluacionRepaso,
  obtenerRutaCarpetaItemRepaso,
  resultadoEsAciertoRepaso,
  resultadoEsErrorRepaso,
} from "./carpetasRepaso.js";

test("uses the first non-empty folder field for exclusion", () => {
  const item = { carpeta_ruta: "", carpeta: "Cursos/Química" };
  assert.equal(obtenerRutaCarpetaItemRepaso(item), "Cursos/Química");
  assert.equal(
    carpetaDesactivadaEnRepaso(
      { flashcards: { "cursos/química": true } },
      "flashcards",
      obtenerRutaCarpetaItemRepaso(item),
    ),
    true,
  );
});

test("normalizes absolute Windows paths relative to extracciones", () => {
  assert.equal(
    normalizarRutaRepaso(
      "C:\\Examinator\\extracciones\\Cursos\\Química\\practica_1.json",
    ),
    "cursos/química/practica_1.json",
  );
});

test("applies inherited exclusions and nested-folder exceptions", () => {
  const config = {
    notas: {
      "cursos": true,
      "cursos/química": false,
    },
  };
  assert.equal(
    carpetaDesactivadaEnRepaso(config, "notas", "Cursos/Historia"),
    true,
  );
  assert.equal(
    carpetaDesactivadaEnRepaso(config, "notas", "Cursos/Química/Unidad 1"),
    false,
  );
});

test("excludes disabled folders from calendar items but keeps active exceptions", () => {
  const items = [
    { carpeta_ruta: "Cursos/Idioma/Unidad 1" },
    { carpeta_ruta: "Cursos/Idioma/Unidad 2" },
    { carpeta_ruta: "Cursos/Historia" },
  ];
  const filtered = filtrarItemsActivosRepaso(
    items,
    {
      practicas: {
        "cursos/idioma": true,
        "cursos/idioma/unidad 1": false,
      },
    },
    "practicas",
  );

  assert.deepEqual(filtered, [items[0], items[2]]);
});

test("applies disabled course folders to each review category", () => {
  const items = [
    { carpeta_ruta: "Cursos/Idioma/Unidad 1" },
    { carpeta_ruta: "Cursos/Historia" },
  ];

  assert.deepEqual(
    filtrarItemsActivosRepaso(
      items,
      { cursos: { "cursos/idioma": true } },
      "examenes",
    ),
    [items[1]],
  );
});

test("excludes flashcards from disabled folders during session review", () => {
  const flashcards = [
    { id: "active", carpeta_ruta: "Cursos/Idioma" },
    { id: "disabled", carpeta_ruta: "Cursos/Química" },
  ];

  assert.deepEqual(
    filtrarItemsActivosRepaso(
      flashcards,
      { flashcards: { "cursos/química": true } },
      "flashcards",
    ),
    [flashcards[0]],
  );
});

test("matches items inside a selected folder using file-path fallback", () => {
  assert.equal(
    itemPerteneceACarpetaSesion(
      { ruta: "extracciones/Cursos/Química/practica_1.json" },
      "Cursos\\Química",
    ),
    true,
  );
  assert.equal(
    itemPerteneceACarpetaSesion(
      { ruta: "extracciones/Cursos/Historia/practica_1.json" },
      "Cursos/Química",
    ),
    false,
  );
});

test("uses a full Windows document path over a short stale folder name", () => {
  const item = {
    carpeta_ruta: "3",
    ruta_documento:
      "C:\\Examinator\\extracciones\\🏫 Escuela - Ingles\\Grammar in Use\\1\\3\\practica_1.json",
  };

  assert.equal(
    itemPerteneceACarpetaSesion(
      item,
      "🏫 Escuela - Ingles\\Grammar in Use\\1\\3",
    ),
    true,
  );
});

test("uses nested practice results when the direct results array is empty", () => {
  const nestedResults = [{ id: "reviewable-error", correcto: false }];
  assert.deepEqual(
    obtenerResultadosEvaluacionRepaso({
      resultados: [],
      resultado: { resultados: nestedResults },
    }),
    nestedResults,
  );
});

test("prefers populated direct results over nested results", () => {
  const directResults = [{ id: "direct-result" }];
  assert.deepEqual(
    obtenerResultadosEvaluacionRepaso({
      resultados: directResults,
      resultado: { resultados: [{ id: "nested-result" }] },
    }),
    directResults,
  );
});

test("keeps an overdue nested practice error for a selected ancestor folder", () => {
  const practice = {
    carpeta_ruta: "Cursos/Idioma/Unidad 1",
    resultados: [],
    resultado: {
      resultados: [
        {
          correcto: false,
          estado_error: "fallo",
          proxima_revision_error: "2026-09-28T10:46:26.173Z",
        },
      ],
    },
  };
  const [result] = obtenerResultadosEvaluacionRepaso(practice);

  assert.equal(itemPerteneceACarpetaSesion(practice, "Cursos/Idioma"), true);
  assert.equal(resultadoEsErrorRepaso(result), true);
  assert.equal(
    errorTieneRevisionVencida(result, new Date(2026, 8, 29, 3, 32)),
    true,
  );
});

test("keeps errors that failed during a later review even if originally correct", () => {
  assert.equal(
    resultadoEsErrorRepaso({
      correcto: true,
      estado_error: "fallo",
      corregido: false,
      estado_repaso: "fallo",
    }),
    true,
  );
});

test("classifies the reported overdue failed cloze as an error, not an acierto", () => {
  const error = {
    tipo: "cloze",
    correcto: false,
    puntos: 0,
    puntos_maximos: 2,
    proximaRevision: "2026-09-28T10:46:26.173Z",
  };
  assert.equal(resultadoEsErrorRepaso(error), true);
  assert.equal(resultadoEsAciertoRepaso(error), false);
  assert.equal(
    obtenerFechaRevisionErrorRepaso(error),
    "2026-09-28T10:46:26.173Z",
  );
  assert.equal(
    errorTieneRevisionVencida(error, new Date(2026, 8, 29, 3, 22)),
    true,
  );
});

test("classifies failed legacy results using English and status fields", () => {
  assert.equal(
    resultadoEsErrorRepaso({
      question: "Legacy failed item",
      correct: false,
      points: 0,
      max_points: 1,
    }),
    true,
  );
  assert.equal(
    resultadoEsErrorRepaso({
      estado_respuesta: "fallo",
      points: 0,
      max_points: 1,
    }),
    true,
  );
  assert.equal(
    resultadoEsErrorRepaso({
      tipo: "writing_short_libre",
      estado_respuesta: "fallo",
    }),
    true,
  );
  assert.equal(
    resultadoEsErrorRepaso({
      pregunta: "Resultado sin calificación",
      puntos: undefined,
      puntos_maximos: undefined,
    }),
    false,
  );
});

test("trusts the verdict of closed questions but not of scored open ones", () => {
  const resultado = {
    correcto: true,
    puntos: 0,
    puntos_maximos: 2,
  };
  const cerrada = { ...resultado, tipo: "mcq" };

  assert.equal(resultadoEsErrorRepaso(cerrada), false);
  assert.equal(resultadoEsAciertoRepaso(cerrada), true);
  assert.equal(resultadoEsErrorRepaso(resultado), true);
  assert.equal(resultadoEsAciertoRepaso(resultado), false);
});

test("requires 90 percent for Cloze items to enter success review", () => {
  for (const tipo of ["cloze", "reading_cloze"]) {
    const parcial = {
      tipo,
      correcto: true,
      puntos: 43,
      puntos_maximos: 48,
    };
    const perfecto = {
      tipo,
      correcto: true,
      puntos: 44,
      puntos_maximos: 48,
    };
    const sinCalificacion = { tipo, correcto: true };

    assert.equal(resultadoEsAciertoRepaso(parcial), false);
    assert.equal(resultadoEsErrorRepaso(parcial), true);
    assert.equal(resultadoEsAciertoRepaso(perfecto), true);
    assert.equal(resultadoEsErrorRepaso(perfecto), false);
    assert.equal(resultadoEsAciertoRepaso(sinCalificacion), false);
    assert.equal(resultadoEsErrorRepaso(sinCalificacion), true);
  }
});

test("does not surface an error before its scheduled day", () => {
  assert.equal(
    errorTieneRevisionVencida(
      { proximaRevision: "2026-09-30" },
      new Date(2026, 8, 29, 12),
    ),
    false,
  );
  assert.equal(
    errorTieneRevisionVencida(
      { proximaRevision: "2026-09-28" },
      new Date(2026, 8, 29, 12),
    ),
    true,
  );
});

test("treats date-only review dates as local calendar dates", () => {
  assert.equal(
    convertirFechaRepasoALocal("2026-09-28").getDate(),
    28,
  );
});

test("does not schedule a resolved error as a pending error", () => {
  const resultado = {
    correcto: false,
    estado_error: "ok",
    corregido: true,
    estado_repaso: "ok",
  };
  assert.equal(resultadoEsErrorRepaso(resultado), false);
  assert.equal(resultadoEsAciertoRepaso(resultado), true);
});

test("uses the error review date rather than the general review date", () => {
  assert.equal(
    obtenerFechaRevisionErrorRepaso({
      proximaRevision: "2026-10-03T06:00:00.000Z",
      proximaRevisionError: "2026-09-28T06:00:00.000Z",
    }),
    "2026-09-28T06:00:00.000Z",
  );
  assert.equal(
    obtenerFechaRevisionErrorRepaso({ proximaRevision: "2026-09-28" }),
    "2026-09-28",
  );
});

test("gives errors without IDs distinct keys within the same practice", () => {
  const errorA = {
    examen_id: "practice-1",
    indice_resultado: 2,
  };
  const errorB = {
    examen_id: "practice-1",
    indice_resultado: 6,
  };
  assert.notEqual(
    obtenerClaveUnicaErrorRepaso(errorA),
    obtenerClaveUnicaErrorRepaso(errorB),
  );
});

test("keeps subquestion keys distinct by their original question and subindex", () => {
  assert.notEqual(
    obtenerClaveUnicaErrorRepaso({
      es_subpregunta: true,
      examen_id: "practice-1",
      indice_original: 0,
      subindice: 2,
    }),
    obtenerClaveUnicaErrorRepaso({
      es_subpregunta: true,
      examen_id: "practice-1",
      indice_original: 0,
      subindice: 6,
    }),
  );
});
