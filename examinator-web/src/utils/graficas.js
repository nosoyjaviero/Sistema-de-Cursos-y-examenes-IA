import { parse } from "mathjs";

const funciones = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  asin: Math.asin, acos: Math.acos, atan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  sqrt: Math.sqrt, abs: Math.abs, exp: Math.exp,
  ln: Math.log, log10: Math.log10, floor: Math.floor, ceil: Math.ceil,
};

function compilarNodo(nodo, profundidad = 0) {
  if (profundidad > 30) throw new Error("La expresión es demasiado compleja.");
  if (nodo.type === "ConstantNode" && typeof nodo.value === "number" && Number.isFinite(nodo.value)) {
    return () => nodo.value;
  }
  if (nodo.type === "SymbolNode") {
    if (nodo.name === "x") return (x) => x;
    if (nodo.name === "pi") return () => Math.PI;
    if (nodo.name === "e") return () => Math.E;
    throw new Error(`Símbolo no admitido: ${nodo.name}.`);
  }
  if (nodo.type === "ParenthesisNode") return compilarNodo(nodo.content, profundidad + 1);
  if (nodo.type === "FunctionNode" && nodo.fn.type === "SymbolNode" &&
      Object.hasOwn(funciones, nodo.fn.name) && nodo.args.length === 1) {
    const argumento = compilarNodo(nodo.args[0], profundidad + 1);
    return (x) => funciones[nodo.fn.name](argumento(x));
  }
  if (nodo.type === "OperatorNode" && ["+", "-", "*", "/", "^"].includes(nodo.op) &&
      (nodo.args.length === 2 || (nodo.args.length === 1 && ["+", "-"].includes(nodo.op)))) {
    if (nodo.implicit) throw new Error("Escribe explícitamente la multiplicación con *.");
    const argumentos = nodo.args.map((arg) => compilarNodo(arg, profundidad + 1));
    return (x) => {
      const a = argumentos[0](x);
      if (argumentos.length === 1) return nodo.op === "-" ? -a : a;
      const b = argumentos[1](x);
      if (nodo.op === "+") return a + b;
      if (nodo.op === "-") return a - b;
      if (nodo.op === "*") return a * b;
      if (nodo.op === "/") return a / b;
      return a ** b;
    };
  }
  throw new Error("La expresión contiene una operación no admitida.");
}

export function compilarFuncion(expresion) {
  if (typeof expresion !== "string" || !expresion.trim() || expresion.length > 300) {
    throw new Error("Escribe una función de hasta 300 caracteres.");
  }
  let nodo;
  try {
    nodo = parse(expresion);
  } catch (error) {
    throw new Error(`No se pudo interpretar la función: ${error.message}`);
  }
  return compilarNodo(nodo);
}

function numero(valor, nombre) {
  if (typeof valor === "string" && !valor.trim()) throw new Error(`Falta ${nombre}.`);
  const resultado = Number(valor);
  if (!Number.isFinite(resultado) || Math.abs(resultado) > 1e6) {
    throw new Error(`${nombre} debe ser un número finito entre -1000000 y 1000000.`);
  }
  return resultado;
}

export function validarGrafica(grafica) {
  const datos = {
    expresion: String(grafica.expresion || "").trim(),
    xmin: numero(grafica.xmin, "xmin"), xmax: numero(grafica.xmax, "xmax"),
    ymin: numero(grafica.ymin, "ymin"), ymax: numero(grafica.ymax, "ymax"),
    dominioMin: numero(grafica.dominioMin ?? grafica.xmin, "mínimo del dominio"),
    dominioMax: numero(grafica.dominioMax ?? grafica.xmax, "máximo del dominio"),
    puntos: (grafica.puntos || []).map((punto) => ({
      x: numero(punto.x, "x del punto"), y: numero(punto.y, "y del punto"),
      abierto: Boolean(punto.abierto),
    })),
    verticales: (grafica.verticales || []).map((valor) => numero(valor, "asíntota vertical")),
    horizontales: (grafica.horizontales || []).map((valor) => numero(valor, "asíntota horizontal")),
  };
  if (datos.xmin >= datos.xmax || datos.ymin >= datos.ymax || datos.dominioMin >= datos.dominioMax) {
    throw new Error("Cada mínimo debe ser menor que su máximo.");
  }
  if (datos.puntos.length > 40 || datos.verticales.length > 20 || datos.horizontales.length > 20) {
    throw new Error("La gráfica contiene demasiados puntos o asíntotas.");
  }
  compilarFuncion(datos.expresion);
  return datos;
}

export function generarTikz(grafica) {
  const g = validarGrafica(grafica);
  const lineas = [
    "\\begin{tikzpicture}",
    `\\begin{axis}[axis lines=middle,trig format plots=rad,xmin=${g.xmin},xmax=${g.xmax},ymin=${g.ymin},ymax=${g.ymax}]`,
    `\\addplot[domain=${g.dominioMin}:${g.dominioMax},samples=400] {${g.expresion}};`,
  ];
  for (const x of g.verticales) lineas.push(`\\draw[dashed] (axis cs:${x},${g.ymin}) -- (axis cs:${x},${g.ymax});`);
  for (const y of g.horizontales) lineas.push(`\\draw[dashed] (axis cs:${g.xmin},${y}) -- (axis cs:${g.xmax},${y});`);
  for (const punto of g.puntos) {
    lineas.push(`\\addplot[only marks,mark=${punto.abierto ? "o" : "*"}] coordinates {(${punto.x},${punto.y})};`);
  }
  return [...lineas, "\\end{axis}", "\\end{tikzpicture}"].join("\n");
}

