import "./CalificacionVerdaderoFalso.css";

export default function CalificacionVerdaderoFalso({
  respuestaUsuario,
  respuestaCorrectaDisponible,
  calificacion,
  onCalificar,
}) {
  const resultado =
    calificacion && calificacion.respuestaUsuario === respuestaUsuario
      ? calificacion.resultado
      : null;

  if (!respuestaCorrectaDisponible) {
    return (
      <p className="vf-calificacion-aviso" role="status">
        Esta pregunta no contiene una clave V/F válida para autocorregirse.
      </p>
    );
  }

  return (
    <div className="vf-calificacion">
      {resultado && (
        <p
          className={`vf-resultado ${resultado.correcta ? "correcto" : "incorrecto"}`}
          role="status"
        >
          {resultado.correcta ? "✅ Correcta" : "❌ Incorrecta"}
          {" · "}
          {resultado.puntos}/{resultado.puntosMaximos} puntos
          {!resultado.correcta &&
            ` · Respuesta correcta: ${resultado.respuestaCorrecta}`}
        </p>
      )}
      <button
        type="button"
        className="vf-calificar-individual"
        disabled={!respuestaUsuario}
        onClick={() => onCalificar(respuestaUsuario)}
      >
        ✓ Calificar esta pregunta
      </button>
    </div>
  );
}
