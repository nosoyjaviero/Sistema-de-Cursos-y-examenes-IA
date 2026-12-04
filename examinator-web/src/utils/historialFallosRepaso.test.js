import assert from "node:assert/strict";
import test from "node:test";
import { obtenerResumenFallosRepaso } from "./historialFallosRepaso.js";

test("counts failed answers and keeps their submitted responses", () => {
  assert.deepEqual(
    obtenerResumenFallosRepaso({
      historial_respuestas: [
        {
          respuesta: "B",
          correcta: false,
          fecha: "2026-11-06",
          feedback: "Revisa la concordancia.",
        },
        { respuesta: "C", correcta: true },
        { respuesta_usuario: "A", esCorrecta: false },
      ],
      veces_fallada: 0,
    }),
    {
      cantidad: 2,
      respuestasFallidas: [
        {
          id: "2026-11-06-0",
          respuesta: "B",
          fecha: "2026-11-06",
          contexto: null,
          feedback: "Revisa la concordancia.",
        },
        {
          id: "fallo-1",
          respuesta: "A",
          fecha: null,
          contexto: null,
          feedback: null,
        },
      ],
    },
  );
});

test("keeps the larger legacy failure count and marks missing response history", () => {
  assert.deepEqual(
    obtenerResumenFallosRepaso({
      veces_fallada: 3,
      historial_respuestas: [{ respuesta: "B", correcta: false }],
    }),
    {
      cantidad: 3,
      respuestasFallidas: [
        {
          id: "fallo-0",
          respuesta: "B",
          fecha: null,
          contexto: null,
          feedback: null,
        },
      ],
    },
  );
});

test("does not report a failure for an answer history with only correct attempts", () => {
  assert.deepEqual(
    obtenerResumenFallosRepaso({
      historial_respuestas: [{ respuesta: "C", correcta: true }],
    }),
    { cantidad: 0, respuestasFallidas: [] },
  );
});

test("shows the saved original answer when a failed item has no response history", () => {
  assert.deepEqual(
    obtenerResumenFallosRepaso({
      correcto: false,
      respuesta_usuario_inicial: ["there's", "wrong"],
      fecha: "2026-11-06",
    }),
    {
      cantidad: 1,
      respuestasFallidas: [
        {
          id: "respuesta-original",
          respuesta: "there's|||wrong",
          fecha: "2026-11-06",
          contexto: "practica_inicial",
          feedback: null,
        },
      ],
    },
  );
});

test("fills a missing failed-history response from the original saved answer", () => {
  const { respuestasFallidas } = obtenerResumenFallosRepaso({
    respuesta_usuario_inicial: "there's, wrong",
    historial_respuestas: [{ correcta: false, respuesta: "" }],
  });

  assert.equal(respuestasFallidas[0].respuesta, "there's, wrong");
});
