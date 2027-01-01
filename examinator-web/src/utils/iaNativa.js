import { registerPlugin } from "@capacitor/core";
import { prepararMensajesSistema } from "./iaSistema.js";

export const IANativa = registerPlugin("NativeModel");

export function estadoIANativa() {
  return IANativa.status();
}

export async function ejecutarIANativa(accion, datos = {}, { variante, signal, progreso, alResponder } = {}) {
  if (signal?.aborted) throw new DOMException("Operación cancelada.", "AbortError");
  let cancelada = false;
  let cancelacion;
  let listener;
  const cancelar = () => {
    cancelada = true;
    const detener = accion === "descargar" ? IANativa.cancelDownload({ variante }) : IANativa.cancel();
    cancelacion = detener.catch((error) => {
      console.error("No se pudo cancelar el modelo nativo:", error);
    });
  };
  signal?.addEventListener("abort", cancelar, { once: true });
  try {
    if (accion === "descargar") {
      listener = await IANativa.addListener("downloadProgress", (evento) => {
        if (evento.terminado || (evento.variante && evento.variante !== variante)) return;
        progreso?.({ archivo: "modelo", porcentaje: evento.bytes / evento.total * 100 });
      });
      if (cancelada) throw new DOMException("Operación cancelada.", "AbortError");
      await IANativa.download({ variante });
      return true;
    }
    if (accion === "importar") {
      const { importado } = await IANativa.importModel();
      return importado;
    }
    if (accion !== "generar") throw new Error("Operación de modelo nativo desconocida.");
    const mensajes = prepararMensajesSistema(datos.mensajes);
    const { texto, backend, aviso } = await IANativa.generate({
      variante, mensajes, reintentarNpu: Boolean(datos.reintentarNpu),
    });
    if (cancelada) throw new DOMException("Operación cancelada.", "AbortError");
    if (!texto?.trim()) throw new Error("El modelo nativo no devolvió texto.");
    if (aviso) console.warn(`El modelo respondió con ${backend} tras fallar: ${aviso}`);
    alResponder?.({ backend, aviso });
    return texto;
  } catch (error) {
    if (cancelada) throw new DOMException("Operación cancelada.", "AbortError");
    throw error;
  } finally {
    signal?.removeEventListener("abort", cancelar);
    await cancelacion;
    if (listener) await listener.remove();
  }
}
