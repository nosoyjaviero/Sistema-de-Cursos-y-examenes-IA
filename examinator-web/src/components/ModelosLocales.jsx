import { useEffect, useState } from "react";
import {
  MODELOS_LOCALES,
  descargarModelo,
  detenerModelo,
  ejecutarModelo,
  eliminarModelo,
  modeloDescargado,
} from "../utils/modelosLocales";
import { consultarIASistema, IASistema } from "../utils/iaSistema";
import { estadoIANativa, IANativa } from "../utils/iaNativa";
import { actualizarDescargas } from "../utils/panelDescargas";
import { bytesModelo, ordenarModelos, ORDENES } from "../utils/ordenModelos";
import { mostrarTarea, terminarTarea } from "../utils/segundoPlano";
import "./ModelosLocales.css";

const CLAVE_ORDEN = "examinator_orden_modelos";
// Las descargas del navegador siguen aunque se cierre esta pantalla.
const descargasWeb = new Map();
let avisarWeb = () => {};

const descargarWeb = async (clave) => {
  const { nombre } = MODELOS_LOCALES[clave];
  const avanzar = (porcentaje) => {
    descargasWeb.set(clave, porcentaje);
    avisarWeb();
    mostrarTarea(`descarga:${clave}`, `Descargando ${nombre}`, porcentaje);
  };
  avanzar(0);
  try {
    const persistente = await navigator.storage?.persist?.();
    await descargarModelo(clave, {
      progreso: ({ porcentaje }) => avanzar(Math.floor(porcentaje || 0)),
    });
    return persistente;
  } finally {
    descargasWeb.delete(clave);
    terminarTarea(`descarga:${clave}`);
    avisarWeb();
  }
};

