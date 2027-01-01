import { PORCENTAJE_MINIMO_ACIERTO } from "./evaluacionResultado.js";

export const normalizarRutaRepaso = (ruta) => {
  let normalizada = String(ruta || "")
    .replace(/\\/g, "/")
    .split("/")
    .map((parte) => parte.trim())
    .filter((parte) => parte && parte !== ".")
    .join("/")
    .toLocaleLowerCase();

  const indiceExtracciones = normalizada.lastIndexOf("extracciones/");
  if (indiceExtracciones >= 0) {
    normalizada = normalizada.slice(
      indiceExtracciones + "extracciones/".length,
    );
  }
  return normalizada;
};

export const obtenerRutaCarpetaItemRepaso = (item) => {
  const carpetas = [
    item?.carpeta_ruta,
    item?.carpetaRuta,
    item?.carpeta,
    item?.folder_path,
    item?.folder,
  ];
  const rutas = [];

  for (const carpeta of carpetas) {
    const ruta = typeof carpeta === "string" ? carpeta : carpeta?.ruta;
    if (typeof ruta === "string" && ruta.trim()) rutas.push(ruta);
  }

  for (const rutaArchivo of [
    item?.ruta,
    item?.ruta_archivo,
    item?.ruta_documento,
    item?.path,
    item?.archivo,
  ]) {
    if (typeof rutaArchivo !== "string" || !rutaArchivo.trim()) continue;
    if (
      rutaArchivo === item?.archivo &&
      !/[\\/]/.test(rutaArchivo)
    ) {
      continue;
    }
    rutas.push(
      /\.[^\\/]+$/.test(rutaArchivo)
        ? rutaArchivo.replace(/[\\/][^\\/]+$/, "")
        : rutaArchivo,
    );
  }

  return rutas.reduce((rutaMasEspecifica, ruta) => {
    return normalizarRutaRepaso(ruta).length >
      normalizarRutaRepaso(rutaMasEspecifica).length
      ? ruta
      : rutaMasEspecifica;
  }, "");
};

export const carpetaDesactivadaEnRepaso = (configuracion, tipo, ruta) => {
  const rutaNormalizada = normalizarRutaRepaso(ruta);
  const desactivadas = configuracion?.[tipo] || {};
  const partes = rutaNormalizada ? rutaNormalizada.split("/") : [""];
  let rutaParcial = "";
  let desactivada = false;

  for (const parte of partes) {
    rutaParcial = rutaParcial ? `${rutaParcial}/${parte}` : parte;
    if (Object.prototype.hasOwnProperty.call(desactivadas, rutaParcial)) {
      desactivada = desactivadas[rutaParcial] === true;
    }
  }

  return desactivada;
};

export const filtrarItemsActivosRepaso = (items, configuracion, tipo) =>
  items.filter(
    (item) =>
      !carpetaDesactivadaEnRepaso(
        configuracion,
        tipo,
        obtenerRutaCarpetaItemRepaso(item),
      ) &&
      !carpetaDesactivadaEnRepaso(
        configuracion,
        "cursos",
        obtenerRutaCarpetaItemRepaso(item),
      ),
  );

export const itemPerteneceACarpetaSesion = (item, rutaCarpetaSesion) => {
  const rutaBase = normalizarRutaRepaso(rutaCarpetaSesion);
  if (!rutaBase) return true;

  const rutaItem = normalizarRutaRepaso(obtenerRutaCarpetaItemRepaso(item));
  return rutaItem === rutaBase || rutaItem.startsWith(`${rutaBase}/`);
};

export const obtenerResultadosEvaluacionRepaso = (item) => {
  if (Array.isArray(item?.resultados) && item.resultados.length > 0) {
    return item.resultados;
  }
  if (
    Array.isArray(item?.resultado?.resultados) &&
    item.resultado.resultados.length > 0
  ) {
    return item.resultado.resultados;
  }
  if (Array.isArray(item?.resultados)) return item.resultados;
  if (Array.isArray(item?.resultado?.resultados)) {
    return item.resultado.resultados;
  }
  return [];
};

const obtenerPorcentajeResultado = (resultado) => {
  const maximo = Number(resultado.puntos_maximos ?? resultado.max_points);
  return maximo > 0
    ? (Number(resultado.puntos ?? resultado.points) / maximo) * 100
    : Number.NaN;
};

const esTipoObjetivo = (resultado) =>
  /mcq|multiple|verdadero|true_false/i.test(String(resultado.tipo || ""));

// Un fallo en aciertos deja de estar pendiente al corregirlo en errores.
export const repasoFallidoPendiente = (resultado) =>
  resultado?.estado_repaso === "fallo" &&
  !(resultado.corregido && resultado.estado_error === "ok");

