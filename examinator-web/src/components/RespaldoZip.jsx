import { useRef, useState } from "react";
import JSZip from "jszip";
import { Capacitor } from "@capacitor/core";
import { contarImagenesSinArchivo } from "../utils/imagenFlashcard.js";

const IDB_NAME = "examinator-mobile";
const IDB_VERSION = 1;
const IDB_STORE = "datos";

const avisoImagenesFaltantes = (cantidad) =>
  cantidad > 0
    ? ` ⚠️ Atención: faltan ${cantidad} imagen(es) citadas por tus datos; no elimines los originales.`
    : "";

const contarImagenesFaltantesLocales = (registros) =>
  contarImagenesSinArchivo(
    registros,
    registros
      .filter((registro) => registro.key.endsWith("archivos:locales"))
      .flatMap((registro) => registro.value || []),
  );

const CLAVES_SESION_PROTEGIDAS = new Set([
  "examinator_cuenta_usuario",
  "examinator_cuenta_id",
  "examinator_cuenta_token",
  "examinator_cuentas_activadas",
]);

const ALLOWED_TYPED_ARRAYS = new Set([
  "Int8Array",
  "Uint8Array",
  "Uint8ClampedArray",
  "Int16Array",
  "Uint16Array",
  "Int32Array",
  "Uint32Array",
  "Float32Array",
  "Float64Array",
  "BigInt64Array",
  "BigUint64Array",
  "DataView",
]);

function normalizarBaseUrl(apiBaseUrl) {
  return (apiBaseUrl || "").trim().replace(/\/+$/, "");
}

function obtenerContextoCuenta() {
  const username = localStorage.getItem("examinator_cuenta_usuario") || "";
  if (!username) {
    return { logueado: false, username: "", accountId: "", prefijo: "" };
  }
  const accountId = localStorage.getItem("examinator_cuenta_id") || "";
  if (!accountId) {
    throw new Error(
      "Vuelve a iniciar sesión para separar los datos de tu cuenta.",
    );
  }
  return {
    logueado: true,
    username,
    accountId,
    prefijo: `cuenta:${encodeURIComponent(accountId)}:`,
  };
}

function limpiarNombreArchivo(valor) {
  return (
    String(valor || "mi-cuenta")
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 32) || "mi-cuenta"
  );
}

function esClaveSincronizacionSensible(key) {
  return (
    typeof key === "string" &&
    (key.startsWith("sincronizacion:token:") ||
      key.startsWith("sincronizacion:solicitud:"))
  );
}

function filtrarRegistrosExportar(registros, modoTodos, contexto) {
  if (modoTodos) return registros;
  if (contexto.logueado) {
    return registros.filter(
      (r) => typeof r?.key === "string" && r.key.startsWith(contexto.prefijo),
    );
  }
  return registros.filter(
    (r) =>
      typeof r?.key === "string" &&
      !r.key.startsWith("cuenta:") &&
      !esClaveSincronizacionSensible(r.key),
  );
}

function recolectarLocalStorage(modoTodos) {
  const datos = {};
  for (let i = 0; i < localStorage.length; i++) {
    const clave = localStorage.key(i);
    if (!clave) continue;
    if (
      !modoTodos &&
      (clave === "examinator_cuenta_token" ||
        esClaveSincronizacionSensible(clave))
    ) {
      continue;
    }
    datos[clave] = localStorage.getItem(clave);
  }
  return datos;
}

async function verificarPasswordMaestraRemota(baseApi, username, password) {
  if (!username || !username.trim()) {
    throw new Error("Ingresa el usuario superusuario.");
  }
  if (!password) {
    throw new Error("Ingresa la contraseña maestra de superusuario.");
  }
  if (!baseApi) {
    throw new Error(
      "Conecta la app con tu PC para verificar la contraseña maestra.",
    );
  }
  const res = await fetch(`${baseApi}/api/backup/verify-master`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: username.trim(), password }),
  });
  if (res.status === 401 || res.status === 403) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Usuario o contraseña maestra incorrectos.");
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(
      err.detail ||
        `No se pudo verificar la contraseña maestra (HTTP ${res.status}).`,
    );
  }
}

