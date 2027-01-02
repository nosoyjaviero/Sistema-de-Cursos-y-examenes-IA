const CLAVE_PAUSADAS = "examinator_descargas_pausadas";
const VENTANA_MS = 15000;
const muestras = new Map();
const oyentes = new Set();

export function registrarAvance(clave, bytes, ahora = Date.now()) {
  let lista = muestras.get(clave) || [];
  const ultima = lista.at(-1);
  // Tras una pausa o un reinicio no se debe promediar el tiempo detenido.
  if (ultima && (bytes < ultima.bytes || ahora - ultima.t > 2 * VENTANA_MS)) lista = [];
  lista.push({ t: ahora, bytes });
  while (lista.length > 2 && ahora - lista[0].t > VENTANA_MS) lista.shift();
  muestras.set(clave, lista);
}

export function velocidadDescarga(clave, ahora = Date.now()) {
  const lista = muestras.get(clave);
  if (!lista || lista.length < 2) return 0;
  const segundos = (ahora - lista[0].t) / 1000;
  return segundos > 0 ? (lista.at(-1).bytes - lista[0].bytes) / segundos : 0;
}

const decimal = (numero) => numero.toFixed(1).replace(".", ",");

export function textoDuracion(segundos) {
  if (segundos < 60) return `${Math.max(1, Math.round(segundos))} s`;
  const minutos = Math.round(segundos / 60);
  return minutos < 60 ? `${minutos} min` : `${Math.floor(minutos / 60)} h ${minutos % 60} min`;
}

export function textoVelocidad(clave, bytes, total, ahora = Date.now()) {
  const velocidad = velocidadDescarga(clave, ahora);
  if (velocidad <= 0) return "calculando velocidad...";
  const rapidez = velocidad >= 1e6
    ? `${decimal(velocidad / 1e6)} MB/s`
    : `${Math.round(velocidad / 1e3)} KB/s`;
  return total > bytes ? `${rapidez} · faltan ${textoDuracion((total - bytes) / velocidad)}` : rapidez;
}

export function descargasPausadas() {
  try {
    return JSON.parse(localStorage.getItem(CLAVE_PAUSADAS)) || {};
  } catch {
    return {};
  }
}

function guardarPausadas(pausadas) {
  localStorage.setItem(CLAVE_PAUSADAS, JSON.stringify(pausadas));
  for (const avisar of oyentes) avisar(pausadas);
}

export function marcarPausada(clave, info) {
  muestras.delete(clave);
  guardarPausadas({ ...descargasPausadas(), [clave]: info });
}

export function quitarPausa(clave) {
  const pausadas = descargasPausadas();
  if (!pausadas[clave]) return;
  delete pausadas[clave];
  guardarPausadas(pausadas);
}

export function escucharPausas(avisar) {
  oyentes.add(avisar);
  return () => oyentes.delete(avisar);
}