function opcionesTikz(texto, permitidas) {
  const opciones = {};
  for (const opcion of texto.split(",")) {
    const partes = opcion.trim().split("=");
    const clave = partes[0].trim();
    if (!permitidas.includes(clave) || partes.length > 2 || Object.hasOwn(opciones, clave)) {
      throw new Error("La gráfica contiene opciones PGFPlots no admitidas o duplicadas.");
    }
    opciones[clave] = partes.length === 2 ? partes[1].trim() : true;
  }
  return opciones;
}

export function leerTikz(codigo) {
  const texto = String(codigo).trim();
  if (texto.length > 12000) throw new Error("La gráfica PGFPlots es demasiado larga.");
  const bloque = texto.match(/^\\begin\{tikzpicture\}\s*\\begin\{axis\}\s*\[([^\]]*)\]\s*\\addplot\s*\[([^\]]*)\]\s*\{([^{}]+)\}\s*;([\s\S]*?)\\end\{axis\}\s*\\end\{tikzpicture\}$/);
  if (!bloque) throw new Error("El formato de ejes o función PGFPlots no es compatible.");
  const eje = opcionesTikz(bloque[1], ["axis lines", "trig format plots", "xmin", "xmax", "ymin", "ymax"]);
  const plot = opcionesTikz(bloque[2], ["domain", "samples"]);
  const dominio = typeof plot.domain === "string" && plot.domain.match(/^([^:]+):([^:]+)$/);
  if (eje["axis lines"] !== "middle" || eje["trig format plots"] !== "rad" ||
      ["xmin", "xmax", "ymin", "ymax"].some((clave) => typeof eje[clave] !== "string") ||
      !dominio || typeof plot.samples !== "string" || !/^\d+$/.test(plot.samples) ||
      Number(plot.samples) < 2 || Number(plot.samples) > 5000) {
    throw new Error("Faltan límites, dominio, muestras o el formato trigonométrico en radianes.");
  }
  const g = {
    expresion: bloque[3], xmin: eje.xmin, xmax: eje.xmax, ymin: eje.ymin, ymax: eje.ymax,
    dominioMin: dominio[1], dominioMax: dominio[2], puntos: [], verticales: [], horizontales: [],
  };
  let restante = bloque[4].trim();
  while (restante) {
    const punto = restante.match(/^\\addplot\s*\[([^\]]*)\]\s*coordinates\s*\{\s*\(\s*([^,()]+)\s*,\s*([^,()]+)\s*\)\s*\}\s*;/);
    const recta = restante.match(/^\\draw\s*\[\s*dashed\s*\]\s*\(\s*axis cs:\s*([^,()]+)\s*,\s*([^,()]+)\s*\)\s*--\s*\(\s*axis cs:\s*([^,()]+)\s*,\s*([^,()]+)\s*\)\s*;/);
    if (punto) {
      const opciones = opcionesTikz(punto[1], ["only marks", "mark"]);
      if (opciones["only marks"] !== true || !["o", "*"].includes(opciones.mark)) {
        throw new Error("El formato del punto PGFPlots no es compatible.");
      }
      g.puntos.push({ abierto: opciones.mark === "o", x: punto[2], y: punto[3] });
    } else if (recta && Number(recta[1]) === Number(recta[3]) &&
        Number(recta[2]) === Number(eje.ymin) && Number(recta[4]) === Number(eje.ymax)) {
      g.verticales.push(recta[1]);
    } else if (recta && Number(recta[2]) === Number(recta[4]) &&
        Number(recta[1]) === Number(eje.xmin) && Number(recta[3]) === Number(eje.xmax)) {
      g.horizontales.push(recta[2]);
    } else {
      throw new Error("La gráfica contiene comandos PGFPlots no admitidos; no se ha interpretado parcialmente.");
    }
    restante = restante.slice((punto || recta)[0].length).trimStart();
    if (g.puntos.length > 40 || g.verticales.length > 20 || g.horizontales.length > 20) {
      throw new Error("La gráfica contiene demasiados puntos o asíntotas.");
    }
  }
  return validarGrafica(g);
}

export function muestrearGrafica(grafica, muestras = 600) {
  const g = validarGrafica(grafica);
  const evaluar = compilarFuncion(g.expresion);
  const segmentos = [];
  const inicio = Math.max(g.xmin, g.dominioMin);
  const fin = Math.min(g.xmax, g.dominioMax);
  if (inicio >= fin) return segmentos;
  let segmento = [];
  let anterior;
  const guardar = () => {
    if (segmento.length > 1) segmentos.push(segmento);
    segmento = [];
  };
  for (let i = 0; i <= muestras; i++) {
    const x = inicio + (fin - inicio) * i / muestras;
    const y = evaluar(x);
    if (!Number.isFinite(y) || y < g.ymin || y > g.ymax) {
      guardar();
      anterior = undefined;
      continue;
    }
    if (anterior && (Math.abs(y - anterior.y) > (g.ymax - g.ymin) * 0.3 ||
      g.verticales.some((valor) => anterior.x < valor && x >= valor))) guardar();
    segmento.push({ x, y });
    anterior = { x, y };
  }
  guardar();
  return segmentos;
}
