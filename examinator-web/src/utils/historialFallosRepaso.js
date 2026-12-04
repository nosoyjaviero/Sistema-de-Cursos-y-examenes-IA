const respuestaEsIncorrecta = (intento) =>
  intento?.correcta === false ||
  intento?.correcto === false ||
  intento?.esCorrecta === false ||
  intento?.es_correcta === false;

const formatearRespuesta = (respuesta) => {
  if (respuesta === null || respuesta === undefined || respuesta === "") {
    return "Respuesta no guardada";
  }
  if (typeof respuesta === "string") return respuesta;
  if (Array.isArray(respuesta)) return respuesta.join("|||");
  if (typeof respuesta === "object") return JSON.stringify(respuesta);
  return String(respuesta);
};

export const obtenerResumenFallosRepaso = (item) => {
  const historial = Array.isArray(item?.historial_respuestas)
    ? item.historial_respuestas
    : [];
  let respuestasFallidas = historial
    .filter(respuestaEsIncorrecta)
    .map((intento, indice) => ({
      id: `${intento.fecha || "fallo"}-${indice}`,
      respuesta: formatearRespuesta(
        intento.respuesta ??
          intento.respuesta_usuario ??
          intento.respuestaUsuario,
      ),
      fecha: intento.fecha || null,
      contexto: intento.contexto || null,
      feedback:
        typeof (intento.feedback ?? intento.retroalimentacion) === "string" &&
        (intento.feedback ?? intento.retroalimentacion).trim()
          ? (intento.feedback ?? intento.retroalimentacion).trim()
          : null,
    }));

  const respuestaInicial =
    item?.respuesta_usuario_inicial || item?.respuesta_usuario;
  const tieneRespuestaInicial =
    respuestaInicial !== null &&
    respuestaInicial !== undefined &&
    String(respuestaInicial).trim() !== "";
  const vecesFalladaRegistradas = Number(item?.veces_fallada);
  const contadorFallos = Number.isFinite(vecesFalladaRegistradas)
    ? Math.max(0, Math.trunc(vecesFalladaRegistradas))
    : 0;
  const indicaFalloPrevio =
    item?.correcto === false ||
    item?.esCorrecta === false ||
    item?.estado_repaso === "fallo" ||
    ["fallo", "critical"].includes(item?.estado_error);

  if (
    respuestasFallidas[0]?.respuesta === "Respuesta no guardada" &&
    tieneRespuestaInicial
  ) {
    respuestasFallidas[0].respuesta = formatearRespuesta(respuestaInicial);
  }

  if (
    respuestasFallidas.length === 0 &&
    tieneRespuestaInicial &&
    (indicaFalloPrevio || contadorFallos > 0)
  ) {
    respuestasFallidas = [
      {
        id: "respuesta-original",
        respuesta: formatearRespuesta(respuestaInicial),
        fecha: item?.fecha || item?.fecha_completado || null,
        contexto: "practica_inicial",
        feedback: null,
      },
    ];
  }

  return {
    cantidad: Math.max(
      respuestasFallidas.length,
      contadorFallos,
      indicaFalloPrevio ? 1 : 0,
    ),
    respuestasFallidas,
  };
};