export const resultadoEsErrorRepaso = (resultado) => {
  if (!resultado || typeof resultado !== "object") return false;
  const esCloze = ["cloze", "reading_cloze"].includes(
    String(resultado.tipo || "").toLocaleLowerCase(),
  );

  const estadoRespuesta = String(
    resultado.estado_respuesta || resultado.status || "",
  ).toLocaleLowerCase();
  const correctoRaw =
    resultado.correcto ??
    resultado.esCorrecta ??
    resultado.correct ??
    (["fallo", "incorrecto", "incorrect", "wrong", "failed"].includes(
      estadoRespuesta,
    )
      ? false
      : ["acierto", "correcto", "correct", "success", "passed"].includes(
            estadoRespuesta,
          )
        ? true
        : undefined);
  const correcto =
    correctoRaw === false ||
    correctoRaw === 0 ||
      ["false", "incorrecto", "incorrect", "wrong", "failed"].includes(
        String(correctoRaw).toLocaleLowerCase(),
      )
        ? false
      : correctoRaw === true ||
          correctoRaw === 1 ||
          ["true", "correcto", "correct", "success", "passed"].includes(
            String(correctoRaw).toLocaleLowerCase(),
          )
        ? true
        : undefined;

  const tiposEscrituraLibre = [
    "oraciones_propias",
    "oracion_propia_item",
    "constructor_oraciones",
    "constructor_oracion_item",
    "sentence_builder_libre",
    "picture_description_libre",
    "writing_short_libre",
    "writing_paraphrase_libre",
    "writing_correction_libre",
    "writing_transformation_libre",
  ];
  if (
    tiposEscrituraLibre.includes(resultado.tipo) &&
    !["fallo", "critical"].includes(resultado.estado_error) &&
    resultado.estado_repaso !== "fallo" &&
    correcto === undefined
  ) {
    return false;
  }

  const porcentaje = obtenerPorcentajeResultado(resultado);
  const corregidoDespues =
    resultado.corregido && resultado.estado_error === "ok";
  if (esCloze && !corregidoDespues && !(porcentaje >= PORCENTAJE_MINIMO_ACIERTO)) {
    return true;
  }
  const esErrorPorEstadoRespuesta = [
    "fallo",
    "incorrecto",
    "incorrect",
    "wrong",
    "failed",
  ].includes(estadoRespuesta);
  // En opción cerrada manda el veredicto verificado; en el resto, el porcentaje.
  const esErrorOriginal =
    (esTipoObjetivo(resultado) && correcto !== undefined
      ? !correcto
      : Number.isFinite(porcentaje)
        ? porcentaje < PORCENTAJE_MINIMO_ACIERTO
        : correcto === false) || esErrorPorEstadoRespuesta;
  const esErrorPorEstado = ["fallo", "critical"].includes(
    resultado.estado_error,
  );
  const esErrorPorRepasoFallido = repasoFallidoPendiente(resultado);

  if (
    !esErrorOriginal &&
    !esErrorPorEstado &&
    !esErrorPorRepasoFallido
  ) {
    return false;
  }

  return !(
    resultado.corregido &&
    resultado.estado_error === "ok" &&
    !esErrorPorRepasoFallido
  );
};

export const resultadoEsAciertoRepaso = (resultado) => {
  if (!resultado || typeof resultado !== "object") return false;
  if (repasoFallidoPendiente(resultado)) return false;

  const porcentaje = obtenerPorcentajeResultado(resultado);
  const correcto =
    resultado.correcto ?? resultado.esCorrecta ?? resultado.correct;
  const esCorrectoDeclarado =
    correcto === true ||
    correcto === 1 ||
    correcto === "true" ||
    correcto === "correcto";
  const esAcierto =
    (Number.isFinite(porcentaje) &&
    !(esTipoObjetivo(resultado) && correcto !== undefined)
      ? porcentaje >= PORCENTAJE_MINIMO_ACIERTO
      : esCorrectoDeclarado) || resultado.estado_error === "ok";

  return esAcierto && !resultadoEsErrorRepaso(resultado);
};

export const obtenerFechaRevisionErrorRepaso = (resultado) =>
  resultado?.proximaRevisionError ||
  resultado?.proxima_revision_error ||
  resultado?.proximaRevision ||
  resultado?.proxima_revision ||
  null;

export const convertirFechaRepasoALocal = (valor) => {
  if (!valor) return null;
  if (typeof valor === "string") {
    const fechaSinHora = valor.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (fechaSinHora) {
      return new Date(
        Number(fechaSinHora[1]),
        Number(fechaSinHora[2]) - 1,
        Number(fechaSinHora[3]),
      );
    }
  }

  const fecha = new Date(valor);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
};

export const errorTieneRevisionVencida = (resultado, ahora = new Date()) => {
  const valorFecha = obtenerFechaRevisionErrorRepaso(resultado);
  if (!valorFecha) return true;

  const fechaRevision = convertirFechaRepasoALocal(valorFecha);
  if (!fechaRevision) return false;
  fechaRevision.setHours(0, 0, 0, 0);

  const hoy = new Date(ahora);
  hoy.setHours(0, 0, 0, 0);
  return fechaRevision <= hoy;
};

export const obtenerClaveUnicaErrorRepaso = (error) => {
  if (
    error?.es_subpregunta &&
    error.indice_original !== undefined &&
    error.subindice !== undefined
  ) {
    return `${error.examen_id}_${error.indice_original}_${error.subindice}`;
  }

  return (
    error?.id ||
    `${error?.examen_id}_${error?.indice_resultado ?? error?.indice_original ?? 0}`
  );
};
