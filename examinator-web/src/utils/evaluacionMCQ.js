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