function abrirIndexedDB() {
  if (!globalThis.indexedDB) {
    return Promise.reject(
      new Error(
        "Este dispositivo no admite el almacenamiento local de Examinator.",
      ),
    );
  }

  return new Promise((resolve, reject) => {
    const request = globalThis.indexedDB.open(IDB_NAME, IDB_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(IDB_STORE)) {
        database.createObjectStore(IDB_STORE, { keyPath: "key" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error || new Error("No se pudo abrir la base local."));
    request.onblocked = () =>
      reject(
        new Error("Cierra otras ventanas de Examinator y vuelve a intentar."),
      );
  });
}

async function exportarIndexedDB() {
  const database = await abrirIndexedDB();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(IDB_STORE, "readonly");
      const request = transaction.objectStore(IDB_STORE).getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () =>
        reject(request.error || new Error("No se pudo leer la base local."));
      transaction.onabort = () =>
        reject(
          transaction.error ||
            new Error("Se canceló la lectura de la base local."),
        );
    });
  } finally {
    database.close();
  }
}

async function importarIndexedDB(registros = []) {
  const database = await abrirIndexedDB();
  try {
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(IDB_STORE, "readwrite");
      const store = transaction.objectStore(IDB_STORE);
      for (const registro of registros) {
        if (registro && typeof registro.key === "string") {
          store.put(registro);
        }
      }
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(
          transaction.error || new Error("No se pudo restaurar la base local."),
        );
      transaction.onabort = () =>
        reject(
          transaction.error ||
            new Error("Se canceló la restauración de la base local."),
        );
    });
  } finally {
    database.close();
  }
}

async function serializarValor(valor, zip, state, seen = new WeakSet()) {
  if (valor === null || typeof valor !== "object") {
    return valor;
  }
  if (seen.has(valor)) {
    return undefined;
  }

  if (valor instanceof Date) {
    return {
      __examinatorIdbType: "Date",
      iso: Number.isNaN(valor.getTime()) ? null : valor.toISOString(),
    };
  }
  if (typeof File !== "undefined" && valor instanceof File) {
    const id = `blob_${++state.blobCount}`;
    const buffer = await valor.arrayBuffer();
    zip.file(`idb_blobs/${id}`, buffer);
    return {
      __examinatorIdbType: "File",
      id,
      name: valor.name,
      mime: valor.type || "application/octet-stream",
      lastModified: valor.lastModified,
    };
  }
  if (typeof Blob !== "undefined" && valor instanceof Blob) {
    const id = `blob_${++state.blobCount}`;
    const buffer = await valor.arrayBuffer();
    zip.file(`idb_blobs/${id}`, buffer);
    return {
      __examinatorIdbType: "Blob",
      id,
      mime: valor.type || "application/octet-stream",
    };
  }
  if (valor instanceof ArrayBuffer) {
    const id = `blob_${++state.blobCount}`;
    zip.file(`idb_blobs/${id}`, valor.slice(0));
    return {
      __examinatorIdbType: "ArrayBuffer",
      id,
    };
  }
  if (ArrayBuffer.isView(valor)) {
    const id = `blob_${++state.blobCount}`;
    const copia = valor.buffer.slice(
      valor.byteOffset,
      valor.byteOffset + valor.byteLength,
    );
    zip.file(`idb_blobs/${id}`, copia);
    return {
      __examinatorIdbType: "TypedArray",
      id,
      ctor: valor.constructor?.name || "Uint8Array",
    };
  }

  seen.add(valor);
  try {
    if (valor instanceof Map) {
      const entries = [];
      for (const [k, v] of valor.entries()) {
        entries.push([
          await serializarValor(k, zip, state, seen),
          await serializarValor(v, zip, state, seen),
        ]);
      }
      return { __examinatorIdbType: "Map", entries };
    }
    if (valor instanceof Set) {
      const items = [];
      for (const item of valor.values()) {
        items.push(await serializarValor(item, zip, state, seen));
      }
      return { __examinatorIdbType: "Set", items };
    }
    if (Array.isArray(valor)) {
      const arr = [];
      for (const item of valor) {
        arr.push(await serializarValor(item, zip, state, seen));
      }
      return arr;
    }

    const obj = {};
    for (const [k, v] of Object.entries(valor)) {
      if (v === undefined) continue;
      const serializado = await serializarValor(v, zip, state, seen);
      if (serializado !== undefined) obj[k] = serializado;
    }
    return obj;
  } finally {
    seen.delete(valor);
  }
}

