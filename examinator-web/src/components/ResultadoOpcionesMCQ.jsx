import React from "react";
import {
  calificarRespuestaMCQ,
  obtenerTextoOpcionMCQ,
} from "../utils/evaluacionMCQ";
import "./ResultadoOpcionesMCQ.css";

export default function ResultadoOpcionesMCQ({
  opciones,
  respuestaCorrecta,
  respuestaUsuario,
}) {
  if (!Array.isArray(opciones) || opciones.length === 0) return null;

  const calificacion = calificarRespuestaMCQ(
    { opciones, respuesta_correcta: respuestaCorrecta },
    respuestaUsuario,
  );

  return (
    <div className="resultado-mcq-opciones" role="list">
      <strong>Opciones:</strong>
      {opciones.map((opcion, indice) => {
        const esCorrecta = indice === calificacion?.indiceCorrecto;
        const esRespuestaUsuario =
          indice === calificacion?.indiceSeleccionado;

        return (
          <div
            key={`${indice}-${obtenerTextoOpcionMCQ(opcion)}`}
            className={`resultado-mcq-opcion${esCorrecta ? " correcta" : ""}${esRespuestaUsuario && !esCorrecta ? " incorrecta" : ""}`}
            role="listitem"
          >
            <span className="resultado-mcq-letra">
              {String.fromCharCode(65 + indice)}.
            </span>
            <span>{obtenerTextoOpcionMCQ(opcion)}</span>
            {esCorrecta && (
              <span className="resultado-mcq-insignia">Correcta</span>
            )}
            {esRespuestaUsuario && (
              <span className="resultado-mcq-insignia">Tu respuesta</span>
            )}
          </div>
        );
      })}
    </div>
  );
}
