export function crearResumenNotificacionRepaso({
  flashcards = 0,
  errores = [],
  aciertos = [],
}) {
  const resumen = {
    flashcards,
    examenes: { errores: 0, aciertos: 0 },
    practicas: { errores: 0, aciertos: 0 },
  };

  for (const [resultados, clave] of [
    [errores, "errores"],
    [aciertos, "aciertos"],
  ]) {
    for (const resultado of resultados) {
      const categoria =
        resultado.tipo_item === "practica" || resultado.es_practica
          ? "practicas"
          : "examenes";
      resumen[categoria][clave] += 1;
    }
  }

  const partes = [];
  if (resumen.examenes.aciertos || resumen.examenes.errores) {
    partes.push(
      `Exámenes: ${resumen.examenes.aciertos} aciertos y ${resumen.examenes.errores} correcciones`,
    );
  }
  if (resumen.practicas.aciertos || resumen.practicas.errores) {
    partes.push(
      `Prácticas: ${resumen.practicas.aciertos} aciertos y ${resumen.practicas.errores} correcciones`,
    );
  }
  if (resumen.flashcards) {
    partes.push(`Flashcards: ${resumen.flashcards}`);
  }

  return {
    resumen,
    total:
      resumen.flashcards +
      resumen.examenes.aciertos +
      resumen.examenes.errores +
      resumen.practicas.aciertos +
      resumen.practicas.errores,
    body: partes.join(". "),
  };
}
