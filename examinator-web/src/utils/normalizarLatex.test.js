import assert from "node:assert/strict";
import test from "node:test";
import katex from "katex";
import {
  esDesarrolloLatexMultilinea,
  leerTranscripcionLatex,
  normalizarEspaciadoFilasLatex,
  normalizarSaltosLineaLatex,
  normalizarTextoLatexDesdeJson,
  parsearJsonConLatex,
  separarListaLatex,
  tieneDelimitadoresEnEntornoMatematico,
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
    '```json\n{"pregunta_latex":"f\\\\(x\\\\)","respuesta_esperada_latex":"x=1\\nx=2","materia":"Matemáticas"}\n```',
  );
  assert.equal(transcripcion.pregunta, "f\\(x\\)");
  assert.equal(transcripcion.solucion, "x=1\nx=2");
  assert.equal(transcripcion.materia, "Matemáticas");
});

test("recovers raw LaTeX commands and unescaped quotes from pasted JSON", () => {
  const transcripcion = leerTranscripcionLatex(
    String.raw`{"materia":"Matemáticas","pregunta_latex":"\text{Fracciones de "lo que queda"}\\\frac{1}{3}","respuesta_esperada_latex":"\begin{aligned}x &= \frac{1}{3}\\y &= 2\end{aligned}","explicacion":"Procedimiento paso a paso."}`,
  );

  assert.equal(
    transcripcion.pregunta,
    String.raw`\text{Fracciones de "lo que queda"}\\\frac{1}{3}`,
  );
  assert.equal(
    transcripcion.solucion,
    String.raw`\begin{aligned}x &= \frac{1}{3}\\y &= 2\end{aligned}`,
  );
});

test("recovers LaTeX strings in pasted evaluation JSON", () => {
  const resultado = parsearJsonConLatex(
    String.raw`{"puntuacion":75,"feedback":"\text{Bien planteado}","solucion":"\frac{3}{4}"}`,
  );

  assert.equal(resultado.puntuacion, 75);
  assert.equal(resultado.feedback, String.raw`\text{Bien planteado}`);
  assert.equal(resultado.solucion, String.raw`\frac{3}{4}`);
});

test("does not mistake LaTeX commands beginning with n, r, or t for newlines", () => {
  const latex = String.raw`\nabla f + \newcommand{\R}{\mathbb{R}} + \right)`;
  assert.equal(normalizarTextoLatexDesdeJson(latex), latex);
  assert.equal(normalizarTextoLatexDesdeJson(String.raw`x=1\nx=2`), "x=1\nx=2");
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

test("separates a LaTeX list without dropping the surrounding question", () => {
  const source = String.raw`\begin{gathered}\text{Pregunta}\\ x=1\end{gathered}
\begin{enumerate}
\item(a) \text{El dominio }D.
\item(b) \text{El ámbito de }h.
\end{enumerate}
\textbf{Descripción:} \text{Una gráfica.}`;
  const parts = separarListaLatex(source);
  assert.deepEqual(parts.map((part) => part.tipo), ["contenido", "lista", "contenido"]);
  assert.match(parts[0].texto, /Pregunta/);
  assert.deepEqual(parts[1].items, [
    String.raw`(a) \text{El dominio }D.`,
    String.raw`(b) \text{El ámbito de }h.`,
  ]);
  assert.match(parts[2].texto, /Descripción/);
});

test("accepts alphabetic enumerate labels without including them in the first item", () => {
  const parts = separarListaLatex(String.raw`\begin{enumerate}[label=\alph*)]
\item El dominio \(D\).
\item El ámbito.
\end{enumerate}`);
  assert.equal(parts[0].etiqueta, String.raw`label=\alph*)`);
  assert.deepEqual(parts[0].items, [String.raw`El dominio \(D\).`, "El ámbito."]);
  assert.equal(separarListaLatex(String.raw`\begin{enumerate}[label=\Roman*]\item x\end{enumerate}`), null);
});

test("rejects incomplete or nested LaTeX lists instead of discarding content", () => {
  for (const source of [
    String.raw`\begin{enumerate}\item x`,
    String.raw`\begin{enumerate}\item x\begin{enumerate}\item y\end{enumerate}\end{enumerate}`,
    String.raw`\begin{enumerate}texto\item x\end{enumerate}`,
  ]) {
    assert.equal(separarListaLatex(source), null);
  }
});

test("repairs malformed row spacing without changing the saved transcription", () => {
  const source = String.raw`\begin{gathered}
\text{Encabezado}\\\(4pt\)
\text{Ejercicio}\\\\\[8pt\)
\text{Fin}
\end{gathered}`;
  const repaired = normalizarEspaciadoFilasLatex(source);
  assert.match(repaired, /Encabezado\}\\\\\[4pt\]/);
  assert.match(repaired, /Ejercicio\}\\\\\[8pt\]/);
  assert.doesNotThrow(() => katex.renderToString(normalizarSaltosLineaLatex(repaired)));
  assert.match(source, /\\\(4pt\\\)/);
  const outsideMath = String.raw`Texto\\\(4pt\)`;
  assert.equal(normalizarEspaciadoFilasLatex(outsideMath), outsideMath);
});

test("detects math delimiters inside environments without guessing interval endpoints", () => {
  const source = String.raw`\begin{aligned}
&D=(-\infty,-1)\cup\(0,+\\infty).\\\\\[8pt\)
&\operatorname{Im}(h)=\(-3,+\\infty).
\end{aligned}`;
  const repaired = normalizarEspaciadoFilasLatex(source);
  assert.equal(tieneDelimitadoresEnEntornoMatematico(repaired), true);
  assert.match(repaired, /\\cup\\\(0/);
  assert.match(repaired, /=\\\(-3/);
  assert.equal(tieneDelimitadoresEnEntornoMatematico(
    String.raw`Texto \(x+1\) \begin{aligned}x&=1\\[8pt] y&=2\end{aligned}`,
  ), false);
  assert.equal(tieneDelimitadoresEnEntornoMatematico(
    String.raw`\begin{aligned}x &= \(1\)\end{aligned}`,
  ), true);
});
