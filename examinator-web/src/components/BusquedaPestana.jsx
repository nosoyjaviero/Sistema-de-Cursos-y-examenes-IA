import { useEffect, useRef, useState } from "react";
import "./BusquedaPestana.css";

const ETIQUETAS = {
  carpeta: ["📁", "Carpeta"],
  documento: ["📄", "Documento"],
  generar: ["📝", "Examen"],
  practicas: ["🎯", "Práctica"],
  notas: ["📓", "Nota"],
  flashcards: ["🃏", "Flashcard"],
};

export default function BusquedaPestana({ buscar, abrir }) {
  const [consulta, setConsulta] = useState("");
  const [resultados, setResultados] = useState(null);
  const [buscando, setBuscando] = useState(false);
  const [error, setError] = useState("");
  const buscarRef = useRef(buscar);
  const revision = useRef(0);

  useEffect(() => {
    buscarRef.current = buscar;
  }, [buscar]);

  useEffect(() => {
    const termino = consulta.trim();
    if (!termino) return undefined;
    const controlador = new AbortController();
    const revisionActual = revision.current;
    const timer = setTimeout(async () => {
      try {
        const encontrados = await buscarRef.current(termino, controlador.signal);
        if (!controlador.signal.aborted && revision.current === revisionActual) {
          setResultados(encontrados);
          setBuscando(false);
        }
      } catch (fallo) {
        if (!controlador.signal.aborted && revision.current === revisionActual) {
          setError(fallo.message);
          setBuscando(false);
        }
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      controlador.abort();
    };
  }, [consulta]);

  const cambiarConsulta = (valor) => {
    revision.current += 1;
    setConsulta(valor);
    setResultados(null);
    setError("");
    setBuscando(Boolean(valor.trim()));
  };

  const abrirResultado = async (resultado) => {
    try {
      await abrir(resultado);
    } catch (fallo) {
      setError(`No se pudo abrir el resultado: ${fallo.message}`);
    }
  };

  return (
    <section className="busqueda-pestana" aria-label="Búsqueda en esta sección">
      <div className="busqueda-pestana-campo">
        <span aria-hidden="true">🔍</span>
        <input
          type="search"
          value={consulta}
          onChange={(evento) => cambiarConsulta(evento.target.value)}
          placeholder="Buscar en esta carpeta y subcarpetas"
          aria-label="Buscar en esta carpeta y subcarpetas"
        />
        {consulta && (
          <button type="button" onClick={() => cambiarConsulta("")} aria-label="Limpiar búsqueda">
            ✕
          </button>
        )}
      </div>
      <p className="busqueda-pestana-ayuda">
        Carpetas y contenido de esta sección. En archivos binarios se busca por nombre.
      </p>
      {buscando && <p className="busqueda-pestana-estado" role="status">Buscando...</p>}
      {error && <p className="busqueda-pestana-error" role="alert">{error}</p>}
      {resultados && (
        <div className="busqueda-pestana-resultados">
          <p className="busqueda-pestana-estado" role="status">
            {resultados.length === 0
              ? "No se encontraron resultados."
              : `${resultados.length} ${resultados.length === 1 ? "resultado" : "resultados"}`}
          </p>
          {resultados.map((resultado, indice) => {
            const [icono, etiqueta] = ETIQUETAS[resultado.tipo] || ["📄", "Elemento"];
            return (
              <button
                key={`${resultado.tipo}:${resultado.ruta}:${resultado.id ?? indice}`}
                type="button"
                onClick={() => abrirResultado(resultado)}
                className="busqueda-pestana-resultado"
              >
                <span className="busqueda-pestana-icono" aria-hidden="true">{icono}</span>
                <span className="busqueda-pestana-detalle">
                  <strong>{resultado.titulo}</strong>
                  <small>{etiqueta} · {resultado.ruta || "Raíz"}</small>
                </span>
                <span className="busqueda-pestana-flecha" aria-hidden="true">›</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