async function deserializarValor(valor, zip) {
  if (valor === null || typeof valor !== "object") {
    return valor;
  }
  if (Array.isArray(valor)) {
    const arr = [];
    for (const item of valor) {
      arr.push(await deserializarValor(item, zip));
    }
    return arr;
  }

  const tipo = valor.__examinatorIdbType;
  if (tipo === "Date") {
    return new Date(valor.iso ?? NaN);
  }
  if (
    tipo === "File" ||
    tipo === "Blob" ||
    tipo === "ArrayBuffer" ||
    tipo === "TypedArray"
  ) {
    if (typeof valor.id !== "string" || !/^[a-zA-Z0-9_-]+$/.test(valor.id)) {
      throw new Error("El respaldo contiene una referencia de archivo inválida.");
    }
    const entry = zip.file(`idb_blobs/${valor.id}`);
    if (!entry) {
      throw new Error(
        `Falta el archivo binario idb_blobs/${valor.id} en el respaldo.`,
      );
    }
    const buffer = await entry.async("arraybuffer");
    if (tipo === "ArrayBuffer") return buffer;
    if (tipo === "TypedArray") {
      const Ctor = ALLOWED_TYPED_ARRAYS.has(valor.ctor)
        ? globalThis[valor.ctor]
        : null;
      if (!Ctor) return new Uint8Array(buffer);
      return valor.ctor === "DataView" ? new DataView(buffer) : new Ctor(buffer);
    }
    if (tipo === "File" && typeof File !== "undefined") {
      return new File([buffer], valor.name || "archivo", {
        type: valor.mime || "application/octet-stream",
        lastModified: valor.lastModified || Date.now(),
      });
    }
    return new Blob([buffer], {
      type: valor.mime || "application/octet-stream",
    });
  }
  if (tipo === "Map") {
    const map = new Map();
    for (const [k, v] of valor.entries || []) {
      map.set(
        await deserializarValor(k, zip),
        await deserializarValor(v, zip),
      );
    }
    return map;
  }
  if (tipo === "Set") {
    const set = new Set();
    for (const item of valor.items || []) {
      set.add(await deserializarValor(item, zip));
    }
    return set;
  }

  const obj = {};
  for (const [k, v] of Object.entries(valor)) {
    obj[k] = await deserializarValor(v, zip);
  }
  return obj;
}

