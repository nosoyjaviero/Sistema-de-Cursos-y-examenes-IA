import { registerPlugin } from "@capacitor/core";

const SegundoPlano = registerPlugin("SegundoPlano");

// Es solo la notificación de Android: si falla, la tarea sigue igual.
export function mostrarTarea(id, titulo, porcentaje = -1) {
  return Promise.resolve()
    .then(() => SegundoPlano.actualizar({ id, titulo, porcentaje: Math.round(porcentaje) }))
    .catch((error) => console.warn("Sin aviso en segundo plano:", error));
}

export function terminarTarea(id) {
  return Promise.resolve()
    .then(() => SegundoPlano.terminar({ id }))
    .catch((error) => console.warn("Sin aviso en segundo plano:", error));
}
