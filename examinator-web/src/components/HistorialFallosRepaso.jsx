import ClozeRespuestaResultado from "./ClozeRespuestaResultado";
import { obtenerResumenFallosRepaso } from "../utils/historialFallosRepaso";
import "./HistorialFallosRepaso.css";

const mostrarFecha = (fecha) => {
  if (!fecha) return null;
  const fechaIntento = new Date(fecha);
  return Number.isNaN(fechaIntento.getTime())
    ? null
    : fechaIntento.toLocaleDateString("es-ES");
};

export default function HistorialFallosRepaso({ item }) {
  const { cantidad, respuestasFallidas } = obtenerResumenFallosRepaso(item);
  if (!cantidad) return null;

  const fallosSinRespuesta = Math.max(
    0,
    cantidad - respuestasFallidas.length,
  );

  return (
    <section className="historial-fallos-repaso" aria-label="Fallos anteriores">
      <h4>
        Fallaste esta pregunta anteriormente {cantidad}{" "}
        {cantidad === 1 ? "vez" : "veces"}
      </h4>
      {respuestasFallidas.length > 0 && (
        <ol>
          {respuestasFallidas.map((intento, indice) => {
            const fecha = mostrarFecha(intento.fecha);
            return (
              <li key={intento.id}>
                <span>
                  Intento incorrecto {indice + 1}:{" "}
                  <strong>{intento.respuesta}</strong>
                </span>
                {(item.tipo === "cloze" || item.tipo === "reading_cloze") && (
                  <ClozeRespuestaResultado
                    pregunta={item}
                    respuesta={intento.respuesta}
                    compacta
                  />
                )}
                {fecha && <time dateTime={intento.fecha}>{fecha}</time>}
              </li>
            );
          })}
        </ol>
      )}
      {fallosSinRespuesta > 0 && (
        <p>
          {fallosSinRespuesta}{" "}
          {fallosSinRespuesta === 1
            ? "fallo anterior no tiene"
            : "fallos anteriores no tienen"}{" "}
          respuesta guardada.
        </p>
      )}
    </section>
  );
}
