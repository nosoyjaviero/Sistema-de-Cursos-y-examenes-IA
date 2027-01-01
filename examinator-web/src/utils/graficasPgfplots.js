import { compilarFuncion, muestrearGrafica } from "./graficas.js";

const colores = { black: "#000000", purple: "#800080", brown: "#a52a2a", red: "#ff0000", blue: "#0000ff" };
const numero = String.raw`[+-]?(?:\d+(?:\.\d*)?|\.\d+)`;

function opciones(texto) {
  const resultado = {};
  let inicio = 0;
  let profundidad = 0;
  for (let i = 0; i <= texto.length; i++) {
    if (texto[i] === "{") profundidad++;
    if (texto[i] === "}") profundidad--;
    if (profundidad < 0) throw new Error("Llaves desbalanceadas en las opciones.");
    if (i === texto.length || (texto[i] === "," && profundidad === 0)) {
      const parte = texto.slice(inicio, i).trim();
      if (!parte) throw new Error("Opción PGFPlots vacía.");
      const igual = parte.indexOf("=");
      const clave = (igual < 0 ? parte : parte.slice(0, igual)).trim();
      if (Object.hasOwn(resultado, clave)) throw new Error(`Opción duplicada: ${clave}.`);
      resultado[clave] = igual < 0 ? true : parte.slice(igual + 1).trim();
      inicio = i + 1;
    }
  }
  if (profundidad !== 0) throw new Error("Llaves desbalanceadas en las opciones.");
  return resultado;
}

function validarOpciones(datos, admitidas) {
  for (const [clave, valor] of Object.entries(datos)) {
    if (!Object.hasOwn(admitidas, clave) || !admitidas[clave](valor)) {
      throw new Error(`Opción PGFPlots no admitida: ${clave}=${valor}.`);
    }
  }
}

const igual = (...valores) => (valor) => valores.includes(valor);
const dimension = (valor) => typeof valor === "string" && /^\d+(?:\.\d+)?(?:cm|mm|pt)$/.test(valor);
const limite = (valor) => typeof valor === "string" && new RegExp(`^${numero}$`).test(valor) && Math.abs(Number(valor)) <= 1e6;
const ejeOpciones = {
  width: dimension, height: dimension, xmin: limite, xmax: limite, ymin: limite, ymax: limite,
  "axis lines": igual("middle"), xlabel: igual("{$x$}"), ylabel: igual("{$y$}"),
  grid: igual("both", "major", "none"), "minor tick num": igual("4"),
  "major grid style": igual("{gray!35}"), "minor grid style": igual("{gray!15}"),
  xtick: (valor) => typeof valor === "string", ytick: (valor) => typeof valor === "string",
  "tick label style": igual(String.raw`{font=\small}`), "axis line style": igual("{->}"),
  clip: igual("false"), "trig format plots": igual("rad"),
};
const trazoOpciones = {
  black: igual(true), purple: igual(true), brown: igual(true), red: igual(true), blue: igual(true),
  "very thick": igual(true), thick: igual(true), dashed: igual(true), smooth: igual(true),
  "only marks": igual(true), mark: igual("o", "*"), "mark size": igual("2.5pt"),
  "mark options": igual("{fill=white,draw=black}"), domain: (valor) => typeof valor === "string",
  samples: (valor) => typeof valor === "string" && /^\d+$/.test(valor) && Number(valor) >= 2 && Number(valor) <= 5000,
  "->": igual(true),
};

function puntos(texto) {
  const expresion = new RegExp(`\\(\\s*(${numero})\\s*,\\s*(${numero})\\s*\\)`, "g");
  const lista = [];
  let inicio = 0;
  for (const match of texto.matchAll(expresion)) {
    if (texto.slice(inicio, match.index).trim()) throw new Error("Coordenadas PGFPlots no admitidas.");
    lista.push({ x: Number(match[1]), y: Number(match[2]) });
    inicio = match.index + match[0].length;
  }
  if (texto.slice(inicio).trim() || !lista.length || lista.length > 1000 ||
      lista.some(({ x, y }) => Math.abs(x) > 1e6 || Math.abs(y) > 1e6)) {
    throw new Error("Coordenadas PGFPlots inválidas o demasiado numerosas.");
  }
  return lista;
}

function ticks(valor, min, max) {
  if (!valor) return Array.from({ length: 6 }, (_, i) => min + (max - min) * i / 5);
  const cuerpo = valor.match(/^\{([^{}]+)\}$/)?.[1];
  if (!cuerpo) throw new Error("Lista de marcas de eje no admitida.");
  const partes = cuerpo.split(",").map((parte) => parte.trim());
  let valores;
  if (partes.length === 4 && partes[2] === "..." && partes.filter((_, i) => i !== 2).every(limite)) {
    const [primero, segundo, , ultimo] = partes.map(Number);
    const paso = segundo - primero;
    if (!paso || (ultimo - primero) / paso < 0 || (ultimo - primero) / paso > 200) {
      throw new Error("Intervalo de marcas de eje inválido.");
    }
    valores = Array.from({ length: Math.floor((ultimo - primero) / paso + 1e-8) + 1 }, (_, i) => primero + paso * i);
  } else {
    if (partes.length > 200 || !partes.every(limite)) throw new Error("Lista de marcas de eje no admitida.");
    valores = partes.map(Number);
  }
  return valores.filter((valor) => valor >= min && valor <= max);
}

