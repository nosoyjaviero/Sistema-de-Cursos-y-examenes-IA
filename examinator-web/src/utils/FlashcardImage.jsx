import { useEffect, useState } from "react";
import {
  buscarImagenFlashcardLocal,
  obtenerFuenteImagenFlashcard,
  obtenerRutaImagenFlashcard,
  resolverUrlImagenApi,
} from "./imagenFlashcard.js";
import { leerDatoOffline } from "./offlineStore.js";
import { getApiBaseUrl } from "./apiBaseUrl.js";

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
  const fuenteOriginal = resolverUrlImagenApi(
    obtenerFuenteImagenFlashcard(imagen),
    getApiBaseUrl(),
  );
  const [estadoImagen, setEstadoImagen] = useState(null);
  const estadoActual = estadoImagen?.imagen === imagen ? estadoImagen : null;

  useEffect(
    () => () => {
      if (estadoImagen?.temporal) URL.revokeObjectURL(estadoImagen.fuente);
    },
    [estadoImagen],
  );

  // Un <img> no envía Authorization: si el servidor lo rechaza, se pide con el token.
  const manejarError = async (event) => {
    const token = localStorage.getItem("examinator_cuenta_token");
    const base = getApiBaseUrl();
    const esDeLaApi =
      fuenteOriginal.startsWith(`${base}/api/imagen/`) ||
      fuenteOriginal.startsWith(`${base}/extracciones/`);

    if (token && esDeLaApi && !estadoActual) {
      const elemento = event.target;
      try {
        const respuesta = await fetch(fuenteOriginal, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (respuesta.ok) {
          const fuente = URL.createObjectURL(await respuesta.blob());
          setEstadoImagen({ imagen, fuente, temporal: true });
          return;
        }
      } catch (error) {
        console.error("No se pudo descargar la imagen:", error);
      }
      setEstadoImagen({ imagen, error: true });
      onError?.({ target: elemento });
      return;
    }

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
      data-visor-imagen
      role="button"
      tabIndex={0}
      src={estadoActual?.fuente || fuenteOriginal}
      alt={alt}
      style={estadoActual?.error ? { ...style, display: "none" } : style}
      onError={manejarError}
    />
  );
}
