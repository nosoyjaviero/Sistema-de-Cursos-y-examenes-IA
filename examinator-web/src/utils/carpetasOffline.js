function normalizarRuta(ruta) {
  return String(ruta || "")
    .replace(/\\/g, "/")
    .split("/")
    .filter(Boolean)
    .join("/");
}

function obtenerRutaItem(item) {
  return normalizarRuta(item.ruta || item.carpeta_ruta || item.carpeta || "");
}

export function agregarCarpetaOffline(
  carpetas,
  rutaPadre = "",
  nombre,
  metadata = {},
) {
  const nombreNormalizado = String(nombre || "").trim();
  if (!nombreNormalizado || /[\\/]/.test(nombreNormalizado)) {
    throw new Error("Escribe un nombre de carpeta válido.");
  }

  const ruta = [normalizarRuta(rutaPadre), nombreNormalizado]
    .filter(Boolean)
    .join("/");
  const existente = carpetas.find(
    (carpeta) => normalizarRuta(carpeta.ruta) === ruta,
  );
  if (existente) return carpetas;

  return [...carpetas, { nombre: nombreNormalizado, ruta, metadata }];
}

export function listarSubcarpetasOffline(
  items,
  rutaActual = "",
  carpetasGuardadas = [],
) {
  const base = normalizarRuta(rutaActual);
  const directorios = new Set();

  for (const item of [...items, ...carpetasGuardadas]) {
    const ruta = obtenerRutaItem(item);
    const partes = ruta.split("/").filter(Boolean);
    for (let indice = 1; indice <= partes.length; indice += 1) {
      directorios.add(partes.slice(0, indice).join("/"));
    }
  }

  const prefijo = base ? `${base}/` : "";
  return [...directorios]
    .filter((ruta) => {
      if (!ruta.startsWith(prefijo) || ruta === base) return false;
      return !ruta.slice(prefijo.length).includes("/");
    })
    .map((ruta) => ({
      nombre: ruta.split("/").pop(),
      ruta,
      num_subcarpetas: [...directorios].filter((hijo) => {
        const prefijoHijo = `${ruta}/`;
        return (
          hijo.startsWith(prefijoHijo) &&
          !hijo.slice(prefijoHijo.length).includes("/")
        );
      }).length,
    }));
}

export function filtrarItemsPorCarpetaOffline(items, rutaActual = "") {
  const base = normalizarRuta(rutaActual);
  return items.filter((item) => obtenerRutaItem(item) === base);
}

export function filtrarArchivosPorCarpetaOffline(archivos, rutaActual = "") {
  const base = normalizarRuta(rutaActual);
  return archivos.filter((archivo) => {
    const rutaArchivo = normalizarRuta(
      archivo.carpeta ||
        String(archivo.ruta || archivo.path || "")
          .replace(/\\/g, "/")
          .split("/")
          .slice(0, -1)
          .join("/"),
    );
    return rutaArchivo === base;
  });
}
