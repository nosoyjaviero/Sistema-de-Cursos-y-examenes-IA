const tipoPreguntaAliases = {
  multiple: "mcq",
  opcion_multiple: "mcq",
  multiple_choice: "mcq",
  "verdadero-falso": "true_false",
  verdadero_falso: "true_false",
  "true-false": "true_false",
  vf: "true_false",
  corta: "short_answer",
  "short-answer": "short_answer",
  respuesta_corta: "short_answer",
  short_answer_item: "short_answer",
  desarrollo: "open_question",
  abierta: "open_question",
  caso_estudio: "case_study",
};

export function prepararPreguntasPractica(practicaOPreguntas) {
  const preguntasDirectas = Array.isArray(practicaOPreguntas)
    ? practicaOPreguntas
    : practicaOPreguntas?.preguntas;
  const preguntasDirectasValidas = Array.isArray(preguntasDirectas)
    ? preguntasDirectas.filter(
        (pregunta) => pregunta && typeof pregunta === "object",
      )
    : [];
  const resultadosGuardados =
    practicaOPreguntas?.resultado?.resultados ||
    practicaOPreguntas?.resultados;
  const preguntas =
    preguntasDirectasValidas.length > 0
      ? preguntasDirectasValidas
      : Array.isArray(resultadosGuardados)
        ? resultadosGuardados
        : [];
  if (!Array.isArray(preguntas)) return [];

  return preguntas.map((pregunta) => {
      const tipoOriginal = pregunta.tipo || pregunta.type;
      const tipoNormalizado =
        typeof tipoOriginal === "string"
          ? Object.prototype.hasOwnProperty.call(
              tipoPreguntaAliases,
              tipoOriginal,
            )
            ? tipoPreguntaAliases[tipoOriginal]
            : tipoOriginal
          : tipoOriginal;
      const textoPregunta =
        pregunta.pregunta ||
        pregunta.question ||
        pregunta.enunciado ||
        pregunta.texto_pregunta;

      return {
        ...pregunta,
        ...(tipoNormalizado ? { tipo: tipoNormalizado } : {}),
        ...(typeof pregunta.pregunta !== "string" &&
        typeof textoPregunta === "string"
          ? { pregunta: textoPregunta }
          : {}),
        ...(Array.isArray(pregunta.opciones) ||
        !Array.isArray(pregunta.options)
          ? {}
          : { opciones: pregunta.options }),
      };
  });
}

export default prepararPreguntasPractica;
