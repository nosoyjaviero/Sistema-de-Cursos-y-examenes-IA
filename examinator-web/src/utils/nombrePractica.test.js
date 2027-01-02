import assert from "node:assert/strict";
import test from "node:test";
import { nombreGeneradoPractica, nombreVisiblePractica } from "./nombrePractica.js";

test("prioriza el nombre configurado frente a la ruta antigua", () => {
  assert.equal(nombreVisiblePractica({ titulo: "  Anatomía  ", ruta: "Curso\\tema" }), "Anatomía");
  assert.equal(nombreVisiblePractica({ nombre: "Historia", ruta: "Curso/tema" }), "Historia");
  assert.equal(nombreVisiblePractica({ ruta: "Curso\\tema" }), "tema");
  assert.equal(nombreVisiblePractica({}), "Práctica");
});

test("recupera un nombre generado sin exigirlo en prácticas anteriores", () => {
  assert.equal(nombreGeneradoPractica([{ pregunta: "A" }, { nombre_practica: "  Células  " }]), "Células");
  assert.equal(nombreGeneradoPractica([{ nombre_practica: "" }]), "");
});
