export const PORCENTAJE_MINIMO_ACIERTO = 90;

// Las calificaciones con puntos se deciden por porcentaje, no por el "correcto" de la IA.
export const calificacionAprueba = (calificacion, puntosMaximos) => {
  const puntos = Number(
    calificacion?.puntos ?? calificacion?.puntos_obtenidos ?? Number.NaN,
  );
  const maximo = Number(calificacion?.puntos_maximos ?? puntosMaximos);
  if (Number.isFinite(puntos) && maximo > 0) {
    return (puntos / maximo) * 100 >= PORCENTAJE_MINIMO_ACIERTO;
  }
  const porcentaje = Number(calificacion?.porcentaje ?? Number.NaN);
  if (Number.isFinite(porcentaje)) {
    return porcentaje >= PORCENTAJE_MINIMO_ACIERTO;
  }
  return calificacion?.correcto === true;
};

const TIPOS_OPCION_MULTIPLE = [
  "comprehension_mcq",
  "skill_mcq",
  "mcq",
  "multiple",
  "multiple_choice",
  "opcion_multiple",
];

const TIPOS_EVALUACION_HOLISTICA = [
  "writing_essay",
  "formal_email",
  "picture_description",
  "picture_description_libre",
  "caso_estudio",
];

const coincidenRespuestasOpcionMultiple = (respuestaUsuario, respuestaCorrecta) => {
  const usuario = String(respuestaUsuario ?? "")
    .trim()
    .toUpperCase();
  const correcta = String(respuestaCorrecta ?? "")
    .trim()
    .toUpperCase();

  if (!usuario || !correcta) return null;

  const letraUsuario = usuario.charAt(0);
  const letraCorrecta = correcta.charAt(0);
  return (
    (letraUsuario === letraCorrecta &&
      /^[A-D]/.test(letraUsuario) &&
      /^[A-D]/.test(letraCorrecta)) ||
    usuario === correcta
  );
};

export const determinarResultadoCorrecto = (resultado, pregunta = {}) => {
  const tipo = resultado.tipo ?? pregunta.tipo;
  const puntos = Number(resultado.puntos ?? resultado.puntos_obtenidos ?? 0);
  const puntosMaximos = Number(
    resultado.puntos_maximos ?? pregunta.puntos ?? 0,
  );
  const porcentaje =
    puntosMaximos > 0 ? (puntos / puntosMaximos) * 100 : 0;

  if (TIPOS_OPCION_MULTIPLE.includes(tipo)) {
    const coincide = coincidenRespuestasOpcionMultiple(
      resultado.respuesta_usuario,
      resultado.respuesta_correcta ??
        pregunta.respuesta_correcta ??
        pregunta.respuesta_esperada,
    );
    if (coincide !== null) return coincide;
  }

  const tienePuntos =
    (resultado.puntos ?? resultado.puntos_obtenidos) !== undefined &&
    puntosMaximos > 0;
  if (tienePuntos || TIPOS_EVALUACION_HOLISTICA.includes(tipo)) {
    return porcentaje >= PORCENTAJE_MINIMO_ACIERTO;
  }

  if (typeof resultado.correcto === "boolean") return resultado.correcto;
  if (typeof resultado.esCorrecta === "boolean") return resultado.esCorrecta;
  return false;
};
