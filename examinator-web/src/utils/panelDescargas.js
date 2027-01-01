/** Aplica un aviso nativo «downloadProgress» a la lista que muestra el panel. */
export function actualizarDescargas(lista, evento) {
  const otras = lista.filter(({ variante }) => variante !== evento.variante);
  if (evento.terminado && (!evento.error || evento.cancelada)) return otras;
  const nueva = { ...evento, error: evento.terminado ? evento.error : "" };
  const posicion = lista.findIndex(({ variante }) => variante === evento.variante);
  if (posicion < 0) return [...otras, nueva];
  return lista.map((item, indice) => (indice === posicion ? nueva : item));
}

export function porcentajeTotal(lista) {
  const enCurso = lista.filter(({ error }) => !error);
  const total = enCurso.reduce((suma, item) => suma + item.total, 0);
  return total ? Math.floor(enCurso.reduce((suma, item) => suma + item.bytes, 0) * 100 / total) : 0;
}
