import assert from "node:assert/strict";
import test from "node:test";
import { notaPendienteParaRepaso } from "./resumenNotificacionesRepaso.js";

test("detects notes due for review and excludes notes reviewed today", () => {
  const ahora = new Date("2026-10-06T12:00:00-06:00");

  assert.equal(notaPendienteParaRepaso({}, ahora), true);
  assert.equal(
    notaPendienteParaRepaso(
      { proximaRevision: "2026-10-06T08:00:00-06:00" },
      ahora,
    ),
    true,
  );
  assert.equal(
    notaPendienteParaRepaso(
      { proximaRevision: "2026-10-07T08:00:00-06:00" },
      ahora,
    ),
    false,
  );
  assert.equal(
    notaPendienteParaRepaso(
      {
        ultima_revision: "2026-10-06T08:00:00-06:00",
        proximaRevision: "2026-10-05T08:00:00-06:00",
      },
      ahora,
    ),
    false,
  );
});
