export function crearResumenNotificacionRepaso({
  flashcards = 0,
  errores = [],
  aciertos = [],
  notas = 0,
}) {
  const resumen = {
    flashcards,
    notas,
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
  if (resumen.notas) {
    partes.push(`Notas: ${resumen.notas}`);
  }

  return {
    resumen,
    total:
      resumen.flashcards +
      resumen.notas +
      resumen.examenes.aciertos +
      resumen.examenes.errores +
      resumen.practicas.aciertos +
      resumen.practicas.errores,
    body: partes.join(". "),
  };
}

export function notaPendienteParaRepaso(nota, ahora = new Date()) {
  const ultimoRepaso =
    nota.ultimoRepaso || nota.ultima_revision || nota.ultimaRevision;
  if (ultimoRepaso) {
    const ultimoRepasoStr = new Date(ultimoRepaso).toISOString().split("T")[0];
    if (ultimoRepasoStr === ahora.toISOString().split("T")[0]) return false;
  }

  const proximaRevision = nota.proximaRevision || nota.proxima_revision;
  if (!proximaRevision) return true;

  const fechaRepaso = new Date(proximaRevision);
  if (Number.isNaN(fechaRepaso.getTime())) return false;
  const diaRepaso = new Date(
    fechaRepaso.getFullYear(),
    fechaRepaso.getMonth(),
    fechaRepaso.getDate(),
  );
  const hoy = new Date(ahora);
  hoy.setHours(0, 0, 0, 0);
  return diaRepaso <= hoy;
}
