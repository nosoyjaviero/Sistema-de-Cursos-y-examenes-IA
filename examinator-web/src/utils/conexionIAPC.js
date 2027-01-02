export function conexionIAPC(esAndroid, apiUrl, servidorAutorizado) {
  if (!esAndroid) return { url: apiUrl, headers: {} };
  if (!servidorAutorizado?.baseUrl || !servidorAutorizado?.token) {
    throw new Error(
      "Conecta y sincroniza con una PC autorizada para usar su IA, o selecciona un modelo del teléfono en Configuración.",
    );
  }
  return {
    url: servidorAutorizado.baseUrl,
    headers: { Authorization: `Bearer ${servidorAutorizado.token}` },
  };
}

export function conexionIAPCConCuenta(esAndroid, apiUrl, servidorAutorizado, tokenCuenta) {
  if (!esAndroid) return conexionIAPC(false, apiUrl, servidorAutorizado);
  if (!servidorAutorizado?.baseUrl) {
    throw new Error("Conecta y sincroniza con una PC autorizada para usar su IA.");
  }
  if (!tokenCuenta) {
    throw new Error("Inicia sesión con tu cuenta para usar la IA de la PC.");
  }
  return conexionIAPC(true, apiUrl, { ...servidorAutorizado, token: tokenCuenta });
}

export async function obtenerModeloIAPC(conexion) {
  const respuesta = await fetch(`${conexion.url}/api/config`, {
    headers: conexion.headers,
  });
  if (respuesta.status === 401) {
    throw new Error("La sesión de la cuenta expiró o no es válida. Cierra sesión y vuelve a iniciarla.");
  }
  if (!respuesta.ok) throw new Error(`No se pudo consultar el modelo de la PC: HTTP ${respuesta.status}.`);
  const config = await respuesta.json();
  if (!config.modelo_activo || config.tipo_motor !== "ollama" || !config.modelo_cargado) {
    throw new Error("Para evaluar respuestas abiertas, carga un modelo de Ollama en la PC.");
  }
  return config.modelo_cargado;
}
