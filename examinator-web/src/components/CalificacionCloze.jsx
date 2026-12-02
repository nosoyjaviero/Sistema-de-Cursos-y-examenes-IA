import {
  diagnosticarClaveCloze,
  evaluarCloze,
} from "../utils/evaluacionCloze";
import "./CalificacionCloze.css";

export default function CalificacionCloze({
  pregunta,
  respuestaUsuario,
  calificacion,
  onCalificar,
}) {
  const evaluacionDisponible = Boolean(evaluarCloze(pregunta, ""));
  const diagnostico = diagnosticarClaveCloze(pregunta);
  const respuestaActual = calificacion?.respuestaUsuario;
  const resultadoActual =
    respuestaActual === respuestaUsuario ? calificacion.resultado : null;

  if (!evaluacionDisponible) {
    return (
      <p className="cloze-calificacion-aviso" role="status">
        {diagnostico.cantidadIncompatible
          ? `No se puede autocorregir: hay ${diagnostico.totalHuecos} espacios y ${diagnostico.totalRespuestasEsperadas} respuestas en la clave. Corrige el JSON de esta pregunta.`
          : "Esta pregunta no incluye respuestas correctas para autocorregirse."}
      </p>
    );
  }

  return (
    <div className="cloze-calificacion">
      {resultadoActual?.porHueco.map((hueco) => (
        <div
          key={hueco.indice}
          className={`cloze-resultado-hueco ${hueco.correcta ? "correcto" : "incorrecto"}`}
          role="status"
        >
          <strong>Hueco {hueco.indice + 1}:</strong>{" "}
          {hueco.respuesta || "(sin respuesta)"} —{" "}
          {hueco.correcta
            ? "Correcto"
            : `Incorrecto. Respuesta aceptada: ${hueco.respuestasAceptadas.join(" / ")}`}
        </div>
      ))}
      {resultadoActual && (
        <p
          className={`cloze-resumen ${resultadoActual.correcta ? "correcto" : "incorrecto"}`}
          role="status"
        >
          {resultadoActual.correcta ? "✅ Todos correctos" : "📊 Resultado"} ·{" "}
          {resultadoActual.correctas}/{resultadoActual.total} huecos ·{" "}
          {resultadoActual.puntos}/{resultadoActual.puntosMaximos} puntos
        </p>
      )}
      <button
        type="button"
        className="cloze-calificar-individual"
        disabled={!respuestaUsuario?.trim()}
        onClick={() => onCalificar(respuestaUsuario)}
      >
        ✓ Calificar esta pregunta
      </button>
    </div>
  );
}
