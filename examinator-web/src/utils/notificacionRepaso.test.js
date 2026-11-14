import assert from "node:assert/strict";
import test from "node:test";
import { crearCuerpoAvisoRepaso } from "./notificacionRepaso.js";

test("uses the pending review summary when reviews are due", () => {
  assert.equal(
    crearCuerpoAvisoRepaso({ total: 3, body: "Notas: 1. Flashcards: 2" }),
    "Notas: 1. Flashcards: 2",
  );
});

test("keeps a daily Android reminder scheduled when nothing is due yet", () => {
  assert.equal(
    crearCuerpoAvisoRepaso({ total: 0, body: "" }),
    "Abre Examinator para comprobar los repasos pendientes de hoy.",
  );
});
