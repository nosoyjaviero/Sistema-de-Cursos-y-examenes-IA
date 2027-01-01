const normalizarRespuesta = (respuesta) =>
  String(respuesta ?? "")
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase();

const obtenerVariantes = (respuestaEsperada) => {
  if (Array.isArray(respuestaEsperada)) {
    return respuestaEsperada.flatMap(obtenerVariantes);
  }
  if (
    respuestaEsperada &&
    typeof respuestaEsperada === "object" &&
    !Array.isArray(respuestaEsperada)
  ) {
    return obtenerVariantes(
      respuestaEsperada.respuestas ??
        respuestaEsperada.answers ??
        respuestaEsperada.respuesta ??
        respuestaEsperada.answer ??
        respuestaEsperada.valor ??
        respuestaEsperada.value,
    );
  }
  if (
    typeof respuestaEsperada !== "string" &&
    typeof respuestaEsperada !== "number"
  ) {
    return [];
  }

  const texto = String(respuestaEsperada).trim();
  return texto
    ? texto
        .split(/\s*\|\|\|\s*|\s*\|\s*/)
        .map(normalizarRespuesta)
        .filter(Boolean)
    : [];
};

const obtenerRespuestasEsperadas = (pregunta) => {
  const metadata = pregunta?.metadata || {};
  const respuestas =
    metadata.answers ??
    metadata.respuestas ??
    metadata.respuestas_correctas ??
    pregunta?.answers ??
    pregunta?.respuestas_correctas ??
    pregunta?.respuesta_correcta;

  if (Array.isArray(respuestas)) return respuestas;
  if (typeof respuestas === "string") {
    return respuestas.split(/\s*\|\|\|\s*/);
  }
  return [];
};

export const obtenerTextoCloze = (pregunta) =>
  pregunta?.texto_con_huecos ||
  pregunta?.metadata?.texto_con_huecos ||
  pregunta?.metadata?.text_with_gaps ||
  pregunta?.pregunta ||
  "";

export const separarPartesCloze = (texto) =>
  String(texto ?? "").split(/___\([^)]+\)___|___|\{[^}]*\}/);

export const contarHuecosCloze = (pregunta) => {
  const texto = obtenerTextoCloze(pregunta);
  return texto ? separarPartesCloze(texto).length - 1 : null;
};

export const diagnosticarClaveCloze = (pregunta) => {
  const respuestasEsperadas = obtenerRespuestasEsperadas(pregunta);
  const totalHuecos = contarHuecosCloze(pregunta);
  return {
    totalHuecos,
    totalRespuestasEsperadas: respuestasEsperadas.length,
    cantidadIncompatible:
      totalHuecos !== null &&
      respuestasEsperadas.length > 0 &&
      totalHuecos !== respuestasEsperadas.length,
  };
};

export const crearPromptReparacionCloze = (pregunta) => {
  const metadataOrigen = pregunta?.metadata || {};
  const camposMetadata = [
    "text_with_gaps",
    "texto_con_huecos",
    "answers",
    "respuestas",
    "respuestas_correctas",
  ];
  const metadata = Object.fromEntries(
    camposMetadata
      .filter((campo) =>
        Object.prototype.hasOwnProperty.call(metadataOrigen, campo),
      )
      .map((campo) => [campo, metadataOrigen[campo]]),
  );
  const preguntaJson = {
    tipo: pregunta?.tipo,
    pregunta: pregunta?.pregunta,
    ...(pregunta?.texto_con_huecos
      ? { texto_con_huecos: pregunta.texto_con_huecos }
      : {}),
    ...(pregunta?.text_with_gaps
      ? { text_with_gaps: pregunta.text_with_gaps }
      : {}),
    ...(pregunta?.answers ? { answers: pregunta.answers } : {}),
    ...(pregunta?.respuestas_correctas
      ? { respuestas_correctas: pregunta.respuestas_correctas }
      : {}),
    ...(pregunta?.respuesta_correcta
      ? { respuesta_correcta: pregunta.respuesta_correcta }
      : {}),
    metadata,
  };
  const diagnostico = diagnosticarClaveCloze(pregunta);
  const conteoHuecos =
    diagnostico.totalHuecos === null
      ? "no se pudo determinar"
      : diagnostico.totalHuecos;
  const conteoRespuestas =
    diagnostico.totalRespuestasEsperadas === 1
      ? "1 respuesta"
      : `${diagnostico.totalRespuestasEsperadas} respuestas`;

  return `Corrige el objeto JSON de esta pregunta Cloze. El texto tiene ${conteoHuecos} huecos y la clave contiene ${conteoRespuestas}. Revisa el texto y las respuestas una por una; corrige la causa del desfase sin cambiar el sentido del ejercicio ni inventar contenido. Comprueba al final que haya exactamente una respuesta por cada hueco y que estén en el mismo orden. Devuelve únicamente el objeto JSON corregido, sin markdown ni explicaciones.\n\n${JSON.stringify(preguntaJson, null, 2)}`;
};

