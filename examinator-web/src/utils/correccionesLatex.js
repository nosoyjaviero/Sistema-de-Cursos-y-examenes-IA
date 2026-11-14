export const ejercicioRequiereCorreccionLatex = (item) => {
  const candidatos = [
    item,
    item?.metadata,
    item?.pregunta,
    item?.pregunta?.metadata,
  ].filter(Boolean);

  return candidatos.some(
    (candidato) =>
      candidato.latex === true ||
      candidato.requiere_latex === true ||
      candidato.usa_latex === true ||
      (typeof candidato.pregunta_latex === "string" &&
        candidato.pregunta_latex.trim().length > 0) ||
      (typeof candidato.enunciado_latex === "string" &&
        candidato.enunciado_latex.trim().length > 0) ||
      (typeof candidato.respuesta_esperada_latex === "string" &&
        candidato.respuesta_esperada_latex.trim().length > 0) ||
      (typeof candidato.solucion_esperada_latex === "string" &&
        candidato.solucion_esperada_latex.trim().length > 0),
  );
};

export const anexarIntentoCorreccionLatex = (resultados, item, intento) => {
  if (!Array.isArray(resultados) || !item || !intento) {
    throw new Error("Faltan resultados, pregunta o intento para guardar.");
  }

  let indice = item.id
    ? resultados.findIndex((resultado) => resultado.id === item.id)
    : -1;

  if (
    indice < 0 &&
    item.es_subpregunta &&
    item.subindice !== undefined &&
    item.indice_original !== undefined
  ) {
    indice = resultados.findIndex(
      (resultado) =>
        resultado.indice_original === item.indice_original &&
        resultado.subindice === item.subindice,
    );
  }

  if (indice < 0 && item.indice_original !== undefined) {
    indice = resultados.findIndex(
      (resultado) =>
        resultado.indice_original === item.indice_original &&
        (!item.es_subpregunta || resultado.subindice === item.subindice),
    );
  }

  if (indice < 0) {
    indice = resultados.findIndex(
      (resultado) =>
        resultado.pregunta === item.pregunta &&
        (!item.respuesta_correcta ||
          resultado.respuesta_correcta === item.respuesta_correcta),
    );
  }

  if (indice < 0) {
    throw new Error(
      "No se pudo identificar de forma segura la pregunta en el archivo original.",
    );
  }

  const original = resultados[indice];
  const intentoGuardado = {
    ...intento,
    respuesta_inicial:
      original.respuesta_usuario_inicial ??
      original.respuesta_usuario ??
      item.respuesta_usuario ??
      "",
    solucion_esperada_original:
      original.respuesta_correcta ??
      original.respuesta_esperada ??
      item.respuesta_correcta ??
      "",
  };
  original.historial_correcciones_latex = [
    ...(Array.isArray(original.historial_correcciones_latex)
      ? original.historial_correcciones_latex
      : []),
    intentoGuardado,
  ];

  return { indice, intentoGuardado };
};
