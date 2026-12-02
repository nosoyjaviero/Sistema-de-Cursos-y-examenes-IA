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
