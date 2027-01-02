import {
  convertirFechaRepasoALocal,
  obtenerFechaRevisionErrorRepaso,
  obtenerResultadosEvaluacionRepaso,
  resultadoEsAciertoRepaso,
  resultadoEsErrorRepaso,
} from "./carpetasRepaso.js";
import { nombreVisiblePractica } from "./nombrePractica.js";

export const CLAVE_AVISOS_PROGRAMADOS = "examinator_avisos_repaso_programados";
// Android admite un máximo de alarmas pendientes por aplicación.
const MAXIMO_AVISOS = 200;

const SESIONES = {
  fallos: "Repaso de fallos",
  aciertos: "Repaso de aciertos",
  nuevo: "Repaso",
};

const recortar = (texto) => {
  const limpio = String(texto || "").replace(/\s+/g, " ").trim();
  return limpio.length > 60 ? `${limpio.slice(0, 57)}...` : limpio;
};

const crearId = (clave) => {
  let hash = 2166136261;
  for (let i = 0; i < clave.length; i += 1) {
    hash = Math.imul(hash ^ clave.charCodeAt(i), 16777619);
  }
  // Deja libres los identificadores de los avisos fijos de la app.
  return 1_000_000 + ((hash >>> 0) % 2_000_000_000);
};

const fechaDeAviso = (valor, hora) => {
  const fecha = convertirFechaRepasoALocal(valor);
  if (!fecha) return null;
  const [horas, minutos] = /^\d{2}:\d{2}$/.test(hora)
    ? hora.split(":").map(Number)
    : [9, 0];
  fecha.setHours(horas, minutos, 0, 0);
  return fecha;
};

const fechaAciertos = (resultado) => {
  const propia = resultado.proximaRevision || resultado.proxima_revision;
  if (resultado.estado_error !== "ok") return propia;
  const corregida = obtenerFechaRevisionErrorRepaso(resultado);
  const a = convertirFechaRepasoALocal(propia);
  const b = convertirFechaRepasoALocal(corregida);
  return b && (!a || b <= a) ? corregida : propia;
};

export function crearAvisosRepaso({
  practicas = [],
  examenes = [],
  notas = [],
  flashcards = [],
  hora = "09:00",
}) {
  const avisos = new Map();

  const agregar = (tipo, item, nombre, sesion, valorFecha) => {
    const at = fechaDeAviso(valorFecha, hora);
    if (!at) return;
    const dia = `${at.getFullYear()}-${at.getMonth() + 1}-${at.getDate()}`;
    const clave = [tipo, item.id ?? item.ruta ?? nombre, sesion, dia].join("|");
    const existente = avisos.get(clave);
    if (existente) existente.cantidad += 1;
    else avisos.set(clave, { clave, tipo, nombre, sesion, at, cantidad: 1 });
  };

  for (const [tipo, items] of [
    ["Práctica", practicas],
    ["Examen", examenes],
  ]) {
    for (const item of items) {
      const nombre = recortar(
        tipo === "Práctica"
          ? nombreVisiblePractica(item)
          : item.titulo || item.nombre || item.carpeta_nombre || "Examen",
      );
      for (const resultado of obtenerResultadosEvaluacionRepaso(item)) {
        if (resultadoEsErrorRepaso(resultado)) {
          agregar(tipo, item, nombre, "fallos", obtenerFechaRevisionErrorRepaso(resultado));
        } else if (resultadoEsAciertoRepaso(resultado)) {
          agregar(tipo, item, nombre, "aciertos", fechaAciertos(resultado));
        }
      }
    }
  }

  for (const [tipo, items] of [
    ["Nota", notas],
    ["Flashcard", flashcards],
  ]) {
    for (const item of items) {
      const nombre = recortar(item.titulo || item.frente || item.pregunta || tipo);
      const repasado = item.ultimoRepaso || item.ultima_revision || item.ultimaRevision;
      // Al olvidar un elemento, la repetición espaciada reinicia sus repeticiones.
      const sesion = !repasado ? "nuevo" : item.repeticiones > 0 ? "aciertos" : "fallos";
      agregar(tipo, item, nombre, sesion, item.proximaRevision || item.proxima_revision);
    }
  }

  return [...avisos.values()]
    .map(({ clave, tipo, nombre, sesion, at, cantidad }) => ({
      id: crearId(clave),
      at,
      title: `${SESIONES[sesion]}: ${nombre}`,
      body:
        tipo === "Práctica" || tipo === "Examen"
          ? `${tipo} «${nombre}»: ${cantidad} ${cantidad === 1 ? "pregunta" : "preguntas"}.`
          : `${tipo} «${nombre}»: toca repasar.`,
    }))
    .sort((a, b) => a.at - b.at);
}

const leerAgenda = (storage) => {
  try {
    const agenda = JSON.parse(storage.getItem(CLAVE_AVISOS_PROGRAMADOS) || "[]");
    return Array.isArray(agenda) ? agenda : [];
  } catch {
    return [];
  }
};

// Lo ya vencido no se programa: avisará cuando se practique y reciba otra fecha.
const avisosFuturos = (avisos, ahora) =>
  avisos.filter((aviso) => aviso.at > ahora).slice(0, MAXIMO_AVISOS);

const guardarAgenda = (storage, avisos) =>
  storage.setItem(
    CLAVE_AVISOS_PROGRAMADOS,
    JSON.stringify(avisos.map(({ id, at }) => ({ id, at: at.getTime() }))),
  );

export async function programarAvisosAndroid(
  notificaciones,
  avisos,
  { channelId, storage = localStorage, ahora = new Date() },
) {
  // Cancelar un aviso ya entregado lo borraría de la bandeja de Android.
  const pendientes = leerAgenda(storage).filter(({ at }) => at > ahora.getTime());
  if (pendientes.length) {
    await notificaciones.cancel({ notifications: pendientes.map(({ id }) => ({ id })) });
  }
  const futuros = avisosFuturos(avisos, ahora);
  if (futuros.length) {
    await notificaciones.schedule({
      notifications: futuros.map(({ id, at, title, body }) => ({
        id,
        title,
        body,
        channelId,
        schedule: { at, allowWhileIdle: true },
      })),
    });
  }
  guardarAgenda(storage, futuros);
}

export function revisarAvisosWeb(
  avisos,
  notificar,
  { storage = localStorage, ahora = new Date() } = {},
) {
  const agenda = new Set(leerAgenda(storage).map(({ id }) => id));
  for (const aviso of avisos) {
    if (aviso.at <= ahora && agenda.has(aviso.id)) notificar(aviso);
  }
  guardarAgenda(storage, avisosFuturos(avisos, ahora));
}
