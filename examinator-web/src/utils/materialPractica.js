const TIPOS_GENERABLES = {
  mcq: "mcq",
  true_false: "true_false",
  cloze: "cloze",
  short_answer: "short_answer",
  open_question: "open_question",
  case_study: "case_study",
  experimental_caso_descriptivo: "case_study",
  reading_comprehension: "reading_comprehension",
  reading_written: "reading_written",
  reading_true_false: "reading_true_false",
  reading_cloze: "reading_cloze",
  reading_skill: "reading_skill",
  reading_matching: "reading_matching",
  reading_sequence: "reading_sequence",
  writing_short: "writing_short",
  writing_paraphrase: "writing_paraphrase",
  writing_correction: "writing_correction",
  writing_transformation: "writing_transformation",
  writing_essay: "writing_essay",
  sentence_builder: "sentence_builder",
  formal_email: "formal_email",
  picture_description: "picture_description",
  writing_short_libre: "writing_short_libre",
  writing_paraphrase_libre: "writing_paraphrase_libre",
  writing_correction_libre: "writing_correction_libre",
  writing_transformation_libre: "writing_transformation_libre",
  sentence_builder_libre: "sentence_builder_libre",
  picture_description_libre: "picture_description_libre",
  oraciones_propias: "oraciones_propias",
  constructor_oraciones: "constructor_oraciones",
  codigo_mcq: "code_mcq",
  codigo_como_ejemplo: "code_como_ejemplo",
  codigo_encontrar_error: "code_encontrar_error",
  codigo_que_pasa_si: "code_que_pasa_si",
  codigo_industria: "code_industria",
  codigo_error_industria: "code_error_industria",
};

export function cantidadesGenerables(config) {
  const cantidades = {};
  for (const [clave, tipo] of Object.entries(TIPOS_GENERABLES)) {
    const cantidad = Number(config?.[clave]) || 0;
    if (cantidad > 0) cantidades[tipo] = (cantidades[tipo] || 0) + cantidad;
  }
  if (config?.idioma_tipo) {
    cantidades[config.idioma_tipo] = (cantidades[config.idioma_tipo] || 0) + 1;
  }
  return cantidades;
}

// El cargador de preguntas lee el nombre del primer objeto y convierte las
// comillas tipográficas en rectas, así que deben llegar ya escapadas.
export function serializarPreguntasGeneradas(preguntas, nombre) {
  const [primera, ...resto] = preguntas;
  const lista = nombre ? [{ ...primera, nombre_practica: nombre }, ...resto] : preguntas;
  return JSON.stringify(lista).replace(/[“”]/g, '\\"').replace(/[‘’]/g, "'");
}
