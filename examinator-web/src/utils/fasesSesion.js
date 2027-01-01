export const omitirFaseCalentamiento = (
  fases,
  duracionTransferencia,
) => {
  const indiceCalentamiento = fases.findIndex(
    (fase) => fase.tipo === "calentamiento",
  );
  if (indiceCalentamiento < 0) return fases;

  const faseSiguiente = fases[indiceCalentamiento + 1];
  if (!faseSiguiente) {
    return fases.filter((fase) => fase.tipo !== "calentamiento");
  }

  const calentamiento = fases[indiceCalentamiento];
  const duracion = duracionTransferencia ?? calentamiento.duracion;
  const duracionSiguiente =
    typeof faseSiguiente.duracion === "number" &&
    typeof duracion === "number"
      ? faseSiguiente.duracion + duracion
      : faseSiguiente.duracion;

  return [
    ...fases.slice(0, indiceCalentamiento),
    { ...faseSiguiente, duracion: duracionSiguiente },
    ...fases.slice(indiceCalentamiento + 2),
  ];
};
