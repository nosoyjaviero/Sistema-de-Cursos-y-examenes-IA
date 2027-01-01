import test from "node:test";
import assert from "node:assert/strict";
import { actualizarDescargas, porcentajeTotal } from "./panelDescargas.js";
import { ordenarModelos } from "./ordenModelos.js";
import { elegirServidor } from "./servidoresPC.js";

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
  assert.equal(elegirServidor([otra, mia], "mia", false), mia);
  assert.equal(elegirServidor([otra], "", false), null);
  assert.equal(elegirServidor([otra], "", true), otra);
  assert.equal(elegirServidor([otra, mia], "", true), null);
});
