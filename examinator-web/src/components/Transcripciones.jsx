import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Capacitor } from "@capacitor/core";
import { crearColaAndroid, direccionPC } from "../utils/transcripcionAndroid.js";
import { crearColaWeb, descargarTxt, ESTADOS_FINALES } from "../utils/transcripcionWeb.js";
import { servidorIA, suscribirServidorIA } from "../utils/servidorIA.js";
import { ConexionIAPC } from "./ServidorIAPC.jsx";
import "./Transcripciones.css";

const ES_ANDROID = Capacitor.getPlatform() === "android";
const FORMATOS = "audio/*,video/*,.m4a,.mp3,.wav,.aac,.ogg,.opus,.flac,.amr,.3ga,.caf,.aiff,.wma,.mp4,.mov,.mkv,.webm,.qta";
const IDIOMAS = [
  ["es", "Español"], ["en", "Inglés"], ["pt", "Portugués"], ["fr", "Francés"],
  ["it", "Italiano"], ["de", "Alemán"], ["ja", "Japonés"], ["zh", "Chino"], ["auto", "Detectar"],
];
const MODELOS_BASE = [
  { id: "large-v3-turbo", nombre: "Large v3 Turbo (recomendado)" },
  { id: "medium", nombre: "Medium" },
  { id: "large-v3", nombre: "Large v3" },
  { id: "small", nombre: "Small" },
  { id: "base", nombre: "Base" },
  { id: "tiny", nombre: "Tiny" },
];
const ESTADOS = {
  en_espera: "En espera",
  subiendo: "Enviando a la PC",
  en_cola: "En cola",
  descargando_modelo: "Descargando modelo",
  cargando_modelo: "Cargando modelo",
  transcribiendo: "Transcribiendo",
  listo: "Listo",
  error: "Error",
  cancelado: "Cancelado",
};

// Una cola por servidor, fuera del componente: cambiar de pestaña no la detiene.
const colas = new Map();
function obtenerCola(base, remoto) {
  const clave = ES_ANDROID ? "android" : `${base}:${remoto ? "red" : "local"}`;
  if (!colas.has(clave)) colas.set(clave, ES_ANDROID ? crearColaAndroid() : crearColaWeb(base, remoto));
  return colas.get(clave);
}

function useGuardado(clave, inicial) {
  const [valor, setValor] = useState(() => localStorage.getItem(clave) || inicial);
  return [valor, (nuevo) => {
    localStorage.setItem(clave, nuevo);
    setValor(nuevo);
  }];
}

function Trabajo({ trabajo, cola, carpeta }) {
  const [abierto, setAbierto] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const terminado = ESTADOS_FINALES.has(trabajo.estado);
  const conPorcentaje = ["transcribiendo", "descargando_modelo", "subiendo"].includes(trabajo.estado)
    && trabajo.progreso > 0;

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(trabajo.texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1500);
    } catch {
      setAbierto(true); // Sin portapapeles (HTTP): se muestra para copiarlo a mano.
    }
  };

  return (
    <li className={`tr-trabajo tr-${trabajo.estado}`}>
      <div className="tr-trabajo-cabecera">
        <strong title={trabajo.nombre}>{trabajo.nombre}</strong>
        <span className="tr-estado">
          {ESTADOS[trabajo.estado] || trabajo.estado}
          {conPorcentaje ? ` ${trabajo.progreso}%` : ""}
        </span>
      </div>
      {!terminado && (
        <div className={`tr-barra ${conPorcentaje ? "" : "tr-indeterminada"}`} role="progressbar"
          aria-valuenow={conPorcentaje ? trabajo.progreso : undefined}>
          <span style={conPorcentaje ? { width: `${trabajo.progreso}%` } : undefined} />
        </div>
      )}
      {trabajo.error && <p className="tr-error-texto">{trabajo.error}</p>}
      {trabajo.guardado && <p className="tr-guardado">✓ Guardado: {trabajo.guardado}</p>}
      {/* uri vacía: en Android es la descarga de un modelo, sin audio. */}
      {trabajo.estado === "listo" && !trabajo.texto && trabajo.uri !== "" && (
        <p className="tr-ayuda">No se detectó voz.</p>
      )}
      {abierto && <textarea className="tr-texto" readOnly value={trabajo.texto} />}
      <div className="tr-acciones">
        {trabajo.estado === "listo" && trabajo.texto && (
          <>
            <button type="button" onClick={() => setAbierto(!abierto)}>{abierto ? "Ocultar" : "Ver texto"}</button>
            <button type="button" onClick={copiar}>{copiado ? "Copiado ✓" : "Copiar"}</button>
            {!trabajo.guardado && (
              <button type="button" className="tr-principal" onClick={() => cola.guardar(trabajo.id)}>
                {carpeta ? "Guardar .txt" : "Descargar .txt"}
              </button>
            )}
            {!ES_ANDROID && trabajo.guardado && (
              <button type="button" onClick={() => descargarTxt(trabajo.nombre, trabajo.texto)}>Descargar</button>
            )}
          </>
        )}
        <button type="button" onClick={() => cola.quitar(trabajo.id)}>{terminado ? "Quitar" : "Cancelar"}</button>
      </div>
    </li>
  );
}

