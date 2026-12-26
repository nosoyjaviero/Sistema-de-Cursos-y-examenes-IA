export function conexionIAPC(esAndroid, apiUrl, servidorAutorizado) {
  if (!esAndroid) return { url: apiUrl, headers: {} };
  if (!servidorAutorizado?.baseUrl || !servidorAutorizado?.token) {
    throw new Error(
      "Conecta y sincroniza con una PC autorizada para usar su IA. La IA local aún no está disponible.",
    );
  }
  return {
    url: servidorAutorizado.baseUrl,
    headers: { Authorization: `Bearer ${servidorAutorizado.token}` },
  };
}
