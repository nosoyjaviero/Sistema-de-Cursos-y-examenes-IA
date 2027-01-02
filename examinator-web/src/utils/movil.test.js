import test from "node:test";
import assert from "node:assert/strict";
import { actualizarDescargas, porcentajeTotal } from "./panelDescargas.js";
import { ordenarModelos } from "./ordenModelos.js";
import { agregarServidor, elegirServidor } from "./servidoresPC.js";

const aviso = (variante, extra = {}) => ({ variante, bytes: 25, total: 100, ...extra });

test("el panel conserva los errores y retira lo terminado o cancelado", () => {
  let lista = actualizarDescargas([], aviso("npu"));
  lista = actualizarDescargas(lista, aviso("gpu", { bytes: 75 }));
  assert.equal(porcentajeTotal(lista), 50);
  lista = actualizarDescargas(lista, aviso("npu", { terminado: true, error: "Sin espacio" }));
  assert.equal(lista[0].error, "Sin espacio");
  assert.equal(porcentajeTotal(lista), 75);
  lista = actualizarDescargas(lista, aviso("gpu", { terminado: true }));
  lista = actualizarDescargas(lista, aviso("npu", { terminado: true, error: "x", cancelada: true }));
  assert.deepEqual(lista, []);
});

test("los modelos de tamaño desconocido van al final", () => {
  const modelos = [{ clave: "a", bytes: 0 }, { clave: "b", bytes: 2 }, { clave: "c", bytes: 1 }];
  const claves = (orden) => ordenarModelos(modelos, orden, "b").map(({ clave }) => clave).join("");
  assert.equal(claves("menor"), "cba");
  assert.equal(claves("mayor"), "bca");
  assert.equal(claves("recomendados"), "bac");
});

test("nunca cambia de PC sin que el usuario lo elija", () => {
  const otra = { serverId: "otra" };
  const mia = { serverId: "mia" };
  assert.equal(elegirServidor([otra], "mia", true), null);
  assert.equal(elegirServidor([otra, mia], "mia", false), null);
  assert.equal(elegirServidor([otra, mia], "mia", true), mia);
  assert.equal(elegirServidor([otra], "", false), null);
  assert.equal(elegirServidor([otra], "", true), otra);
  assert.equal(elegirServidor([otra, mia], "", true), null);
});

test("servidores con el mismo identificador se conservan y requieren elección explícita", () => {
  const primera = { serverId: "mia", name: "pc", baseUrl: "https://192.168.1.35:8000" };
  const segunda = { serverId: "mia", name: "pc-2", baseUrl: "https://192.168.1.43:8000" };
  let servidores = agregarServidor([], primera);
  servidores = agregarServidor(servidores, segunda);
  assert.equal(servidores.length, 2);
  assert.equal(elegirServidor(servidores, "mia", true), null);
  assert.equal(elegirServidor(servidores, "mia", true, "pc-2"), segunda);
  assert.equal(elegirServidor([primera], "mia", true, "pc-2"), null);
  const nueva = { ...primera, baseUrl: "https://192.168.1.36:8000" };
  servidores = agregarServidor(servidores, nueva);
  assert.equal(servidores.length, 2);
  assert.equal(elegirServidor(servidores, "mia", true, "pc"), nueva);
});