async function obtenerDestino(base) {
  const respuesta = await fetch(`${base}/api/servidor-ia/destino-transcripcion`, {
    cache: "no-store",
  });
  const datos = await respuesta.json();
  if (!respuesta.ok) throw new Error(datos.detail || `Error ${respuesta.status}`);
  return datos;
}

export default function Transcripciones({ base = "", iniciarServidor = false }) {
  const [destino, setDestino] = useState(null);
  const [errorDestino, setErrorDestino] = useState("");

  useEffect(() => {
    if (!iniciarServidor || ES_ANDROID) return undefined;
    let activo = true;
    obtenerDestino(base)
      .then((datos) => { if (activo) setDestino(datos); })
      .catch((error) => { if (activo) setErrorDestino(error.message); });
    return () => { activo = false; };
  }, [base, iniciarServidor]);

  if (iniciarServidor && !ES_ANDROID && !destino) {
    return <p role="status">{errorDestino ? `No se pudo consultar el servidor de transcripción: ${errorDestino}` : "Consultando servidor de transcripción…"}</p>;
  }
  async function actualizarDestino() {
    const datos = await obtenerDestino(base);
    setDestino(datos);
    return datos;
  }

  return <ContenidoTranscripciones base={base} iniciarServidor={iniciarServidor} destino={destino} actualizarDestino={actualizarDestino} />;
}

