export function obtenerFuenteImagenFlashcard(imagen) {
  if (typeof imagen === "string") return imagen;
  return imagen?.url || imagen?.data || imagen?.base64 || "";
}

export function obtenerRutaImagenFlashcard(imagen) {
  const rutaDirecta =
    typeof imagen === "object" && imagen
      ? imagen.ruta || imagen.path
      : "";
  const fuente = rutaDirecta || obtenerFuenteImagenFlashcard(imagen);
  if (!fuente || /^data:/i.test(fuente)) return "";

  let ruta = String(fuente);
  try {
    ruta = new URL(ruta, "http://examinator.local").pathname;
  } catch {
    return "";
  }

  const marcadorApi = "/api/imagen/";
  const indiceApi = ruta.indexOf(marcadorApi);
  if (indiceApi >= 0) ruta = ruta.slice(indiceApi + marcadorApi.length);
  ruta = ruta.replace(/^\/+/, "").replace(/^extracciones\//i, "");

  try {
    return decodeURIComponent(ruta).replace(/\\/g, "/");
  } catch {
    return ruta.replace(/\\/g, "/");
  }
}

export function buscarImagenFlashcardLocal(imagen, archivos = []) {
  const ruta = obtenerRutaImagenFlashcard(imagen);
  if (!ruta) return null;

  return (
    archivos.find((archivo) => {
      const rutaArchivo = String(archivo?.ruta || archivo?.path || "")
        .replace(/\\/g, "/")
        .replace(/^\/+/, "")
        .replace(/^extracciones\//i, "");
      return rutaArchivo === ruta;
    }) || null
  );
}
