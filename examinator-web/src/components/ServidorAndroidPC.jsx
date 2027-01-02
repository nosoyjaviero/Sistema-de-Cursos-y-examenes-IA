import { useState } from "react";
import { getApiBaseUrl } from "../utils/apiBaseUrl";

export default function ServidorAndroidPC() {
  const [ocupado, setOcupado] = useState(false);
  const [estado, setEstado] = useState("");

  const solicitar = async (ruta, method = "GET") => {
    const respuesta = await fetch(`${getApiBaseUrl()}${ruta}`, {
      method,
      headers: { "X-Examinator-Control": "android" },
      cache: "no-store",
    });
    const datos = await respuesta.json();
    if (!respuesta.ok) throw new Error(datos.detail || `Error HTTP ${respuesta.status}`);
    return datos;
  };

  const iniciar = async () => {
    setOcupado(true);
    setEstado("Comprobando el servidor de esta PC...");
    try {
      const { activo } = await solicitar("/api/android/estado-servidor");
      if (activo) {
        setEstado("El servidor seguro ya está activo y anunciado en la red.");
      } else if (window.confirm(
        "El servidor actual no está anunciado con HTTPS para Android. " +
        "¿Reiniciarlo? Se interrumpirán las operaciones en curso.",
      )) {
        await solicitar("/api/android/iniciar-servidor", "POST");
        setEstado("Reinicio solicitado. Revisa la ventana del servidor para confirmar que inició y ver cualquier error.");
      } else {
        setEstado("Reinicio cancelado.");
      }
    } catch (error) {
      setEstado(`No se pudo iniciar el servidor Android: ${error.message}. Inicia sesión en la PC y comprueba la conexión local.`);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <section className="config-section">
      <h2>Servidor para Android</h2>
      <p>Comparte la sincronización y las cuentas con teléfonos en la misma red.</p>
      <button type="button" className="btn-primary" disabled={ocupado} onClick={iniciar}>
        {ocupado ? "Comprobando..." : "Iniciar servidor para Android"}
      </button>
      {estado && <p role="status">{estado}</p>}
    </section>
  );
}