function ContenidoTranscripciones({ base, iniciarServidor, destino, actualizarDestino }) {
  const [remoto, setRemoto] = useState(Boolean(destino?.remoto));
  const cola = obtenerCola(base, remoto);
  const { trabajos, carpeta, puedeElegirCarpeta, modelos, aviso } =
    useSyncExternalStore(cola.suscribir, cola.obtener);
  const [modelo, setModelo] = useGuardado("examinator_tr_modelo", "large-v3-turbo");
  const [idioma, setIdioma] = useGuardado("examinator_tr_idioma", "es");
  const [lugar, setLugar] = useGuardado("examinator_tr_lugar", "telefono");
  const [manual, setManual] = useGuardado("examinator_tr_pc", "");
  const [direccionEnEdicion, setDireccionEnEdicion] = useState(null);
  const [arrastrando, setArrastrando] = useState(false);
  const [estadoServidor, setEstadoServidor] = useState("");
  const entrada = useRef(null);
  const detectado = useSyncExternalStore(suscribirServidorIA, servidorIA);
  const enPC = ES_ANDROID && lugar === "pc";
  const direccionActual = direccionEnEdicion?.editada
    ? direccionEnEdicion.valor
    : manual || detectado?.url || "";
  const servidor = enPC ? direccionPC(direccionActual) || detectado?.url || "" : "";
  const opcionesModelo = enPC || !modelos.length ? MODELOS_BASE : modelos;

  useEffect(() => { cola.iniciar(); }, [cola]);
  useEffect(() => {
    if (!iniciarServidor || remoto) return undefined;
    let activo = true;
    fetch(`${base}/api/transcripcion/iniciar-servidor?automatico=true`, { method: "POST" })
      .then(async (respuesta) => {
        const datos = await respuesta.json();
        if (!respuesta.ok) throw new Error(datos.detail || `Error ${respuesta.status}`);
        if (activo) setEstadoServidor(datos.pausado
          ? "El servidor de IA está pausado. Puedes reanudarlo en Configuración."
          : "Servidor de red activo: http://localhost:11500");
      })
      .catch((error) => {
        if (activo) setEstadoServidor(`No se pudo iniciar el servidor de red: ${error.message}`);
      });
    return () => { activo = false; };
  }, [base, iniciarServidor, remoto]);

  const falta = ES_ANDROID && !carpeta
    ? "Elige primero la carpeta donde se guardarán los .txt."
    : enPC && !servidor ? "No se detecta la PC. Abre iniciar_servidor_ia.bat o escribe su IP." : "";

  const elegir = () => {
    if (ES_ANDROID) cola.elegirArchivos({ modelo, idioma, servidor });
    else entrada.current.click();
  };

  const soltar = (evento) => {
    evento.preventDefault();
    setArrastrando(false);
    if (!ES_ANDROID && evento.dataTransfer.files.length) {
      cola.agregar(evento.dataTransfer.files, { modelo, idioma });
    }
  };

  return (
    <div className="tr-contenedor">
      <header className="tr-cabecera">
        <h1>🎙️ Transcripciones</h1>
        <p>Convierte audio y video en texto con Whisper. Solo se guarda el .txt.</p>
      </header>

      {aviso && <div className="tr-aviso" role="alert">{aviso}</div>}
      {!remoto && estadoServidor && <p className="tr-ayuda" role="status">{estadoServidor}</p>}

      <section className="tr-tarjeta">
        {!ES_ANDROID && iniciarServidor && (
          <div>
            <ConexionIAPC base={base} onConexionGuardada={async () => {
              const datos = await actualizarDestino();
              setRemoto(datos.remoto);
            }} />
            <p className="tr-ayuda">Esta conexión también se usa para el chat y las prácticas.</p>
          </div>
        )}
        {!ES_ANDROID && destino?.remoto && (
          <label className="tr-campo">
            <span>Dónde transcribir</span>
            <select value={remoto ? "red" : "local"} onChange={(evento) => setRemoto(evento.target.value === "red")}>
              <option value="red">Servidor de IA de la red ({destino.url})</option>
              <option value="local">Esta PC</option>
            </select>
          </label>
        )}
        {ES_ANDROID && (
          <>
            <div className="tr-segmentos" role="group" aria-label="Dónde transcribir">
              {[["telefono", "📱 Este teléfono"], ["pc", "🖥️ PC en la red"]].map(([valor, etiqueta]) => (
                <button key={valor} type="button" aria-pressed={lugar === valor} onClick={() => setLugar(valor)}>
                  {etiqueta}
                </button>
              ))}
            </div>
            {enPC && (
              <label className="tr-campo">
                <span>{detectado ? `PC detectada: ${detectado.equipo}` : "Buscando la PC en la red…"}</span>
                <input type="text" inputMode="url"
                  value={direccionActual}
                  placeholder="IP manual (opcional), ej. 192.168.1.50"
                  onFocus={() => setDireccionEnEdicion({ editada: false, valor: "" })}
                  onChange={(evento) => setDireccionEnEdicion({ editada: true, valor: evento.target.value })}
                  onBlur={() => {
                    if (direccionEnEdicion?.editada) {
                      setManual(direccionEnEdicion.valor === detectado?.url ? "" : direccionEnEdicion.valor);
                    }
                    setDireccionEnEdicion(null);
                  }} />
              </label>
            )}
          </>
        )}

        <div className="tr-ajustes">
          <label className="tr-campo">
            <span>Modelo</span>
            <select value={modelo} onChange={(evento) => setModelo(evento.target.value)}>
              {opcionesModelo.map((uno) => (
                <option key={uno.id} value={uno.id}>
                  {uno.nombre}{!enPC && uno.descargado ? " ✓" : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="tr-campo">
            <span>Idioma del audio</span>
            <select value={idioma} onChange={(evento) => setIdioma(evento.target.value)}>
              {IDIOMAS.map(([valor, etiqueta]) => <option key={valor} value={valor}>{etiqueta}</option>)}
            </select>
          </label>
        </div>

        <div className="tr-carpeta">
          <div>
            <span>Carpeta para los .txt</span>
            <strong>{carpeta || (puedeElegirCarpeta ? "Sin elegir" : "Descargas del navegador")}</strong>
          </div>
          {puedeElegirCarpeta && (
            <button type="button" onClick={() => cola.elegirCarpeta()}>{carpeta ? "Cambiar" : "Elegir"}</button>
          )}
        </div>
      </section>

      <button type="button" className={`tr-soltar ${arrastrando ? "tr-arrastrando" : ""}`}
        disabled={Boolean(falta)} onClick={elegir}
        onDragOver={(evento) => { evento.preventDefault(); setArrastrando(true); }}
        onDragLeave={() => setArrastrando(false)} onDrop={soltar}>
        <span className="tr-soltar-icono">⬆️</span>
        <strong>Elegir audio o video</strong>
        <small>{falta || "MP3, M4A, WAV, OGG, OPUS, AMR, MP4, MOV, MKV y más"}</small>
      </button>
      {!ES_ANDROID && (
        <input ref={entrada} type="file" accept={FORMATOS} multiple hidden
          onChange={(evento) => {
            cola.agregar(evento.target.files, { modelo, idioma });
            evento.target.value = "";
          }} />
      )}

      {trabajos.length > 0 && (
        <ul className="tr-lista">
          {trabajos.map((trabajo) => <Trabajo key={trabajo.id} trabajo={trabajo} cola={cola} carpeta={carpeta} />)}
        </ul>
      )}

      {ES_ANDROID && !enPC && modelos.length > 0 && (
        <details className="tr-tarjeta tr-modelos">
          <summary>Modelos en este teléfono</summary>
          <p className="tr-ayuda">
            Si tu teléfono tiene poca memoria usa Small o Base, o transcribe en la PC.
          </p>
          <ul>
            {modelos.map((uno) => (
              <li key={uno.id}>
                <span>{uno.nombre}</span>
                <button type="button"
                  onClick={() => (uno.descargado ? cola.borrarModelo(uno.id) : cola.descargarModelo(uno.id))}>
                  {uno.descargado ? "Borrar" : "Descargar"}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