export default function RespaldoZip({ apiBaseUrl = "" }) {
  const [estado, setEstado] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [modoSuperusuario, setModoSuperusuario] = useState(false);
  const [usuarioSuperusuario, setUsuarioSuperusuario] = useState("admin");
  const [passwordMaestra, setPasswordMaestra] = useState("");
  const [cuentasAdmin, setCuentasAdmin] = useState([]);
  const [usuarioRecuperar, setUsuarioRecuperar] = useState("");
  const [nuevaPasswordUsuario, setNuevaPasswordUsuario] = useState("");
  const inputRef = useRef(null);
  const esMovil = Capacitor.isNativePlatform();
  const baseApi = normalizarBaseUrl(apiBaseUrl);

  const construirHeadersPc = () => {
    const headers = {};
    const token = localStorage.getItem("examinator_cuenta_token");
    if (token) headers.Authorization = `Bearer ${token}`;
    if (modoSuperusuario && usuarioSuperusuario.trim()) {
      headers["X-Master-Backup-User"] = usuarioSuperusuario.trim();
    }
    if (modoSuperusuario && passwordMaestra) {
      headers["X-Master-Backup-Password"] = passwordMaestra;
    }
    return headers;
  };

  const cargarCuentasAdmin = async () => {
    setOcupado(true);
    setEstado("Cargando usuarios...");
    try {
      if (!baseApi) {
        throw new Error("Conecta la app con tu PC para gestionar usuarios.");
      }
      if (!usuarioSuperusuario.trim() || !passwordMaestra) {
        throw new Error("Ingresa el usuario superusuario y la contraseña maestra.");
      }
      const res = await fetch(`${baseApi}/api/admin/accounts`, {
        method: "GET",
        headers: construirHeadersPc(),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "No se pudo cargar la lista de usuarios.");
      }
      const data = await res.json();
      const lista = Array.isArray(data.accounts) ? data.accounts : [];
      setCuentasAdmin(lista);
      if (lista.length > 0 && !usuarioRecuperar) {
        setUsuarioRecuperar(lista[0].username);
      }
      setEstado(`Se encontraron ${lista.length} cuenta(s).`);
    } catch (err) {
      setEstado(`Error al cargar usuarios: ${err.message}`);
    } finally {
      setOcupado(false);
    }
  };

  const restablecerPasswordUsuario = async () => {
    setOcupado(true);
    setEstado("Restableciendo contraseña...");
    try {
      if (!baseApi) {
        throw new Error("Conecta la app con tu PC para restablecer contraseñas.");
      }
      if (!usuarioSuperusuario.trim() || !passwordMaestra) {
        throw new Error("Ingresa el usuario superusuario y la contraseña maestra.");
      }
      if (!usuarioRecuperar.trim()) {
        throw new Error("Selecciona o escribe el usuario a recuperar.");
      }
      if (nuevaPasswordUsuario.length < 8) {
        throw new Error("La nueva contraseña debe tener al menos 8 caracteres.");
      }
      const res = await fetch(`${baseApi}/api/admin/reset-password`, {
        method: "POST",
        headers: {
          ...construirHeadersPc(),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          username: usuarioRecuperar.trim(),
          new_password: nuevaPasswordUsuario,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "No se pudo restablecer la contraseña.");
      }
      setNuevaPasswordUsuario("");
      setEstado(
        `Contraseña de "${usuarioRecuperar.trim()}" restablecida correctamente.`,
      );
    } catch (err) {
      setEstado(`Error al restablecer contraseña: ${err.message}`);
    } finally {
      setOcupado(false);
    }
  };

  const exportar = async () => {
    setOcupado(true);
    setEstado("Generando respaldo .zip...");
    try {
      const fecha = new Date().toISOString().slice(0, 10);
      const contexto = obtenerContextoCuenta();
      let blob;
      let nombreArchivo;
      let mensajeOk = "Respaldo .zip descargado correctamente.";

      if (!esMovil && baseApi) {
        if (modoSuperusuario && !usuarioSuperusuario.trim()) {
          throw new Error("Ingresa el usuario superusuario.");
        }
        if (modoSuperusuario && !passwordMaestra) {
          throw new Error("Ingresa la contraseña maestra de superusuario.");
        }
        const scope = modoSuperusuario ? "global" : "user";
        const res = await fetch(`${baseApi}/api/backup/export?scope=${scope}`, {
          method: "GET",
          headers: construirHeadersPc(),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(
            err.detail || "No se pudo exportar el respaldo del servidor.",
          );
        }
        blob = await res.blob();
        const etiqueta = modoSuperusuario
          ? "TODOS"
          : limpiarNombreArchivo(contexto.username);
        nombreArchivo = `examinator-respaldo-${etiqueta}-pc-${fecha}.zip`;
        mensajeOk = modoSuperusuario
          ? "Respaldo global de PC (todos los usuarios) descargado."
          : "Respaldo de tu cuenta en PC descargado.";
        const contenido = await JSZip.loadAsync(blob);
        const manifest = JSON.parse(
          await contenido.file("manifest.json").async("string"),
        );
        mensajeOk += avisoImagenesFaltantes(manifest.missing_images?.length);
      } else {
        if (modoSuperusuario) {
          await verificarPasswordMaestraRemota(
            baseApi,
            usuarioSuperusuario,
            passwordMaestra,
          );
        }

        const zip = new JSZip();
        const scope = modoSuperusuario
          ? "all"
          : contexto.logueado
            ? "user"
            : "local";
        const datosLocal = recolectarLocalStorage(modoSuperusuario);
        const registrosRaw = await exportarIndexedDB();
        const registrosFiltrados = filtrarRegistrosExportar(
          registrosRaw,
          modoSuperusuario,
          contexto,
        );

        const state = { blobCount: 0 };
        const registrosSerializados = await serializarValor(
          registrosFiltrados,
          zip,
          state,
        );

        zip.file(
          "manifest.json",
          JSON.stringify(
            {
              app: "Examinator",
              version: 3,
              platform: "mobile",
              scope,
              account_id: scope === "user" ? contexto.accountId : null,
              username: scope === "user" ? contexto.username : null,
              created_at: new Date().toISOString(),
              includes_indexeddb: true,
              indexeddb_records: registrosFiltrados.length,
              indexeddb_blobs: state.blobCount,
            },
            null,
            2,
          ),
        );
        zip.file("localStorage.json", JSON.stringify(datosLocal, null, 2));
        zip.file("indexeddb.json", JSON.stringify(registrosSerializados));

        blob = await zip.generateAsync({
          type: "blob",
          compression: "DEFLATE",
        });

        const etiqueta =
          scope === "all"
            ? "TODOS"
            : scope === "user"
              ? limpiarNombreArchivo(contexto.username)
              : "local";
        nombreArchivo = `examinator-respaldo-${etiqueta}-movil-${fecha}.zip`;
        mensajeOk =
          scope === "all"
            ? `Respaldo de TODOS los usuarios descargado (${registrosFiltrados.length} registros y ${state.blobCount} archivos binarios).`
            : `Respaldo de ${scope === "user" ? contexto.username : "datos locales"} descargado (${registrosFiltrados.length} registros y ${state.blobCount} archivos binarios).`;
        mensajeOk += avisoImagenesFaltantes(
          contarImagenesFaltantesLocales(registrosFiltrados),
        );
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = nombreArchivo;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setEstado(mensajeOk);
      if (modoSuperusuario) setPasswordMaestra("");
    } catch (err) {
      setEstado(`Error al exportar: ${err.message}`);
    } finally {
      setOcupado(false);
    }
  };

  const importar = async (event) => {
    const archivo = event.target.files?.[0];
    if (!archivo) return;
    setOcupado(true);
    setEstado("Importando respaldo .zip...");
    try {
      if (!esMovil && baseApi) {
        if (modoSuperusuario && !usuarioSuperusuario.trim()) {
          throw new Error("Ingresa el usuario superusuario.");
        }
        if (modoSuperusuario && !passwordMaestra) {
          throw new Error("Ingresa la contraseña maestra de superusuario.");
        }
        const formData = new FormData();
        formData.append("file", archivo);
        formData.append("scope", modoSuperusuario ? "global" : "user");
        const res = await fetch(`${baseApi}/api/backup/import`, {
          method: "POST",
          headers: construirHeadersPc(),
          body: formData,
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.detail || "No se pudo importar el respaldo.");
        }
        const data = await res.json();
        const extraUsuarios =
          data.scope === "global" && data.usuarios_restaurados > 0
            ? ` y ${data.usuarios_restaurados} cuenta(s)`
            : "";
        setEstado(
          `Respaldo restaurado (${data.archivos_restaurados} archivos${extraUsuarios}). Recarga la app.${avisoImagenesFaltantes(data.imagenes_faltantes?.length)}`,
        );
        if (modoSuperusuario) setPasswordMaestra("");
      } else {
        const zip = await JSZip.loadAsync(archivo);
        const manifestFile = zip.file("manifest.json");
        if (!manifestFile) {
          throw new Error("El .zip no es un respaldo válido de Examinator.");
        }
        const manifest = JSON.parse(await manifestFile.async("string"));
        if (manifest.app !== "Examinator") {
          throw new Error("El archivo no pertenece a Examinator.");
        }
        if (manifest.platform === "pc") {
          throw new Error(
            "Este archivo es un respaldo de PC. Impórtalo desde la versión de PC.",
          );
        }

        // Respaldos v2 sin "scope" contienen toda la base local, así que se tratan como "all".
        const scopeZip =
          manifest.scope || (manifest.includes_indexeddb ? "all" : "local");
        if (!["all", "user", "local"].includes(scopeZip)) {
          throw new Error("El tipo de respaldo no es reconocido.");
        }

        const contexto = obtenerContextoCuenta();

        if (scopeZip === "all") {
          if (!modoSuperusuario) {
            throw new Error(
              "Este respaldo contiene datos de todos los usuarios. Activa el modo superusuario e ingresa la contraseña maestra para importarlo.",
            );
          }
          await verificarPasswordMaestraRemota(baseApi, passwordMaestra);
        } else if (scopeZip === "user") {
          if (modoSuperusuario) {
            await verificarPasswordMaestraRemota(baseApi, passwordMaestra);
          } else {
            if (!contexto.logueado) {
              throw new Error(
                "Inicia sesión con tu cuenta antes de importar un respaldo de usuario.",
              );
            }
            if (
              manifest.account_id &&
              String(manifest.account_id) !== String(contexto.accountId)
            ) {
              throw new Error(
                `Este respaldo pertenece a otra cuenta (${manifest.username || manifest.account_id}).`,
              );
            }
          }
        } else if (scopeZip === "local" && modoSuperusuario) {
          await verificarPasswordMaestraRemota(baseApi, passwordMaestra);
        }

        const lsFile = zip.file("localStorage.json");
        const datosLocal = lsFile
          ? JSON.parse(await lsFile.async("string"))
          : null;

        const idbFile = zip.file("indexeddb.json");
        let registrosRestaurar = null;
        if (idbFile) {
          const registrosSerializados = JSON.parse(
            await idbFile.async("string"),
          );
          if (!Array.isArray(registrosSerializados)) {
            throw new Error(
              "El archivo indexeddb.json no tiene un formato válido.",
            );
          }
          registrosRestaurar = await deserializarValor(
            registrosSerializados,
            zip,
          );

          if (scopeZip === "user") {
            const targetAccountId = modoSuperusuario
              ? manifest.account_id || contexto.accountId
              : contexto.accountId;
            if (!targetAccountId) {
              throw new Error(
                "No se pudo verificar a qué cuenta pertenece este respaldo.",
              );
            }
            const prefijoPermitido = `cuenta:${encodeURIComponent(targetAccountId)}:`;
            const invalido = registrosRestaurar.some(
              (r) =>
                typeof r?.key !== "string" || !r.key.startsWith(prefijoPermitido),
            );
            if (invalido) {
              throw new Error(
                "El respaldo contiene registros fuera de la cuenta permitida y fue bloqueado.",
              );
            }
          } else if (scopeZip === "local" && !modoSuperusuario) {
            const invalido = registrosRestaurar.some(
              (r) =>
                typeof r?.key !== "string" ||
                r.key.startsWith("cuenta:") ||
                esClaveSincronizacionSensible(r.key),
            );
            if (invalido) {
              throw new Error(
                "El respaldo local contiene registros de cuentas o tokens y fue bloqueado.",
              );
            }
          }
        }

        if (registrosRestaurar) {
          await importarIndexedDB(registrosRestaurar);
        }
        if (datosLocal && typeof datosLocal === "object") {
          for (const [k, v] of Object.entries(datosLocal)) {
            if (v === null || v === undefined) continue;
            if (
              (scopeZip !== "all" || !modoSuperusuario) &&
              (CLAVES_SESION_PROTEGIDAS.has(k) ||
                esClaveSincronizacionSensible(k))
            ) {
              continue;
            }
            localStorage.setItem(k, String(v));
          }
        }

        const totalRegistros = registrosRestaurar
          ? registrosRestaurar.length
          : 0;
        setEstado(
          `Respaldo móvil restaurado (${totalRegistros} registros en base local). Recarga la aplicación para ver todos los cambios.${avisoImagenesFaltantes(contarImagenesFaltantesLocales(registrosRestaurar || []))}`,
        );
        if (modoSuperusuario) setPasswordMaestra("");
      }
    } catch (err) {
      setEstado(`Error al importar: ${err.message}`);
    } finally {
      setOcupado(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div style={{ margin: "1rem 0" }}>
      <h3>📦 Respaldo completo (.zip)</h3>
      <p style={{ fontSize: "0.9rem", opacity: 0.85 }}>
        {modoSuperusuario
          ? "Modo superusuario: exporta o restaura los datos de TODOS los usuarios (el archivo incluye sesiones activas; guárdalo en un lugar privado)."
          : "Modo usuario: exporta o restaura únicamente tu información personal."}
      </p>
      <label
        style={{
          display: "flex",
          alignItems: "center",
          gap: "0.5rem",
          marginBottom: "0.75rem",
          cursor: "pointer",
        }}
      >
        <input
          type="checkbox"
          checked={modoSuperusuario}
          onChange={(e) => {
            setModoSuperusuario(e.target.checked);
            if (!e.target.checked) setPasswordMaestra("");
          }}
        />
        <span>Respaldar/restaurar todos los usuarios (superusuario)</span>
      </label>
      {modoSuperusuario && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "0.5rem",
            marginBottom: "0.75rem",
          }}
        >
          <input
            type="text"
            className="input-nota-titulo"
            placeholder="Usuario superusuario (ej. admin)"
            aria-label="Usuario superusuario"
            autoComplete="off"
            value={usuarioSuperusuario}
            onChange={(e) => setUsuarioSuperusuario(e.target.value)}
            style={{ display: "block" }}
          />
          <input
            type="password"
            className="input-nota-titulo"
            placeholder="Contraseña maestra de superusuario"
            aria-label="Contraseña maestra de superusuario"
            autoComplete="off"
            value={passwordMaestra}
            onChange={(e) => setPasswordMaestra(e.target.value)}
            style={{ display: "block" }}
          />
        </div>
      )}
      <div className="api-connection-actions">
        <button
          type="button"
          className="btn-secondary"
          disabled={ocupado}
          onClick={exportar}
        >
          {modoSuperusuario
            ? "Exportar TODOS los usuarios (.zip)"
            : "Exportar mi respaldo (.zip)"}
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={ocupado}
          onClick={() => inputRef.current?.click()}
        >
          {modoSuperusuario
            ? "Importar respaldo global (.zip)"
            : "Importar mi respaldo (.zip)"}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".zip,application/zip"
          style={{ display: "none" }}
          onChange={importar}
        />
      </div>
      {modoSuperusuario && baseApi && (
        <div
          style={{
            marginTop: "1rem",
            padding: "0.75rem",
            border: "1px solid rgba(128,128,128,0.3)",
            borderRadius: "8px",
          }}
        >
          <h4 style={{ margin: "0 0 0.5rem 0" }}>
            🔑 Recuperar contraseña de un usuario
          </h4>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "0.5rem",
            }}
          >
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn-secondary"
                disabled={ocupado}
                onClick={cargarCuentasAdmin}
              >
                Cargar usuarios
              </button>
              {cuentasAdmin.length > 0 ? (
                <select
                  className="input-nota-titulo"
                  aria-label="Usuario a recuperar"
                  value={usuarioRecuperar}
                  onChange={(e) => setUsuarioRecuperar(e.target.value)}
                >
                  {cuentasAdmin.map((c) => (
                    <option key={c.username} value={c.username}>
                      {c.username}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  className="input-nota-titulo"
                  placeholder="Usuario a recuperar (ej. javier)"
                  aria-label="Usuario a recuperar"
                  autoComplete="off"
                  value={usuarioRecuperar}
                  onChange={(e) => setUsuarioRecuperar(e.target.value)}
                />
              )}
            </div>
            <input
              type="password"
              className="input-nota-titulo"
              placeholder="Nueva contraseña (mínimo 8 caracteres)"
              aria-label="Nueva contraseña del usuario"
              autoComplete="new-password"
              value={nuevaPasswordUsuario}
              onChange={(e) => setNuevaPasswordUsuario(e.target.value)}
            />
            <button
              type="button"
              className="btn-secondary"
              disabled={ocupado}
              onClick={restablecerPasswordUsuario}
            >
              Restablecer contraseña
            </button>
          </div>
        </div>
      )}
      {estado && <p role="status">{estado}</p>}
    </div>
  );
}