export const ORDENES = {
  recomendados: "Recomendados",
  menor: "Tamaño: menor primero",
  mayor: "Tamaño: mayor primero",
  nombre: "Nombre",
};

export function bytesModelo(modelo, detalle) {
  return detalle?.bytes || modelo.bytes || 0;
}

export function ordenarModelos(modelos, orden, recomendado) {
  const lista = [...modelos];
  if (orden === "nombre") return lista.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  if (orden === "menor" || orden === "mayor") {
    const signo = orden === "menor" ? 1 : -1;
    // Los de tamaño desconocido quedan al final en ambos sentidos.
    return lista.sort((a, b) => (!a.bytes - !b.bytes) || signo * (a.bytes - b.bytes));
  }
  return lista.sort((a, b) => (b.clave === recomendado) - (a.clave === recomendado));
}
