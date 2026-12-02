import { renderMixedContent } from "../utils/renderMixedContent";

export default function ResultadoLatexEvaluacion({
  resultado,
  preguntaOriginal,
}) {
  const evaluacion = resultado?.evaluacion || resultado || {};
  const esLatex =
    preguntaOriginal?.metadata?.latex === true ||
    resultado?.metadata?.latex === true ||
    typeof preguntaOriginal?.pregunta_latex === "string" ||
    typeof resultado?.pregunta_latex === "string" ||
    Boolean(
      evaluacion.solucion_anotada_latex ||
        evaluacion.solucion_correcta_latex ||
        evaluacion.teoria_repaso?.length,
    );

  if (!esLatex) return null;

  const errores = Array.isArray(evaluacion.errores) ? evaluacion.errores : [];
  const teoria = Array.isArray(evaluacion.teoria_repaso)
    ? evaluacion.teoria_repaso
    : [];

  return (
    <section
      aria-label="Detalle de evaluación LaTeX"
      style={{
        marginTop: "1rem",
        padding: "1rem",
        border: "1px solid rgba(139, 92, 246, 0.35)",
        borderRadius: "10px",
        background: "rgba(139, 92, 246, 0.08)",
      }}
    >
      {errores.length > 0 && (
        <div>
          <h4 style={{ color: "#fca5a5", marginTop: 0 }}>
            Errores y correcciones
          </h4>
          {errores.map((error, index) => (
            <article
              key={`${error.paso_estudiante || "error"}-${index}`}
              style={{
                marginBottom: "0.75rem",
                padding: "0.75rem",
                borderLeft: "3px solid #ef4444",
                borderRadius: "6px",
                background: "rgba(239, 68, 68, 0.08)",
              }}
            >
              {error.paso_estudiante && (
                <div>
                  <strong>Tu paso:</strong>{" "}
                  {renderMixedContent(error.paso_estudiante)}
                </div>
              )}
              {error.problema && (
                <div style={{ marginTop: "0.35rem" }}>
                  <strong>Qué corregir:</strong>{" "}
                  {renderMixedContent(error.problema)}
                </div>
              )}
              {error.correccion_latex && (
                <div style={{ marginTop: "0.35rem" }}>
                  <strong>Corrección:</strong>{" "}
                  {renderMixedContent(error.correccion_latex)}
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {evaluacion.solucion_anotada_latex && (
        <div style={{ marginTop: errores.length ? "1rem" : 0 }}>
          <h4 style={{ marginBottom: "0.5rem" }}>Tu procedimiento anotado</h4>
          <p style={{ color: "#94a3b8", marginTop: 0 }}>
            Rojo: error; verde: correcto; amarillo: paso faltante.
          </p>
          {renderMixedContent(evaluacion.solucion_anotada_latex)}
        </div>
      )}

      {evaluacion.solucion_correcta_latex && (
        <div style={{ marginTop: "1rem" }}>
          <h4 style={{ marginBottom: "0.5rem" }}>
            Procedimiento detallado de la evaluación
          </h4>
          {renderMixedContent(evaluacion.solucion_correcta_latex)}
        </div>
      )}

      {teoria.length > 0 && (
        <div style={{ marginTop: "1rem" }}>
          <h4>Repaso de teoría</h4>
          {teoria.map((item, index) => (
            <article
              key={`${item.concepto || "concepto"}-${index}`}
              style={{ marginBottom: "0.75rem" }}
            >
              {item.concepto && <strong>{item.concepto}</strong>}
              {item.explicacion && (
                <div>{renderMixedContent(item.explicacion)}</div>
              )}
              {item.formula_latex &&
                renderMixedContent(item.formula_latex)}
              {item.como_aplicarla && (
                <div>
                  <strong>Aplicación:</strong>{" "}
                  {renderMixedContent(item.como_aplicarla)}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
