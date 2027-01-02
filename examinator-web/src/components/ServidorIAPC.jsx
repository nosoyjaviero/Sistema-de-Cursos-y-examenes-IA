import { useEffect, useState } from "react";
import { getApiBaseUrl } from "../utils/apiBaseUrl";

async function solicitar(base, ruta, method = "GET", cuerpo) {
  const respuesta = await fetch(`${base}${ruta}`, {
    method,
    headers: {
      "X-Examinator-Control": "android",
      ...(cuerpo ? { "Content-Type": "application/json" } : {}),
    },
    ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}),
    cache: "no-store",
  });
  const datos = await respuesta.json();
  if (!respuesta.ok) throw new Error(datos.detail || `Error HTTP ${respuesta.status}`);
  return datos;
}

export function ConexionIAPC({ base, onConexionGuardada }) {
  const [conexion, setConexion] = useState(null);
  const [avisoConexion, setAvisoConexion] = useState("");
  const [ocupadoConexion, setOcupadoConexion] = useState(false);

  useEffect(() => {
    let montado = true;
    solicitar(base, "/api/servidor-ia/conexion")
      .then((datos) => { if (montado) setConexion(datos); })
      .catch((error) => { if (montado) setAvisoConexion(`No se pudo consultar la conexión: ${error.message}`); });
    return () => { montado = false; };
  }, [base]);

  async function guardarConexion(evento) {
    evento.preventDefault();
    setOcupadoConexion(true);
    setAvisoConexion("");
    try {
      const datos = await solicitar(base, "/api/servidor-ia/conexion", "POST", conexion);
      setConexion(datos);
      await onConexionGuardada?.();
      setAvisoConexion("Conexión guardada. Reinicia Examinator para cargar los modelos del servidor elegido.");
    } catch (error) {
      setAvisoConexion(`No se pudo guardar o actualizar la conexión: ${error.message}`);
    } finally {
      setOcupadoConexion(false);
    }
  }

  async function comprobarConexion() {
    setOcupadoConexion(true);
    setAvisoConexion("");
    try {
      const datos = await solicitar(base, "/api/servidor-ia/comprobar-conexion");
      setAvisoConexion(`Conectado a ${datos.url}. Modelos disponibles: ${datos.modelos}.`);
    } catch (error) {
      setAvisoConexion(`No se pudo comprobar la conexión: ${error.message}`);
    } finally {
      setOcupadoConexion(false);
    }
  }

  return (
    <>
      <h3>Usar IA de otra PC</h3>
      <p>Enciende el servidor de IA en la otra PC y conecta ambos equipos a la misma red.</p>
      {conexion && (
        <form onSubmit={guardarConexion}>
          <label htmlFor="modo-conexion-ia">Conexión para esta PC</label>{" "}
          <select
            id="modo-conexion-ia"
            value={conexion.modo}
            onChange={(evento) => setConexion({ ...conexion, modo: evento.target.value })}
          >
            <option value="automatico">Detectar servidor automáticamente</option>
            <option value="manual">Indicar dirección del servidor</option>
            <option value="local">Usar Ollama de esta PC</option>
          </select>
          {conexion.modo === "manual" && (
            <p>
              <label htmlFor="direccion-conexion-ia">Dirección del servidor de IA</label>{" "}
              <input
                id="direccion-conexion-ia"
                type="url"
                placeholder="http://192.168.1.35:11500"
                value={conexion.url}
                onChange={(evento) => setConexion({ ...conexion, url: evento.target.value })}
                required
              />
              {" "}La dirección queda guardada sin búsqueda continua ni cambio automático
              a otra PC u Ollama local. Si la PC no responde, comprueba la conexión
              o actualiza su dirección.
            </p>
          )}
          {conexion.variable_activa && <p>La variable EXAMINATOR_IA_URL tiene prioridad sobre esta configuración.</p>}
          <p>
            <button type="submit" className="btn-primary" disabled={ocupadoConexion}>Guardar conexión</button>{" "}
            <button type="button" className="btn-secondary" disabled={ocupadoConexion} onClick={comprobarConexion}>
              Comprobar conexión guardada
            </button>
          </p>
        </form>
      )}
      {avisoConexion && <p role="status">{avisoConexion}</p>}
    </>
  );
}

export default function ServidorIAPC() {
  const base = getApiBaseUrl();
  const [activo, setActivo] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (ocupado) return undefined;
    let montado = true;
    let consultando = false;
    const consultar = async () => {
      if (consultando) return;
      consultando = true;
      try {
        const datos = await solicitar(base, "/api/servidor-ia/estado");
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
  }, [base, ocupado, revision]);

  async function cambiar() {
    if (activo && !window.confirm(
      "Se interrumpirán las solicitudes de IA y transcripciones de la red. ¿Pausar el servidor?",
    )) return;
    setOcupado(true);
    setAviso("");
    try {
      if (activo) {
        await solicitar(base, "/api/servidor-ia/pausar", "POST");
        setActivo(false);
        setAviso("Servidor de IA pausado. Ollama sigue funcionando en esta PC.");
      } else {
        const datos = await solicitar(base, "/api/transcripcion/iniciar-servidor", "POST");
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
      <ConexionIAPC base={base} />
      <h3>Compartir IA de esta PC</h3>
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