export const separarRespuestasCloze = (
  respuestaUsuario,
  cantidadEsperada = null,
) => {
  if (Array.isArray(respuestaUsuario)) {
    return respuestaUsuario.map((respuesta) => String(respuesta ?? ""));
  }
  const textoRespuesta = String(respuestaUsuario ?? "");
  if (textoRespuesta.includes("|||")) {
    return textoRespuesta.split("|||");
  }
  if (cantidadEsperada > 1) {
    const respuestasLegadas = textoRespuesta.split(/,\s*/);
    if (respuestasLegadas.length === cantidadEsperada) {
      return respuestasLegadas;
    }
  }
  return [textoRespuesta];
};

const CONTEXTOS_REPASO = ["corrigiendo_errores", "repaso_aciertos"];

// Veces que se ha fallado cada hueco en todas las respuestas guardadas.
export const contarFallosPorHuecoCloze = (item) => {
  const historial = Array.isArray(item?.historial_respuestas)
    ? item.historial_respuestas
    : [];
  // Datos antiguos: el primer intento puede no estar en el historial.
  const faltaPrimerIntento = historial.every((intento) =>
    CONTEXTOS_REPASO.includes(intento?.contexto),
  );
  const intentos = faltaPrimerIntento
    ? [
        {
          respuesta:
            item?.respuesta_usuario_inicial ?? item?.respuesta_usuario,
        },
        ...historial,
      ]
    : historial;

  const fallos = [];
  for (const intento of intentos) {
    const respuesta = intento?.respuesta;
    if (respuesta === null || respuesta === undefined) continue;
    // Una respuesta vacía solo cuenta si quedó registrada como incorrecta.
    if (!String(respuesta).trim() && intento.correcta !== false) continue;
    evaluarCloze(item, respuesta)?.porHueco.forEach((hueco, indice) => {
      fallos[indice] = (fallos[indice] || 0) + (hueco.correcta ? 0 : 1);
    });
  }
  return fallos;
};

export const evaluarCloze = (pregunta, respuestaUsuario) => {
  const respuestasEsperadas = obtenerRespuestasEsperadas(pregunta);
  if (respuestasEsperadas.length === 0) return null;

  const diagnostico = diagnosticarClaveCloze(pregunta);
  if (diagnostico.cantidadIncompatible) {
    return null;
  }

  const respuestasDadas = separarRespuestasCloze(
    respuestaUsuario,
    diagnostico.totalHuecos ?? respuestasEsperadas.length,
  );

  const porHueco = respuestasEsperadas.map((esperada, indice) => {
    const respuesta = String(respuestasDadas[indice] ?? "").trim();
    const variantes = obtenerVariantes(esperada);
    if (variantes.length === 0) return null;
    return {
      indice,
      respuesta,
      respuestasAceptadas: variantes,
      correcta:
        respuesta.length > 0 &&
        variantes.includes(normalizarRespuesta(respuesta)),
    };
  });

  if (porHueco.some((resultado) => resultado === null)) return null;

  const correctas = porHueco.filter((resultado) => resultado.correcta).length;
  const puntosMaximos =
    Number(pregunta?.puntos_maximos ?? pregunta?.puntos) > 0
      ? Number(pregunta.puntos_maximos ?? pregunta.puntos)
      : respuestasEsperadas.length;
  const puntos = (correctas / porHueco.length) * puntosMaximos;

  return {
    correcta: correctas === porHueco.length,
    correctas,
    total: porHueco.length,
    puntos: Number(puntos.toFixed(2)),
    puntosMaximos,
    porcentaje: (correctas / porHueco.length) * 100,
    porHueco,
  };
};
