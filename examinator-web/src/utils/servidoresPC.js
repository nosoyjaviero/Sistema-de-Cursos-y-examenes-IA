/** PC con la que sincronizar. Nunca sustituye la elegida por otra sin preguntar. */
export function elegirServidor(servidores, elegido, esperaCumplida) {
  if (elegido) return servidores.find((servidor) => servidor.serverId === elegido) || null;
  return esperaCumplida && servidores.length === 1 ? servidores[0] : null;
}

export function agregarServidor(servidores, nuevo) {
  const otros = servidores.filter((servidor) =>
    servidor.serverId !== nuevo.serverId && servidor.name !== nuevo.name,
  );
  const anterior = servidores.find((servidor) => servidor.serverId === nuevo.serverId);
  if (anterior && anterior.baseUrl === nuevo.baseUrl && anterior.equipo === nuevo.equipo) {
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
