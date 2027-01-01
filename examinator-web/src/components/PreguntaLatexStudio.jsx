import { useEffect, useRef, useState } from "react";
import MathEditor from "./MathEditor";
import MathToolbar from "./MathToolbar";
import EjercicioTimer from "./EjercicioTimer";
import EditorGrafica from "./EditorGrafica";
import { renderMixedContent } from "../utils/renderMixedContent";
import {
  leerTranscripcionLatex,
  parsearJsonConLatex,
} from "../utils/normalizarLatex";

const materias = [
  "Matemáticas",
  "Física",
  "Química",
  "Biología",
  "Estadística",
  "Informática y programación",
  "Ingeniería",
  "Idiomas",
  "Historia y ciencias sociales",
  "Otra materia",
];

const plantillasPorMateria = {
  Matemáticas: [
    {
      nombre: "Desarrollo alineado",
      latex: "\\begin{aligned}\n#? &= #? \\\\\n#? &= #?\n\\end{aligned}",
    },
    { nombre: "Fracción", latex: "\\frac{#?}{#?}" },
    { nombre: "Integral", latex: "\\int_{#?}^{#?} #?\\,d#?" },
    {
      nombre: "Matriz",
      latex: "\\begin{pmatrix}a & b \\\\ c & d\\end{pmatrix}",
    },
  ],
  Física: [
    { nombre: "Vector", latex: "\\vec{#?}" },
    { nombre: "Segunda ley de Newton", latex: "\\sum \\vec{F} = m\\vec{a}" },
    {
      nombre: "Velocidad media",
      latex: "\\vec{v}_{\\text{media}} = \\frac{\\Delta \\vec{x}}{\\Delta t}",
    },
    { nombre: "Unidades SI", latex: "\\mathrm{m\\,s^{-1}}" },
  ],
  Química: [
    { nombre: "Ecuación química", latex: "\\ce{2H2 + O2 -> 2H2O}" },
    { nombre: "Ion", latex: "\\ce{SO4^{2-}}" },
    { nombre: "Concentración molar", latex: "c = \\frac{n}{V}\\;\\mathrm{mol\\,L^{-1}}" },
    { nombre: "Equilibrio", latex: "\\ce{aA + bB <=> cC + dD}" },
  ],
  Biología: [
    {
      nombre: "ADN",
      latex: "\\mathrm{ADN} \\longrightarrow \\mathrm{ARN} \\longrightarrow \\mathrm{proteína}",
    },
    { nombre: "Genotipo", latex: "\\mathrm{Aa} \\times \\mathrm{Aa}" },
  ],
  Estadística: [
    { nombre: "Media", latex: "\\bar{x} = \\frac{1}{n}\\sum_{i=1}^{n}x_i" },
    { nombre: "Probabilidad", latex: "P(A\\mid B) = \\frac{P(A\\cap B)}{P(B)}" },
    {
      nombre: "Desviación estándar",
      latex: "s = \\sqrt{\\frac{1}{n-1}\\sum_{i=1}^{n}(x_i-\\bar{x})^2}",
    },
  ],
  "Informática y programación": [
    { nombre: "Lógica", latex: "(p \\land q) \\Rightarrow r" },
    { nombre: "Complejidad", latex: "\\mathcal{O}(n\\log n)" },
    { nombre: "Conjunto", latex: "A = \\{x\\in\\mathbb{N}\\mid x < #?\\}" },
  ],
  Ingeniería: [
    { nombre: "Esfuerzo", latex: "\\sigma = \\frac{F}{A}" },
    { nombre: "Momento", latex: "\\vec{M} = \\vec{r}\\times\\vec{F}" },
    { nombre: "Circuito", latex: "V = IR" },
  ],
  Idiomas: [
    { nombre: "Texto", latex: "\\text{Escribe aquí el texto y su traducción.}" },
    { nombre: "Pronunciación", latex: "\\text{palabra} \\;\\rightarrow\\; /\\text{pronunciación}/" },
  ],
  "Historia y ciencias sociales": [
    {
      nombre: "Cronología",
      latex: "\\text{Año} \\;\\rightarrow\\; \\text{evento} \\;\\rightarrow\\; \\text{consecuencia}",
    },
    { nombre: "Causa y efecto", latex: "\\text{Causa} \\;\\Rightarrow\\; \\text{consecuencia}" },
  ],
  "Otra materia": [
    { nombre: "Texto y concepto", latex: "\\text{Concepto: definición y ejemplo.}" },
  ],
};

