import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({
  appType: "custom",
  logLevel: "silent",
  server: { middlewareMode: true },
});
after(() => vite.close());

test("muestra la pregunta verdadero/falso sin respuesta ni calificación previa", async () => {
  const { default: Componente } = await vite.ssrLoadModule(
    "/src/components/CalificacionVerdaderoFalso.jsx",
  );
  const html = renderToStaticMarkup(createElement(Componente, {
    respuestaCorrectaDisponible: true,
    calificacion: null,
  }));
  assert.match(html, /Calificar esta pregunta/);
  assert.match(html, /disabled/);
});

test("conserva la calificación de verdadero/falso solo para la respuesta evaluada", async () => {
  const { default: Componente } = await vite.ssrLoadModule(
    "/src/components/CalificacionVerdaderoFalso.jsx",
  );
  const props = {
    respuestaCorrectaDisponible: true,
    calificacion: {
      respuestaUsuario: "verdadero",
      resultado: { correcta: true, puntos: 1, puntosMaximos: 1 },
    },
  };
  assert.match(renderToStaticMarkup(createElement(Componente, {
    ...props, respuestaUsuario: "verdadero",
  })), /Correcta/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(Componente, {
    ...props, respuestaUsuario: "falso",
  })), /Correcta/);
});

test("muestra Cloze sin respuesta ni calificación previa", async () => {
  const { default: Componente } = await vite.ssrLoadModule(
    "/src/components/CalificacionCloze.jsx",
  );
  const html = renderToStaticMarkup(createElement(Componente, {
    pregunta: { tipo: "cloze", pregunta: "El cielo es ___", metadata: { answers: ["azul"] } },
    calificacion: null,
  }));
  assert.match(html, /Calificar esta pregunta/);
  assert.match(html, /disabled/);
});
