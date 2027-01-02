const IDIOMAS = [
  ["ingles", "🇬🇧 Inglés"],
  ["frances", "🇫🇷 Francés"],
  ["aleman", "🇩🇪 Alemán"],
  ["italiano", "🇮🇹 Italiano"],
  ["portugues", "🇵🇹 Portugués"],
  ["japones", "🇯🇵 Japonés"],
  ["chino", "🇨🇳 Chino"],
  ["coreano", "🇰🇷 Coreano"],
  ["ruso", "🇷🇺 Ruso"],
  ["arabe", "🇸🇦 Árabe"],
];

const TIPOS_CASO = [
  ["descriptivo", "📖 Descriptivo"],
  ["analitico", "🔍 Analítico-Diagnóstico"],
  ["resolucion", "🎯 Resolución de Problemas"],
  ["decision", "⚖️ Decisión"],
  ["comparativo", "🔄 Comparativo"],
  ["predictivo", "🔮 Predictivo"],
  ["simulacion", "🎮 Simulación"],
  ["inverso", "🔙 Inverso"],
  ["fallo", "❌ Fallo o Desastre"],
  ["creativo", "💡 Creativo/Innovación"],
  ["etico", "⚡ Ético"],
  ["tecnico", "⚙️ Técnico-Operativo"],
];

// [tipo, opción, etiqueta, valor inicial, mínimo, máximo]
const AJUSTES = [
  ["reading_comprehension", "reading_comprehension_preguntas", "Comprensión lectora: preguntas", 3, 2],
  ["writing_short", "writing_short_preguntas", "Respuesta corta escrita: preguntas", 3, 2],
  ["writing_paraphrase", "writing_paraphrase_frases", "Parafraseo: frases", 3, 2],
  ["writing_correction", "writing_correction_frases", "Corrección de errores: frases", 3, 2],
  ["writing_transformation", "writing_transformation_frases", "Transformación: frases", 3, 2],
  ["writing_essay", "writing_essay_palabras", "Mini-ensayo: palabras", 100, 40],
  ["sentence_builder", "sentence_builder_oraciones", "Constructor de oraciones: oraciones", 5, 3, 10],
  ["formal_email", "formal_email_palabras", "Email formal: palabras", 100, 40],
  ["picture_description", "picture_description_oraciones", "Descripción de imagen: oraciones", 5, 3, 20],
  ["writing_short_libre", "writing_short_libre_preguntas", "Resp. corta libre: preguntas", 3, 2],
  ["writing_paraphrase_libre", "writing_paraphrase_libre_frases", "Parafraseo libre: frases", 3, 2],
  ["writing_correction_libre", "writing_correction_libre_frases", "Corrección libre: frases", 3, 2],
  ["writing_transformation_libre", "writing_transformation_libre_frases", "Transformación libre: frases", 3, 2],
];

const estiloPanel = {
  padding: "0.75rem",
  background: "rgba(168, 85, 247, 0.1)",
  border: "1px solid rgba(168, 85, 247, 0.3)",
  borderRadius: "8px",
  marginBottom: "0.75rem",
  color: "#e2e8f0",
  fontSize: "0.85rem",
};
const estiloFila = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "0.5rem 1rem",
  marginTop: "0.5rem",
};
const estiloCampo = {
  padding: "0.4rem",
  background: "#1f2937",
  border: "1px solid #374151",
  borderRadius: "6px",
  color: "#e2e8f0",
};

const Numero = ({ etiqueta, valor, min = 0, max, onChange }) => (
  <label>
    {etiqueta}{" "}
    <input
      type="number"
      min={min}
      max={max}
      value={valor}
      onChange={(e) => onChange(Number.parseInt(e.target.value, 10))}
      style={{ ...estiloCampo, width: "80px" }}
    />
  </label>
);

const Lista = ({ etiqueta, valor, opciones, onChange }) => (
  <label>
    {etiqueta}{" "}
    <select value={valor} onChange={(e) => onChange(e.target.value)} style={estiloCampo}>
      {opciones.map(([clave, texto]) => (
        <option key={clave} value={clave}>{texto}</option>
      ))}
    </select>
  </label>
);

