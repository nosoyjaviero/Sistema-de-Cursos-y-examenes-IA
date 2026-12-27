import { useEffect, useState } from "react";
import {
  MODELOS_LOCALES,
  descargarModelo,
  detenerModelo,
  eliminarModelo,
  modeloDescargado,
} from "../utils/modelosLocales";
import { consultarIASistema, IASistema } from "../utils/iaSistema";

export default function ModelosLocales({ modeloChat, cambiarModeloChat }) {
  const [disponibles, setDisponibles] = useState({});
  const [ocupado, setOcupado] = useState("");
  const [estado, setEstado] = useState("");
  const [abierto, setAbierto] = useState(true);
  const [estadoSistema, setEstadoSistema] = useState("consultando");
  const admiteModelos = typeof globalThis.Worker === "function" &&
    typeof globalThis.WebAssembly === "object" && Boolean(globalThis.caches);

  useEffect(() => {
    let activo = true;
    consultarIASistema().then((valor) => {
      if (activo) setEstadoSistema(valor);
    }).catch((error) => {
      if (activo) {
        setEstadoSistema("error");
        setEstado(`No se pudo consultar la IA del sistema: ${error.message}`);
      }
    });
    Promise.all(Object.keys(MODELOS_LOCALES).map(async (clave) =>
      [clave, await modeloDescargado(clave)],
    )).then((pares) => {
      if (activo) setDisponibles(Object.fromEntries(pares));
    }).catch((error) => {
      if (activo) setEstado(`No se pudo consultar el almacenamiento: ${error.message}`);
    });
    return () => { activo = false; };
  }, []);

  const descargarSistema = async () => {
    if (!window.confirm(
      "Android descargará el modelo del sistema si está disponible. El tamaño y la conexión dependen del dispositivo. ¿Continuar?",
    )) return;
    setOcupado("sistema");
    setEstado("Descargando el modelo del sistema...");
    let listener;
    try {
      listener = await IASistema.addListener("downloadProgress", ({ bytes }) => {
        setEstado(`Descarga del sistema: ${(bytes / 1024 / 1024).toFixed(0)} MB recibidos.`);
      });
      await IASistema.download();
      const nuevoEstado = await consultarIASistema();
      setEstadoSistema(nuevoEstado);
      setEstado(nuevoEstado === "available"
        ? "Modelo del sistema disponible."
        : "La descarga terminó, pero Android aún no informa que el modelo esté listo.");
    } catch (error) {
      setEstado(`No se pudo descargar la IA del sistema: ${error.message}`);
    } finally {
      if (listener) {
        try {
          await listener.remove();
        } catch (error) {
          setEstado(`No se pudo detener el seguimiento de la descarga: ${error.message}`);
        }
      }
      setOcupado("");
    }
  };

  const descargar = async (clave) => {
    const modelo = MODELOS_LOCALES[clave];
    if (!window.confirm(
      `¿Descargar ${modelo.nombre} (${modelo.tamano})? Se recomienda usar Wi-Fi. ` +
      "Necesitarás espacio adicional y memoria libre; el rendimiento depende del teléfono.",
    )) return;
    setOcupado(clave);
    setEstado("Preparando descarga...");
    try {
      const persistente = await navigator.storage?.persist?.();
      await descargarModelo(clave, {
        progreso: ({ archivo, porcentaje }) => {
          setEstado(`Descargando ${archivo}: ${Number(porcentaje || 0).toFixed(0)} %`);
        },
      });
      setDisponibles((actual) => ({ ...actual, [clave]: true }));
      setEstado(persistente
        ? "Modelo descargado."
        : "Modelo descargado. Android podría borrar esta caché si necesita espacio.");
    } catch (error) {
      setDisponibles((actual) => ({ ...actual, [clave]: false }));
      setEstado(error.name === "AbortError" ? "Descarga cancelada." : `No se pudo descargar: ${error.message}`);
    } finally {
      setOcupado("");
    }
  };

  const eliminar = async (clave) => {
    if (!window.confirm(`¿Eliminar ${MODELOS_LOCALES[clave].nombre}?`)) return;
    setOcupado(clave);
    try {
      await eliminarModelo(clave);
      setDisponibles((actual) => ({ ...actual, [clave]: false }));
      setEstado("Modelo eliminado. Tus documentos no se modificaron.");
    } catch (error) {
      setEstado(`No se pudo eliminar: ${error.message}`);
    } finally {
      setOcupado("");
    }
  };

  return (
    <details className="config-section" id="config-modelos" open={abierto}
      onToggle={(event) => setAbierto(event.currentTarget.open)}>
      <summary><strong>🤖 Modelos en el teléfono</strong></summary>
      <p className="subtitle">
        <strong>¿Cuál conviene?</strong> Para preguntas con clave usa la calificación
        sin IA: es rápida y no descarga modelos. Para conversar sin PC prueba el
        modelo del teléfono, aunque puede ser lento o equivocarse. Una PC potente
        puede ejecutar modelos más capaces, pero su IA está bloqueada por ahora.
        No uses Qwen 0.5B como calificador fiable: en pruebas dio notas incoherentes.
      </p>
      <p className="subtitle">
        <strong>Búsqueda semántica:</strong> encuentra textos de significado parecido
        aunque utilicen otras palabras. Se combina con la búsqueda literal y funciona
        sin conexión después de descargar el modelo; analiza hasta 1200 caracteres
        por elemento y puede tardar o consumir batería.
      </p>
      <p className="subtitle">
        Descarga solo con tu autorización. La inferencia y la búsqueda local no envían
        tus textos a Internet. El teléfono necesita memoria y espacio adicionales;
        los modelos pueden ser lentos o no funcionar en algunos dispositivos.
      </p>
      {!admiteModelos && <p role="status">
        Este entorno no ofrece las funciones necesarias para descargar y ejecutar modelos locales.
      </p>}
      <div style={{ marginBottom: "1rem" }}>
        <strong>IA del sistema (Gemini Nano)</strong> · {{
          consultando: "Consultando compatibilidad",
          available: "Disponible",
          downloadable: "Disponible para descargar",
          downloading: "Descarga en curso",
          unavailable: "No disponible en este dispositivo",
          error: "No se pudo comprobar",
        }[estadoSistema]}
        <p className="subtitle">
          Android gestiona el modelo y su aceleración; tener Android 17 o una NPU
          no garantiza que esté disponible ni indica qué procesador utiliza.
          La variante para Android 6–7 no lo incluye.
        </p>
        {estadoSistema === "downloadable" && (
          <button type="button" className="btn-secondary" disabled={Boolean(ocupado)}
            onClick={descargarSistema}>Descargar modelo del sistema</button>
        )}
        {estadoSistema === "downloading" && (
          <button type="button" className="btn-secondary" disabled={Boolean(ocupado)}
            onClick={async () => {
              try {
                setEstadoSistema(await consultarIASistema());
              } catch (error) {
                setEstado(`No se pudo consultar la IA del sistema: ${error.message}`);
              }
            }}>Actualizar estado</button>
        )}
      </div>
      {Object.entries(MODELOS_LOCALES).map(([clave, modelo]) => (
        <div key={clave} style={{ marginBottom: "1rem" }}>
          <strong>{modelo.nombre}</strong> · {modelo.tamano} ·{" "}
          {disponibles[clave] ? "Descargado" : "No descargado"}
          <div>
            <button type="button" className="btn-secondary" disabled={Boolean(ocupado) || !admiteModelos}
              onClick={() => descargar(clave)}>
              {disponibles[clave] ? "Volver a descargar" : "Descargar"}
            </button>{" "}
            <button type="button" className="btn-secondary"
              disabled={Boolean(ocupado)} onClick={() => eliminar(clave)}>
              Eliminar archivos del modelo
            </button>
            {ocupado === clave && (
              <button type="button" className="btn-secondary" onClick={() => detenerModelo(clave)}>
                Cancelar
              </button>
            )}
          </div>
        </div>
      ))}
      <label>
        Motor para el chat y la calificación:{" "}
        <select value={modeloChat} onChange={(event) => cambiarModeloChat(event.target.value)}>
          <option value="pc">PC autorizada</option>
          <option value="sistema" disabled={estadoSistema !== "available"}>Teléfono: IA del sistema</option>
          <option value="chat">Teléfono: Qwen 0.5B</option>
          <option value="chatGrande">Teléfono: Qwen 1.5B</option>
        </select>
      </label>
      <p className="subtitle">
        Qwen y el modelo descargable de búsqueda semántica usan actualmente la CPU
        con un solo hilo, no la NPU; por eso pueden ser lentos. Si la IA del sistema
        está disponible, selecciónala arriba para el chat y las respuestas textuales
        breves: Android decide cómo acelerarla.
      </p>
      <p className="subtitle">
        El chat local usa los últimos mensajes y no realiza búsquedas web.
        Las preguntas de opción múltiple, verdadero/falso y huecos con claves válidas
        se califican sin IA. Las respuestas textuales breves pueden calificarse con el
        modelo seleccionado usando «Calificar con IA del teléfono», pero sus notas son
        estimaciones que debes revisar. «Calificar con ChatGPT (manual)» es otra opción.
        El modelo
        local no califica archivos multimedia, respuestas estructuradas ni textos demasiado largos.
        Los chats locales se guardan por cuenta en este teléfono; todavía no se
        sincronizan ni admiten carpetas.
      </p>
      {estado && <p role="status">{estado}</p>}
    </details>
  );
}
