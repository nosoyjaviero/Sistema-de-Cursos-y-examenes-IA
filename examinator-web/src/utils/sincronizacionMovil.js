import { guardarDatoOffline, leerDatoOffline } from "./offlineStore.js";

const CATEGORIAS = ["examenes", "practicas", "flashcards", "notas"];
const CLAVE_BASELINE = "sincronizacion:baseline";
// PC a la que pertenece la copia común de CLAVE_BASELINE (la última sincronizada).
const CLAVE_ORIGEN_BASELINE = "sincronizacion:baseline:origen";
const CLAVE_CONFLICTOS = "sincronizacion:conflictos";
const CLAVE_DECISIONES = "sincronizacion:decisiones";
const TIMEOUT_SOLICITUD_MS = 180000;

function estable(value) {
  if (Array.isArray(value)) return `[${value.map(estable).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${estable(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function itemId(item, index) {
  return String(item?.id ?? `sin-id-${index}`);
}

function mapaItems(items = []) {
  return new Map(
    items.map((item, index) => [itemId(item, index), item]),
  );
}

function mapaEntidades(entities = {}) {
  return new Map(
    Object.entries(entities).map(([id, entity]) => [String(id), entity]),
  );
}

function base64DesdeBytes(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function bytesDesdeBase64(base64) {
  const binary = atob(base64 || "");
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

async function versionArchivo(base64) {
  if (!globalThis.crypto?.subtle) {
    throw new Error(
      "Este dispositivo no permite verificar cambios de archivos de forma segura.",
    );
  }
  const digest = await crypto.subtle.digest("SHA-256", bytesDesdeBase64(base64));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function archivoParaSync(file) {
  const ruta = String(file.ruta || file.path || "").replace(/\\/g, "/");
  let contentBase64 = file.contentBase64;
  if (typeof contentBase64 !== "string") {
    if (file.blob instanceof Blob) {
      contentBase64 = base64DesdeBytes(
        new Uint8Array(await file.blob.arrayBuffer()),
      );
    } else {
      const contenido = String(file.contenido ?? "");
      contentBase64 = base64DesdeBytes(new TextEncoder().encode(contenido));
    }
  }
  return {
    path: ruta,
    name: file.nombre || file.name || ruta.split("/").pop() || "",
    folder: String(file.carpeta || ruta.split("/").slice(0, -1).join("/")).replace(
      /\\/g,
      "/",
    ),
    contentType: file.contentType || "text/plain",
    contentBase64,
    version: await versionArchivo(contentBase64),
  };
}

function archivoDesdeSync(file) {
  const bytes = bytesDesdeBase64(file.contentBase64);
  const blob = new Blob([bytes], {
    type: file.contentType || "application/octet-stream",
  });
  const esTexto =
    (file.contentType || "").startsWith("text/") ||
    /\.(txt|md|json|html|htm|csv|svg)$/i.test(file.path);
  return {
    nombre: file.name,
    ruta: file.path,
    carpeta: file.folder || "",
    contentType: file.contentType,
    blob: esTexto ? null : blob,
    contenido: esTexto ? new TextDecoder().decode(bytes) : "",
    fecha: new Date().toISOString(),
  };
}

function valorLocalIgualBase(local, base) {
  return estable(local ?? null) === estable(base ?? null);
}

export function combinarDatosLocalesPendientes(
  category,
  localItems,
  remoteItems,
  baseCategories = {},
) {
  const local = mapaItems(localItems);
  const remote = mapaItems(remoteItems);
  const base = mapaEntidades(baseCategories[category]);
  const merged = new Map();

  for (const id of new Set([...local.keys(), ...remote.keys(), ...base.keys()])) {
    const localValue = local.has(id) ? local.get(id) : null;
    const remoteValue = remote.has(id) ? remote.get(id) : null;
    const baseValue = base.get(id)?.value ?? null;
    const localChanged = !valorLocalIgualBase(localValue, baseValue);
    const remoteChanged = !valorLocalIgualBase(remoteValue, baseValue);
    const sameValue = valorLocalIgualBase(localValue, remoteValue);

    if (localChanged && (!remoteChanged || !sameValue)) {
      if (localValue !== null) merged.set(id, localValue);
    } else if (remoteValue !== null) {
      merged.set(id, remoteValue);
    }
  }

  return [...merged.values()];
}

function conflictoId(kind, category, key) {
  return kind === "file" ? `archivo:${key}` : `${category}:${key}`;
}

export function diferenciasConflicto(localValue, remoteValue, baseValue) {
  const diferencias = [];

  function comparar(local, remote, base, campo = "") {
    if (estable(local ?? null) === estable(remote ?? null)) return;

    const localEsColeccion = local !== null && typeof local === "object";
    const pcEsColeccion = remote !== null && typeof remote === "object";
    const mismoTipoColeccion =
      localEsColeccion &&
      pcEsColeccion &&
      Array.isArray(local) === Array.isArray(remote);

    if (mismoTipoColeccion) {
      const baseColeccion =
        base && typeof base === "object" &&
        Array.isArray(base) === Array.isArray(local)
          ? base
          : {};
      const keys = new Set([
        ...Object.keys(local),
        ...Object.keys(remote),
        ...Object.keys(baseColeccion),
      ]);
      for (const key of keys) {
        const siguienteCampo = Array.isArray(local)
          ? `${campo}[${key}]`
          : campo ? `${campo}.${key}` : key;
        comparar(local[key], remote[key], baseColeccion[key], siguienteCampo);
      }
      return;
    }

    diferencias.push({
      campo,
      telefono: local ?? null,
      pc: remote ?? null,
      base: base ?? null,
    });
  }

  if (estable(localValue ?? null) !== estable(remoteValue ?? null)) {
    comparar(localValue, remoteValue, baseValue);
  }
  return diferencias;
}

const ETIQUETAS_CAMPOS_CONFLICTO = {
  id: "Identificador",
  titulo: "Título",
  nombre: "Nombre",
  carpeta: "Carpeta",
  carpeta_ruta: "Ubicación",
  fecha: "Fecha",
  fecha_pausa: "Fecha de pausa",
  fechaActualizacion: "Última actualización",
  fechaCreacion: "Fecha de creación",
  archivo: "Archivo",
  archivo_original: "Archivo original",
  contenido: "Contenido",
  preguntas: "Preguntas",
  respuesta: "Respuesta",
  respuestas: "Respuestas",
  opciones: "Opciones",
  correcta: "Respuesta correcta",
  completada: "Completado",
  estado: "Estado",
  progreso: "Progreso",
};

export function etiquetaCampoConflicto(campo) {
  const segmentos = String(campo || "Contenido")
    .replace(/\[(\d+)\]/g, ".$1")
    .split(".")
    .filter(Boolean);
  return segmentos.map((segmento, index) => {
    if (/^\d+$/.test(segmento)) return `elemento ${Number(segmento) + 1}`;
    const etiqueta = ETIQUETAS_CAMPOS_CONFLICTO[segmento];
    if (etiqueta) return etiqueta;
    return index === 0
      ? segmento.charAt(0).toUpperCase() + segmento.slice(1).replace(/_/g, " ")
      : segmento.replace(/_/g, " ");
  }).join(" · ");
}

export function valorLegibleConflicto(valor) {
  if (valor === null || valor === undefined) return "Sin valor";
  if (typeof valor === "boolean") return valor ? "Sí" : "No";
  if (typeof valor === "number") return valor.toLocaleString("es");
  if (typeof valor === "string") {
    if (/^\d{4}-\d{2}-\d{2}T/.test(valor)) {
      const fecha = new Date(valor);
      if (!Number.isNaN(fecha.getTime())) {
        return new Intl.DateTimeFormat("es", {
          dateStyle: "medium",
          timeStyle: "short",
        }).format(fecha);
      }
    }
    return valor || "Vacío";
  }
  if (Array.isArray(valor)) return `${valor.length} elemento(s)`;
  const keys = Object.keys(valor);
  const nombre = valor.titulo || valor.nombre || valor.name;
  return nombre ? `${String(nombre)} (${keys.length} campo(s))` : `${keys.length} campo(s)`;
}

export function vistaTextoArchivo(file) {
  if (!file) return null;
  if (typeof file.contentBase64 !== "string") {
    return file.contenido ? String(file.contenido) : null;
  }
  const contentType = String(file.contentType || "");
  const path = String(file.path || file.ruta || "");
  const esTexto =
    contentType.startsWith("text/") ||
    /\.(txt|md|json|html|htm|csv|svg)$/i.test(path);
  if (!esTexto) return null;
  try {
    return new TextDecoder().decode(bytesDesdeBase64(file.contentBase64));
  } catch {
    return null;
  }
}

export function resumenArchivoConflicto(file) {
  if (!file) return "Eliminado";
  const nombre = file.name || file.nombre || file.path || file.ruta || "Archivo";
  const carpeta = String(
    file.folder || file.carpeta || "",
  ).replace(/\\/g, "/");
  const tipo = file.contentType || "tipo desconocido";
  return `${nombre}${carpeta ? ` · ${carpeta}` : " · Raíz"} · ${tipo}`;
}

export function compararLineasArchivo(movil, pc) {
  const left = String(movil ?? "").replace(/\r\n/g, "\n").split("\n");
  const right = String(pc ?? "").replace(/\r\n/g, "\n").split("\n");
  const dp = Array.from({ length: left.length + 1 }, () =>
    new Array(right.length + 1).fill(0),
  );

  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      dp[leftIndex][rightIndex] =
        left[leftIndex - 1] === right[rightIndex - 1]
          ? dp[leftIndex - 1][rightIndex - 1] + 1
          : Math.max(
              dp[leftIndex - 1][rightIndex],
              dp[leftIndex][rightIndex - 1],
            );
    }
  }

  const rows = [];
  let leftIndex = left.length;
  let rightIndex = right.length;
  while (leftIndex > 0 || rightIndex > 0) {
    if (
      leftIndex > 0 &&
      rightIndex > 0 &&
      left[leftIndex - 1] === right[rightIndex - 1]
    ) {
      rows.push({
        tipo: "igual",
        numeroMovil: leftIndex,
        numeroPc: rightIndex,
        movil: left[leftIndex - 1],
        pc: right[rightIndex - 1],
      });
      leftIndex -= 1;
      rightIndex -= 1;
    } else if (
      rightIndex > 0 &&
      (leftIndex === 0 ||
        dp[leftIndex][rightIndex - 1] >= dp[leftIndex - 1][rightIndex])
    ) {
      rows.push({
        tipo: "agregado",
        numeroMovil: null,
        numeroPc: rightIndex,
        movil: "",
        pc: right[rightIndex - 1],
      });
      rightIndex -= 1;
    } else {
      rows.push({
        tipo: "eliminado",
        numeroMovil: leftIndex,
        numeroPc: null,
        movil: left[leftIndex - 1],
        pc: "",
      });
      leftIndex -= 1;
    }
  }
  return rows.reverse();
}

export async function leerConflictosSincronizacion() {
  return leerDatoOffline(CLAVE_CONFLICTOS, []);
}

export async function resolverConflictoSincronizacion(
  conflictKey,
  decision,
) {
  const decisions = await leerDatoOffline(CLAVE_DECISIONES, {});
  await guardarDatoOffline(CLAVE_DECISIONES, {
    ...decisions,
    [conflictKey]: decision,
  });
}

async function solicitarSnapshot(
  baseUrl,
  baseline,
  token,
  accountToken = "",
  fase = "descargar los datos de la PC",
) {
  const knownFileVersions = Object.fromEntries(
    (baseline?.files || []).map((file) => [file.path, file.version]),
  );
  const authorizationToken = accountToken || token;
  return solicitarJson(`${baseUrl}/api/mobile-sync/snapshot`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(authorizationToken
        ? { Authorization: `Bearer ${authorizationToken}` }
        : {}),
    },
    cache: "no-store",
    body: JSON.stringify({ knownFileVersions }),
  }, fase);
}

async function solicitarJson(url, options, fase) {
  const controller = new AbortController();
  let agotado = false;
  const timeout = setTimeout(() => {
    agotado = true;
    controller.abort();
  }, TIMEOUT_SOLICITUD_MS);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (!response.ok) {
      let data;
      try {
        data = await response.json();
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        data = {};
      }
      const error = new Error(
        data?.detail || `El servidor respondió HTTP ${response.status}.`,
      );
      error.status = response.status;
      throw error;
    }
    return await response.json();
  } catch (error) {
    if (agotado) {
      throw new Error(`La PC tardó demasiado al ${fase}. Comprueba la conexión e intenta sincronizar de nuevo. Si se estaban enviando cambios, podrían haberse aplicado en la PC.`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Cada PC tiene su propia línea base: con la de otra, lo que falte se tomaría por borrado.
 * La copia anterior a separar por PC solo la hereda una PC ya emparejada (heredarBaseline).
 */
async function leerBaseline(serverId, heredarBaseline) {
  if (!serverId) return leerDatoOffline(CLAVE_BASELINE, null);
  const propia = await leerDatoOffline(`${CLAVE_BASELINE}:${serverId}`, null);
  if (propia || !heredarBaseline) return propia;
  if (await leerDatoOffline(CLAVE_ORIGEN_BASELINE, null)) return null;
  return leerDatoOffline(CLAVE_BASELINE, null);
}

export async function sincronizarDatosMoviles(
  apiBaseUrl,
  token = "",
  accountToken = "",
  { serverId = "", heredarBaseline = false, onProgreso } = {},
) {
  const avanzar = (porcentaje, fase) => onProgreso?.({ porcentaje, fase });
  const baseUrl = String(apiBaseUrl || "").replace(/\/+$/, "");
  const authorizationToken = accountToken || token;
  avanzar(10, "Leyendo los datos del teléfono y de la PC");
  const baseline = await leerBaseline(serverId, heredarBaseline);
  const decisions = await leerDatoOffline(CLAVE_DECISIONES, {});
  const [remote, ...localData] = await Promise.all([
    solicitarSnapshot(baseUrl, baseline, token, accountToken),
    ...CATEGORIAS.map((category) =>
      leerDatoOffline(`datos:${category}`, []),
    ),
    leerDatoOffline("archivos:locales", []),
    leerDatoOffline("carpetas:locales", []),
  ]);
  avanzar(40, "Comparando cambios");
  const localCategories = Object.fromEntries(
    CATEGORIAS.map((category, index) => [
      category,
      Array.isArray(localData[index]) ? localData[index] : [],
    ]),
  );
  const localFiles = Array.isArray(localData[CATEGORIAS.length])
    ? localData[CATEGORIAS.length]
    : [];
  const localFolders = Array.isArray(localData[CATEGORIAS.length + 1])
    ? localData[CATEGORIAS.length + 1]
    : [];
  const baseCategories = baseline?.categories || {};
  const baseFiles = new Map(
    (baseline?.files || []).map((file) => [file.path, file]),
  );
  const oldBaseline = baseline || { categories: {}, files: [], folders: [] };
  const remoteFiles = new Map(remote.files.map((file) => [file.path, file]));
  const localFileRecords = await Promise.all(localFiles.map(archivoParaSync));
  const localFilesByPath = new Map(
    localFileRecords.map((file) => [file.path, file]),
  );
  const changes = { categories: [], files: [], folders: [] };
  const conflicts = [];
  const baselineConflicts = [];
  const localChanges = Object.fromEntries(
    CATEGORIAS.map((category) => [
      category,
      new Map(mapaItems(localCategories[category])),
    ]),
  );
  const pendingDecisions = { ...decisions };
  const baseFolderVersions = baseline?.folderVersions || {};
  const remoteFolderVersions = remote.folderVersions || {};
  const baseFolders = new Set(baseline?.folders || []);
  const remoteFolderPaths = new Set(remote.folders);
  const localFolderPaths = new Set(
    localFolders
      .map((folder) =>
        String(typeof folder === "string" ? folder : folder.ruta || "").replace(
          /\\/g,
          "/",
        ),
      )
      .filter(Boolean),
  );
  const folderConflicts = new Set();
  const folderPhoneChoices = new Map();
  const folderPcChoices = new Set();
  const folderContentsRemoved = new Set();
  const containsPath = (path, folder) =>
    path === folder || path.startsWith(`${folder}/`);
  const itemFolder = (item) =>
    String(
      item?.carpeta_ruta || item?.carpeta || item?.ruta || "",
    ).replace(/\\/g, "/");
  const removeLocalFolderContents = (folder) => {
    for (const category of CATEGORIAS) {
      for (const [id, item] of localChanges[category]) {
        if (containsPath(itemFolder(item), folder)) {
          localChanges[category].delete(id);
        }
      }
    }
    for (const path of localFilesByPath.keys()) {
      if (containsPath(path, folder)) localFilesByPath.delete(path);
    }
  };
  const folderHasLocalEdits = (folder) => {
    for (const category of CATEGORIAS) {
      const local = mapaItems(localCategories[category]);
      const base = mapaEntidades(baseCategories[category]);
      for (const id of new Set([...local.keys(), ...base.keys()])) {
        const localValue = local.get(id) ?? null;
        const baseValue = base.get(id)?.value ?? null;
        const path = itemFolder(localValue || baseValue);
        if (
          containsPath(path, folder) &&
          !valorLocalIgualBase(localValue, baseValue)
        ) {
          return true;
        }
      }
    }
    for (const path of new Set([...localFilesByPath.keys(), ...baseFiles.keys()])) {
      if (
        containsPath(path, folder) &&
        (localFilesByPath.get(path)?.version ?? null) !==
          (baseFiles.get(path)?.version ?? null)
      ) {
        return true;
      }
    }
    return false;
  };

  for (const path of new Set([
    ...baseFolders,
    ...localFolderPaths,
    ...remoteFolderPaths,
  ])) {
    const baseExists = baseFolders.has(path);
    const localExists = localFolderPaths.has(path);
    const remoteExists = remoteFolderPaths.has(path);
    const localChanged =
      localExists !== baseExists ||
      (baseExists &&
        localExists &&
        !remoteExists &&
        folderHasLocalEdits(path));
    const remoteChanged =
      remoteExists !== baseExists ||
      (baseExists &&
        !localExists &&
        remoteExists &&
        remoteFolderVersions[path] !== baseFolderVersions[path]);
    const remoteVersion = remoteFolderVersions[path] ?? null;
    const key = `carpeta:${path}`;
    const decision = pendingDecisions[key];

    if (localChanged && remoteChanged && localExists !== remoteExists) {
      if (decision && decision.remoteVersion === remoteVersion) {
        if (decision.choice === "telefono") {
          changes.folders.push({
            path,
            operation: localExists ? "create" : "delete",
            baseVersion: remoteVersion,
          });
          folderPhoneChoices.set(path, localExists);
          if (!localExists) {
            folderContentsRemoved.add(path);
            removeLocalFolderContents(path);
          }
        } else if (decision.choice === "pc") {
          if (remoteExists) {
            localFolderPaths.add(path);
            folderPcChoices.add(path);
          } else {
            localFolderPaths.delete(path);
            folderContentsRemoved.add(path);
            removeLocalFolderContents(path);
          }
        }
        delete pendingDecisions[key];
        continue;
      }
      folderConflicts.add(path);
      conflicts.push({
        key,
        kind: "folder",
        path,
        local: localExists,
        remote: remoteExists,
        base: baseExists,
        localChanged,
        remoteChanged,
        remoteVersion,
      });
      baselineConflicts.push({ kind: "folder", path });
      delete pendingDecisions[key];
      continue;
    }

    if (localChanged && !remoteChanged) {
      changes.folders.push({
        path,
        operation: localExists ? "create" : "delete",
        baseVersion: baseFolderVersions[path] ?? null,
      });
    } else if (remoteChanged && !localChanged) {
      if (remoteExists) localFolderPaths.add(path);
      else {
        localFolderPaths.delete(path);
        folderContentsRemoved.add(path);
        removeLocalFolderContents(path);
      }
    }
  }

  for (const category of CATEGORIAS) {
    const local = mapaItems(localCategories[category]);
    const base = mapaEntidades(baseCategories[category]);
    const server = mapaEntidades(remote.categories[category]);
    for (const id of new Set([...local.keys(), ...base.keys(), ...server.keys()])) {
      const localValue = local.has(id) ? local.get(id) : null;
      const baseValue = base.get(id)?.value ?? null;
      const remoteEntity = server.get(id);
      const remoteValue = remoteEntity?.value ?? null;
      const pathForItem = itemFolder(localValue || baseValue || remoteValue);
      const heldByFolderConflict = [...folderConflicts].some((folder) =>
        containsPath(pathForItem, folder),
      );
      const selectedPhoneFolder = [...folderPhoneChoices].find(([folder]) =>
        containsPath(pathForItem, folder),
      );
      const selectedPcFolder = [...folderPcChoices].some((folder) =>
        containsPath(pathForItem, folder),
      );
      if (selectedPcFolder) {
        if (remoteValue === null) localChanges[category].delete(id);
        else localChanges[category].set(id, remoteValue);
        continue;
      }
      if (
        heldByFolderConflict ||
        [...folderContentsRemoved].some((folder) =>
          containsPath(pathForItem, folder),
        )
      ) {
        baselineConflicts.push({ kind: "category", category, id });
        continue;
      }
      if (selectedPhoneFolder) {
        if (selectedPhoneFolder[1]) {
          if (!valorLocalIgualBase(localValue, remoteValue)) {
            changes.categories.push({
              category,
              id,
              operation: localValue === null ? "delete" : "upsert",
              value: localValue,
              baseVersion: remoteEntity?.version ?? null,
            });
          }
        }
        continue;
      }
      const localChanged = !valorLocalIgualBase(localValue, baseValue);
      const remoteChanged = !valorLocalIgualBase(remoteValue, baseValue);
      const sameValue = valorLocalIgualBase(localValue, remoteValue);
      const key = conflictoId("category", category, id);
      const decision = pendingDecisions[key];

      if (localChanged && remoteChanged && !sameValue) {
        if (decision && decision.remoteVersion === (remoteEntity?.version ?? null)) {
          if (decision.choice === "telefono") {
            changes.categories.push({
              category,
              id,
              operation: localValue === null ? "delete" : "upsert",
              value: localValue,
              baseVersion: remoteEntity?.version ?? null,
            });
          } else if (decision.choice === "pc") {
            if (remoteValue === null) localChanges[category].delete(id);
            else localChanges[category].set(id, remoteValue);
          }
          delete pendingDecisions[key];
          continue;
        }
        conflicts.push({
          key,
          kind: "category",
          category,
          id,
          local: localValue,
          remote: remoteValue,
          base: baseValue,
          differences: diferenciasConflicto(
            localValue,
            remoteValue,
            baseValue,
          ),
          location:
            itemFolder(localValue || remoteValue || baseValue) || "Raíz",
          remoteVersion: remoteEntity?.version ?? null,
        });
        baselineConflicts.push({ kind: "category", category, id });
        delete pendingDecisions[key];
        continue;
      }

      if (localChanged && !remoteChanged && !sameValue) {
        changes.categories.push({
          category,
          id,
          operation: localValue === null ? "delete" : "upsert",
          value: localValue,
          baseVersion: base.get(id)?.version ?? null,
        });
      } else if (remoteChanged && !localChanged && !sameValue) {
        if (remoteValue === null) localChanges[category].delete(id);
        else localChanges[category].set(id, remoteValue);
      }
    }
  }

  const filePaths = new Set([
    ...localFilesByPath.keys(),
    ...baseFiles.keys(),
    ...remoteFiles.keys(),
  ]);
  const archivosConflicto = new Set();
  for (const path of filePaths) {
    const local = localFilesByPath.get(path);
    const base = baseFiles.get(path);
    const server = remoteFiles.get(path);
    const heldByFolderConflict = [...folderConflicts].some((folder) =>
      containsPath(path, folder),
    );
    const selectedPhoneFolder = [...folderPhoneChoices].find(([folder]) =>
      containsPath(path, folder),
    );
    const selectedPcFolder = [...folderPcChoices].some((folder) =>
      containsPath(path, folder),
    );
    if (selectedPcFolder) {
      if (server) localFilesByPath.set(path, server);
      else localFilesByPath.delete(path);
      continue;
    }
    if (
      heldByFolderConflict ||
      [...folderContentsRemoved].some((folder) => containsPath(path, folder))
    ) {
      baselineConflicts.push({ kind: "file", path });
      archivosConflicto.add(path);
      continue;
    }
    const localVersion = local?.version ?? null;
    const baseVersion = base?.version ?? null;
    const remoteVersion = server?.version ?? null;
    const localChanged = localVersion !== baseVersion;
    const remoteChanged = remoteVersion !== baseVersion;
    const sameValue = localVersion === remoteVersion;
    const key = conflictoId("file", "", path);
    const decision = pendingDecisions[key];

    if (selectedPhoneFolder) {
      if (
        selectedPhoneFolder[1] &&
        local &&
        localVersion !== remoteVersion
      ) {
        changes.files.push({
          path,
          operation: "upsert",
          contentBase64: local.contentBase64,
          baseVersion: remoteVersion,
        });
      } else if (selectedPhoneFolder[1] && !local && server) {
        changes.files.push({
          path,
          operation: "delete",
          baseVersion: remoteVersion,
        });
      }
      continue;
    }

    if (localChanged && remoteChanged && !sameValue) {
      if (decision && decision.remoteVersion === remoteVersion) {
        if (decision.choice === "telefono") {
          changes.files.push({
            path,
            operation: local ? "upsert" : "delete",
            contentBase64: local?.contentBase64,
            baseVersion: remoteVersion,
          });
        } else if (decision.choice === "pc") {
          if (server) localFilesByPath.set(path, server);
          else localFilesByPath.delete(path);
        }
        delete pendingDecisions[key];
        continue;
      }
      conflicts.push({
        key,
        kind: "file",
        path,
        local,
        remote: server,
        base,
        localVersion,
        baseVersion,
        remoteVersion,
      });
      archivosConflicto.add(path);
      baselineConflicts.push({ kind: "file", path });
      delete pendingDecisions[key];
      continue;
    }

    if (localChanged && !remoteChanged && !sameValue) {
      changes.files.push({
        path,
        operation: local ? "upsert" : "delete",
        contentBase64: local?.contentBase64,
        baseVersion,
      });
    } else if (remoteChanged && !localChanged && !sameValue) {
      if (server) localFilesByPath.set(path, server);
      else localFilesByPath.delete(path);
    }
  }

  let raceConflicts = [];
  if (
    changes.categories.length ||
    changes.files.length ||
    changes.folders.length
  ) {
    avanzar(55, "Enviando cambios a la PC");
    const applyResult = await solicitarJson(`${baseUrl}/api/mobile-sync/apply`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(authorizationToken
          ? { Authorization: `Bearer ${authorizationToken}` }
          : {}),
      },
      body: JSON.stringify({ changes }),
    }, "enviar los cambios");
    raceConflicts = applyResult.conflicts || [];
  }

  avanzar(70, "Descargando y confirmando");
  const archivosConContenido = remote.files.filter(
    (file) => typeof file.contentBase64 === "string",
  );
  const latest = await solicitarSnapshot(baseUrl, {
    files: [...(baseline?.files || []), ...archivosConContenido],
  }, token, accountToken, "confirmar la sincronización");
  latest.files = latest.files.map((file) => {
    const anterior = remoteFiles.get(file.path);
    return typeof file.contentBase64 !== "string" &&
      anterior?.version === file.version &&
      typeof anterior.contentBase64 === "string"
      ? { ...file, contentBase64: anterior.contentBase64 }
      : file;
  });
  for (const conflict of raceConflicts) {
    const key =
      conflict.kind === "file"
        ? conflictoId("file", "", conflict.path)
        : conflict.kind === "folder"
          ? `carpeta:${conflict.path}`
          : conflictoId("category", conflict.category, conflict.id);
    const local =
      conflict.kind === "file"
        ? localFilesByPath.get(conflict.path) || null
        : conflict.kind === "folder"
          ? localFolderPaths.has(conflict.path)
          : localChanges[conflict.category].get(conflict.id) || null;
    const base =
      conflict.kind === "category"
        ? baseCategories[conflict.category]?.[conflict.id]?.value || null
        : conflict.kind === "file"
          ? baseFiles.get(conflict.path) || null
          : oldBaseline.folders?.includes(conflict.path) || false;
    const remote =
      conflict.kind === "file"
        ? latest.files.find((file) => file.path === conflict.path) || null
        : conflict.kind === "folder"
          ? latest.folders.includes(conflict.path)
          : latest.categories[conflict.category]?.[conflict.id]?.value || null;
    conflicts.push({
      key,
      kind: conflict.kind,
      category: conflict.category,
      id: conflict.id,
      path: conflict.path,
      local,
      base,
      remote,
      differences:
        conflict.kind === "category"
          ? diferenciasConflicto(local, remote, base)
          : [],
      location:
        conflict.kind === "category"
          ? itemFolder(local || remote || base) || "Raíz"
          : conflict.path || "",
      remoteVersion: conflict.remoteVersion,
    });
    if (conflict.kind === "file") archivosConflicto.add(conflict.path);
    baselineConflicts.push(
      conflict.kind === "file"
        ? { kind: "file", path: conflict.path }
        : conflict.kind === "folder"
          ? { kind: "folder", path: conflict.path }
        : { kind: "category", category: conflict.category, id: conflict.id },
    );
  }

  const nextCategories = Object.fromEntries(
    CATEGORIAS.map((category) => [
      category,
      Object.fromEntries(localChanges[category]),
    ]),
  );
  const nextFiles = new Map(localFilesByPath);
  for (const file of latest.files) {
    const current = nextFiles.get(file.path);
    const base = baseFiles.get(file.path);
    if (
      !archivosConflicto.has(file.path) &&
      typeof file.contentBase64 === "string" &&
      (!current || current.version === base?.version)
    ) {
      nextFiles.set(file.path, file);
    } else if (!current && !archivosConflicto.has(file.path)) {
      nextFiles.set(file.path, file);
    }
  }
  const mergedFiles = [...nextFiles.values()].map((file) =>
    typeof file.contentBase64 === "string"
      ? archivoDesdeSync(file)
      : localFiles.find((item) => item.ruta === file.path || item.path === file.path),
  ).filter(Boolean);

  const baselineNext = {
    version: latest.version,
    categories: latest.categories,
    files: latest.files.map((file) => ({
      path: file.path,
      name: file.name,
      folder: file.folder,
      contentType: file.contentType,
      version: file.version,
    })),
    folders: latest.folders,
    folderVersions: latest.folderVersions,
  };
  for (const conflict of baselineConflicts) {
    if (conflict.kind === "file") {
      const previous = oldBaseline.files.find(
        (file) => file.path === conflict.path,
      );
      baselineNext.files = baselineNext.files.filter(
        (file) => file.path !== conflict.path,
      );
      if (previous) baselineNext.files.push(previous);
    } else if (conflict.kind === "folder") {
      const wasPresent = oldBaseline.folders?.includes(conflict.path);
      baselineNext.folders = baselineNext.folders.filter(
        (folder) => folder !== conflict.path,
      );
      if (wasPresent) baselineNext.folders.push(conflict.path);
      if (oldBaseline.folderVersions?.[conflict.path]) {
        baselineNext.folderVersions[conflict.path] =
          oldBaseline.folderVersions[conflict.path];
      } else {
        delete baselineNext.folderVersions[conflict.path];
      }
    } else {
      const previous =
        oldBaseline.categories?.[conflict.category]?.[conflict.id];
      if (previous) {
        baselineNext.categories[conflict.category][conflict.id] = previous;
      } else {
        delete baselineNext.categories[conflict.category][conflict.id];
      }
    }
  }

  avanzar(90, "Guardando en el teléfono");
  await Promise.all([
    ...CATEGORIAS.map((category) =>
      guardarDatoOffline(`datos:${category}`, Object.values(nextCategories[category])),
    ),
    guardarDatoOffline("archivos:locales", mergedFiles),
    guardarDatoOffline(
      "carpetas:locales",
      [...localFolderPaths].map((ruta) => ({
        ruta,
        nombre: ruta.split("/").at(-1),
      })),
    ),
    guardarDatoOffline(CLAVE_BASELINE, baselineNext),
    ...(serverId
      ? [
          guardarDatoOffline(`${CLAVE_BASELINE}:${serverId}`, baselineNext),
          guardarDatoOffline(CLAVE_ORIGEN_BASELINE, serverId),
        ]
      : []),
    guardarDatoOffline(CLAVE_CONFLICTOS, conflicts),
    guardarDatoOffline(CLAVE_DECISIONES, pendingDecisions),
  ]);

  window.dispatchEvent(
    new CustomEvent("examinator:sync-complete", {
      detail: { conflicts: conflicts.length },
    }),
  );
  return {
    conflicts,
    applied: changes.categories.length + changes.files.length,
    folders: localFolderPaths.size,
    downloaded: latest.files.length,
    downloadedImages: latest.files.filter((file) =>
      (file.contentType || "").startsWith("image/") ||
      /\.(bmp|gif|heic|ico|jpe?g|png|svg|webp)$/i.test(file.path),
    ).length,
  };
}
