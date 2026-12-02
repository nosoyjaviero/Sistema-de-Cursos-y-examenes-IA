const normalizarBooleano = (valor) => {
  if (typeof valor === "boolean") return valor;
  if (typeof valor === "number") {
    if (valor === 1) return true;
    if (valor === 0) return false;
  }

  const normalizado = String(valor ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLocaleLowerCase();
  if (["verdadero", "true", "v", "1", "si", "yes"].includes(normalizado)) {
    return true;
  }
  if (["falso", "false", "f", "0", "no"].includes(normalizado)) {
    return false;
  }
  return null;
};

export const evaluarVerdaderoFalso = (pregunta, respuestaUsuario) => {
  const respuestaCorrecta = normalizarBooleano(
    pregunta?.respuesta_correcta ??
      pregunta?.respuesta_esperada ??
      pregunta?.es_verdadero ??
      pregunta?.metadata?.es_verdadero,
  );
  const respuesta = normalizarBooleano(respuestaUsuario);
  if (respuestaCorrecta === null || respuesta === null) return null;

  const puntosMaximos =
    Number(pregunta?.puntos_maximos ?? pregunta?.puntos) > 0
      ? Number(pregunta.puntos_maximos ?? pregunta.puntos)
      : 1;
  const correcta = respuesta === respuestaCorrecta;

  return {
    correcta,
    respuestaCorrecta: respuestaCorrecta ? "Verdadero" : "Falso",
    puntos: correcta ? puntosMaximos : 0,
    puntosMaximos,
  };
};
