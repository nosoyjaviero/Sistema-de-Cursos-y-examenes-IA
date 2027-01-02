import assert from "node:assert/strict";
import { test } from "node:test";
import {
  generarEnServidorIA,
  limpiarServidoresIA,
  registrarServidorIA,
  servidorIA,
} from "./servidorIA.js";
import { ejecutarModelo, modeloDescargado } from "./modelosLocales.js";

const responder = (lineas) => async (url) => {
  assert.equal(url, "http://192.168.1.9:11500/api/chat");
  return new Response(lineas.join("\n"));
};

test("el servidor de IA detectado funciona como un modelo más y une los fragmentos", async (t) => {
  limpiarServidoresIA();
  assert.equal(await modeloDescargado("servidor_ia"), false);
  registrarServidorIA({ name: "ia", host: "192.168.1.9", port: 11500, equipo: "PC-IA" });
  assert.equal(servidorIA().equipo, "PC-IA");
  assert.equal(await modeloDescargado("servidor_ia"), true);
  t.mock.method(globalThis, "fetch", responder([
    "", "", '{"message":{"content":"Ho"},"done":false}', '{"message":{"content":"la"},"done":true}',
  ]));
  assert.equal(await ejecutarModelo("servidor_ia", "generar", { mensajes: [] }), "Hola");
});

test("no acepta errores ni respuestas cortadas del servidor de IA", async (t) => {
  registrarServidorIA({ name: "ia", host: "192.168.1.9", port: 11500 });
  const fetch = t.mock.method(globalThis, "fetch", responder(['{"error":"sin memoria"}']));
  await assert.rejects(generarEnServidorIA([]), /sin memoria/);
  fetch.mock.mockImplementation(responder(['{"message":{"content":"a medias"},"done":false}']));
  await assert.rejects(generarEnServidorIA([]), /no completó/);
});
