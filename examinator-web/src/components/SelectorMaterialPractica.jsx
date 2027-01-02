import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./SelectorMaterialPractica.css";

const normalizarRuta = (ruta) => String(ruta || "").replace(/\\/g, "/").split("/").filter(Boolean).join("/");

export default function SelectorMaterialPractica({
  carpetaInicial,
  listarCarpeta,
  notas,
  seleccionados,
  onChange,
  onClose,
}) {
  const [carpeta, setCarpeta] = useState(() => normalizarRuta(carpetaInicial));
  const [contenido, setContenido] = useState({ carpetas: [], documentos: [] });
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const cerrarRef = useRef(null);
  const listarRef = useRef(listarCarpeta);

  useEffect(() => {
    listarRef.current = listarCarpeta;
  }, [listarCarpeta]);

  useEffect(() => {
    const anterior = document.activeElement;
    cerrarRef.current?.focus();
    return () => anterior?.focus();
  }, []);

  useEffect(() => {
    let vigente = true;
    listarRef.current(carpeta).then((datos) => {
      if (vigente) setContenido(datos);
    }).catch((fallo) => {
      if (vigente) setError(`No se pudo cargar la carpeta: ${fallo.message}`);
    }).finally(() => {
      if (vigente) setCargando(false);
    });
    return () => { vigente = false; };
  }, [carpeta]);

  const partes = carpeta.split("/").filter(Boolean);
  const navegar = (destino) => {
    if (destino === carpeta) return;
    setCargando(true);
    setError("");
    setCarpeta(destino);
  };
  const notasCarpeta = notas.filter((nota) => normalizarRuta(nota.carpeta) === carpeta);
  const documentos = contenido.documentos.filter((doc) =>
    /\.(txt|md|json|html?|csv)$/i.test(doc.ruta || doc.path || doc.nombre_completo || doc.nombre || ""),
  );
  const cambiarSeleccion = (ruta) => {
    onChange((actuales) => actuales.includes(ruta)
      ? actuales.filter((item) => item !== ruta)
      : [...actuales, ruta]);
  };

  return createPortal(
    <div className="selector-material-fondo" onClick={(event) => event.stopPropagation()}>
      <div
        className="selector-material-dialogo"
        role="dialog"
        aria-modal="true"
        aria-labelledby="selector-material-titulo"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            onClose();
          } else if (event.key === "Tab") {
            const elementos = event.currentTarget.querySelectorAll("button:not(:disabled), input:not(:disabled)");
            const primero = elementos[0];
            const ultimo = elementos[elementos.length - 1];
            if (event.shiftKey && document.activeElement === primero) {
              event.preventDefault();
              ultimo.focus();
            } else if (!event.shiftKey && document.activeElement === ultimo) {
              event.preventDefault();
              primero.focus();
            }
          }
        }}
      >
        <div className="selector-material-cabecera">
          <h3 id="selector-material-titulo">Seleccionar archivos y notas</h3>
          <button ref={cerrarRef} type="button" className="btn-close" aria-label="Cerrar selector" onClick={onClose}>✕</button>
        </div>
        <nav className="selector-material-ruta" aria-label="Ruta de carpetas">
          <button type="button" onClick={() => navegar("")}>🏠 Raíz</button>
          {partes.map((parte, indice) => (
            <span key={partes.slice(0, indice + 1).join("/")}>
              {" / "}
              <button type="button" onClick={() => navegar(partes.slice(0, indice + 1).join("/"))}>{parte}</button>
            </span>
          ))}
        </nav>
        <button type="button" className="btn-secondary" disabled={!carpeta} onClick={() => navegar(partes.slice(0, -1).join("/"))}>
          ← Atrás
        </button>
        <div className="selector-material-lista">
          {cargando ? <p role="status">Cargando carpeta...</p> : error ? <p role="alert">{error}</p> : (
            <>
              {contenido.carpetas.map((item) => (
                <button
                  type="button"
                  className="selector-material-carpeta"
                  key={item.ruta || item.nombre}
                  onClick={() => navegar(normalizarRuta(item.ruta || [carpeta, item.nombre].filter(Boolean).join("/")))}
                >
                  📁 {item.nombre}
                </button>
              ))}
              {documentos.map((doc) => {
                const ruta = doc.ruta || doc.path || [carpeta, doc.nombre_completo || doc.nombre].filter(Boolean).join("/");
                return (
                  <label className="selector-material-elemento" key={ruta}>
                    <input type="checkbox" checked={seleccionados.includes(ruta)} onChange={() => cambiarSeleccion(ruta)} />
                    <span>📄 {doc.nombre_completo || ruta.split(/[\\/]/).pop()}</span>
                  </label>
                );
              })}
              {notasCarpeta.map((nota) => {
                const ruta = `nota:${nota.id}`;
                return (
                  <label className="selector-material-elemento" key={ruta}>
                    <input type="checkbox" checked={seleccionados.includes(ruta)} onChange={() => cambiarSeleccion(ruta)} />
                    <span>📝 {nota.titulo || "Nota"}</span>
                  </label>
                );
              })}
              {!contenido.carpetas.length && !documentos.length && !notasCarpeta.length && <p>Esta carpeta no contiene archivos de texto ni notas.</p>}
            </>
          )}
        </div>
        <div className="selector-material-pie">
          <span aria-live="polite">{seleccionados.length} seleccionados</span>
          <button type="button" className="btn-primary" onClick={onClose}>Listo</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
