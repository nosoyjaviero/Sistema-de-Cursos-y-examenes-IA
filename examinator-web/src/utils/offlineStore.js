const DATABASE_NAME = "examinator-mobile";
const DATABASE_VERSION = 1;
const STORE_NAME = "datos";

function claveDeCuenta(key, accountId) {
  return `cuenta:${encodeURIComponent(accountId)}:${key}`;
}

function claveActiva(key) {
  if (
    key.startsWith("sincronizacion:token:") ||
    key.startsWith("sincronizacion:solicitud:")
  ) return key;
  const storage = globalThis.localStorage;
  const username = storage?.getItem("examinator_cuenta_usuario");
  if (!username) return key;
  const accountId = storage.getItem("examinator_cuenta_id");
  if (!accountId) {
    throw new Error("Vuelve a iniciar sesión para separar los datos de tu cuenta.");
  }
  return claveDeCuenta(key, accountId);
}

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
  const storageKey = claveActiva(key);
  const database = await openDatabase();

  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readonly");
      const request = transaction.objectStore(STORE_NAME).get(storageKey);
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
  const storageKey = claveActiva(key);
  const database = await openDatabase();

  try {
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).put({
        key: storageKey,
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

export async function copiarDatosLocalesACuenta(accountId) {
  if (!accountId) throw new Error("Falta el identificador de la cuenta.");
  const database = await openDatabase();
  const prefix = claveDeCuenta("", accountId);
  const marker = `${prefix}migracion:datos-sin-cuenta`;
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      let copied = false;
      const markerRequest = store.get(marker);
      markerRequest.onsuccess = () => {
        if (markerRequest.result) return;
        const existing = store.openKeyCursor(IDBKeyRange.bound(prefix, `${prefix}\uffff`));
        existing.onsuccess = () => {
          if (existing.result) {
            transaction.abort();
            return;
          }
          const cursorRequest = store.openCursor();
          cursorRequest.onsuccess = () => {
            const cursor = cursorRequest.result;
            if (!cursor) {
              store.add({ key: marker, value: true, updatedAt: new Date().toISOString() });
              copied = true;
              return;
            }
            const record = cursor.value;
            if (typeof record.key === "string" && /^(datos:|archivos:|carpetas:|examenes:)/.test(record.key)) {
              store.add({ ...record, key: `${prefix}${record.key}` });
            }
            cursor.continue();
          };
        };
      };
      transaction.oncomplete = () => resolve(copied);
      transaction.onerror = () =>
        reject(transaction.error || new Error("No se pudieron copiar los datos locales."));
      transaction.onabort = () =>
        reject(transaction.error || new Error(
          "La cuenta ya tiene datos locales; no se copiaron ni sobrescribieron.",
        ));
    });
  } finally {
    database.close();
  }
}
