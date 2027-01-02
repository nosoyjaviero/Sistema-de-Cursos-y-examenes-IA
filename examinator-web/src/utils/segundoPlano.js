import { Capacitor, registerPlugin } from "@capacitor/core";

const SegundoPlano = registerPlugin("SegundoPlano");
let esperasIA = 0;
let cierreIA;

// Sin el servicio en primer plano, Android corta la red al apagarse la pantalla.
export async function conSegundoPlano(peticion) {
  if (!Capacitor.isNativePlatform()) return peticion();
  clearTimeout(cierreIA);
  esperasIA += 1;
  await mostrarTarea("ia", "Esperando respuesta de la IA");
  try {
    return await peticion();
  } finally {
    esperasIA -= 1;
    // Margen para la siguiente pregunta: con la pantalla apagada no se puede reiniciar el servicio.
    if (!esperasIA) cierreIA = setTimeout(() => terminarTarea("ia"), 10000);
  }
}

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
