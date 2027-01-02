import { useState } from "react";
import {
  crearPromptReparacionCloze,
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
    calificacion && respuestaActual === respuestaUsuario ? calificacion.resultado : null;
  const [mensajePrompt, setMensajePrompt] = useState("");
  const [promptManual, setPromptManual] = useState("");
  const [mostrarPromptManual, setMostrarPromptManual] = useState(false);

  const copiarPromptReparacion = async () => {
    const prompt = crearPromptReparacionCloze(pregunta);
    setPromptManual(prompt);
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("El portapapeles no está disponible.");
      }
      await navigator.clipboard.writeText(prompt);
      setMensajePrompt("Prompt copiado. Pégalo en ChatGPT o Gemini.");
      setMostrarPromptManual(false);
    } catch (error) {
      console.error("No se pudo copiar el prompt de reparación Cloze:", error);
      setMensajePrompt("No se pudo copiar; puedes copiarlo desde este cuadro.");
      setMostrarPromptManual(true);
    }
  };

  if (!evaluacionDisponible) {
    return (
      <div className="cloze-calificacion-aviso" role="status">
        <p>
          {diagnostico.cantidadIncompatible
            ? `No se puede autocorregir: hay ${diagnostico.totalHuecos} espacios y ${diagnostico.totalRespuestasEsperadas} respuestas en la clave.`
            : "Esta pregunta no incluye respuestas correctas para autocorregirse."}
        </p>
        {diagnostico.cantidadIncompatible && (
          <button
            type="button"
            className="cloze-copiar-reparacion"
            onClick={copiarPromptReparacion}
          >
            Copiar prompt para reparar esta pregunta
          </button>
        )}
        {mensajePrompt && <p aria-live="polite">{mensajePrompt}</p>}
        {mostrarPromptManual && (
          <textarea
            aria-label="Prompt para corregir la pregunta Cloze"
            readOnly
            rows={8}
            value={promptManual}
            onFocus={(event) => event.target.select()}
          />
        )}
      </div>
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
