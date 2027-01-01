import { obtenerResumenFallosRepaso } from "./historialFallosRepaso.js";

export const claveItemSesionRepaso = (item, tipo) =>
  JSON.stringify(
    tipo === "errores" || tipo === "repaso"
      ? [
          item.carpeta_ruta ?? item.carpeta,
          item.archivo,
          item.examen_id,
          item.id,
          item.indice_original,
          item.subindice,
          item.pregunta,
        ]
      : [item.carpeta_ruta ?? item.carpeta, item.id],
  );

export const contarFallosSesionRepaso = (item, tipo) => {
  if (tipo === "errores" || tipo === "repaso") {
    return obtenerResumenFallosRepaso(item).cantidad;
  }
  const historial = Array.isArray(item?.historial_revisiones)
    ? item.historial_revisiones
    : Array.isArray(item?.historialRevisiones)
      ? item.historialRevisiones
      : [];
  return historial.filter(
    (revision) =>
      revision.correcta === false ||
      revision.correcto === false ||
      revision.evaluacion === "dificil",
  ).length;
};

export const ordenarSesionRepaso = (items, tipo, orden, clavesOriginales) => {
  const posiciones = new Map(clavesOriginales.map((clave, indice) => [clave, indice]));
  return [...items].sort((a, b) => {
    const diferenciaFallos =
      orden === "fallos"
        ? contarFallosSesionRepaso(b, tipo) - contarFallosSesionRepaso(a, tipo)
        : 0;
    const posicionA = posiciones.get(claveItemSesionRepaso(a, tipo)) ?? posiciones.size;
    const posicionB = posiciones.get(claveItemSesionRepaso(b, tipo)) ?? posiciones.size;
    return diferenciaFallos || posicionA - posicionB;
  });
};

export const ordenarSiguientesSesionRepaso = (
  items,
  indiceActual,
  tipo,
  orden,
  clavesOriginales,
) => [
  ...items.slice(0, indiceActual + 1),
  ...ordenarSesionRepaso(items.slice(indiceActual + 1), tipo, orden, clavesOriginales),
];