const copiarTexto = async (texto) => {
  await navigator.clipboard.writeText(texto);
};

function crearPromptCalificacion({ materia, pregunta, respuesta, solucion }) {
  return `Actúa como docente experto en ${materia}. Evalúa el procedimiento y la respuesta del estudiante con criterio matemático/científico; acepta métodos equivalentes y considera errores de notación sin penalizar si el razonamiento es correcto.

EJERCICIO:
${pregunta}

SOLUCIÓN ESPERADA / CRITERIOS:
${solucion}

RESPUESTA DEL ESTUDIANTE (LaTeX transcrito desde su escritura):
${respuesta}

Devuelve únicamente un objeto JSON válido, sin Markdown ni bloques de código. Escapa cada barra invertida de LaTeX como \\\\ dentro de las cadenas JSON. En los campos con procedimientos, separa cada paso en un renglón y usa un entorno alineado cuando corresponda; conserva y escapa correctamente los saltos de línea para que el LaTeX se pueda mostrar en varias líneas. Incluye todos estos campos:
{
  "puntuacion": 0,
  "maximo": 100,
  "correcta": false,
  "feedback": "Resumen de aciertos y errores",
  "errores": [
    {
      "paso_estudiante": "Copia exacta del paso incorrecto",
      "problema": "Qué está mal o qué falta",
      "correccion_latex": "Paso correcto en LaTeX"
    }
  ],
  "solucion_anotada_latex": "Reescribe el procedimiento del estudiante paso a paso. Marca los fragmentos equivocados con \\\\textcolor{red}{...}, los pasos correctos con \\\\textcolor{green}{...} y los pasos que faltaron con \\\\colorbox{yellow}{...}. Añade la corrección al lado en LaTeX.",
  "solucion_correcta_latex": "Procedimiento completo correcto en LaTeX, paso a paso y separado en renglones",
  "teoria_repaso": [
    {
      "concepto": "Nombre del concepto que debe repasar",
      "explicacion": "Explicación breve y precisa",
      "formula_latex": "Fórmula relevante en LaTeX",
      "como_aplicarla": "Cómo se aplica aquí"
    }
  ]
}`;
}

