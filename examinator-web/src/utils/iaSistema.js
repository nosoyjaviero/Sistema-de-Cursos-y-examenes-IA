import { registerPlugin } from "@capacitor/core";

export const IASistema = registerPlugin("SystemAi");

/** Conserva los mensajes recientes que caben junto a una respuesta larga (~4096 tokens de contexto). */
export function recortarHistorial(turnos, maximo = 7000) {
  const recientes = turnos.slice(-6);
  let total = 0;
  let desde = recientes.length - 1;
  for (; desde >= 0; desde -= 1) {
    total += recientes[desde].content.length;
    if (total > maximo) break;
  }
  // El último mensaje se envía siempre; si es demasiado largo se rechaza después.
  return recientes.slice(Math.min(desde + 1, recientes.length - 1));
}

export function prepararMensajesSistema(mensajes) {
  if (!Array.isArray(mensajes) || !mensajes.length) {
    throw new Error("No hay mensajes para la IA del sistema.");
  }
  const instrucciones = [];
  const turnos = [];
  for (const mensaje of mensajes) {
    if (typeof mensaje?.content !== "string" || !mensaje.content.trim()) {
      throw new Error("El historial contiene un mensaje vacío o inválido.");
    }
    if (mensaje.role === "system") {
      if (turnos.length) throw new Error("Las instrucciones deben preceder al historial.");
      instrucciones.push(mensaje.content);
    } else if (mensaje.role === "user" || mensaje.role === "assistant") {
      if (!turnos.length && mensaje.role === "assistant") continue;
      const ultimo = turnos.at(-1);
      if (ultimo?.role === mensaje.role) ultimo.content += `\n\n${mensaje.content}`;
      else turnos.push({ role: mensaje.role, content: mensaje.content });
    } else {
      throw new Error("El historial contiene un tipo de mensaje desconocido.");
    }
  }
  if (!turnos.length || turnos.at(-1).role !== "user") {
    throw new Error("El historial debe terminar con un mensaje del usuario.");
  }
  if (instrucciones.length) {
    turnos[0].content = `${instrucciones.join("\n\n")}\n\n${turnos[0].content}`;
  }
  return turnos;
}

export async function consultarIASistema() {
  const { estado } = await IASistema.status();
  if (!["available", "downloadable", "downloading", "unavailable"].includes(estado)) {
    throw new Error("Android devolvió un estado de IA desconocido.");
  }
  return estado;
}

export async function generarConIASistema(mensajes, { signal } = {}) {
  if (signal?.aborted) throw new DOMException("Operación cancelada.", "AbortError");
  const id = globalThis.crypto.randomUUID();
  const turnos = prepararMensajesSistema(mensajes);
  let cancelada = false;
  let cancelacion;
  const cancelar = () => {
    cancelada = true;
    cancelacion = IASistema.cancel({ id }).catch((error) => {
      console.error("No se pudo cancelar la IA del sistema:", error);
    });
  };
  signal?.addEventListener("abort", cancelar, { once: true });
  try {
    const { texto } = await IASistema.generate({ id, mensajes: turnos });
    if (cancelada) throw new DOMException("Operación cancelada.", "AbortError");
    if (!texto?.trim()) throw new Error("La IA del sistema no devolvió texto.");
    return texto;
  } catch (error) {
    if (cancelada) throw new DOMException("Operación cancelada.", "AbortError");
    throw error;
  } finally {
    signal?.removeEventListener("abort", cancelar);
    await cancelacion;
  }
}
