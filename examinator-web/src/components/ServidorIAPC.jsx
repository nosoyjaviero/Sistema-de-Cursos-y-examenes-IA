import { useEffect, useState } from "react";
import { getApiBaseUrl } from "../utils/apiBaseUrl";

export default function ServidorIAPC() {
  const [activo, setActivo] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState("");
  const [revision, setRevision] = useState(0);

  async function solicitar(ruta, method = "GET") {
    const respuesta = await fetch(`${getApiBaseUrl()}${ruta}`, {
      method,
      headers: { "X-Examinator-Control": "android" },
      cache: "no-store",
    });
    const datos = await respuesta.json();
    if (!respuesta.ok) throw new Error(datos.detail || `Error HTTP ${respuesta.status}`);
    return datos;
  }

  useEffect(() => {
    if (ocupado) return undefined;
    let montado = true;
    let consultando = false;
    const consultar = async () => {
      if (consultando) return;
      consultando = true;
      try {
        const datos = await solicitar("/api/servidor-ia/estado");
        if (montado) {
          setActivo(datos.activo);
          setAviso((actual) => actual.startsWith("No se pudo consultar el servidor de IA:") ? "" : actual);
        }
      } catch (error) {
        if (montado) {
          setActivo(null);
          setAviso(`No se pudo consultar el servidor de IA: ${error.message}`);
        }
      } finally {
        consultando = false;
      }
    };
    void consultar();
    const intervalo = window.setInterval(consultar, 10000);
    window.addEventListener("focus", consultar);
    return () => {
      montado = false;
      window.clearInterval(intervalo);
      window.removeEventListener("focus", consultar);
    };
  }, [ocupado, revision]);

  async function cambiar() {
    if (activo && !window.confirm(
      "Se interrumpirán las solicitudes de IA y transcripciones de la red. ¿Pausar el servidor?",
    )) return;
    setOcupado(true);
    setAviso("");
    try {
      if (activo) {
        await solicitar("/api/servidor-ia/pausar", "POST");
        setActivo(false);
        setAviso("Servidor de IA pausado. Ollama sigue funcionando en esta PC.");
      } else {
        const datos = await solicitar("/api/transcripcion/iniciar-servidor", "POST");
        setActivo(true);
        setAviso(datos.iniciado
          ? "Servidor de IA iniciado. Si no ves una ventana, comprueba la barra de tareas."
          : "El servidor de IA ya estaba activo; no se abrió otra ventana.");
      }
    } catch (error) {
      setAviso(`No se pudo cambiar el estado del servidor de IA: ${error.message}`);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section className="config-section">
      <h2>Servidor de IA de la red</h2>
      <p>Comparte Ollama y Whisper con otros equipos. Estado: {activo === null ? "desconocido" : activo ? "activo" : "detenido"}.</p>
      <button type="button" className="btn-primary" disabled={ocupado || activo === null} onClick={cambiar}>
        {ocupado ? "Esperando..." : activo ? "Pausar servidor de IA" : "Iniciar servidor de IA"}
      </button>
      {activo === null && aviso && (
        <button type="button" className="btn-secondary" onClick={() => setRevision((actual) => actual + 1)}>
          Volver a consultar
        </button>
      )}
      {aviso && <p role="status">{aviso}</p>}
    </section>
  );
}
