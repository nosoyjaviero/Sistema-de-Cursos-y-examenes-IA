import {
  diagnosticarClaveCloze,
  evaluarCloze,
  separarPartesCloze,
  separarRespuestasCloze,
} from "../utils/evaluacionCloze";
import "./ClozeRespuestaResultado.css";

export default function ClozeRespuestaResultado({
  pregunta,
  respuesta,
  compacta = false,
}) {
  const evaluacion = evaluarCloze(pregunta, respuesta);
  const textoConHuecos =
    pregunta?.texto_con_huecos ||
    pregunta?.metadata?.texto_con_huecos ||
    pregunta?.metadata?.text_with_gaps ||
    pregunta?.pregunta ||
    "";
  const partes = separarPartesCloze(textoConHuecos);
  const respuestas = separarRespuestasCloze(respuesta, partes.length - 1);
  const diagnostico = diagnosticarClaveCloze(pregunta);

  return (
    <div
      className={`cloze-respuesta-resultado${compacta ? " compacta" : ""}`}
      aria-label="Resultado de cada espacio Cloze"
    >
      <p className="cloze-respuesta-frase">
        {partes.map((parte, indice) => (
          <span key={`parte-${indice}`}>
            {parte}
            {indice < partes.length - 1 && (
              <span
                className={`cloze-respuesta-hueco ${evaluacion ? (evaluacion.porHueco[indice]?.correcta ? "correcto" : "incorrecto") : "sin-calificar"}`}
                title={
                  !evaluacion
                    ? "No se puede validar este espacio con la clave guardada"
                    : evaluacion.porHueco[indice]?.correcta
                      ? "Respuesta correcta"
                      : `Respuesta aceptada: ${evaluacion.porHueco[indice]?.respuestasAceptadas.join(" / ")}`
                }
              >
                {respuestas[indice]?.trim() || "(vacío)"}
                {evaluacion && !evaluacion.porHueco[indice]?.correcta && (
                  <span className="cloze-respuesta-esperada">
                    → {evaluacion.porHueco[indice]?.respuestasAceptadas.join(" / ")}
                  </span>
                )}
              </span>
            )}
          </span>
        ))}
      </p>
      {evaluacion ? (
        <p className="cloze-respuesta-resumen">
          {evaluacion.correctas}/{evaluacion.total} espacios correctos
        </p>
      ) : diagnostico.cantidadIncompatible ? (
        <p className="cloze-respuesta-aviso" role="status">
          No se pueden colorear las respuestas: el ejercicio tiene{" "}
          {diagnostico.totalHuecos} espacios, pero la clave contiene{" "}
          {diagnostico.totalRespuestasEsperadas} respuestas. Se muestran tus
          respuestas en el orden guardado, sin calificarlas.
        </p>
      ) : null}
      {respuestas.length > partes.length - 1 && (
        <p className="cloze-respuesta-aviso" role="status">
          Hay {respuestas.length - (partes.length - 1)} respuesta(s) guardada(s)
          sin espacio correspondiente en el enunciado.
        </p>
      )}
    </div>
  );
}
