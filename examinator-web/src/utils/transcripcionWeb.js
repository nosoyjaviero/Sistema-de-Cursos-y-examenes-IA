// Cola de transcripción para navegadores: sube a la PC y guarda solo el .txt.
// Vive fuera del componente para seguir aunque se cambie de pestaña.

const CLAVE = "examinator_transcripciones";
const ESPERA_MS = 1500;
export const ESTADOS_FINALES = new Set(["listo", "error", "cancelado"]);

export function nombreTxt(nombre, existentes = new Set()) {
  const base = String(nombre || "").replace(/\.[^.\\/]*$/, "")
    .replace(/[\\/:*?"<>|]+/g, "_").trim() || "transcripcion";
  let candidato = `${base}.txt`;
  for (let numero = 2; existentes.has(candidato.toLowerCase()); numero += 1) {
    candidato = `${base} (${numero}).txt`;
  }
  return candidato;
}

function abrirBase() {
  return new Promise((resolver, rechazar) => {
    const peticion = indexedDB.open("examinator-transcripciones", 1);
    peticion.onupgradeneeded = () => peticion.result.createObjectStore("ajustes");
    peticion.onsuccess = () => resolver(peticion.result);
    peticion.onerror = () => rechazar(peticion.error);
  });
}

// Con valor guarda la carpeta elegida; sin él, la lee.
async function carpetaGuardada(valor) {
  const base = await abrirBase();
  try {
    const almacen = base.transaction("ajustes", valor ? "readwrite" : "readonly").objectStore("ajustes");
    const peticion = valor ? almacen.put(valor, "carpeta") : almacen.get("carpeta");
    return await new Promise((resolver, rechazar) => {
      peticion.onsuccess = () => resolver(peticion.result);
      peticion.onerror = () => rechazar(peticion.error);
    });
  } finally {
    base.close();
  }
}

export function descargarTxt(nombre, texto) {
  const url = URL.createObjectURL(new Blob([texto], { type: "text/plain;charset=utf-8" }));
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombreTxt(nombre);
  enlace.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function crearColaWeb(base = "", remoto = false) {
  const api = `${base}/api/transcripcion${remoto ? "-red" : ""}`;
  const clave = remoto ? `${CLAVE}_red` : CLAVE;
  const puedeElegirCarpeta = typeof globalThis.showDirectoryPicker === "function";
  const archivos = new Map();
  const oyentes = new Set();
  let carpeta = null;
  let subiendo = null;
  let reloj = null;
  let iniciada = false;
  let estado = { trabajos: leer(), carpeta: "", puedeElegirCarpeta, modelos: [], aviso: "" };

  function leer() {
    try {
      return JSON.parse(globalThis.localStorage?.getItem(clave) || "[]").map((trabajo) =>
        !trabajo.remoto && !ESTADOS_FINALES.has(trabajo.estado)
          ? { ...trabajo, estado: "error", error: "La página se cerró durante la subida. Vuelve a elegir el archivo." }
          : trabajo);
    } catch {
      return [];
    }
  }

  function publicar(cambios) {
    estado = { ...estado, ...cambios };
    try {
      globalThis.localStorage?.setItem(clave, JSON.stringify(estado.trabajos));
    } catch {
      // Sin espacio en el navegador: la cola sigue en memoria.
    }
    oyentes.forEach((oyente) => oyente());
  }

  const buscar = (id) => estado.trabajos.find((trabajo) => trabajo.id === id);
  const cambiar = (id, cambios) => publicar({
    trabajos: estado.trabajos.map((trabajo) => (trabajo.id === id ? { ...trabajo, ...cambios } : trabajo)),
  });

  async function leerRespuesta(respuesta) {
    const datos = await respuesta.json().catch(() => ({}));
    if (respuesta.ok) return datos;
    const mensaje = respuesta.status === 401
      ? "Inicia sesión en Examinator para transcribir."
      : datos.detail || datos.error || `La PC respondió ${respuesta.status}.`;
    throw Object.assign(new Error(mensaje), { estado: respuesta.status });
  }

  async function guardarEnCarpeta(id, conGesto) {
    const trabajo = buscar(id);
    if (!trabajo?.texto || !carpeta) return false;
    const permiso = { mode: "readwrite" };
    if (await carpeta.queryPermission?.(permiso) === "prompt") {
      if (!conGesto || await carpeta.requestPermission(permiso) !== "granted") return false;
    }
    const existentes = new Set();
    for await (const nombre of carpeta.keys()) existentes.add(nombre.toLowerCase());
    const nombre = nombreTxt(trabajo.nombre, existentes);
    const escritura = await (await carpeta.getFileHandle(nombre, { create: true })).createWritable();
    await escritura.write(trabajo.texto);
    await escritura.close();
    cambiar(id, { guardado: nombre });
    return true;
  }

  async function guardar(id, conGesto = true) {
    try {
      if (await guardarEnCarpeta(id, conGesto)) return;
      const trabajo = buscar(id);
      if (conGesto && trabajo && !carpeta) descargarTxt(trabajo.nombre, trabajo.texto);
    } catch (error) {
      publicar({ aviso: `No se pudo guardar el .txt: ${error.message}` });
    }
  }

  async function subirSiguiente() {
    if (subiendo) return;
    const trabajo = estado.trabajos.find((uno) => uno.estado === "en_espera" && archivos.has(uno.id));
    if (!trabajo) return;
    const controlador = new AbortController();
    subiendo = { id: trabajo.id, controlador };
    cambiar(trabajo.id, { estado: "subiendo" });
    try {
      const opciones = new URLSearchParams({
        nombre: trabajo.nombre, modelo: trabajo.modelo, idioma: trabajo.idioma,
      });
      const datos = await leerRespuesta(await fetch(`${api}?${opciones}`, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: archivos.get(trabajo.id),
        signal: controlador.signal,
      }));
      cambiar(trabajo.id, { remoto: datos.id, estado: datos.estado });
      programar();
    } catch (error) {
      if (!controlador.signal.aborted) {
        cambiar(trabajo.id, {
          estado: "error",
          error: error instanceof TypeError ? "No se pudo conectar con la PC." : error.message,
        });
      }
    } finally {
      archivos.delete(trabajo.id);
      subiendo = null;
      subirSiguiente();
    }
  }

  async function consultar() {
    reloj = null;
    for (const trabajo of estado.trabajos) {
      if (!trabajo.remoto || ESTADOS_FINALES.has(trabajo.estado)) continue;
      try {
        const datos = await leerRespuesta(await fetch(`${api}/${trabajo.remoto}`));
        if (!buscar(trabajo.id)) continue;
        cambiar(trabajo.id, {
          estado: datos.estado, progreso: datos.progreso, texto: datos.texto, error: datos.error,
        });
        if (datos.estado === "listo") await guardar(trabajo.id, false);
      } catch (error) {
        // Un corte de red es temporal: la PC sigue transcribiendo.
        if (error.estado === 404 || error.estado === 409) cambiar(trabajo.id, { estado: "error", error: error.message });
      }
    }
    programar();
  }

  function programar() {
    const pendiente = estado.trabajos.some((uno) => uno.remoto && !ESTADOS_FINALES.has(uno.estado));
    if (pendiente && !reloj) reloj = setTimeout(consultar, ESPERA_MS);
  }

  async function cargarModelos() {
    try {
      const { modelos } = await leerRespuesta(await fetch(`${api}/modelos`));
      publicar({ modelos, aviso: "" });
    } catch (error) {
      publicar({
        aviso: error instanceof TypeError ? "No se pudo conectar con la PC de transcripción." : error.message,
      });
    }
  }

  return {
    obtener: () => estado,
    suscribir(oyente) {
      oyentes.add(oyente);
      return () => oyentes.delete(oyente);
    },
    async iniciar() {
      void cargarModelos();
      programar();
      if (iniciada) return;
      iniciada = true;
      globalThis.addEventListener?.("beforeunload", (evento) => {
        if (subiendo) evento.preventDefault();
      });
      if (!puedeElegirCarpeta) return;
      try {
        carpeta = await carpetaGuardada() || null;
        if (carpeta) publicar({ carpeta: carpeta.name });
      } catch {
        carpeta = null;
      }
    },
    async elegirCarpeta() {
      try {
        carpeta = await globalThis.showDirectoryPicker({ mode: "readwrite" });
      } catch (error) {
        if (error.name !== "AbortError") publicar({ aviso: error.message });
        return;
      }
      publicar({ carpeta: carpeta.name, aviso: "" });
      await carpetaGuardada(carpeta).catch(() => {});
    },
    agregar(lista, { modelo, idioma }) {
      const nuevos = [...lista].map((archivo) => {
        const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
        archivos.set(id, archivo);
        return { id, nombre: archivo.name, modelo, idioma, estado: "en_espera", progreso: 0, texto: "" };
      });
      publicar({ trabajos: [...nuevos, ...estado.trabajos] });
      subirSiguiente();
    },
    // Cancela si está en marcha y lo quita de la lista.
    quitar(id) {
      const trabajo = buscar(id);
      if (!trabajo) return;
      if (subiendo?.id === id) subiendo.controlador.abort();
      archivos.delete(id);
      if (trabajo.remoto) fetch(`${api}/${trabajo.remoto}`, { method: "DELETE" }).catch(() => {});
      publicar({ trabajos: estado.trabajos.filter((uno) => uno.id !== id) });
    },
    guardar,
  };
}
