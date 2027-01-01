import { generarTikz } from "./graficas.js";

const ejemploGrafica = generarTikz({
  expresion: "1/x",
  xmin: -5, xmax: 5, ymin: -5, ymax: 5,
  dominioMin: -5, dominioMax: 5,
  verticales: [0], horizontales: [0],
  puntos: [{ x: 1, y: 1, abierto: true }],
});

export function instruccionesGraficaImagen() {
  const ejemplo = JSON.stringify([{
    tipo: "short_answer",
    pregunta: `Observa la gráfica y describe su dominio.\n${ejemploGrafica}`,
    respuesta_esperada: "Todos los números reales excepto cero.",
    palabras_clave: ["cero"],
    puntos: 2,
  }], null, 2);
  return `GRÁFICAS DE LA IMAGEN ADJUNTA:
Examina la imagen adjunta y transcribe la gráfica solo si sus datos se distinguen con suficiente claridad. No inventes la función, los puntos ni las asíntotas; si no puedes representarla fielmente con estas reglas, explica la limitación en vez de fabricar una gráfica.
Incluye el bloque PGFPlots dentro de la cadena "pregunta" de una pregunta mcq, true_false, short_answer u open_question. Usa exactamente la estructura y el orden del bloque del ejemplo: una sola función explícita de x, límites y dominio numéricos finitos, samples=400 y trig format plots=rad. Cambia únicamente los valores, la función y las líneas opcionales de puntos o asíntotas; no agregues estilos ni otros comandos TikZ.
Usa multiplicación explícita con *, paréntesis y funciones sin, cos, tan, sqrt, abs, ln o log10. Los puntos abiertos o cerrados y las asíntotas se indican manualmente como en el ejemplo; no se calculan automáticamente. No incluyas documentclass ni un documento TeX completo. Si hay varias curvas, regiones sombreadas o elementos no representables, explica que no están soportados.
Devuelve JSON válido: cada barra invertida del código TikZ debe escribirse duplicada dentro de la cadena JSON, y los saltos de línea como \\n. Este ejemplo es JSON válido; usa los tipos y cantidades solicitados por el usuario, no copies su pregunta:
${ejemplo}`;
}

export function detectarLatexCorrompido(preguntas) {
  if (!Array.isArray(preguntas)) return false;
  return preguntas.some((pregunta) =>
    typeof pregunta?.pregunta === "string" &&
    /[\b](?:egin|eta)\b|[\f]rac\b|[\t]ext\b/.test(pregunta.pregunta),
  );
}

export function contieneGraficaTikz(texto) {
  return typeof texto === "string" && texto.includes("\\begin{tikzpicture}");
}

export function graficasEnJson(texto) {
  const limpio = String(texto).trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const preguntas = JSON.parse(limpio);
  if (!Array.isArray(preguntas)) throw new Error("El JSON debe ser un array de preguntas.");
  if (detectarLatexCorrompido(preguntas)) {
    throw new Error("El LaTeX contiene barras sin escapar. En JSON cada barra invertida debe escribirse dos veces.");
  }
  return preguntas.flatMap((pregunta, indice) =>
    contieneGraficaTikz(pregunta?.pregunta)
      ? [{ indice, texto: pregunta.pregunta }]
      : [],
  );
}
