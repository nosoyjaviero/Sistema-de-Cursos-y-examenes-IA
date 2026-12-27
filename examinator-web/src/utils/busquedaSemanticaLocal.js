import { ejecutarModelo, modeloDescargado } from "./modelosLocales.js";

const vectores = new Map();
const LIMITE_VECTORES = 500;

export function textoParaEmbedding(valor) {
  const partes = [];
  let longitud = 0;
  const visitar = (dato) => {
    if (longitud >= 1200) return;
    if (typeof dato === "string" && !dato.startsWith("data:")) {
      const texto = dato.replace(/<[^>]*>/g, " ").trim();
      if (texto) {
        partes.push(texto.slice(0, 1200 - longitud));
        longitud += texto.length;
      }
    } else if (Array.isArray(dato)) {
      dato.forEach(visitar);
    } else if (dato && typeof dato === "object" && !(dato instanceof Blob)) {
      Object.values(dato).forEach(visitar);
    }
  };
  visitar(valor);
  return partes.join(" ").slice(0, 1200);
}

export function similitudEmbeddings(a, b) {
  if (!a.length || a.length !== b.length || !a.every(Number.isFinite) || !b.every(Number.isFinite)) {
    throw new Error("Embeddings incompatibles o inválidos.");
  }
  return a.reduce((suma, valor, indice) => suma + valor * b[indice], 0);
}

export async function buscarSemanticoLocal(consulta, candidatos, signal) {
  if (!await modeloDescargado("embeddings")) {
    throw new Error("Descarga el modelo de búsqueda en Configuración.");
  }
  const cuenta = localStorage.getItem("examinator_cuenta_id") || "";
  const vectorizar = async (texto) => {
    if (signal?.aborted) throw new DOMException("Búsqueda cancelada.", "AbortError");
    if ((localStorage.getItem("examinator_cuenta_id") || "") !== cuenta) {
      throw new Error("La cuenta cambió durante la búsqueda.");
    }
    const clave = `${cuenta}\0${texto}`;
    if (vectores.has(clave)) return vectores.get(clave);
    const vector = await ejecutarModelo("embeddings", "embeddings", { texto }, { signal });
    if ((localStorage.getItem("examinator_cuenta_id") || "") !== cuenta) {
      throw new Error("La cuenta cambió durante la búsqueda.");
    }
    if (vectores.size >= LIMITE_VECTORES) vectores.delete(vectores.keys().next().value);
    vectores.set(clave, vector);
    return vector;
  };
  const consultaVector = await vectorizar(consulta.slice(0, 1200));
  const resultados = [];
  for (const candidato of candidatos) {
    const texto = textoParaEmbedding(candidato.contenido);
    if (!texto) continue;
    const vector = await vectorizar(texto);
    const puntuacion = similitudEmbeddings(consultaVector, vector);
    if (puntuacion >= 0.4) resultados.push({ ...candidato.resultado, puntuacion });
  }
  return resultados.sort((a, b) => b.puntuacion - a.puntuacion).slice(0, 15);
}
