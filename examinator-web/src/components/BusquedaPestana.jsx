import { useEffect, useRef, useState } from "react";
import { modeloDescargado } from "../utils/modelosLocales";
import "./BusquedaPestana.css";

const ETIQUETAS = {
  carpeta: ["📁", "Carpeta"],
  documento: ["📄", "Documento"],
  generar: ["📝", "Examen"],
  practicas: ["🎯", "Práctica"],
  notas: ["📓", "Nota"],
  flashcards: ["🃏", "Flashcard"],
};

export default function BusquedaPestana({ buscar, abrir, permitirSemantica = false, todasLasSecciones = false }) {
  const [consulta, setConsulta] = useState("");
  const [resultados, setResultados] = useState(null);
  const [buscando, setBuscando] = useState(false);
  const [error, setError] = useState("");
  const [semantica, setSemantica] = useState(false);
  const buscarRef = useRef(buscar);
  const consultaRef = useRef("");
  const revision = useRef(0);

  useEffect(() => {
    buscarRef.current = buscar;
  }, [buscar]);

  useEffect(() => {
    if (!permitirSemantica) return undefined;
    let activo = true;
    modeloDescargado("embeddings").then((descargado) => {
      if (activo) {
        setSemantica(descargado);
        if (descargado && consultaRef.current.trim()) setBuscando(true);
      }
    }).catch((fallo) => {
      if (activo) setError(`No se pudo consultar el modelo de búsqueda: ${fallo.message}`);
    });
    return () => { activo = false; };
  }, [permitirSemantica]);

  useEffect(() => {
    const termino = consulta.trim();
    if (!termino) return undefined;
    const controlador = new AbortController();
    const revisionActual = revision.current;
    const timer = setTimeout(async () => {
      try {
        const encontrados = await buscarRef.current(termino, controlador.signal, false);
        if (!controlador.signal.aborted && revision.current === revisionActual) {
          setResultados(encontrados);
          if (!semantica) setBuscando(false);
        }
        if (semantica && !controlador.signal.aborted) {
          const ampliados = await buscarRef.current(termino, controlador.signal, true);
          if (!controlador.signal.aborted && revision.current === revisionActual) {
            setResultados(ampliados);
            setBuscando(false);
          }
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
  }, [consulta, semantica]);

  const cambiarConsulta = (valor) => {
    revision.current += 1;
    consultaRef.current = valor;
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

  const etiqueta = todasLasSecciones
    ? "Buscar en todas las secciones"
    : "Buscar en esta carpeta y subcarpetas";

  return (
    <section className="busqueda-pestana" aria-label={etiqueta}>
      <div className="busqueda-pestana-campo">
        <span aria-hidden="true">🔍</span>
        <input
          type="search"
          value={consulta}
          onChange={(evento) => cambiarConsulta(evento.target.value)}
          placeholder={etiqueta}
          aria-label={etiqueta}
        />
        {consulta && (
          <button type="button" onClick={() => cambiarConsulta("")} aria-label="Limpiar búsqueda">
            ✕
          </button>
        )}
      </div>
      <p className="busqueda-pestana-ayuda">
        {todasLasSecciones ? "Carpetas y contenido de todas las secciones." : "Carpetas y contenido de esta sección."} En archivos binarios se busca por nombre.
        {semantica && " La búsqueda por significado está activada."}
      </p>
      {buscando && <p className="busqueda-pestana-estado" role="status">
        {semantica && resultados ? "Buscando también por significado..." : "Buscando..."}
      </p>}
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
