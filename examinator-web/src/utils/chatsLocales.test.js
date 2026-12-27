import assert from "node:assert/strict";
import test from "node:test";
import "fake-indexeddb/auto";
import { solicitarChatLocal } from "./chatsLocales.js";

const valores = new Map();
globalThis.localStorage = {
  getItem: (key) => valores.get(key) ?? null,
  setItem: (key, value) => valores.set(key, String(value)),
  removeItem: (key) => valores.delete(key),
};

test("guarda, recupera y elimina chats de forma aislada por cuenta", async () => {
  localStorage.setItem("examinator_cuenta_usuario", "ana");
  localStorage.setItem("examinator_cuenta_id", "id-ana");
  const mensaje = [{ tipo: "usuario", texto: "Pregunta sintética" }];
  const guardado = await solicitarChatLocal("/api/chats/guardar", {
    method: "POST",
    body: JSON.stringify({ nombre: "Prueba", mensajes: mensaje }),
  });
  const { id } = await guardado.json();
  assert.deepEqual((await (await solicitarChatLocal(`/api/chats/${id}`)).json()).mensajes, mensaje);
  localStorage.setItem("examinator_cuenta_usuario", "berta");
  localStorage.setItem("examinator_cuenta_id", "id-berta");
  assert.deepEqual((await (await solicitarChatLocal("/api/chats/historial")).json()).chats, []);
  await assert.rejects(solicitarChatLocal(`/api/chats/${id}`), /ya no existe/);
  localStorage.setItem("examinator_cuenta_usuario", "ana");
  localStorage.setItem("examinator_cuenta_id", "id-ana");
  assert.equal((await (await solicitarChatLocal("/api/chats/contenido")).json()).chats.length, 1);
  await solicitarChatLocal(`/api/chats/${id}`, { method: "DELETE" });
  assert.deepEqual((await (await solicitarChatLocal("/api/chats/historial")).json()).chats, []);
});

test("no guarda una operación pendiente después de cambiar de cuenta", async () => {
  localStorage.setItem("examinator_cuenta_usuario", "ana");
  localStorage.setItem("examinator_cuenta_id", "id-ana");
  const guardado = solicitarChatLocal("/api/chats/guardar", {
    method: "POST",
    body: JSON.stringify({ nombre: "Prueba", mensajes: [] }),
  });
  localStorage.setItem("examinator_cuenta_usuario", "berta");
  localStorage.setItem("examinator_cuenta_id", "id-berta");
  await assert.rejects(guardado, /cuenta cambió/);
  assert.deepEqual((await (await solicitarChatLocal("/api/chats/historial")).json()).chats, []);
});
