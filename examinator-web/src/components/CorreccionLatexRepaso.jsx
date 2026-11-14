import { useEffect, useState } from "react";
import { renderMixedContentPreview } from "../utils/renderMixedContent";
import { ejercicioRequiereCorreccionLatex } from "../utils/correccionesLatex";

const copiarTexto = async (texto) => {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(texto);
    return;
  }
  const area = document.createElement("textarea");
  area.value = texto;
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  const copiado = document.execCommand("copy");
  document.body.removeChild(area);
  if (!copiado) throw new Error("El navegador no pudo copiar el texto.");
};

const limpiarJson = (texto) =>
  texto
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");

const mostrarLatex = (contenido) => {
  if (typeof contenido !== "string" || !contenido.trim()) return null;
  if (!/[\\=^_{}]|\n/.test(contenido)) {
    return <span style={{ whiteSpace: "pre-wrap" }}>{contenido}</span>;
  }
  return renderMixedContentPreview(`$$\n${contenido}\n$$`);
};

export default function CorreccionLatexRepaso({
  item,
  contexto,
  onSaveEvaluation,
  onEvaluation,
}) {
  const [respuestaLatex, setRespuestaLatex] = useState("");
  const [jsonPegado, setJsonPegado] = useState("");
  const [evaluacion, setEvaluacion] = useState(null);
  const [imagen, setImagen] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState("");
  const [historialLocal, setHistorialLocal] = useState(
    Array.isArray(item?.historial_correcciones_latex)
      ? item.historial_correcciones_latex
      : [],
  );
  const historial = historialLocal;
  const historialRespuestas = Array.isArray(item?.historial_respuestas)
    ? item.historial_respuestas
    : [];
  const solucionOriginal =
    item?.respuesta_correcta ||
    item?.respuesta_esperada ||
    item?.respuesta_modelo ||
    "";
  const primerIntento =
    item?.respuesta_usuario_inicial ||
    historialRespuestas.find((intento) => intento.respuesta)?.respuesta ||
    item?.respuesta_usuario ||
    "";
  const pista =
    item?.contexto_pista ||
    historialRespuestas.find((intento) => intento.feedback)?.feedback ||
    item?.feedback ||
    "Revisa el paso donde se originó el error y justifica cada transformación.";
  useEffect(
    () => () => {
      if (imagen) URL.revokeObjectURL(imagen);
    },
    [imagen],
  );

  if (!ejercicioRequiereCorreccionLatex(item)) return null;

  const promptTranscripcion = `Transcribe fielmente la solución manuscrita de la imagen adjunta a código LaTeX. Conserva todos los pasos, operaciones, unidades, símbolos, texto y su orden; no corrijas, completes ni resuelvas nada. Si algo es ilegible, escribe \\text{[ilegible]}. Usa saltos de línea para separar cada paso y, cuando corresponda, \\begin{aligned}...\\end{aligned} con cada renglón separado por \\\\. Devuelve únicamente el código LaTeX, sin Markdown ni bloques de código.`;

  const promptEvaluacion = `Actúa como docente experto en la materia del ejercicio. Califica el razonamiento completo; acepta métodos equivalentes y no penalices diferencias de notación si son correctas. Compara este intento con los anteriores: indica explícitamente qué mejoró, qué empeoró y qué sigue faltando. No modifiques la solución esperada original.

ENUNCIADO:
${item?.pregunta || ""}

PISTA / ERROR INICIAL:
${pista}

PRIMERA RESPUESTA GUARDADA:
${primerIntento || "(No se encontró una respuesta inicial guardada.)"}

SOLUCIÓN ESPERADA ORIGINAL (solo como referencia, no la sobrescribas):
${solucionOriginal || "(No hay solución esperada guardada en el resultado.)"}

HISTORIAL DE CORRECCIONES ANTERIORES:
${historial.length ? JSON.stringify(historial, null, 2) : "(Primer intento de corrección.)"}

RESPUESTA ACTUAL DEL ESTUDIANTE EN LATEX:
${respuestaLatex}

Devuelve únicamente JSON válido, sin Markdown ni bloques de código. Escapa cada barra invertida de LaTeX como \\\\ dentro de las cadenas JSON. Todas las soluciones y correcciones deben usar saltos de línea legibles: separa pasos en renglones y utiliza \\\\begin{aligned}...\\\\end{aligned} (o \\\\begin{gathered}...\\\\end{gathered}) con los renglones separados por \\\\\\\\. No escribas el procedimiento como una sola línea. Usa este formato:
{
  "puntos": 0,
  "puntos_maximos": 100,
  "correcto": false,
  "feedback": "Resumen claro del resultado",
  "errores": [{"paso_estudiante": "Paso exacto", "problema": "Qué falla o falta", "correccion_latex": "Corrección en LaTeX"}],
  "solucion_anotada_latex": "Procedimiento del estudiante con fragmentos incorrectos en \\\\textcolor{red}{...}, correctos en \\\\textcolor{green}{...} y pasos faltantes en \\\\colorbox{yellow}{...}; muestra al lado las correcciones.",
  "solucion_correcta_latex": "Solución correcta completa, paso a paso, en LaTeX multilínea",
  "teoria_repaso": [{"concepto": "Concepto", "explicacion": "Teoría breve", "formula_latex": "Fórmula en LaTeX", "como_aplicarla": "Aplicación al ejercicio"}],
  "comparacion_historial": "Qué mejoró y qué empeoró respecto de los intentos anteriores"
}`;

  const copiarPrompt = async (texto, mensajeExito) => {
    try {
      await copiarTexto(texto);
      setMensaje(mensajeExito);
    } catch (error) {
      console.error("No se pudo copiar el prompt de corrección:", error);
      setMensaje(error.message || "No se pudo copiar el prompt.");
    }
  };

  const guardarEvaluacion = async () => {
    try {
      const resultado = JSON.parse(limpiarJson(jsonPegado));
      const puntos = Number(
        resultado.puntos ?? resultado.puntuacion ?? resultado.puntos_obtenidos,
      );
      const maximo = Number(
        resultado.puntos_maximos ?? resultado.maximo ?? 100,
      );
      if (
        !Number.isFinite(puntos) ||
        !Number.isFinite(maximo) ||
        typeof resultado.feedback !== "string"
      ) {
        throw new Error(
          "El JSON debe incluir puntos, puntos_maximos y feedback.",
        );
      }
      if (puntos < 0 || maximo <= 0 || puntos > maximo) {
        throw new Error("La puntuación del JSON está fuera de rango.");
      }
      const normalizada = {
        ...resultado,
        correcto:
          typeof resultado.correcto === "boolean"
            ? resultado.correcto
            : typeof resultado.correcta === "boolean"
              ? resultado.correcta
              : puntos / maximo >= 0.7,
        puntos,
        puntos_obtenidos: puntos,
        puntos_maximos: maximo,
      };
      const intento = {
        fecha: new Date().toISOString(),
        contexto,
        respuesta_latex: respuestaLatex,
        puntuacion: puntos,
        puntos_maximos: maximo,
        correcta: normalizada.correcto,
        feedback: normalizada.feedback,
        errores: normalizada.errores || [],
        solucion_anotada_latex: normalizada.solucion_anotada_latex || "",
        solucion_correcta_latex: normalizada.solucion_correcta_latex || "",
        teoria_repaso: normalizada.teoria_repaso || [],
        comparacion_historial: normalizada.comparacion_historial || "",
        evaluacion: normalizada,
      };
      setGuardando(true);
      const intentoGuardado = await onSaveEvaluation(item, intento);
      setHistorialLocal((actual) => [...actual, intentoGuardado || intento]);
      setEvaluacion(intento);
      onEvaluation?.(respuestaLatex, normalizada);
      setMensaje(
        "Respuesta y corrección guardadas en el archivo original. Confirma ahora la revisión para aplicar la repetición espaciada.",
      );
    } catch (error) {
      console.error("No se pudo guardar la corrección LaTeX:", error);
      setMensaje(error.message || "No se pudo guardar la evaluación.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <details
      open
      style={{
        margin: "1rem 0",
        padding: "1rem",
        border: "1px solid rgba(139, 92, 246, 0.45)",
        borderRadius: "12px",
        background: "rgba(15, 23, 42, 0.72)",
      }}
    >
      <summary style={{ cursor: "pointer", fontWeight: 700, color: "#c4b5fd" }}>
        ✍️ Resolver a mano, transcribir y corregir con LaTeX
      </summary>
      <div style={{ display: "grid", gap: "0.8rem", marginTop: "1rem" }}>
        <div style={{ color: "#e2e8f0", whiteSpace: "pre-wrap" }}>
          <strong>💡 Pista del intento original:</strong> {pista}
        </div>
        {primerIntento && (
          <div style={{ color: "#cbd5e1", whiteSpace: "pre-wrap" }}>
            <strong>Tu respuesta guardada inicialmente:</strong> {primerIntento}
          </div>
        )}
        <details>
          <summary style={{ cursor: "pointer" }}>
            Ver la solución esperada original
          </summary>
          <div style={{ padding: "0.75rem", overflowX: "auto" }}>
            {solucionOriginal ? (
              mostrarLatex(solucionOriginal)
            ) : (
              <span>No hay solución esperada en el resultado original.</span>
            )}
          </div>
        </details>
        {historial.length > 0 && (
          <details>
            <summary style={{ cursor: "pointer" }}>
              Historial de correcciones ({historial.length})
            </summary>
            <div style={{ display: "grid", gap: "0.75rem", padding: "0.75rem 0" }}>
              {historial.map((intento, index) => (
                <article
                  key={`${intento.fecha || "intento"}-${index}`}
                  style={{
                    padding: "0.75rem",
                    borderRadius: "8px",
                    background: "rgba(2, 6, 23, 0.55)",
                    overflowX: "auto",
                  }}
                >
                  <strong>
                    Intento {index + 1}
                    {intento.fecha
                      ? ` — ${new Date(intento.fecha).toLocaleString()}`
                      : ""}
                    {" — "}
                    {intento.puntuacion}/{intento.puntos_maximos}
                  </strong>
                  <div style={{ marginTop: "0.4rem" }}>
                    {intento.feedback}
                  </div>
                  <div style={{ marginTop: "0.4rem" }}>
                    {mostrarLatex(intento.respuesta_latex)}
                  </div>
                  {intento.comparacion_historial && (
                    <div style={{ whiteSpace: "pre-wrap", marginTop: "0.4rem" }}>
                      <strong>Mejoras y retrocesos:</strong>{" "}
                      {intento.comparacion_historial}
                    </div>
                  )}
                  {intento.solucion_anotada_latex && (
                    <div style={{ marginTop: "0.4rem" }}>
                      <strong>Corrección anotada</strong>
                      <div>{mostrarLatex(intento.solucion_anotada_latex)}</div>
                    </div>
                  )}
                </article>
              ))}
            </div>
          </details>
        )}

        <label style={{ display: "grid", gap: "0.4rem" }}>
          Foto de tu procedimiento manuscrito (adjúntala manualmente al chat)
          <input
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(event) => {
              const archivo = event.target.files?.[0];
              if (!archivo) return;
              setImagen((actual) => {
                if (actual) URL.revokeObjectURL(actual);
                return URL.createObjectURL(archivo);
              });
            }}
          />
        </label>
        {imagen && (
          <img
            src={imagen}
            alt="Vista previa de la solución manuscrita"
            style={{
              maxWidth: "100%",
              maxHeight: "320px",
              objectFit: "contain",
              borderRadius: "8px",
            }}
          />
        )}
        <button
          type="button"
          onClick={() =>
            copiarPrompt(
              promptTranscripcion,
              "Prompt de transcripción copiado. Adjunta la foto al chat y pega aquí el LaTeX que te devuelva.",
            )
          }
        >
          📋 Copiar prompt para transcribir la foto
        </button>
        <details>
          <summary style={{ cursor: "pointer" }}>
            Ver prompt de transcripción
          </summary>
          <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {promptTranscripcion}
          </pre>
        </details>

        <label style={{ display: "grid", gap: "0.4rem" }}>
          Respuesta transcrita en LaTeX
          <textarea
            value={respuestaLatex}
            onChange={(event) => setRespuestaLatex(event.target.value)}
            rows={7}
            placeholder="Pega aquí tu procedimiento en LaTeX..."
            style={{
              width: "100%",
              boxSizing: "border-box",
              fontFamily: "monospace",
              whiteSpace: "pre-wrap",
            }}
          />
        </label>
        {respuestaLatex && (
          <div
            style={{
              padding: "0.75rem",
              overflowX: "auto",
              whiteSpace: "pre-wrap",
              background: "rgba(2, 6, 23, 0.55)",
              borderRadius: "8px",
            }}
          >
            <strong>Vista previa de tu procedimiento</strong>
            <div style={{ marginTop: "0.5rem" }}>
              {mostrarLatex(respuestaLatex)}
            </div>
          </div>
        )}

        <button
          type="button"
          disabled={!respuestaLatex.trim()}
          onClick={() =>
            copiarPrompt(
              promptEvaluacion,
              "Prompt de evaluación copiado. Pégalo en el chat y devuelve el JSON de corrección.",
            )
          }
        >
          📋 Copiar prompt de calificación y comparación
        </button>
        <details>
          <summary style={{ cursor: "pointer" }}>
            Ver prompt de calificación
          </summary>
          <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {promptEvaluacion}
          </pre>
        </details>
        <label style={{ display: "grid", gap: "0.4rem" }}>
          JSON de calificación y correcciones
          <textarea
            value={jsonPegado}
            onChange={(event) => setJsonPegado(event.target.value)}
            rows={7}
            placeholder='Pega el JSON devuelto por ChatGPT, sin cambiar los campos...'
            style={{
              width: "100%",
              boxSizing: "border-box",
              fontFamily: "monospace",
              whiteSpace: "pre-wrap",
            }}
          />
        </label>
        <button
          type="button"
          disabled={!respuestaLatex.trim() || !jsonPegado.trim() || guardando}
          onClick={guardarEvaluacion}
        >
          {guardando ? "Guardando..." : "💾 Guardar corrección y calificar"}
        </button>
        {mensaje && (
          <div role="status" style={{ color: "#cbd5e1" }}>
            {mensaje}
          </div>
        )}

        {evaluacion && (
          <section
            style={{
              display: "grid",
              gap: "0.75rem",
              padding: "1rem",
              border: `1px solid ${evaluacion.correcta ? "#22c55e" : "#f59e0b"}`,
              borderRadius: "8px",
            }}
          >
            <h4 style={{ margin: 0 }}>
              {evaluacion.correcta ? "✅" : "🛠️"} Resultado:{" "}
              {evaluacion.puntuacion}/{evaluacion.puntos_maximos} —{" "}
              {evaluacion.correcta ? "Correcto" : "Necesita corrección"}
            </h4>
            <div style={{ whiteSpace: "pre-wrap" }}>{evaluacion.feedback}</div>
            {evaluacion.comparacion_historial && (
              <div style={{ whiteSpace: "pre-wrap" }}>
                <strong>Comparación con intentos anteriores:</strong>{" "}
                {evaluacion.comparacion_historial}
              </div>
            )}
            {Array.isArray(evaluacion.errores) &&
              evaluacion.errores.map((error, index) => (
                <div key={`${index}-${error.problema}`} style={{ padding: "0.5rem" }}>
                  <strong>Qué falló o faltó:</strong> {error.problema}
                  {error.paso_estudiante && (
                    <div style={{ overflowX: "auto", marginTop: "0.35rem" }}>
                      <strong>Paso:</strong>{" "}
                      {mostrarLatex(error.paso_estudiante)}
                    </div>
                  )}
                  {error.correccion_latex && (
                    <div style={{ overflowX: "auto", marginTop: "0.35rem" }}>
                      <strong>Corrección:</strong>{" "}
                      {mostrarLatex(error.correccion_latex)}
                    </div>
                  )}
                </div>
              ))}
            {evaluacion.solucion_anotada_latex && (
              <div style={{ overflowX: "auto" }}>
                <h4>Corrección anotada</h4>
                {mostrarLatex(evaluacion.solucion_anotada_latex)}
              </div>
            )}
            {evaluacion.solucion_correcta_latex && (
              <div style={{ overflowX: "auto" }}>
                <h4>Solución correcta de este intento</h4>
                {mostrarLatex(evaluacion.solucion_correcta_latex)}
              </div>
            )}
            {Array.isArray(evaluacion.teoria_repaso) &&
              evaluacion.teoria_repaso.map((teoria, index) => (
                <div key={`${index}-${teoria.concepto}`}>
                  <strong>Repaso: {teoria.concepto}</strong>
                  <div style={{ whiteSpace: "pre-wrap" }}>
                    {teoria.explicacion}
                  </div>
                  {teoria.formula_latex && mostrarLatex(teoria.formula_latex)}
                  {teoria.como_aplicarla && (
                    <div style={{ whiteSpace: "pre-wrap" }}>
                      {teoria.como_aplicarla}
                    </div>
                  )}
                </div>
              ))}
          </section>
        )}
      </div>
    </details>
  );
}
