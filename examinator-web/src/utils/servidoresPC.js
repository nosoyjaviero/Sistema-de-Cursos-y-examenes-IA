/** PC con la que sincronizar. Nunca sustituye la elegida por otra sin preguntar. */
export function elegirServidor(servidores, elegido, esperaCumplida, nombreElegido = "") {
  if (!esperaCumplida) return null;
  if (elegido) {
    const coincidentes = servidores.filter((servidor) => servidor.serverId === elegido);
    if (nombreElegido) {
      return coincidentes.find((servidor) => servidor.name === nombreElegido) || null;
    }
    if (coincidentes.length === 1) return coincidentes[0];
    return null;
  }
  return servidores.length === 1 ? servidores[0] : null;
}

export function agregarServidor(servidores, nuevo) {
  const otros = servidores.filter((servidor) => servidor.name !== nuevo.name);
  const anterior = servidores.find((servidor) => servidor.name === nuevo.name);
  if (anterior && anterior.serverId === nuevo.serverId &&
      anterior.baseUrl === nuevo.baseUrl && anterior.equipo === nuevo.equipo) {
    return servidores;
  }
  return [...otros, nuevo];
}

export function explicarErrorSincronizacion(error) {
  if (error instanceof TypeError) {
    return "no hay conexión segura con esa PC. Comprueba que esté encendida con Examinator iniciado, " +
      "en la misma red, y que esta app se haya generado con «generar apk.bat» en esa PC (certificado).";
  }
  return error.message;
}
