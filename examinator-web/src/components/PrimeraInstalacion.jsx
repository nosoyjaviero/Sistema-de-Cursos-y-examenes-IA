import { useCallback, useEffect, useRef, useState } from "react";
import { descargarModelo } from "../utils/modelosLocales";
import { estadoIANativa, IANativa } from "../utils/iaNativa";
import { modelosPendientes } from "../utils/primeraInstalacion";
import { actualizarDescargas, porcentajeTotal } from "../utils/panelDescargas";
import "./PrimeraInstalacion.css";

const OMITIDA = "examinator_descarga_modelo_omitida";
const gigas = (bytes) => (bytes / 1e9).toFixed(2).replace(".", ",");

/** Panel de descargas de modelos y, en una instalación nueva, la primera descarga. */
export default function PrimeraInstalacion({ alEstarListo }) {
  const [descargas, setDescargas] = useState([]);
  const [pendientes, setPendientes] = useState([]);
  const [minimizado, setMinimizado] = useState(false);
  const recomendado = useRef("");

  const descargar = useCallback((clave) => {
    // El avance y los errores llegan por los avisos nativos.
    descargarModelo(clave).catch((error) => console.warn(`Descarga de ${clave}:`, error));
  }, []);

  useEffect(() => {
    let activo = true;
    let listener;
    const preparar = async () => {
      listener = await IANativa.addListener("downloadProgress", (evento) => {
        setDescargas((lista) => actualizarDescargas(lista, evento));
        if (evento.terminado && !evento.error && evento.variante === recomendado.current) {
          alEstarListo(evento.variante);
        }
      });
      if (!activo) {
        await listener.remove();
        return;
      }
      const estado = await estadoIANativa();
      if (!activo) return;
      recomendado.current = estado.recomendado;
      if (estado[estado.recomendado]?.available) alEstarListo(estado.recomendado);
      // Descargas que siguieron en segundo plano mientras la app estaba cerrada.
      const enMarcha = estado.descargas || [];
      setDescargas((lista) => enMarcha.reduce(actualizarDescargas, lista));
      enMarcha.forEach(({ variante }) => descargar(variante));
      if (localStorage.getItem(OMITIDA)) return;
      const lista = modelosPendientes(estado)
        .filter(({ clave }) => !enMarcha.some(({ variante }) => variante === clave));
      if (estado.redSinLimite) lista.forEach(({ clave }) => descargar(clave));
      else setPendientes(lista);
    };
    preparar().catch((error) => console.error("No se pudo preparar la IA del teléfono:", error));
    return () => {
      activo = false;
      void listener?.remove();
    };
  }, [alEstarListo, descargar]);

  if (!descargas.length && !pendientes.length) return null;

  const activas = descargas.filter(({ error }) => !error);
  if (minimizado) {
    return (
      <button type="button" className="primera-instalacion minimizado"
        onClick={() => setMinimizado(false)}>
        {activas.length
          ? `⬇️ ${porcentajeTotal(descargas)} %`
          : descargas.length ? "❌ Descarga" : "⬇️ IA pendiente"}
        {activas.length > 0 && <progress max="100" value={porcentajeTotal(descargas)} />}
      </button>
    );
  }
  return (
    <div className="primera-instalacion" role="status">
      <div className="descargas-titulo">
        <strong>
          {activas.length ? `Descargando IA del teléfono (${activas.length})` : "IA del teléfono"}
        </strong>
        <button type="button" className="btn-secondary" aria-label="Minimizar"
          onClick={() => setMinimizado(true)}>—</button>
      </div>
      {descargas.map(({ variante, nombre, bytes, total, activa, error }) => (
        <div key={variante} className="descarga">
          <span>{nombre}</span>
          <small className={error ? "descarga-error" : undefined}>
            {error
              || (activa
                ? `${Math.floor(bytes * 100 / total)} % · ${gigas(bytes)} de ${gigas(total)} GB`
                : "En cola")}
          </small>
          {!error && <progress max={total} value={bytes} aria-label={`Descarga de ${nombre}`} />}
          <div className="descarga-acciones">
            {error && (
              <button type="button" className="btn-secondary" onClick={() => descargar(variante)}>
                Reintentar
              </button>
            )}
            <button type="button" className="btn-secondary" onClick={() => {
              localStorage.setItem(OMITIDA, "1");
              if (!error) void IANativa.cancelDownload({ variante });
              setDescargas((lista) => lista.filter((item) => item.variante !== variante));
            }}>{error ? "Cerrar" : "Cancelar"}</button>
          </div>
        </div>
      ))}
      {activas.length > 0 && (
        <small>Puedes salir de la app: la descarga continúa y se ve en las notificaciones.</small>
      )}
      {pendientes.length > 0 && (
        <div className="descarga-acciones">
          <span>Conéctate a Wi-Fi o descarga ahora con datos móviles.</span>
          <button type="button" className="btn-secondary" onClick={() => {
            localStorage.removeItem(OMITIDA);
            pendientes.forEach(({ clave }) => descargar(clave));
            setPendientes([]);
          }}>Descargar ({gigas(pendientes.reduce((suma, { bytes }) => suma + bytes, 0))} GB)</button>
          <button type="button" className="btn-secondary" onClick={() => {
            localStorage.setItem(OMITIDA, "1");
            setPendientes([]);
          }}>Ahora no</button>
        </div>
      )}
    </div>
  );
}
