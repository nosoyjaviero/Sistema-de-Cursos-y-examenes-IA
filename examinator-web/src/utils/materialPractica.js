export const TIPOS_GENERABLES = [
  "mcq",
  "true_false",
  "cloze",
  "short_answer",
  "open_question",
  "case_study",
];

export function cantidadesGenerables(config) {
  return Object.fromEntries(
    TIPOS_GENERABLES.map((tipo) => [tipo, Number(config?.[tipo]) || 0]).filter(
      ([, cantidad]) => cantidad > 0,
    ),
  );
}

// El cargador de preguntas lee el nombre del primer objeto y convierte las
// comillas tipográficas en rectas, así que deben llegar ya escapadas.
export function serializarPreguntasGeneradas(preguntas, nombre) {
  const [primera, ...resto] = preguntas;
  const lista = nombre ? [{ ...primera, nombre_practica: nombre }, ...resto] : preguntas;
  return JSON.stringify(lista).replace(/[“”]/g, '\\"').replace(/[‘’]/g, "'");
}
