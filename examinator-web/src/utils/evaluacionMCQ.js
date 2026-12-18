const obtenerValoresOpcion = (opcion) => {
  if (typeof opcion === "string" || typeof opcion === "number") {
    return [String(opcion)];
  }

  if (!opcion || typeof opcion !== "object") return [];
  return [
    opcion.letra,
    opcion.label,
    opcion.id,
    opcion.texto,
    opcion.text,
    opcion.value,
  ]
    .filter((valor) => valor !== undefined && valor !== null)
    .map(String);
};

export const obtenerTextoOpcionMCQ = (opcion) => {
  if (typeof opcion === "string" || typeof opcion === "number") {
    return String(opcion);
  }
  return String(
    opcion?.texto ??
      opcion?.text ??
      opcion?.label ??
      opcion?.value ??
      opcion?.id ??
      "",
  );
};

const normalizarTextoOpcion = (valor) =>
  String(valor ?? "")
    .trim()
    .replace(/^[A-Z]\s*[).:]\s*/i, "")
    .toLocaleLowerCase();

export const obtenerIndiceOpcionMCQ = (respuesta, opciones) => {
  if (!Array.isArray(opciones) || respuesta === undefined || respuesta === null) {
    return -1;
  }

  if (typeof respuesta === "number" && Number.isInteger(respuesta)) {
    return respuesta >= 0 && respuesta < opciones.length ? respuesta : -1;
  }

  const textoRespuesta = String(respuesta).trim();
  if (!textoRespuesta) return -1;

  const letra = textoRespuesta.match(/^([A-Z])(?:\s*[).:]\s*|\s+|$)/i)?.[1];
  if (letra) {
    const indice = letra.toUpperCase().charCodeAt(0) - 65;
    if (indice >= 0 && indice < opciones.length) return indice;
  }

  const respuestaNormalizada = normalizarTextoOpcion(textoRespuesta);
  return opciones.findIndex((opcion) =>
    obtenerValoresOpcion(opcion).some(
      (valor) => normalizarTextoOpcion(valor) === respuestaNormalizada,
    ),
  );
};

export const calificarRespuestaMCQ = (pregunta, respuestaUsuario) => {
  const opciones = pregunta?.opciones;
  const indiceCorrecto = obtenerIndiceOpcionMCQ(
    pregunta?.respuesta_correcta,
    opciones,
  );
  const indiceSeleccionado = obtenerIndiceOpcionMCQ(
    respuestaUsuario,
    opciones,
  );

  if (indiceCorrecto < 0 || indiceSeleccionado < 0) return null;

  return {
    correcta: indiceSeleccionado === indiceCorrecto,
    indiceCorrecto,
    indiceSeleccionado,
  };
};

export const todasPreguntasMCQAutoCalificables = (preguntas) =>
  preguntas.length > 0 &&
  preguntas.every(
    (pregunta) =>
      ["mcq", "multiple"].includes(pregunta.tipo) &&
      obtenerIndiceOpcionMCQ(pregunta.respuesta_correcta, pregunta.opciones) >= 0,
  );

export const calificarPracticaMCQ = (preguntas, respuestas) => {
  if (!todasPreguntasMCQAutoCalificables(preguntas)) {
    throw new Error("La práctica contiene preguntas MCQ sin una clave válida.");
  }

  const resultados = preguntas.map((pregunta, indice) => {
    const respuesta = respuestas[indice] ?? "";
    const sinRespuesta = String(respuesta).trim() === "";
    const evaluacion = sinRespuesta
      ? null
      : calificarRespuestaMCQ(pregunta, respuesta);
    if (!sinRespuesta && !evaluacion) {
      throw new Error(`La respuesta de la pregunta ${indice + 1} no es válida.`);
    }

    const puntosMaximos = Number(pregunta.puntos ?? 3);
    if (!Number.isFinite(puntosMaximos) || puntosMaximos <= 0) {
      throw new Error(`Los puntos de la pregunta ${indice + 1} no son válidos.`);
    }
    const correcta = evaluacion?.correcta ?? false;
    return {
      ...pregunta,
      id: pregunta.id ?? pregunta.pregunta_id ?? `q_${indice}`,
      indice_original: indice,
      respuesta_usuario: respuesta,
      puntos: correcta ? puntosMaximos : 0,
      puntos_maximos: puntosMaximos,
      correcto: correcta,
      esCorrecta: correcta,
      porcentaje: correcta ? 100 : 0,
      feedback: sinRespuesta
        ? "Sin responder."
        : correcta
          ? "Respuesta correcta."
          : "Respuesta incorrecta.",
    };
  });
  const puntos_obtenidos = resultados.reduce((total, resultado) => total + resultado.puntos, 0);
  const puntos_totales = resultados.reduce((total, resultado) => total + resultado.puntos_maximos, 0);
  return {
    success: true,
    resultados,
    puntos_obtenidos,
    puntos_totales,
    porcentaje: (puntos_obtenidos / puntos_totales) * 100,
  };
};
