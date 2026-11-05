const DATABASE_NAME = "examinator-mobile";
const DATABASE_VERSION = 1;
const STORE_NAME = "datos";

function openDatabase() {
  if (!globalThis.indexedDB) {
    return Promise.reject(
      new Error("Este dispositivo no admite el almacenamiento local de Examinator."),
    );
  }

  return new Promise((resolve, reject) => {
    const request = globalThis.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: "key" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error || new Error("No se pudo abrir la base local."));
    request.onblocked = () =>
      reject(new Error("Cierra otras ventanas de Examinator y vuelve a intentar."));
  });
}

export async function leerDatoOffline(key, defaultValue) {
  const database = await openDatabase();

  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readonly");
      const request = transaction.objectStore(STORE_NAME).get(key);
      request.onsuccess = () =>
        resolve(request.result ? request.result.value : defaultValue);
      request.onerror = () =>
        reject(request.error || new Error(`No se pudo leer "${key}".`));
      transaction.onabort = () =>
        reject(transaction.error || new Error(`Se canceló la lectura de "${key}".`));
    });
  } finally {
    database.close();
  }
}

export async function guardarDatoOffline(key, value) {
  const database = await openDatabase();

  try {
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).put({
        key,
        value,
        updatedAt: new Date().toISOString(),
      });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(transaction.error || new Error(`No se pudo guardar "${key}".`));
      transaction.onabort = () =>
        reject(transaction.error || new Error(`Se canceló el guardado de "${key}".`));
    });
  } finally {
    database.close();
  }
}