export function leerPgfplots(codigo) {
  const texto = String(codigo).replace(/(?<!\\)%[^\n]*/g, "").trim();
  if (texto.length > 12000) throw new Error("La gráfica PGFPlots es demasiado larga.");
  const bloque = texto.match(/^\\begin\{tikzpicture\}\s*\\begin\{axis\}\s*\[([^\]]*)\]([\s\S]*?)\\end\{axis\}\s*\\end\{tikzpicture\}$/);
  if (!bloque) throw new Error("El formato de ejes PGFPlots no es compatible.");
  const eje = opciones(bloque[1]);
  validarOpciones(eje, ejeOpciones);
  if (eje["axis lines"] !== "middle") throw new Error("Se requieren ejes centrales (axis lines=middle).");
  if (["xmin", "xmax", "ymin", "ymax"].some((clave) => !limite(eje[clave]))) throw new Error("Faltan límites numéricos de los ejes.");
  const g = Object.fromEntries(["xmin", "xmax", "ymin", "ymax"].map((clave) => [clave, Number(eje[clave])]));
  if (g.xmin >= g.xmax || g.ymin >= g.ymax) throw new Error("Los límites de los ejes son inválidos.");
  g.xticks = ticks(eje.xtick, g.xmin, g.xmax);
  g.yticks = ticks(eje.ytick, g.ymin, g.ymax);
  g.grid = eje.grid || "none";
  g.xlabel = !!eje.xlabel;
  g.ylabel = !!eje.ylabel;
  g.flechasEjes = !!eje["axis line style"];
  g.minor = eje["minor tick num"] ? Number(eje["minor tick num"]) : 0;
  g.trazos = [];
  let restante = bloque[2].trim();
  while (restante) {
    const plot = restante.match(/^\\addplot\s*\[([^\]]*)\]\s*(?:coordinates\s*\{([^{}]*)\}|\{([^{}]+)\})\s*;/);
    const draw = restante.match(new RegExp(`^\\\\draw\\s*\\[([^\\]]*)\\]\\s*\\(\\s*axis cs:\\s*(${numero})\\s*,\\s*(${numero})\\s*\\)\\s*--\\s*\\(\\s*axis cs:\\s*(${numero})\\s*,\\s*(${numero})\\s*\\)\\s*;`));
    if (!plot && !draw) throw new Error("La gráfica contiene comandos PGFPlots no admitidos; no se ha interpretado parcialmente.");
    const op = opciones((plot || draw)[1]);
    validarOpciones(op, trazoOpciones);
    const coloresUsados = Object.keys(colores).filter((color) => op[color]);
    if (coloresUsados.length > 1) throw new Error("El trazo tiene colores contradictorios.");
    const estilo = { color: colores[coloresUsados[0]] || "#000000", dashed: !!op.dashed, smooth: !!op.smooth, flecha: !!op["->"], ancho: op["very thick"] ? 2.5 : op.thick ? 2 : 1.5 };
    if (draw) {
      if (op.smooth || op["only marks"] || op.mark || op.domain || op.samples || op["mark options"] || op["mark size"]) throw new Error("Opciones no admitidas en draw.");
      g.trazos.push({ ...estilo, tipo: "linea", puntos: [{ x: Number(draw[2]), y: Number(draw[3]) }, { x: Number(draw[4]), y: Number(draw[5]) }] });
    } else if (plot[2] !== undefined) {
      if (op.domain || op.samples || op["->"] || (op.mark && !op["only marks"]) ||
          (op["only marks"] && (!op.mark || op.smooth || op.dashed)) ||
          ((op["mark options"] || op["mark size"]) && !op["only marks"]) ||
          (op["mark options"] && op.mark !== "o")) throw new Error("Opciones de coordenadas no admitidas.");
      g.trazos.push({ ...estilo, tipo: op["only marks"] ? "puntos" : "linea", abierto: op.mark === "o", puntos: puntos(plot[2]) });
    } else {
      if (op.smooth || op["only marks"] || op.mark || op["->"] || op["mark options"] || op["mark size"]) throw new Error("Opciones de función no admitidas.");
      const dominio = op.domain?.match(new RegExp(`^\\s*(${numero})\\s*:\\s*(${numero})\\s*$`));
      if (!dominio || !op.samples) throw new Error("La función necesita dominio y muestras.");
      if (!eje["trig format plots"] && /\b(?:sin|cos|tan|asin|acos|atan)\s*\(/.test(plot[3])) throw new Error("Las funciones trigonométricas requieren trig format plots=rad.");
      compilarFuncion(plot[3]);
      const segmentos = muestrearGrafica({ ...g, expresion: plot[3], dominioMin: dominio[1], dominioMax: dominio[2] }, Number(op.samples));
      segmentos.forEach((segmento) => g.trazos.push({ ...estilo, tipo: "linea", puntos: segmento }));
    }
    restante = restante.slice((plot || draw)[0].length).trimStart();
    if (g.trazos.length > 100) throw new Error("La gráfica contiene demasiados trazos.");
  }
  if (!g.trazos.length) throw new Error("La gráfica no contiene trazos visibles.");
  return g;
}
