import { obtenerModeloIAPC } from "./conexionIAPC.js";
import { normalizarEvaluacion, obtenerRespuestaEsperada } from "./evaluacionAbierta.js";
import { calificarExamenLocal } from "./evaluacionLocal.js";
import { conSegundoPlano } from "./segundoPlano.js";

export async function evaluarRespuestaConPC(conexion, pregunta, respuesta, intentosPrevios, modelo) {
  if (!modelo) throw new Error("No hay un modelo seleccionado. Activa un modelo en la configuración.");
  const esperada = obtenerRespuestaEsperada(pregunta);
  const response = await conSegundoPlano(() => fetch(`${conexion.url}/api/evaluar-respuesta-textual`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...conexion.headers },
    body: JSON.stringify({
      pregunta: pregunta.pregunta,
      respuesta_usuario: respuesta,
      respuesta_correcta: pregunta.respuesta_correcta || esperada,
      respuesta_esperada: esperada,
      palabras_clave: pregunta.palabras_clave || [],
      contexto_y_criterios: pregunta.metadata || {},
      tipo_pregunta: pregunta.tipo || "short_answer",
      intentos_previos: intentosPrevios,
      modelo,
    }),
  }));
  if (!response.ok) {
    let detalle;
    try {
      detalle = (await response.json()).detail;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
    throw new Error(detalle || `Error del servidor: ${response.status}`);
  }
  const data = await response.json();
  if (typeof data.evaluacion?.feedback !== "string" || !data.evaluacion.feedback.trim()) {
    throw new Error("La PC no devolvió retroalimentación válida. Intenta evaluar de nuevo.");
  }
  return normalizarEvaluacion(data.evaluacion);
}

export async function calificarExamenConPC(conexion, preguntas, respuestas) {
  const modelo = await obtenerModeloIAPC(conexion);
  return calificarExamenLocal(preguntas, respuestas, null, {
    origenIA: "de la PC",
    evaluarRespuesta: async (pregunta, respuesta, maximo) => {
      const evaluacion = await evaluarRespuestaConPC(
        conexion,
        { ...pregunta, pregunta: JSON.stringify(pregunta) },
        respuesta,
        [],
        modelo,
      );
      return {
        puntos: evaluacion.puntuacion / 10 * maximo,
        feedback: [evaluacion.feedback, evaluacion.deficiencias].filter(Boolean).join(" "),
      };
    },
  });
}
