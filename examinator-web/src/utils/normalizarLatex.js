export const normalizarEspaciadoFilasLatex = (latex) =>
  latex.replace(
    /\\begin\{(aligned|gathered|split|array|cases|matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|smallmatrix)\}([\s\S]*?)\\end\{\1\}/g,
    (entorno, nombre, interior) =>
      `\\begin{${nombre}}${interior.replace(
        /(?:\\\\)+\\[[(](\d+(?:\.\d+)?(?:pt|em|ex))\\\)/g,
        (_, espacio) => `\\\\[${espacio}]`,
      )}\\end{${nombre}}`,
  );

export const tieneDelimitadoresEnEntornoMatematico = (texto) => {
  const entornos = /\\begin\{(aligned|gathered|split|array|cases|matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|smallmatrix)\}([\s\S]*?)\\end\{\1\}/g;
  return [...texto.matchAll(entornos)].some((entorno) =>
    /(?<!\\)(?:\\\\)*\\[()[\]]/.test(entorno[2]),
  );
};

const normalizarFinalesDeFila = (contenido) =>
  contenido
    .split("\n")
    .map((linea) =>
      linea
        .trim()
        .replace(/(?:\\\\(?:\[[^\]]*\])?\s*)+$/, ""),
    )
    .filter(Boolean)
    .join(" \\\\\n");

export const normalizarSaltosLineaLatex = (latex) => {
  if (typeof latex !== "string") return "";
  const contenido = normalizarEspaciadoFilasLatex(latex)
    .replace(/\r\n?/g, "\n").trim();
  if (!contenido) return "";

  const entornosMultilinea =
    /\\begin\{(aligned|gathered|split|array|cases|matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|smallmatrix)\}([\s\S]*?)\\end\{\1\}/g;
  const conFilasNormalizadas = contenido.replace(
    entornosMultilinea,
    (entorno, nombre, interior) => {
      if (!interior.includes("\n")) return entorno;
      const filas = normalizarFinalesDeFila(interior);
      return `\\begin{${nombre}}${filas}\\end{${nombre}}`;
    },
  );

  if (
    /\\begin\{(?:aligned|gathered|array|cases|matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|smallmatrix|split)\}/.test(
      conFilasNormalizadas,
    )
  ) {
    return conFilasNormalizadas;
  }

  const lineas = conFilasNormalizadas
    .split(/\\\\(?:\[[^\]]*\])?|\n+/)
    .map((linea) => linea.trim())
    .filter(Boolean);
  if (lineas.length < 2) return conFilasNormalizadas;

  const entorno = lineas.some((linea) => linea.includes("&"))
    ? "aligned"
    : "gathered";
  return `\\begin{${entorno}}\n${lineas.join(" \\\\\n")}\n\\end{${entorno}}`;
};

export const normalizarTextoLatexDesdeJson = (valor) => {
  if (typeof valor !== "string") return "";
  return valor
    .replace(/\\n(?=(?:\\[a-zA-Z]+|[a-zA-Z]\s*[=<>≤≥]|\d))/g, "\n")
    .replace(/\r\n?/g, "\n")
    .trim();
};

const limpiarBloqueJson = (texto) =>
  texto
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");

const contieneComandoLatexCorrompido = (valor) => {
  if (typeof valor === "string") {
    return /[\t\n\r\b\f](?:ext|egin|frac|ight|eft|quad|cdot|times|sqrt|sum|prod|alpha|beta|gamma|Delta|theta|mu|pi|infty|mathrm|mathbf|ewcommand|abla|ot|u|eq)\b/.test(
      valor,
    );
  }
  if (Array.isArray(valor)) return valor.some(contieneComandoLatexCorrompido);
  if (valor && typeof valor === "object") {
    return Object.values(valor).some(contieneComandoLatexCorrompido);
  }
  return false;
};

const decodificarCadenaJsonTolerante = (
  contenido,
  normalizarParesEscapados,
) => {
  let salida = "";
  for (let indice = 0; indice < contenido.length; indice += 1) {
    const caracter = contenido[indice];
    if (caracter !== "\\") {
      salida += caracter;
      continue;
    }

    const siguiente = contenido[indice + 1];
    if (siguiente === undefined) {
      salida += "\\";
      continue;
    }

    if (siguiente === "\\") {
      salida += normalizarParesEscapados ? "\\" : "\\\\";
      indice += 1;
      continue;
    }

    if (siguiente === '"') {
      salida += '"';
      indice += 1;
      continue;
    }

    const comandoProbable =
      (siguiente === "t" && contenido.slice(indice + 1).startsWith("text")) ||
      (siguiente === "b" && contenido.slice(indice + 1).startsWith("begin")) ||
      (siguiente === "f" && contenido.slice(indice + 1).startsWith("frac")) ||
      (siguiente === "r" && contenido.slice(indice + 1).startsWith("right")) ||
      (siguiente === "n" &&
        /^(?:nabla|newcommand|not|nu|neq|newline)\b/.test(
          contenido.slice(indice + 1),
        ));
    if (comandoProbable) {
      salida += `\\${siguiente}`;
      indice += 1;
      continue;
    }

    const escapesJson = {
      b: "\b",
      f: "\f",
      n: "\n",
      r: "\r",
      t: "\t",
      "/": "/",
    };
    if (Object.hasOwn(escapesJson, siguiente)) {
      salida += escapesJson[siguiente];
      indice += 1;
      continue;
    }

    salida += `\\${siguiente}`;
    indice += 1;
  }
  return salida;
};

