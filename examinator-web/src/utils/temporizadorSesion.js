export const obtenerTiempoRestanteTrasDescanso = (
  tiempoGuardado,
  duracionFase,
) => {
  if (Number.isFinite(tiempoGuardado) && tiempoGuardado >= 0) {
    return Math.floor(tiempoGuardado);
  }
  return duracionFase;
};
