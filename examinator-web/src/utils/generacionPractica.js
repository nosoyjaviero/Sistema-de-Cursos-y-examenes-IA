const configuracionTipos = {
  mcq: {
    api: "mcq",
    nombre: "opción múltiple",
    formato:
      'Cada pregunta debe tener "tipo": "mcq", cuatro opciones, una respuesta correcta identificada claramente y una explicación breve.',
  },
  true_false: {
    api: "true_false",
    nombre: "verdadero o falso",
    formato:
      'Cada pregunta debe tener "tipo": "true_false", una afirmación evaluable, respuesta correcta booleana y explicación breve.',
  },
  short_answer: {
    api: "short_answer",
    nombre: "respuesta corta",
    formato:
      'Cada pregunta debe tener "tipo": "short_answer", "respuesta_esperada" y una explicación breve.',
  },
  open_question: {
    api: "open_question",
    nombre: "pregunta abierta",
    formato:
      'Cada pregunta debe tener "tipo": "open_question", criterios o puntos clave para evaluar y una respuesta esperada.',
  },
  cloze: {
    api: "cloze",
    nombre: "completar espacios",
    formato:
      'Cada pregunta debe tener "tipo": "cloze", un enunciado con un espacio en blanco y su respuesta correcta.',
  },
  caso_estudio: {
    api: "case_study",
    nombre: "caso de estudio",
    formato:
      'Cada pregunta debe tener "tipo": "case_study", un escenario basado en el material, una tarea de análisis y criterios de respuesta.',
  },
};

export function crearSolicitudPractica({
  tipo,
  dificultad,
  numeroPreguntas,
  material,
}) {
  const configuracion = configuracionTipos[tipo];
  if (!configuracion) throw new Error("El tipo de práctica no es válido.");
  if (!Number.isInteger(numeroPreguntas) || numeroPreguntas < 1) {
    throw new Error("El número de preguntas no es válido.");
  }
  if (typeof material !== "string" || !material.trim()) {
    throw new Error("No se pudo cargar el contenido del material seleccionado.");
  }

  return {
    prompt: `Genera exactamente ${numeroPreguntas} preguntas de ${configuracion.nombre}, dificultad ${dificultad}.
Usa únicamente el material de estudio incluido abajo. Cada pregunta debe evaluar conceptos concretos del material, ser distinta de las demás y no usar enunciados genéricos ni marcadores de posición.
${configuracion.formato}
Devuelve preguntas en español y no incluyas texto ajeno al JSON.

MATERIAL DE ESTUDIO:
"""
${material.trim()}
"""`,
    total_preguntas: numeroPreguntas,
    cantidades_por_tipo: { [configuracion.api]: numeroPreguntas },
  };
}
