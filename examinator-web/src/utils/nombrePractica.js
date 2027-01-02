export function nombreVisiblePractica(practica) {
  return practica.titulo?.trim() || practica.nombre?.trim() ||
    practica.carpeta_nombre?.trim() ||
    practica.ruta?.split(/[\\/]/).filter(Boolean).pop() || "Práctica";
}

export function nombreGeneradoPractica(preguntas) {
  const nombre = preguntas.find((pregunta) =>
    typeof pregunta?.nombre_practica === "string" && pregunta.nombre_practica.trim(),
  )?.nombre_practica;
  return nombre?.trim() || "";
}
