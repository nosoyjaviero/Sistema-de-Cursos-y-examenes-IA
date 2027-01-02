const TIPOS_BASICOS = [
  "mcq",
  "true_false",
  "cloze",
  "short_answer",
  "open_question",
  "case_study",
];

const OTROS_TIPOS = [
  "experimental_caso_descriptivo",
  "reading_comprehension",
  "reading_written",
  "reading_true_false",
  "reading_cloze",
  "reading_skill",
  "reading_matching",
  "reading_sequence",
  "writing_short",
  "writing_paraphrase",
  "writing_correction",
  "writing_transformation",
  "writing_essay",
  "sentence_builder",
  "formal_email",
  "picture_description",
  "writing_short_libre",
  "writing_paraphrase_libre",
  "writing_correction_libre",
  "writing_transformation_libre",
  "sentence_builder_libre",
  "picture_description_libre",
  "oraciones_propias",
  "constructor_oraciones",
  "codigo_mcq",
  "codigo_como_ejemplo",
  "codigo_encontrar_error",
  "codigo_que_pasa_si",
  "codigo_industria",
  "codigo_error_industria",
];

const sumar = (config, claves) =>
  claves.reduce((total, clave) => total + (Number(config[clave]) || 0), 0);

export const contarPreguntas = (config) =>
  sumar(config, TIPOS_BASICOS) + sumar(config, OTROS_TIPOS);

// El servidor descarta los tipos que no figuren en estas cantidades, así que
// solo se envían cuando todo lo pedido son tipos que sabe filtrar.
export const cantidadesParaFiltrar = (config) => {
  if (sumar(config, OTROS_TIPOS.slice(1))) return {};
  const cantidades = Object.fromEntries(
    TIPOS_BASICOS.map((clave) => [clave, Number(config[clave]) || 0]),
  );
  cantidades.case_study += Number(config.experimental_caso_descriptivo) || 0;
  return cantidades;
};
