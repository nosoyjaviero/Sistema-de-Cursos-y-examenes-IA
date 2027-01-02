import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Transcripcion } from "../utils/transcripcionAndroid.js";
import "./Transcripciones.css";

const android = Capacitor.getPlatform() === "android";
const finales = new Set(["listo", "error", "cancelado"]);

export default function ModelosWhisper({ base }) {
  const [modelos, setModelos] = useState([]);
  const [trabajos, setTrabajos] = useState([]);
  const [aviso, setAviso] = useState("");
  const [ocupado, setOcupado] = useState("");

  useEffect(() => {
    let activo = true;
    async function actualizar() {
      try {
        let datos;
        if (android) {
          datos = await Transcripcion.estado();
        } else {
          const respuesta = await fetch(`${base}/api/transcripcion/modelos`);
          const cuerpo = await respuesta.json();
          if (!respuesta.ok) throw new Error(cuerpo.detail || `Error ${respuesta.status}`);
          datos = cuerpo;
        }
        if (activo) {
          setModelos(datos.modelos);
          setTrabajos(datos.trabajos || []);
        }
      } catch (error) {
        if (activo) setAviso(`No se pudieron consultar los modelos Whisper: ${error.message}`);
      }
    }
    void actualizar();
    const reloj = setInterval(actualizar, 3000);
    return () => { activo = false; clearInterval(reloj); };
  }, [base]);

  async function descargar(id) {
    setOcupado(id);
    setAviso("");
    try {
      if (android) {
        await Transcripcion.descargarModelo({ modelo: id });
        const datos = await Transcripcion.estado();
        setTrabajos(datos.trabajos || []);
      } else {
        const respuesta = await fetch(`${base}/api/transcripcion/modelos/${encodeURIComponent(id)}`, {
          method: "POST",
        });
        const cuerpo = await respuesta.json();
        if (!respuesta.ok) throw new Error(cuerpo.detail || `Error ${respuesta.status}`);
        setModelos((anteriores) => anteriores.map((modelo) =>
          modelo.id === id ? { ...modelo, descarga: cuerpo } : modelo));
      }
    } catch (error) {
      setAviso(`No se pudo iniciar la descarga: ${error.message}`);
    } finally {
      setOcupado("");
    }
  }

  return (
    <section className="tr-contenedor" aria-label="Modelos de Whisper">
      <div className="tr-tarjeta tr-modelos">
        <h2>🎙️ Modelos de Whisper</h2>
        <p className="tr-ayuda">
          {android
            ? "Se descargan en este teléfono y continúan en segundo plano."
            : "Se descargan en esta PC y quedan disponibles para transcribir sin volver a descargarlos."}
        </p>
        {aviso && <p className="tr-error-texto" role="alert">{aviso}</p>}
        <ul>
          {modelos.map((modelo) => {
            const tarea = android
              ? trabajos.find((trabajo) => trabajo.uri === "" && trabajo.modelo === modelo.id)
              : modelo.descarga;
            const enCurso = tarea && !finales.has(tarea.estado);
            return (
              <li key={modelo.id}>
                <span>
                  {modelo.nombre}
                  {enCurso && ` · ${tarea.estado === "en_cola" ? "En cola" : "Descargando"}${tarea.progreso > 0 ? ` ${tarea.progreso}%` : "…"}`}
                  {tarea?.estado === "error" && <span className="tr-error-texto"> · {tarea.error}</span>}
                </span>
                <button type="button" disabled={modelo.descargado || Boolean(enCurso) || ocupado === modelo.id}
                  onClick={() => descargar(modelo.id)}>
                  {modelo.descargado ? "Instalado ✓" : enCurso ? "En curso" : "Descargar"}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
