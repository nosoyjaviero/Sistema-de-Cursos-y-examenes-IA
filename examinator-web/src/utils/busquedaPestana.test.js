import assert from "node:assert/strict";
import test from "node:test";
import { contieneTextoBusqueda, estaEnCarpetaBusqueda } from "./busquedaPestana.js";

test("busca texto en bloques anidados sin distinguir acentos", () => {
  assert.equal(contieneTextoBusqueda({ bloques: [{ contenido: "Biología celular" }] }, "biologia"), true);
  assert.equal(contieneTextoBusqueda({ bloques: [{ contenido: "Álgebra" }] }, "biologia"), false);
  assert.equal(contieneTextoBusqueda("data:image/png;base64,abc", "abc"), false);
});

test("limita resultados a la carpeta y sus descendientes", () => {
  assert.equal(estaEnCarpetaBusqueda("Curso\\Tema\\Lección", "Curso/Tema"), true);
  assert.equal(estaEnCarpetaBusqueda("Curso/Temario", "Curso/Tema"), false);
  assert.equal(estaEnCarpetaBusqueda("", ""), true);
});
