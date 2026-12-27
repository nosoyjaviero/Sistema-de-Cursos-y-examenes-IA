import test from "node:test";
import assert from "node:assert/strict";
import { compilarFuncion, generarTikz, leerTikz, muestrearGrafica } from "./graficas.js";

const ejemplo = {
  expresion: "1/x", xmin: -5, xmax: 5, ymin: -5, ymax: 5,
  dominioMin: -4, dominioMax: 4, verticales: [0], horizontales: [0],
  puntos: [{ x: 1, y: 1, abierto: true }, { x: 2, y: 0.5, abierto: false }],
};

test("conserva función, dominio, puntos y asíntotas al guardar como PGFPlots", () => {
  assert.deepEqual(leerTikz(generarTikz(ejemplo)), ejemplo);
  assert.ok(Math.abs(compilarFuncion("sin(pi/2)")(0) - 1) < 1e-10);
});

test("no une segmentos a través de una asíntota vertical", () => {
  const segmentos = muestrearGrafica(ejemplo);
  assert.ok(segmentos.length >= 2);
  assert.ok(segmentos.every((segmento) =>
    segmento.every((punto) => punto.x < 0) || segmento.every((punto) => punto.x > 0),
  ));
});

test("acepta espacios, saltos y opciones reordenadas en el subconjunto PGFPlots", () => {
  const codigo = generarTikz(ejemplo)
    .replace("axis lines=middle,trig format plots=rad,xmin=-5,xmax=5,ymin=-5,ymax=5",
      "xmax = 5,\n xmin = -5, axis lines = middle, ymin=-5, ymax=5, trig format plots=rad")
    .replace("domain=-4:4,samples=400", "samples=300, domain = -4 : 4")
    .replace("only marks,mark=o", "mark=o, only marks");
  assert.deepEqual(leerTikz(codigo), ejemplo);
});

test("rechaza comandos y expresiones no admitidos en lugar de interpretarlos parcialmente", () => {
  assert.throws(() => compilarFuncion("import('modulo')"), /no admitida/);
  assert.throws(() => compilarFuncion("2x"), /multiplicación/);
  assert.throws(() => leerTikz(generarTikz(ejemplo).replace("\\end{axis}", "\\input{archivo}\n\\end{axis}")), /no admitidos/);
  assert.throws(() => leerTikz(generarTikz(ejemplo).replace("axis lines=middle", "axis lines=middle,hide axis")), /opciones/);
  assert.throws(() => leerTikz(generarTikz(ejemplo).replace("trig format plots=rad,", "")), /radianes/);
  assert.throws(() => generarTikz({ ...ejemplo, xmin: "NaN" }), /finito/);
});
