import assert from "node:assert/strict";
import test from "node:test";
import katex from "katex";
import {
  esDesarrolloLatexMultilinea,
  leerTranscripcionLatex,
  normalizarSaltosLineaLatex,
} from "./normalizarLatex.js";

test("turns plain newline-separated expressions into visible aligned rows", () => {
  const actual = normalizarSaltosLineaLatex("x = 1\nx + 2 = 3");
  assert.match(actual, /\\begin\{gathered\}/);
  assert.match(actual, /x = 1 \\\\\nx \+ 2 = 3/);
});

test("adds row separators inside aligned environments that use plain newlines", () => {
  const actual = normalizarSaltosLineaLatex(
    "\\begin{aligned}\nx &= 1\nx + 2 &= 3\n\\end{aligned}",
  );
  assert.match(actual, /x &= 1 \\\\\nx \+ 2 &= 3/);
});

test("does not duplicate explicit row separators", () => {
  const actual = normalizarSaltosLineaLatex(
    "\\begin{aligned}\nx &= 1 \\\\\nx + 2 &= 3\n\\end{aligned}",
  );
  assert.equal((actual.match(/\\\\/g) || []).length, 1);
});

test("converts JSON-escaped line endings to real editor lines", () => {
  const transcripcion = leerTranscripcionLatex(
    '```json\n{"pregunta_latex":"f\\\\(x\\\\)","respuesta_esperada_latex":"x=1\\\\nx=2","materia":"Matemáticas"}\n```',
  );
  assert.equal(transcripcion.pregunta, "f\\(x\\)");
  assert.equal(transcripcion.solucion, "x=1\nx=2");
  assert.equal(transcripcion.materia, "Matemáticas");
});

test("accepts common alternate JSON field names and nested response objects", () => {
  const transcripcion = leerTranscripcionLatex(
    '{"resultado":{"enunciado_latex":"x^2","solucion_esperada_latex":"x=2"}}',
  );
  assert.equal(transcripcion.pregunta, "x^2");
  assert.equal(transcripcion.solucion, "x=2");
});

test("rejects incomplete JSON without clearing the editor values", () => {
  assert.throws(
    () => leerTranscripcionLatex('{"pregunta_latex":"","respuesta_esperada_latex":""}'),
    /no vacío/,
  );
});

test("detects multiline equation-only content as a display-math block", () => {
  assert.equal(esDesarrolloLatexMultilinea("x=1\ny=2"), true);
  assert.equal(esDesarrolloLatexMultilinea("Texto introductorio\nx=1"), false);
});

test("KaTeX renders each normalized equation as its own visual row", () => {
  for (const source of [
    "x=1\ny=2",
    "\\begin{aligned}\nx &= 1\nx+2 &= 3\n\\end{aligned}",
  ]) {
    const html = katex.renderToString(normalizarSaltosLineaLatex(source), {
      displayMode: true,
    });
    assert.equal((html.match(/<mtr/g) || []).length, 2);
  }
});
