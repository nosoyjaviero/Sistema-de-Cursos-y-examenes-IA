import { useEffect, useState } from "react";
import {
  buscarImagenFlashcardLocal,
  obtenerFuenteImagenFlashcard,
  obtenerRutaImagenFlashcard,
} from "./imagenFlashcard.js";
import { leerDatoOffline } from "./offlineStore.js";

function blobDesdeBase64(base64, tipo) {
  const coincidencia = base64.match(/^data:([^;,]+)?;base64,(.+)$/i);
  if (!coincidencia) return null;

  const bytes = Uint8Array.from(atob(coincidencia[2]), (caracter) =>
    caracter.charCodeAt(0),
  );
  return new Blob([bytes], {
    type: coincidencia[1] || tipo || "application/octet-stream",
  });
}

export default function ImagenFlashcard({ imagen, alt, style, onError }) {
  const fuenteOriginal = obtenerFuenteImagenFlashcard(imagen);
  const [estadoImagen, setEstadoImagen] = useState(null);
  const estadoActual = estadoImagen?.imagen === imagen ? estadoImagen : null;
  const manejarError = (event) => {
    setEstadoImagen({ imagen, error: true });
    onError?.(event);
  };

  useEffect(() => {
    let cancelado = false;
    let urlObjeto = "";
    const cargarImagenLocal = async () => {
      if (!obtenerRutaImagenFlashcard(imagen)) return;
      try {
        const archivos = await leerDatoOffline("archivos:locales", []);
        const archivo = buscarImagenFlashcardLocal(imagen, archivos);
        const blob =
          archivo?.blob instanceof Blob
            ? archivo.blob
            : blobDesdeBase64(archivo?.contenido, archivo?.contentType);

        if (!blob) return;
        urlObjeto = URL.createObjectURL(blob);
        if (cancelado) {
          URL.revokeObjectURL(urlObjeto);
          return;
        }
        setEstadoImagen({ imagen, fuente: urlObjeto, error: false });
      } catch (error) {
        console.error("No se pudo leer la imagen local de la flashcard:", error);
      }
    };

    void cargarImagenLocal();
    return () => {
      cancelado = true;
      if (urlObjeto) URL.revokeObjectURL(urlObjeto);
    };
  }, [imagen]);

  return (
    <img
      src={estadoActual?.fuente || fuenteOriginal}
      alt={alt}
      style={estadoActual?.error ? { ...style, display: "none" } : style}
      onError={manejarError}
    />
  );
}
