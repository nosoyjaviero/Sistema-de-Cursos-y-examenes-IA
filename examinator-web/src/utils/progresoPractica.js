const CLAVE_PROGRESO_PRACTICA = "examinator:progreso-practica:";

const storageDisponible = (storage) => {
  if (!storage) {
    throw new Error("No está disponible el almacenamiento local.");
  }
};

export const guardarProgresoPractica = (storage, practicaId, respuestas) => {
  storageDisponible(storage);
  if (!practicaId || !respuestas || typeof respuestas !== "object") {
    throw new Error("Falta el identificador de la práctica o sus respuestas.");
  }

  storage.setItem(
    `${CLAVE_PROGRESO_PRACTICA}${encodeURIComponent(String(practicaId))}`,
    JSON.stringify({
      practicaId: String(practicaId),
      respuestas,
      updatedAt: new Date().toISOString(),
    }),
  );
};

export const leerProgresoPractica = (storage, practicaId) => {
  storageDisponible(storage);
  if (!practicaId) return {};

  const clave = `${CLAVE_PROGRESO_PRACTICA}${encodeURIComponent(String(practicaId))}`;
  const guardado = storage.getItem(clave);
  if (!guardado) return {};

  const progreso = JSON.parse(guardado);
  if (
    progreso?.practicaId !== String(practicaId) ||
    !progreso.respuestas ||
    typeof progreso.respuestas !== "object" ||
    Array.isArray(progreso.respuestas)
  ) {
    storage.removeItem(clave);
    return {};
  }

  return progreso.respuestas;
};

export const limpiarProgresoPractica = (storage, practicaId) => {
  storageDisponible(storage);
  if (!practicaId) return;
  storage.removeItem(
    `${CLAVE_PROGRESO_PRACTICA}${encodeURIComponent(String(practicaId))}`,
  );
};