const recuperarObjetoJsonConLatex = (texto) => {
  const tieneComandosLatexSinEscapar =
    /(?<!\\)\\(?:[A-Za-z]{2,}|[%#$&_{}])/.test(
      texto,
    );
  const normalizarParesEscapados =
    !tieneComandosLatexSinEscapar &&
    /(?<!\\)(?:\\\\)+(?=[A-Za-z])/.test(texto);
  const propiedades = [];
  const patronPropiedad = /"((?:\\.|[^"\\])*)"\s*:\s*/g;
  let coincidencia;
  while ((coincidencia = patronPropiedad.exec(texto))) {
    const anterior = texto.slice(0, coincidencia.index).trimEnd().at(-1);
    if (anterior === "{" || anterior === ",") {
      propiedades.push({
        clave: coincidencia[1],
        inicioValor: patronPropiedad.lastIndex,
        inicioPropiedad: coincidencia.index,
      });
    }
  }
  if (propiedades.length === 0) {
    throw new Error("No se encontraron propiedades JSON para recuperar.");
  }

  const objeto = {};
  propiedades.forEach((propiedad, indice) => {
    const siguiente = propiedades[indice + 1];
    let finValor = siguiente?.inicioPropiedad ?? texto.length;
    let bruto = texto.slice(propiedad.inicioValor, finValor).trim();
    if (siguiente) {
      bruto = bruto.replace(/,\s*$/, "").trim();
    } else {
      bruto = bruto.replace(/\s*}\s*$/, "").trim();
    }

    if (bruto.startsWith('"')) {
      bruto = bruto.slice(1);
      if (bruto.endsWith('"')) bruto = bruto.slice(0, -1);
      objeto[propiedad.clave] = decodificarCadenaJsonTolerante(
        bruto,
        normalizarParesEscapados,
      );
      return;
    }

    try {
      objeto[propiedad.clave] = JSON.parse(bruto);
    } catch {
      objeto[propiedad.clave] = bruto;
    }
  });
  return objeto;
};

export const parsearJsonConLatex = (texto) => {
  const limpio = limpiarBloqueJson(texto);
  let errorJson;
  try {
    const datos = JSON.parse(limpio);
    if (typeof datos === "string") return parsearJsonConLatex(datos);
    if (!contieneComandoLatexCorrompido(datos)) return datos;
  } catch (error) {
    errorJson = error;
  }

  try {
    return recuperarObjetoJsonConLatex(limpio);
  } catch {
    if (errorJson) throw errorJson;
    throw new Error("No se pudo interpretar el JSON.");
  }
};

export const leerTranscripcionLatex = (texto) => {
  const datos = parsearJsonConLatex(texto);
  const fuente =
    datos?.resultado && typeof datos.resultado === "object"
      ? datos.resultado
      : datos?.data && typeof datos.data === "object"
        ? datos.data
        : datos;
  const pregunta = normalizarTextoLatexDesdeJson(
    fuente?.pregunta_latex ??
      fuente?.enunciado_latex ??
      fuente?.pregunta ??
      fuente?.enunciado,
  );
  const solucion = normalizarTextoLatexDesdeJson(
    fuente?.respuesta_esperada_latex ??
      fuente?.solucion_esperada_latex ??
      fuente?.solucion_latex ??
      fuente?.respuesta_esperada ??
      fuente?.solucion ??
      fuente?.respuesta_correcta,
  );
  if (!pregunta || !solucion) {
    throw new Error(
      "El JSON debe incluir texto no vacío en pregunta_latex (o enunciado_latex) y respuesta_esperada_latex (o solucion_esperada_latex).",
    );
  }
  return {
    pregunta,
    solucion,
    materia: typeof fuente?.materia === "string" ? fuente.materia : "",
    explicacion:
      typeof fuente?.explicacion === "string" ? fuente.explicacion : "",
  };
};

export const esDesarrolloLatexMultilinea = (texto) => {
  if (typeof texto !== "string" || !/[\r\n]/.test(texto)) return false;
  const lineas = texto.split(/\r?\n/).map((linea) => linea.trim()).filter(Boolean);
  return (
    lineas.length > 1 &&
    lineas.every((linea) =>
      /\\[a-zA-Z]+|[=<>≤≥≠≈±×÷^_{}&]/.test(linea),
    )
  );
};

export const separarListaLatex = (texto) => {
  const patron = /\\begin\{enumerate\}(?:\s*\[([^\]]*)\])?([\s\S]*?)\\end\{enumerate\}/g;
  const partes = [];
  let inicio = 0;
  let coincidencia;
  while ((coincidencia = patron.exec(texto))) {
    if (/\\(?:begin|end)\{enumerate\}/.test(texto.slice(inicio, coincidencia.index))) return null;
    if (coincidencia.index > inicio) {
      partes.push({ tipo: "contenido", texto: texto.slice(inicio, coincidencia.index) });
    }
    const opcion = coincidencia[1]?.trim();
    if (opcion && opcion !== String.raw`label=\alph*)` && opcion !== String.raw`label=(\alph*)`) return null;
    const fragmentos = coincidencia[2].split(/\\item\b/);
    if (fragmentos[0].trim() || fragmentos.length < 2 || (opcion && fragmentos.length > 27) ||
        fragmentos.slice(1).some((item) => !item.trim() || /\\begin\{enumerate\}|\\end\{enumerate\}/.test(item))) {
      return null;
    }
    partes.push({ tipo: "lista", items: fragmentos.slice(1).map((item) => item.trim()), etiqueta: opcion || null });
    inicio = patron.lastIndex;
  }
  if (!partes.length || /\\(?:begin|end)\{enumerate\}/.test(texto.slice(inicio))) return null;
  if (inicio < texto.length) partes.push({ tipo: "contenido", texto: texto.slice(inicio) });
  return partes;
};