export function ImagenesPorTipo({ tipos, preferencias, onPreferencia, imagenGeneral, setImagenGeneral }) {
  if (!tipos.length) return null;
  return (
    <div style={{ ...estiloPanel, background: "rgba(14, 165, 233, 0.08)", border: "1px solid rgba(14, 165, 233, 0.25)" }}>
      <h4 style={{ color: "#bae6fd", marginTop: 0 }}>Imágenes y prompts por tipo de práctica</h4>
      <p style={{ color: "#94a3b8" }}>Activa cada opción solo para los tipos donde la necesites.</p>
      <label style={{ display: "block", marginBottom: "1rem" }}>
        Imagen general para todas las preguntas
        <input
          type="file"
          accept="image/*"
          style={{ display: "block", marginTop: "0.5rem", maxWidth: "100%" }}
          onChange={(event) => {
            const archivo = event.target.files?.[0];
            if (archivo) setImagenGeneral(archivo);
            event.target.value = "";
          }}
        />
      </label>
      {imagenGeneral && (
        <div style={{ color: "#94a3b8", marginBottom: "1rem" }}>
          <span>{imagenGeneral.name} — aparecerá también en los repasos. </span>
          <button type="button" onClick={() => setImagenGeneral(null)}>Quitar selección</button>
        </div>
      )}
      {tipos.map(({ tipo, etiqueta, cantidad }) => (
        <div key={tipo} style={{ ...estiloFila, padding: "0.75rem", background: "rgba(15, 23, 42, 0.55)", borderRadius: "8px" }}>
          <strong style={{ flex: "1 1 190px" }}>{etiqueta} ({cantidad})</strong>
          {[["adjuntar", "Adjuntar imagen"], ["solicitar_prompt", "Pedir prompt a ChatGPT/Gemini"]].map(
            ([preferencia, texto]) => (
              <label key={preferencia} style={{ display: "flex", alignItems: "center", gap: "0.4rem", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={Boolean(preferencias?.[tipo]?.[preferencia])}
                  onChange={(e) => onPreferencia(tipo, preferencia, e.target.checked)}
                />
                {texto}
              </label>
            ),
          )}
        </div>
      ))}
    </div>
  );
}

/** Opciones de «Haz tus propias preguntas» que no están en la rejilla de la sesión. */
export function OpcionesExtraSesion({ config, setConfig, graficas, setGraficas }) {
  const cambiar = (clave, valor) => setConfig((actual) => ({ ...actual, [clave]: valor }));
  const limitar = (valor, min, porDefecto, max = Infinity) =>
    Math.min(max, Math.max(min, valor || porDefecto));
  const ajustes = AJUSTES.filter(([tipo]) => config[tipo] > 0);

  return (
    <>
      <div style={estiloPanel}>
        <strong>✍️ Comprensión Escrita</strong>
        <div style={estiloFila}>
          <Numero etiqueta="Cantidad" max={10} valor={config.reading_written || 0}
            onChange={(v) => cambiar("reading_written", limitar(v, 0, 0, 10))} />
          <Lista etiqueta="Idioma" opciones={IDIOMAS} valor={config.reading_written_lang || "ingles"}
            onChange={(v) => cambiar("reading_written_lang", v)} />
          {config.reading_written > 0 && (
            <Numero etiqueta="Preguntas" min={2} valor={config.reading_written_preguntas || 3}
              onChange={(v) => cambiar("reading_written_preguntas", limitar(v, 2, 3))} />
          )}
        </div>
      </div>

      <div style={estiloPanel}>
        <strong>🔬 Experimental: Estudio de Casos</strong>
        <div style={estiloFila}>
          <Numero etiqueta="Cantidad" max={10} valor={config.experimental_caso_descriptivo || 0}
            onChange={(v) => cambiar("experimental_caso_descriptivo", limitar(v, 0, 0, 10))} />
          {config.experimental_caso_descriptivo > 0 && (
            <Lista etiqueta="Tipo" opciones={TIPOS_CASO} valor={config.experimental_tipo_caso || "descriptivo"}
              onChange={(v) => cambiar("experimental_tipo_caso", v)} />
          )}
        </div>
      </div>

      {(ajustes.length > 0 || config.case_study > 0) && (
        <div style={estiloPanel}>
          <strong>⚙️ Ajustes de los tipos elegidos</strong>
          <div style={estiloFila}>
            {config.case_study > 0 && (
              <Lista etiqueta="Tipo de caso de estudio" opciones={TIPOS_CASO} valor={config.tipo_caso || "descriptivo"}
                onChange={(v) => cambiar("tipo_caso", v)} />
            )}
            {ajustes.map(([tipo, clave, etiqueta, porDefecto, min, max]) => (
              <Numero key={tipo} etiqueta={etiqueta} min={min} max={max} valor={config[clave] || porDefecto}
                onChange={(v) => cambiar(clave, limitar(v, min, porDefecto, max))} />
            ))}
          </div>
        </div>
      )}

      <label style={{ display: "block", color: "#e2e8f0", marginBottom: "0.75rem" }}>
        <input type="checkbox" checked={graficas} onChange={(e) => setGraficas(e.target.checked)} />
        {" "}Incluir una gráfica de funciones a partir de una imagen
      </label>
      {graficas && (
        <p className="config-hint">
          Adjunta la imagen al chat junto con las instrucciones. La vista admite una función explícita,
          puntos y asíntotas manuales; revisa la gráfica antes de practicar.
        </p>
      )}
    </>
  );
}
