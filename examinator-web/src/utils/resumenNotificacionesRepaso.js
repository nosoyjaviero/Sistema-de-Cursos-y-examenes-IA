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
