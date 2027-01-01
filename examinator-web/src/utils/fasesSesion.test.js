import assert from "node:assert/strict";
import test from "node:test";
import { omitirFaseCalentamiento } from "./fasesSesion.js";

test("omits warm-up and transfers its duration to the next phase", () => {
  const fases = [
    { tipo: "calentamiento", duracion: 300 },
    { tipo: "errores", duracion: 1200 },
    { tipo: "cierre", duracion: 300 },
  ];

  assert.deepEqual(omitirFaseCalentamiento(fases), [
    { tipo: "errores", duracion: 1500 },
    { tipo: "cierre", duracion: 300 },
  ]);
  assert.equal(fases[0].tipo, "calentamiento");
});

test("transfers only the remaining warm-up time when resuming an old session", () => {
  assert.deepEqual(
    omitirFaseCalentamiento(
      [
        { tipo: "calentamiento", duracion: 300 },
        { tipo: "errores", duracion: 1200 },
      ],
      240,
    ),
    [{ tipo: "errores", duracion: 1440 }],
  );
});

test("keeps plans without a warm-up unchanged", () => {
  const fases = [{ tipo: "errores", duracion: 1200 }];
  assert.equal(omitirFaseCalentamiento(fases), fases);
});
