export function crearCuerpoAvisoRepaso(pendientes) {
  return pendientes.total > 0
    ? pendientes.body
    : "Abre Examinator para comprobar los repasos pendientes de hoy.";
}
