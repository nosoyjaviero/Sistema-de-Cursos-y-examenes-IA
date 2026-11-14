import assert from "node:assert/strict";
import test from "node:test";
import { obtenerTiempoRestanteTrasDescanso } from "./temporizadorSesion.js";

test("resumes the phase from the saved remaining time after a break", () => {
  assert.equal(obtenerTiempoRestanteTrasDescanso(612, 1500), 612);
});

test("falls back to the phase duration when no remaining time was saved", () => {
  assert.equal(obtenerTiempoRestanteTrasDescanso(null, 1500), 1500);
});
