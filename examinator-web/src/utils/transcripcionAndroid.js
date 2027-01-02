// Cola de transcripción en Android: el trabajo lo hace el código nativo
// (TranscripcionPlugin), así que continúa aunque se salga de la aplicación.
import { registerPlugin } from "@capacitor/core";

export const Transcripcion = registerPlugin("Transcripcion");
const ESPERA_MS = 1000;

export function direccionPC(texto) {
  const valor = String(texto || "").trim().replace(/\/+$/, "");
  if (!valor) return "";
  try {
    const url = new URL(valor.includes("://") ? valor : `http://${valor}`);
    return `http://${url.hostname}:${url.port || 11500}`;
  } catch {
    return "";
  }
}

export function crearColaAndroid() {
  const oyentes = new Set();
  let reloj = null;
  let anterior = "";
  let estado = { trabajos: [], carpeta: "", puedeElegirCarpeta: true, modelos: [], aviso: "" };

  function publicar(cambios) {
    estado = { ...estado, ...cambios };
    oyentes.forEach((oyente) => oyente());
  }

  async function actualizar() {
    try {
      const datos = await Transcripcion.estado();
      const texto = JSON.stringify(datos);
      if (texto === anterior) return;
      anterior = texto;
      publicar(datos);
    } catch (error) {
      publicar({ aviso: error.message });
    }
  }

  async function ejecutar(accion) {
    try {
      publicar({ aviso: "" });
      await accion();
    } catch (error) {
      publicar({ aviso: error.message });
    }
    await actualizar();
  }

  return {
    obtener: () => estado,
    suscribir(oyente) {
      oyentes.add(oyente);
      reloj ||= setInterval(actualizar, ESPERA_MS);
      return () => {
        oyentes.delete(oyente);
        if (!oyentes.size) {
          clearInterval(reloj);
          reloj = null;
        }
      };
    },
    iniciar: actualizar,
    elegirCarpeta: () => ejecutar(() => Transcripcion.elegirCarpeta()),
    // El selector nativo entrega los archivos directamente a la cola.
    elegirArchivos: ({ modelo, idioma, servidor }) =>
      ejecutar(() => Transcripcion.elegirArchivos({ modelo, idioma, servidor })),
    quitar: (id) => ejecutar(() => Transcripcion.quitar({ id })),
    guardar: (id) => ejecutar(() => Transcripcion.guardar({ id })),
    descargarModelo: (modelo) => ejecutar(() => Transcripcion.descargarModelo({ modelo })),
    borrarModelo: (modelo) => ejecutar(() => Transcripcion.borrarModelo({ modelo })),
  };
}
