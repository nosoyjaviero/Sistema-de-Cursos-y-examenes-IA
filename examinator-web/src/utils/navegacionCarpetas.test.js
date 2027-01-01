import test from "node:test";
import assert from "node:assert/strict";
import { obtenerRutaPadreCarpeta } from "./navegacionCarpetas.js";

test("volver conserva la carpeta padre con separadores mixtos", () => {
  assert.equal(obtenerRutaPadreCarpeta("Curso\\Tema/Subtema"), "Curso/Tema");
  assert.equal(obtenerRutaPadreCarpeta("Curso/Tema\\Subtema", "\\"), "Curso\\Tema");
});

test("volver desde una carpeta de primer nivel conduce a la raíz", () => {
  assert.equal(obtenerRutaPadreCarpeta("Curso/"), "");
  assert.equal(obtenerRutaPadreCarpeta(""), "");
});
