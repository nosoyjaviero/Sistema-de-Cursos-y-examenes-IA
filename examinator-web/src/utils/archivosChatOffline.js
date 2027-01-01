import { filtrarArchivosPorCarpetaOffline, filtrarItemsPorCarpetaOffline, listarSubcarpetasOffline } from "./carpetasOffline.js";

const TIPOS = {
  notas: "Nota",
  examenes: "Examen",
  practicas: "Práctica",
  flashcards: "Flashcard",
  cursos: "Documento",
};

function fechaEnSegundos(valor) {
  const fecha = typeof valor === "number" ? valor : Date.parse(valor);
  if (!Number.isFinite(fecha)) return null;
  return fecha > 1e11 ? fecha / 1000 : fecha;
}

export async function leerArchivosChatOffline(leer) {
  const claves = ["notas", "examenes", "practicas", "flashcards", "cursos"];
  const valores = await Promise.all([
    ...claves.map((tipo) => leer(tipo === "cursos" ? "archivos:locales" : `datos:${tipo}`, [])),
    leer("carpetas:locales", []),
  ]);
  if (valores.some((valor) => !Array.isArray(valor))) {
    throw new Error("Los archivos locales tienen un formato inválido.");
  }
  const carpetas = valores.pop();
  const archivos = claves.flatMap((tipo, indice) =>
    valores[indice].map((item, posicion) => {
      const ruta = String(item.ruta || item.path || "").replace(/\\/g, "/");
      const carpeta = tipo === "cursos"
        ? item.carpeta || ruta.split("/").slice(0, -1).join("/")
        : item.carpeta_ruta || item.carpeta || "";
      const nombre = tipo === "cursos"
        ? item.nombre || item.name || ruta.split("/").pop()
        : item.titulo || item.nombre || item.pregunta || `Sin título ${posicion + 1}`;
      const contenido = tipo === "cursos"
        ? item.contenido
        : tipo === "notas"
          ? `# ${nombre}\n\n${item.contenido || ""}`
          : tipo === "flashcards"
            ? `Pregunta: ${item.pregunta || nombre}\n\nRespuesta: ${item.respuesta || item.respuestaCorrecta || item.contenido || ""}`
            : null;
      return {
        nombre,
        ruta_completa: tipo === "cursos" ? `cursos:${ruta}` : `${tipo}:${item.id == null ? `indice:${posicion}` : `id:${item.id}`}`,
        tipo: TIPOS[tipo],
        categoria: tipo,
        carpeta,
        extension: tipo === "cursos" ? (nombre.match(/\.[^.]+$/)?.[0] || "") : ".json",
        tamaño: tipo === "cursos" && item.blob instanceof Blob ? item.blob.size : null,
        modificado: fechaEnSegundos(item.fechaModificacion || item.fecha_modificacion || item.fecha || item.fechaCreacion),
        contenido_local: contenido,
        item_local: tipo === "examenes" || tipo === "practicas" ? item : null,
      };
    }),
  );
  return { archivos, carpetas };
}

export function explorarArchivosChatOffline(datos, tipo, ruta = "") {
  if (tipo === "recientes") {
    return {
      archivos: [...datos.archivos].sort((a, b) => (b.modificado ?? 0) - (a.modificado ?? 0)).slice(0, 30),
      carpetas: [],
    };
  }
  if (!TIPOS[tipo]) throw new Error("Tipo de archivo no válido.");
  const archivos = datos.archivos.filter((archivo) => archivo.categoria === tipo);
  const fuentes = archivos.map((archivo) => ({ ruta: archivo.carpeta }));
  const carpetas = listarSubcarpetasOffline(fuentes, ruta, datos.carpetas).map((carpeta) => ({
    ...carpeta,
    num_archivos: filtrarArchivosPorCarpetaOffline(archivos, carpeta.ruta).length,
  }));
  return {
    archivos: tipo === "cursos"
      ? filtrarArchivosPorCarpetaOffline(archivos, ruta)
      : filtrarItemsPorCarpetaOffline(archivos.map((archivo) => ({ ...archivo, ruta: archivo.carpeta })), ruta),
    carpetas,
  };
}

export function contenidoArchivoChatOffline(archivo) {
  if (archivo.item_local) return JSON.stringify(archivo.item_local, null, 2);
  if (typeof archivo.contenido_local !== "string" || !archivo.contenido_local) {
    throw new Error("Este archivo no contiene texto legible en el teléfono.");
  }
  return archivo.contenido_local;
}