export default function ModelosLocales({ modeloChat, cambiarModeloChat }) {
  const [disponibles, setDisponibles] = useState({});
  const [ocupado, setOcupado] = useState("");
  const [estado, setEstado] = useState("");
  const [abierto, setAbierto] = useState(true);
  const [estadoSistema, setEstadoSistema] = useState("consultando");
  const [nativo, setNativo] = useState({});
  const [descargas, setDescargas] = useState([]);
  const [web, setWeb] = useState(() => Object.fromEntries(descargasWeb));
  const [orden, setOrden] = useState(() => localStorage.getItem(CLAVE_ORDEN) || "recomendados");
  const soporteNativo = Boolean(nativo.supported);
  const admiteModelos = typeof globalThis.Worker === "function" &&
    typeof globalThis.WebAssembly === "object" && Boolean(globalThis.caches);

  useEffect(() => {
    let activo = true;
    let listener;
    const consultarModelos = async () => {
      try {
        const valor = await estadoIANativa();
        if (!activo) return;
        setNativo(valor);
        setDescargas((lista) => (valor.descargas || []).reduce(actualizarDescargas, lista));
      } catch (error) {
        if (activo) setEstado(`No se pudo consultar el motor nativo: ${error.message}`);
      }
      try {
        const pares = await Promise.all(Object.keys(MODELOS_LOCALES).map(async (clave) =>
          [clave, await modeloDescargado(clave)],
        ));
        if (activo) setDisponibles(Object.fromEntries(pares));
      } catch (error) {
        if (activo) setEstado(`No se pudo consultar el almacenamiento: ${error.message}`);
      }
    };
    avisarWeb = () => {
      setWeb(Object.fromEntries(descargasWeb));
      if (!descargasWeb.size) void consultarModelos();
    };
    consultarIASistema().then((valor) => {
      if (activo) setEstadoSistema(valor);
    }).catch((error) => {
      if (activo) {
        setEstadoSistema("error");
        setEstado(`No se pudo consultar la IA del sistema: ${error.message}`);
      }
    });
    Promise.resolve(IANativa.addListener("downloadProgress", (evento) => {
      setDescargas((lista) => actualizarDescargas(lista, evento));
      if (evento.terminado) void consultarModelos();
    })).then((valor) => {
      if (activo) listener = valor;
      else void valor.remove();
    }).catch((error) => console.warn("Sin avisos de descarga nativa:", error));
    void consultarModelos();
    return () => {
      activo = false;
      avisarWeb = () => {};
      void listener?.remove();
    };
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

  const describir = (clave) => {
    const modelo = MODELOS_LOCALES[clave];
    const detalle = modelo.nativo ? nativo[clave] : null;
    return {
      nombre: clave === "npu" && detalle?.nombre ? `NPU: ${detalle.nombre}` : modelo.nombre,
      tamano: clave === "npu" && detalle?.bytes
        ? `aprox. ${(detalle.bytes / 1e9).toFixed(1).replace(".", ",")} GB`
        : modelo.tamano,
    };
  };

  const importar = async () => {
    setOcupado("npu");
    setEstado("Selecciona un archivo .litertlm compilado para tu chip...");
    try {
      if (await ejecutarModelo("npu", "importar")) {
        setNativo(await estadoIANativa());
        setDisponibles((actual) => ({ ...actual, npu: true }));
        setEstado("Modelo importado. Usa «Probar» para comprobar que funciona en la NPU.");
      } else {
        setEstado("Importación cancelada.");
      }
    } catch (error) {
      setEstado(error.name === "AbortError" ? "Importación cancelada." : error.message);
    } finally {
      setOcupado("");
    }
  };

  const probar = async (clave) => {
    setOcupado(clave);
    setEstado("Probando el modelo. La primera carga puede tardar más de un minuto...");
    const inicio = Date.now();
    let informe = {};
    try {
      const respuesta = await ejecutarModelo(clave, "generar", {
        reintentarNpu: true,
        mensajes: [{ role: "user", content: "Responde en una sola frase: ¿cuál es la capital de Francia?" }],
      }, { alResponder: (valor) => { informe = valor; } });
      setEstado(
        `Respondió con ${informe.backend} en ${((Date.now() - inicio) / 1000).toFixed(1)} s: ${respuesta}` +
        (informe.aviso ? ` (Antes falló: ${informe.aviso})` : ""),
      );
    } catch (error) {
      setEstado(error.name === "AbortError" ? "Prueba cancelada." : error.message);
    } finally {
      setOcupado("");
    }
  };

  const descargar = async (clave) => {
    const modelo = MODELOS_LOCALES[clave];
    const { nombre, tamano } = describir(clave);
    if (!window.confirm(
      `¿Descargar ${nombre} (${tamano})? Se recomienda usar Wi-Fi. ` +
      "Necesitarás espacio adicional y memoria libre; el rendimiento depende del teléfono.",
    )) return;
    setEstado(`Descargando ${nombre}. Puedes salir de la app; la descarga continúa.`);
    try {
      let persistente = true;
      if (modelo.nativo) await descargarModelo(clave);
      else persistente = await descargarWeb(clave);
      setEstado(persistente
        ? `${nombre}: descargado.`
        : `${nombre}: descargado. Android podría borrar esta caché si necesita espacio.`);
    } catch (error) {
      setEstado(error.name === "AbortError" ? "Descarga cancelada." : `No se pudo descargar: ${error.message}`);
    }
  };

  const cancelarDescarga = (clave) => {
    if (MODELOS_LOCALES[clave].nativo) void IANativa.cancelDownload({ variante: clave });
    else detenerModelo(clave);
  };

  const eliminar = async (clave) => {
    if (!window.confirm(`¿Eliminar ${MODELOS_LOCALES[clave].nombre}?`)) return;
    setOcupado(clave);
    try {
      await eliminarModelo(clave);
      if (MODELOS_LOCALES[clave].nativo) setNativo(await estadoIANativa());
      setDisponibles((actual) => ({ ...actual, [clave]: false }));
      setEstado("Modelo eliminado. Tus documentos no se modificaron.");
    } catch (error) {
      setEstado(`No se pudo eliminar: ${error.message}`);
    } finally {
      setOcupado("");
    }
  };

  const compatible = (clave) => (MODELOS_LOCALES[clave].nativo
    ? Boolean(nativo[clave]?.supported)
    : admiteModelos);
  const ordenadas = ordenarModelos(
    Object.keys(MODELOS_LOCALES).map((clave) => ({
      clave,
      nombre: describir(clave).nombre,
      bytes: bytesModelo(MODELOS_LOCALES[clave], nativo[clave]),
    })),
    orden,
    nativo.recomendado,
  ).map(({ clave }) => clave);
  const grupos = [
    ["En tu teléfono", ordenadas.filter((clave) => disponibles[clave])],
    ["Para descargar", ordenadas.filter((clave) => !disponibles[clave] && compatible(clave))],
    ["No compatibles con este teléfono", ordenadas.filter((clave) => !disponibles[clave] && !compatible(clave))],
  ];

  const tarjeta = (clave) => {
    const modelo = MODELOS_LOCALES[clave];
    const { nombre, tamano } = describir(clave);
    const descarga = descargas.find(({ variante }) => variante === clave);
    const enCurso = modelo.nativo ? descarga && !descarga.error : clave in web;
    const porcentaje = modelo.nativo
      ? enCurso ? Math.floor(descarga.bytes * 100 / descarga.total) : 0
      : web[clave];
    const descargable = modelo.nativo
      ? nativo[clave]?.descargable && nativo[clave]?.supported
      : admiteModelos && !Object.keys(web).length;
    return (
      <div key={clave} className="modelo-tarjeta">
        <div>
          <strong>{nombre}</strong>
          {nativo.recomendado === clave && <span className="modelo-etiqueta">Recomendado</span>}
        </div>
        <small>
          {tamano}
          {clave === "npu" && soporteNativo && !nativo.npu?.supported &&
            ` · sin NPU compatible (${nativo.soc || "chip desconocido"})`}
        </small>
        {enCurso && (
          <>
            <progress max="100" value={porcentaje} aria-label={`Descarga de ${nombre}`} />
            <small>{modelo.nativo && !descarga.activa ? "En cola" : `Descargando ${porcentaje} %`}</small>
          </>
        )}
        {descarga?.error && <small className="modelo-error">{descarga.error}</small>}
        <div className="modelo-acciones">
          {enCurso ? (
            <button type="button" className="btn-secondary" onClick={() => cancelarDescarga(clave)}>
              Cancelar
            </button>
          ) : (
            <>
              <button type="button" className="btn-secondary" disabled={!descargable}
                onClick={() => descargar(clave)}>
                {disponibles[clave] ? "Volver a descargar" : "Descargar"}
              </button>
              {modelo.nativo && disponibles[clave] && (
                <button type="button" className="btn-secondary" disabled={Boolean(ocupado)}
                  onClick={() => probar(clave)}>
                  Probar
                </button>
              )}
              <button type="button" className="btn-secondary"
                disabled={Boolean(ocupado) || (modelo.nativo && !soporteNativo)}
                onClick={() => eliminar(clave)}>
                Eliminar
              </button>
            </>
          )}
          {ocupado === clave && (
            <button type="button" className="btn-secondary" onClick={() => detenerModelo(clave)}>
              Detener
            </button>
          )}
        </div>
        {clave === "npu" && nativo.npu?.supported && (
          <details>
            <summary>Opciones avanzadas</summary>
            <p className="subtitle">
              {nativo.npu.descargable
                ? "No necesitas importar nada: «Descargar» trae el archivo de tu chip."
                : "No hay descarga directa para tu chip: importa un archivo compilado para él."}
            </p>
            <button type="button" className="btn-secondary" disabled={Boolean(ocupado) || enCurso}
              onClick={importar}>
              Importar .litertlm
            </button>
          </details>
        )}
      </div>
    );
  };

  return (
    <details className="config-section" id="config-modelos" open={abierto}
      onToggle={(event) => setAbierto(event.currentTarget.open)}>
      <summary><strong>🤖 Modelos en el teléfono</strong></summary>
      <div className="modelo-controles">
        <label>
          Motor para el chat y la calificación
          <select value={modeloChat} onChange={(event) => cambiarModeloChat(event.target.value)}>
            <option value="pc">PC autorizada</option>
            <option value="sistema" disabled={estadoSistema !== "available"}>Teléfono: IA del sistema</option>
            <option value="npu" disabled={!nativo.npu?.supported}>Teléfono: NPU</option>
            <option value="potente" disabled={!soporteNativo}>Teléfono: Gemma 4 E4B, más preciso (GPU)</option>
            <option value="gpu" disabled={!soporteNativo}>Teléfono: Gemma 4 E2B (GPU)</option>
            <option value="ligero" disabled={!soporteNativo}>Teléfono: Qwen3 0.6B ligero (GPU)</option>
            <option value="chat">Teléfono: Qwen 0.5B</option>
            <option value="chatGrande">Teléfono: Qwen 1.5B</option>
          </select>
        </label>
        <label>
          Ordenar por
          <select value={orden} onChange={(event) => {
            localStorage.setItem(CLAVE_ORDEN, event.target.value);
            setOrden(event.target.value);
          }}>
            {Object.entries(ORDENES).map(([valor, texto]) => (
              <option key={valor} value={valor}>{texto}</option>
            ))}
          </select>
        </label>
      </div>
      {estado && <p role="status">{estado}</p>}
      {!admiteModelos && <p role="status">
        Este entorno no ofrece las funciones necesarias para descargar y ejecutar modelos locales.
      </p>}
      {grupos.map(([titulo, claves]) => claves.length > 0 && (
        <section key={titulo}>
          <h4>{titulo} ({claves.length})</h4>
          <div className="modelo-lista">{claves.map(tarjeta)}</div>
        </section>
      ))}
      <section>
        <h4>IA del sistema</h4>
        <div className="modelo-tarjeta">
          <strong>Gemini Nano</strong>
          <small>{{
            consultando: "Consultando compatibilidad",
            available: "Disponible",
            downloadable: "Disponible para descargar",
            downloading: "Descarga en curso",
            unavailable: "No disponible en este dispositivo",
            error: "No se pudo comprobar",
          }[estadoSistema]}</small>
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
      </section>
      <details>
        <summary>¿Cuál conviene? Ayuda sobre los modelos</summary>
        <p className="subtitle">
          Para preguntas con clave usa la calificación sin IA: es rápida y no descarga
          modelos. Para conversar sin PC usa el modelo marcado como «Recomendado»,
          el que menos inventa para la memoria de este equipo. No uses Qwen 0.5B como
          calificador fiable: en pruebas dio notas incoherentes.
        </p>
        <p className="subtitle">
          <strong>NPU, potente, GPU y ligero</strong> usan LiteRT-LM. La NPU solo funciona
          en algunos chips (Exynos 2500/2600, Snapdragon 8 Gen 2 o posterior, algunos
          Dimensity y Google Tensor) con un modelo compilado para cada chip; varios son
          experimentales. Si la NPU falla se usa el mejor modelo de GPU descargado, y si
          la GPU no puede iniciar, la CPU. «Probar» indica cuál respondió.
        </p>
        <p className="subtitle">
          Los modelos Qwen 0.5B y 1.5B y la búsqueda semántica usan la CPU con un solo
          hilo; por eso pueden ser lentos. La búsqueda semántica encuentra textos de
          significado parecido, analiza hasta 1200 caracteres por elemento y funciona
          sin conexión después de descargarla. La IA del sistema la gestiona Android y
          no está en todos los teléfonos.
        </p>
        <p className="subtitle">
          La inferencia local no envía tus textos a Internet. El chat local usa los
          últimos mensajes y no busca en la web. Las preguntas con claves válidas se
          califican sin IA; las notas de IA en respuestas breves son estimaciones que
          debes revisar. No califica multimedia, respuestas estructuradas ni textos muy
          largos. Los chats locales se guardan por cuenta en este teléfono.
        </p>
      </details>
    </details>
  );
}
