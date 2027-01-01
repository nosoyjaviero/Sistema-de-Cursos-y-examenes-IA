import test from "node:test";
import assert from "node:assert/strict";
import { generarTikz, leerTikz } from "./graficas.js";
import { contieneGraficaTikz, detectarLatexCorrompido, graficasEnJson, instruccionesGraficaImagen } from "./graficasPractica.js";
import { ejercicioRequiereCorreccionLatex } from "./correccionesLatex.js";

test("las instrucciones contienen un ejemplo JSON con una gráfica representable", () => {
  const prompt = instruccionesGraficaImagen();
  const ejemplo = JSON.parse(prompt.slice(prompt.indexOf('[\n')));
  const [grafica] = graficasEnJson(JSON.stringify(ejemplo));
  const codigo = grafica.texto.slice(grafica.texto.indexOf("\\begin{tikzpicture}"));
  assert.equal(leerTikz(codigo).expresion, "1/x");
  assert.match(prompt, /No inventes/);
});

test("detecta el LaTeX corrompido por barras sin escapar en JSON", () => {
  const pregunta = JSON.parse('[{"pregunta":"\\begin{tikzpicture}"}]');
  assert.equal(detectarLatexCorrompido(pregunta), true);
  assert.throws(() => graficasEnJson('[{"pregunta":"\\begin{tikzpicture}"}]'), /barras sin escapar/);
  const codigo = generarTikz({ expresion: "x", xmin: -1, xmax: 1, ymin: -1, ymax: 1 });
  assert.equal(graficasEnJson(JSON.stringify([{ pregunta: codigo }]))[0].texto, codigo);
});

test("detecta gráficas en preguntas sin activar la corrección LaTeX", () => {
  const pregunta = { pregunta: String.raw`Observa la gráfica. \begin{tikzpicture}...\end{tikzpicture}` };
  assert.equal(contieneGraficaTikz(pregunta.pregunta), true);
  assert.equal(ejercicioRequiereCorreccionLatex(pregunta), false);
  assert.equal(contieneGraficaTikz("Una pregunta normal"), false);
  assert.equal(contieneGraficaTikz(undefined), false);
});