export default function PreguntaLatexStudio({
  carpeta,
  onClose,
  onSave,
}) {
  const preguntaEditorRef = useRef(null);
  const solucionEditorRef = useRef(null);
  const respuestaEditorRef = useRef(null);
  const canvasRef = useRef(null);
  const isDrawingRef = useRef(false);
  const activeEditorRef = useRef(null);
  const [materia, setMateria] = useState(materias[0]);
  const [titulo, setTitulo] = useState("");
  const [pregunta, setPregunta] = useState("");
  const [solucion, setSolucion] = useState("");
  const [imagenEjercicio, setImagenEjercicio] = useState(null);
  const [respuestaLatex, setRespuestaLatex] = useState("");
  const [evaluacionPegada, setEvaluacionPegada] = useState("");
  const [resultadoEvaluacion, setResultadoEvaluacion] = useState(null);
  const [transcripcionFoto, setTranscripcionFoto] = useState("");
  const [indicePlantilla, setIndicePlantilla] = useState(0);
  const [editorDestino, setEditorDestino] = useState("pregunta");
  const [mensaje, setMensaje] = useState("");
  const [guardando, setGuardando] = useState(false);
  const promptFoto = `Analiza la imagen adjunta y transcribe fielmente el ejercicio. No inventes ni corrijas el enunciado. Usa LaTeX válido para todas las expresiones, unidades, símbolos y tablas. Si algo es ilegible, marca \\text{[ilegible]}. Identifica la materia. Calcula también una solución esperada paso a paso y criterios de evaluación, comprobando el resultado. En el enunciado y la solución, conserva cada paso en su propio renglón; para desarrollos matemáticos usa \\begin{aligned}...\\end{aligned} o \\begin{gathered}...\\end{gathered} y separa los renglones con \\\\. Dentro de esos entornos no uses delimitadores $ ni \\(, \\), \\[ o \\]. Escribe los corchetes de intervalos literalmente y conserva si cada extremo es abierto o cerrado. Para espacio entre filas usa, por ejemplo, \\\\[8pt]. No uses enumerate ni comandos LaTeX fuera de los compatibles con KaTeX. Si hay una gráfica, indica que se necesita la imagen original y no inventes datos que no se puedan leer. Devuelve únicamente este JSON válido, sin Markdown. En las cadenas JSON, escribe cada barra invertida de LaTeX como doble barra invertida y escapa las comillas dobles internas como \\". Por ejemplo: {"pregunta_latex":"\\\\text{La \\"fracción\\"}","respuesta_esperada_latex":"\\\\frac{1}{3}"}:
{"materia":"${materia}","pregunta_latex":"Enunciado completo transcrito en LaTeX","respuesta_esperada_latex":"Solución esperada desarrollada paso a paso en LaTeX","explicacion":"Respuesta final y criterios de evaluación"}`;
  const promptTranscripcion = `Transcribe exactamente a código LaTeX la respuesta manuscrita de la imagen adjunta. Conserva el orden, las operaciones, unidades y pasos. No la corrijas ni la resuelvas. Si un símbolo no es legible, indícalo como \\text{[ilegible]}. Mantén cada paso en un renglón separado; usa \\begin{aligned}...\\end{aligned} cuando aplique y separa los renglones con \\\\. Devuelve únicamente el código LaTeX, sin Markdown ni bloques de código, para pegarlo directamente en el editor.`;

  useEffect(
    () => () => {
      if (imagenEjercicio) URL.revokeObjectURL(imagenEjercicio);
    },
    [imagenEjercicio],
  );

  const copiarPromptFoto = async () => {
    try {
      await copiarTexto(promptFoto);
      setMensaje("Prompt copiado. Adjunta la foto en ChatGPT, copia su JSON completo y pégalo aquí para cargar y mostrar el LaTeX.");
    } catch (error) {
      console.error("No se pudo copiar el prompt para la foto:", error);
      setMensaje("No se pudo copiar. Selecciona y copia manualmente las instrucciones.");
    }
  };

  const cargarTranscripcionFoto = () => {
    try {
      const datos = leerTranscripcionLatex(transcripcionFoto);
      setPregunta(datos.pregunta);
      setSolucion(datos.solucion);
      if (materias.includes(datos.materia)) setMateria(datos.materia);
      setTranscripcionFoto("");
      setMensaje(
        `Enunciado y solución cargados. Revisa la vista previa y edita si hace falta.${datos.explicacion ? ` Criterios: ${datos.explicacion}` : ""}`,
      );
    } catch (error) {
      console.error("No se pudo cargar la transcripción de la foto:", error);
      setMensaje(`No se pudo leer el JSON de la transcripción: ${error.message}`);
    }
  };

  const copiarPromptTranscripcion = async () => {
    try {
      await copiarTexto(promptTranscripcion);
      setMensaje("Prompt copiado. Descarga la pizarra y adjunta la imagen en ChatGPT.");
    } catch (error) {
      console.error("No se pudo copiar el prompt de transcripción:", error);
      setMensaje("No se pudo copiar el prompt de transcripción.");
    }
  };

  const exportarRespuesta = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement("a");
    link.download = "respuesta-manuscrita.png";
    link.href = canvas.toDataURL("image/png");
    link.click();
  };

  const comenzarTrazo = (event) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const context = canvas.getContext("2d");
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    context.beginPath();
    context.moveTo(
      (event.clientX - rect.left) * scaleX,
      (event.clientY - rect.top) * scaleY,
    );
    isDrawingRef.current = true;
    canvas.setPointerCapture(event.pointerId);
  };

  const continuarTrazo = (event) => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const context = canvas.getContext("2d");
    context.lineWidth = 3;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = "#111827";
    context.lineTo(
      (event.clientX - rect.left) * (canvas.width / rect.width),
      (event.clientY - rect.top) * (canvas.height / rect.height),
    );
    context.stroke();
  };

  const finalizarTrazo = () => {
    isDrawingRef.current = false;
  };

  const limpiarPizarra = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
  };

  const mostrarEvaluacion = () => {
    try {
      const limpio = evaluacionPegada
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "");
      const resultado = parsearJsonConLatex(limpio);
      if (
        typeof resultado.puntuacion !== "number" ||
        typeof resultado.feedback !== "string"
      ) {
        throw new Error("El JSON debe incluir puntuacion y feedback.");
      }
      setResultadoEvaluacion(resultado);
      setMensaje("");
    } catch (error) {
      console.error("No se pudo interpretar la evaluación:", error);
      setResultadoEvaluacion(null);
      setMensaje(`La respuesta debe ser el JSON solicitado; no se pudo mostrar: ${error.message}`);
    }
  };

  const plantillas = plantillasPorMateria[materia] || plantillasPorMateria["Otra materia"];
  const plantillaActual = plantillas[indicePlantilla] || plantillas[0];
  const insertarPlantilla = () => {
    const editores = {
      pregunta: preguntaEditorRef,
      solucion: solucionEditorRef,
      respuesta: respuestaEditorRef,
    };
    activeEditorRef.current = editores[editorDestino]?.current;
    activeEditorRef.current?.insertLatex(plantillaActual.latex);
  };

  const guardarPractica = async () => {
    if (!pregunta.trim() || !solucion.trim()) {
      setMensaje("Completa el enunciado y la solución esperada antes de guardar.");
      return;
    }
    setGuardando(true);
    setMensaje("");
    try {
      await onSave({
        materia,
        titulo: titulo.trim() || `${materia}: ejercicio propio`,
        pregunta: pregunta.trim(),
        solucion: solucion.trim(),
        respuesta: respuestaLatex.trim(),
        evaluacion: resultadoEvaluacion,
      });
      onClose();
    } catch (error) {
      console.error("Error guardando el ejercicio LaTeX:", error);
      setMensaje(error.message || "No se pudo guardar el ejercicio.");
    } finally {
      setGuardando(false);
    }
  };

  const evaluacionPrompt = crearPromptCalificacion({
    materia,
    pregunta,
    respuesta: respuestaLatex,
    solucion,
  });

  return (
    <div
      className="modal-overlay"
      onClick={onClose}
      role="presentation"
      style={{ zIndex: 10020 }}
    >
      <section
        className="modal-content"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pregunta-latex-titulo"
        onClick={(event) => event.stopPropagation()}
        style={{
          maxWidth: "1100px",
          width: "min(96vw, 1100px)",
          maxHeight: "92vh",
          overflowY: "auto",
          padding: "1.5rem",
        }}
      >
        <header
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "1rem",
          }}
        >
          <div>
            <h2 id="pregunta-latex-titulo" style={{ margin: 0 }}>
              🧮 Ejercicio propio con foto y LaTeX
            </h2>
            <p style={{ color: "#94a3b8", marginBottom: 0 }}>
              Editor de Flashcards, pizarra manuscrita y flujo de ChatGPT sin
              necesidad de API key.
            </p>
          </div>
          <button type="button" className="btn-close" onClick={onClose}>
            ✕
          </button>
        </header>

        <div
          style={{
            margin: "1rem 0",
            padding: "0.8rem 1rem",
            background: "rgba(59, 130, 246, 0.1)",
            borderRadius: "8px",
            color: "#bfdbfe",
          }}
        >
          📁 Se guardará en: <strong>{carpeta || "Selecciona una carpeta de curso"}</strong>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
            gap: "1rem",
          }}
        >
          <label>
            Materia
            <select
              value={materia}
              onChange={(event) => {
                setMateria(event.target.value);
                setIndicePlantilla(0);
              }}
              style={{ display: "block", width: "100%", marginTop: "0.4rem" }}
            >
              {materias.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
          <label>
            Título del ejercicio
            <input
              value={titulo}
              onChange={(event) => setTitulo(event.target.value)}
              placeholder="Ej. Derivadas: regla de la cadena"
              style={{ display: "block", width: "100%", marginTop: "0.4rem" }}
            />
          </label>
        </div>

        <section style={{ marginTop: "1.25rem" }}>
          <h3>1. Foto del ejercicio y transcripción</h3>
          <input
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) setImagenEjercicio(URL.createObjectURL(file));
            }}
          />
          {imagenEjercicio && (
            <div style={{ marginTop: "0.75rem" }}>
              <img
                src={imagenEjercicio}
                alt="Foto del ejercicio"
                style={{ maxWidth: "100%", maxHeight: "260px" }}
              />
            </div>
          )}
          <button
            type="button"
            onClick={copiarPromptFoto}
            style={{ marginTop: "0.75rem" }}
          >
            📋 Copiar instrucciones para transcribir la foto en ChatGPT
          </button>
          <details style={{ marginTop: "0.5rem" }}>
            <summary style={{ cursor: "pointer" }}>
              Ver prompt para copiar manualmente
            </summary>
            <pre style={{ whiteSpace: "pre-wrap" }}>{promptFoto}</pre>
          </details>
          <p style={{ color: "#94a3b8" }}>
            Adjunta la foto en ChatGPT y pega su JSON aquí. Usa “Cargar transcripción” para
            transferirla a los campos LaTeX y ver las fórmulas. La foto seleccionada aquí
            solo sirve como referencia y no se guarda en la práctica; una descripción en
            texto tampoco reproduce la gráfica.
          </p>
          <textarea
            value={transcripcionFoto}
            onChange={(event) => setTranscripcionFoto(event.target.value)}
            rows={5}
            placeholder="Pega aquí el JSON con pregunta_latex y respuesta_esperada_latex que devolvió ChatGPT..."
            style={{ display: "block", width: "100%", marginTop: "0.5rem" }}
          />
          <button
            type="button"
            onClick={cargarTranscripcionFoto}
            disabled={!transcripcionFoto.trim()}
            style={{ marginTop: "0.5rem" }}
          >
            Cargar transcripción y mostrar LaTeX
          </button>
          {pregunta && solucion && (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
                gap: "1rem",
                marginTop: "1rem",
              }}
            >
              <section
                className="latex-preview"
                aria-label="Vista previa cargada del enunciado"
                style={{ minWidth: 0, overflowX: "auto" }}
              >
                <h4>Enunciado cargado</h4>
                {renderMixedContent(pregunta)}
              </section>
              <section
                className="latex-preview"
                aria-label="Vista previa cargada de la solución esperada"
                style={{ minWidth: 0, overflowX: "auto" }}
              >
                <h4>Solución esperada cargada</h4>
                {renderMixedContent(solucion)}
              </section>
            </div>
          )}
        </section>

        <section style={{ marginTop: "1.25rem" }}>
          <h3>2. Escribe o pega LaTeX con el mismo editor de Flashcards</h3>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: "0.75rem",
              alignItems: "end",
              marginBottom: "0.75rem",
            }}
          >
            <label>
              Plantillas de {materia}
              <select
                value={indicePlantilla}
                onChange={(event) =>
                  setIndicePlantilla(Number(event.target.value))
                }
                style={{ display: "block", width: "100%", marginTop: "0.4rem" }}
              >
                {plantillas.map((plantilla, index) => (
                  <option key={plantilla.nombre} value={index}>
                    {plantilla.nombre}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Insertar en
              <select
                value={editorDestino}
                onChange={(event) => setEditorDestino(event.target.value)}
                style={{ display: "block", width: "100%", marginTop: "0.4rem" }}
              >
                <option value="pregunta">Enunciado</option>
                <option value="solucion">Solución esperada</option>
                <option value="respuesta">Mi respuesta</option>
              </select>
            </label>
            <button type="button" onClick={insertarPlantilla}>
              Insertar plantilla
            </button>
          </div>
          <pre
            style={{
              overflowX: "auto",
              padding: "0.75rem",
              borderRadius: "8px",
              background: "rgba(15, 23, 42, 0.75)",
              color: "#bfdbfe",
              whiteSpace: "pre-wrap",
            }}
          >
            {plantillaActual.latex}
          </pre>
          <EditorGrafica onInsertar={(codigo) => {
            const actualizar = {
              pregunta: setPregunta,
              solucion: setSolucion,
              respuesta: setRespuestaLatex,
            }[editorDestino];
            actualizar((actual) => `${actual}${actual ? "\n\n" : ""}${codigo}`);
            setResultadoEvaluacion(null);
          }} />
          <div className="latex-preview" aria-label={`Vista previa de ${materia}`}>
            {renderMixedContent(plantillaActual.latex)}
          </div>
          <div style={{ maxHeight: "230px", overflowY: "auto" }}>
            <MathToolbar
              onInsertTemplate={(latex) => {
                const editores = {
                  pregunta: preguntaEditorRef,
                  solucion: solucionEditorRef,
                  respuesta: respuestaEditorRef,
                };
                editores[editorDestino]?.current?.insertLatex(latex);
              }}
            />
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
              gap: "1rem",
              marginTop: "1rem",
            }}
          >
            <div>
              <label htmlFor="latex-enunciado">Enunciado (LaTeX)</label>
              <div onFocus={() => (activeEditorRef.current = preguntaEditorRef.current)}>
                <MathEditor
                  ref={preguntaEditorRef}
                  value={pregunta}
                  onChange={(value) => {
                    setPregunta(value);
                    setResultadoEvaluacion(null);
                  }}
                  initialMode="codigo"
                  placeholder="Pega aquí el enunciado convertido por ChatGPT..."
                />
              </div>
              {pregunta && (
                <div className="latex-preview" aria-label="Vista previa del enunciado">
                  {renderMixedContent(pregunta)}
                </div>
              )}
            </div>
            <div>
              <label htmlFor="latex-solucion">Solución esperada (LaTeX)</label>
              <div onFocus={() => (activeEditorRef.current = solucionEditorRef.current)}>
                <MathEditor
                  ref={solucionEditorRef}
                  value={solucion}
                  onChange={(value) => {
                    setSolucion(value);
                    setResultadoEvaluacion(null);
                  }}
                  initialMode="codigo"
                  placeholder="Pega la solución paso a paso y los criterios..."
                />
              </div>
              {solucion && (
                <div className="latex-preview" aria-label="Vista previa de la solución">
                  {renderMixedContent(solucion)}
                </div>
              )}
            </div>
          </div>
        </section>

        <section style={{ marginTop: "1.5rem" }}>
          <h3>3. Resuélvelo con lápiz y transcribe tu escritura</h3>
          <EjercicioTimer
            contador="Ejercicio individual"
            autoStart={false}
          />
          <canvas
            ref={canvasRef}
            width={1200}
            height={420}
            aria-label="Pizarra para escribir la respuesta"
            onPointerDown={comenzarTrazo}
            onPointerMove={continuarTrazo}
            onPointerUp={finalizarTrazo}
            onPointerCancel={finalizarTrazo}
            style={{
              display: "block",
              width: "100%",
              height: "260px",
              background: "white",
              borderRadius: "8px",
              border: "1px solid #64748b",
              touchAction: "none",
              cursor: "crosshair",
            }}
          />
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", margin: "0.75rem 0" }}>
            <button type="button" onClick={limpiarPizarra}>🧹 Limpiar pizarra</button>
            <button type="button" onClick={exportarRespuesta}>⬇️ Descargar respuesta manuscrita</button>
            <button type="button" onClick={copiarPromptTranscripcion}>📋 Copiar prompt para pasar escritura a LaTeX</button>
          </div>
          <details style={{ marginBottom: "0.75rem" }}>
            <summary style={{ cursor: "pointer" }}>
              Ver prompt para copiar manualmente
            </summary>
            <pre style={{ whiteSpace: "pre-wrap" }}>
              {promptTranscripcion}
            </pre>
          </details>
          <p style={{ color: "#94a3b8" }}>
            Adjunta la imagen descargada en ChatGPT y pega el LaTeX que devuelva.
            El editor abre en modo código y muestra la vista previa debajo.
          </p>
          <div
            onFocus={() => (activeEditorRef.current = respuestaEditorRef.current)}
          >
            <MathEditor
              ref={respuestaEditorRef}
              value={respuestaLatex}
              onChange={(value) => {
                setRespuestaLatex(value);
                setResultadoEvaluacion(null);
              }}
              initialMode="codigo"
              placeholder="La respuesta manuscrita convertida a LaTeX..."
            />
          </div>
          {respuestaLatex && (
            <div className="latex-preview" aria-label="Vista previa de tu respuesta">
              {renderMixedContent(respuestaLatex)}
            </div>
          )}
        </section>

        <section style={{ marginTop: "1.5rem" }}>
          <h3>4. Pídele a ChatGPT que califique tu solución</h3>
          <button
            type="button"
            onClick={async () => {
              try {
                await copiarTexto(evaluacionPrompt);
                setMensaje("Prompt de evaluación copiado. Pégalo en ChatGPT y devuelve el JSON aquí.");
              } catch (error) {
                console.error("No se pudo copiar el prompt de evaluación:", error);
                setMensaje("No se pudo copiar el prompt de evaluación.");
              }
            }}
            disabled={!pregunta || !respuestaLatex || !solucion}
          >
            📋 Copiar prompt de corrección detallada
          </button>
          <details style={{ marginTop: "0.5rem" }}>
            <summary style={{ cursor: "pointer" }}>
              Ver prompt completo para copiar manualmente
            </summary>
            <pre style={{ whiteSpace: "pre-wrap" }}>{evaluacionPrompt}</pre>
          </details>
          <textarea
            value={evaluacionPegada}
            onChange={(event) => {
              setEvaluacionPegada(event.target.value);
              setResultadoEvaluacion(null);
            }}
            rows={5}
            placeholder="Pega aquí el JSON de evaluación que devuelva ChatGPT..."
            style={{ display: "block", width: "100%", marginTop: "0.75rem" }}
          />
          <button
            type="button"
            onClick={mostrarEvaluacion}
            disabled={!evaluacionPegada.trim()}
          >
            Ver calificación
          </button>
          {resultadoEvaluacion && (
            <div
              role="status"
              style={{
                marginTop: "0.75rem",
                padding: "1rem",
                borderRadius: "8px",
                background: "rgba(34, 197, 94, 0.12)",
              }}
            >
              {typeof resultadoEvaluacion.puntuacion === "number" && (
                <strong>
                  {resultadoEvaluacion.puntuacion}/
                  {resultadoEvaluacion.maximo || 100} puntos
                </strong>
              )}
              <p style={{ whiteSpace: "pre-wrap" }}>
                {renderMixedContent(resultadoEvaluacion.feedback)}
              </p>
              {Array.isArray(resultadoEvaluacion.errores) &&
                resultadoEvaluacion.errores.length > 0 && (
                  <div>
                    <h4 style={{ color: "#fca5a5" }}>
                      Errores y pasos que faltaron
                    </h4>
                    {resultadoEvaluacion.errores.map((error, index) => (
                      <article
                        key={`${error.paso_estudiante || "error"}-${index}`}
                        style={{
                          margin: "0.75rem 0",
                          padding: "0.75rem",
                          borderLeft: "4px solid #ef4444",
                          background: "rgba(239, 68, 68, 0.1)",
                          borderRadius: "6px",
                        }}
                      >
                        {error.paso_estudiante && (
                          <div style={{ color: "#fca5a5" }}>
                            <strong>Tu paso:</strong>{" "}
                            {renderMixedContent(error.paso_estudiante)}
                          </div>
                        )}
                        <p style={{ whiteSpace: "pre-wrap" }}>
                          {renderMixedContent(error.problema)}
                        </p>
                        {error.correccion_latex && (
                          <div>
                            <strong>Corrección:</strong>
                            {renderMixedContent(error.correccion_latex)}
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              {resultadoEvaluacion.solucion_anotada_latex && (
                <div>
                  <h4>Tu procedimiento anotado</h4>
                  <p style={{ color: "#94a3b8" }}>
                    Rojo: error; verde: correcto; resaltado amarillo: paso faltante.
                  </p>
                  {renderMixedContent(resultadoEvaluacion.solucion_anotada_latex)}
                </div>
              )}
              {resultadoEvaluacion.solucion_correcta_latex && (
                <div>
                  <h4>Procedimiento correcto paso a paso</h4>
                  {renderMixedContent(resultadoEvaluacion.solucion_correcta_latex)}
                </div>
              )}
              {Array.isArray(resultadoEvaluacion.teoria_repaso) &&
                resultadoEvaluacion.teoria_repaso.length > 0 && (
                  <div>
                    <h4>Repaso de teoría</h4>
                    {resultadoEvaluacion.teoria_repaso.map((item, index) => (
                      <article
                        key={`${item.concepto || "teoria"}-${index}`}
                        style={{
                          margin: "0.75rem 0",
                          padding: "0.75rem",
                          borderLeft: "4px solid #38bdf8",
                          background: "rgba(56, 189, 248, 0.1)",
                          borderRadius: "6px",
                        }}
                      >
                        <strong>{item.concepto}</strong>
                        <p style={{ whiteSpace: "pre-wrap" }}>
                          {renderMixedContent(item.explicacion)}
                        </p>
                        {item.formula_latex &&
                          renderMixedContent(item.formula_latex)}
                        {item.como_aplicarla && (
                          <p style={{ whiteSpace: "pre-wrap" }}>
                            <strong>Aplicación:</strong>{" "}
                            {renderMixedContent(item.como_aplicarla)}
                          </p>
                        )}
                      </article>
                    ))}
                  </div>
              )}
            </div>
          )}
        </section>

        <div
          style={{
            position: "sticky",
            bottom: 0,
            zIndex: 2,
            display: "flex",
            justifyContent: "flex-end",
            marginTop: "1rem",
            padding: "1rem 0 0.25rem",
            background:
              "linear-gradient(180deg, rgba(15, 23, 42, 0), #0f172a 24%)",
          }}
        >
          <button
            type="button"
            onClick={guardarPractica}
            disabled={guardando || !pregunta.trim() || !solucion.trim()}
            style={{
              padding: "0.8rem 1.2rem",
              border: "1px solid rgba(34, 197, 94, 0.55)",
              borderRadius: "10px",
              background: "linear-gradient(135deg, #15803d, #166534)",
              color: "white",
              fontWeight: 700,
              cursor: guardando ? "wait" : "pointer",
            }}
          >
            {guardando
              ? "Guardando..."
              : resultadoEvaluacion
                ? "💾 Guardar ejercicio y calificación"
                : "💾 Guardar ejercicio"}
          </button>
        </div>

        {mensaje && (
          <p role="status" style={{ color: "#bfdbfe", marginTop: "1rem" }}>
            {mensaje}
          </p>
        )}
      </section>
    </div>
  );
}
