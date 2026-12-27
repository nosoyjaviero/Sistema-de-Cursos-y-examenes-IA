export async function buscarArchivoModelo(cache, url, modelo) {
  const direccion = String(url);
  if (!/^https?:/.test(direccion)) return undefined;
  const encontrado = await cache.match(url);
  if (encontrado) return encontrado;
  const prefijo = `https://huggingface.co/${modelo.id}/resolve/main/`;
  if (!direccion.startsWith(prefijo)) return undefined;
  const fijada = `https://huggingface.co/${modelo.id}/resolve/${modelo.revision}/${direccion.slice(prefijo.length)}`;
  return cache.match(fijada);
}
