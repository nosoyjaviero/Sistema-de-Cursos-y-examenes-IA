const CLAVE_PROGRESO_PRACTICA = "examinator:progreso-practica:";

const storageDisponible = (storage) => {
  if (!storage) {
    throw new Error("No está disponible el almacenamiento local.");
  }
};

const prefijoCuenta = (accountId) =>
  `${CLAVE_PROGRESO_PRACTICA}cuenta:${encodeURIComponent(accountId)}:`;

const claveProgreso = (storage, practicaId) => {
  const username = storage.getItem("examinator_cuenta_usuario");
  if (!username) return `${CLAVE_PROGRESO_PRACTICA}${encodeURIComponent(String(practicaId))}`;
  const accountId = storage.getItem("examinator_cuenta_id");
  if (!accountId) {
    throw new Error("Vuelve a iniciar sesión para separar los datos de tu cuenta.");
  }
  return `${prefijoCuenta(accountId)}${encodeURIComponent(String(practicaId))}`;
};

export const copiarProgresosLocalesACuenta = (storage, accountId) => {
  storageDisponible(storage);
  if (!accountId) throw new Error("Falta el identificador de la cuenta.");
  const marker = `examinator:progreso-migrado:${encodeURIComponent(accountId)}`;
  if (storage.getItem(marker) === "1") return;
  const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
  for (const key of keys) {
    if (!key?.startsWith(CLAVE_PROGRESO_PRACTICA)) continue;
    const suffix = key.slice(CLAVE_PROGRESO_PRACTICA.length);
    if (suffix.startsWith("cuenta:")) continue;
    const target = `${prefijoCuenta(accountId)}${suffix}`;
    if (storage.getItem(target) === null) storage.setItem(target, storage.getItem(key));
  }
  storage.setItem(marker, "1");
};

export const guardarProgresoPractica = (storage, practicaId, respuestas) => {
  storageDisponible(storage);
  if (!practicaId || !respuestas || typeof respuestas !== "object") {
    throw new Error("Falta el identificador de la práctica o sus respuestas.");
  }

  storage.setItem(
    claveProgreso(storage, practicaId),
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

  const clave = claveProgreso(storage, practicaId);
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
    claveProgreso(storage, practicaId),
  );
};
