import assert from "node:assert/strict";
import test from "node:test";
import { registrarAvance, textoVelocidad, velocidadDescarga } from "./controlDescargas.js";

test("calcula velocidad y tiempo restante sobre las últimas muestras", () => {
  registrarAvance("a", 0, 1000);
  registrarAvance("a", 20e6, 11000);
  assert.equal(velocidadDescarga("a", 11000), 2e6);
  assert.equal(textoVelocidad("a", 20e6, 260e6, 11000), "2,0 MB/s · faltan 2 min");
});

test("no promedia el tiempo detenido al reanudar", () => {
  registrarAvance("b", 5e6, 1000);
  registrarAvance("b", 6e6, 600000);
  assert.equal(velocidadDescarga("b", 600000), 0);
  registrarAvance("b", 7e6, 601000);
  assert.equal(velocidadDescarga("b", 601000), 1e6);
});
