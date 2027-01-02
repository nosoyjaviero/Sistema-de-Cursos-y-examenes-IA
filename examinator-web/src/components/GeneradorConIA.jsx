import { useCallback, useEffect, useState } from "react";
import { conexionIAPC } from "../utils/conexionIAPC.js";
import { cantidadesGenerables, serializarPreguntasGeneradas } from "../utils/materialPractica.js";
import { conSegundoPlano } from "../utils/segundoPlano.js";
import SelectorMaterialPractica from "./SelectorMaterialPractica.jsx";

const estiloCampo = {
  width: "100%",
  boxSizing: "border-box",
  padding: "0.5rem",
  borderRadius: "6px",
  border: "1px solid #374151",
  background: "#1f2937",
  color: "#e2e8f0",
};

export default function GeneradorConIA({
  apiUrl,
  esAndroid,
  servidorIAPC,
  tokenCuenta,
  config,
  generarInstrucciones,
  nombre,
  notas,
  carpetaInicial,
  listarCarpeta,
  leerMaterial,
  onGenerado,
  onConfigurar,
}) {
  const [conexion, setConexion] = useState({ estado: "probando", detalle: "" });
  const [modelos, setModelos] = useState([]);
  const [modelo, setModelo] = useState("");
  const [rutas, setRutas] = useState([]);
  const [selectorAbierto, setSelectorAbierto] = useState(false);
  const [adjuntos, setAdjuntos] = useState([]);
  const [textoPegado, setTextoPegado] = useState("");
  const [dificultad, setDificultad] = useState("media");
  const [estado, setEstado] = useState("");
  const [ocupado, setOcupado] = useState(false);

  // El servidor solo acepta la sesión de la cuenta, igual que la sincronización.
  const conectar = useCallback(
    () =>
      conexionIAPC(
        esAndroid,
        apiUrl,
        servidorIAPC && { ...servidorIAPC, token: tokenCuenta || servidorIAPC.token },
      ),
    [apiUrl, esAndroid, servidorIAPC, tokenCuenta],
  );

  const probarConexion = useCallback(async () => {
    setConexion({ estado: "probando", detalle: "" });
    try {
      const { url, headers } = conectar();
      const respuesta = await fetch(`${url}/api/ollama/modelos`, {
        headers,
        signal: AbortSignal.timeout(8000),
      });
      const datos = await respuesta.json();
      if (!respuesta.ok || !datos.success) {
        throw new Error(datos.detail || datos.mensaje || `Error HTTP ${respuesta.status}`);
      }
      if (!datos.modelos.length) throw new Error("Ollama no tiene modelos instalados.");
      setModelos(datos.modelos.map((item) => item.nombre));
      setConexion({ estado: "lista", detalle: "" });
    } catch (error) {
      const detalle = ["TypeError", "TimeoutError"].includes(error.name)
        ? "No se pudo conectar con la PC. Comprueba que Examinator esté abierto y que estés en la misma red."
        : error.message;
      setConexion({ estado: "error", detalle });
    }
  }, [conectar]);

  useEffect(() => {
    probarConexion();
  }, [probarConexion]);

  const elegirArchivos = async (event) => {
    const archivos = Array.from(event.target.files || []);
    event.target.value = "";
    setEstado("");
    for (const archivo of archivos) {
      try {
        let texto;
        if (/\.pdf$/i.test(archivo.name)) {
          const { url, headers } = conectar();
          const formulario = new FormData();
          // El servidor exige la extensión en minúsculas.
          formulario.append("file", archivo, archivo.name.replace(/\.pdf$/i, ".pdf"));
          const respuesta = await fetch(`${url}/api/extraer-texto-simple`, {
            method: "POST",
            headers,
            body: formulario,
          });
          const datos = await respuesta.json();
          if (!respuesta.ok) throw new Error(datos.detail || `Error HTTP ${respuesta.status}`);
          texto = datos.texto;
        } else if (/\.(txt|md)$/i.test(archivo.name)) {
          texto = await archivo.text();
        } else {
          throw new Error("solo se admiten PDF, TXT o MD.");
        }
        if (!texto?.trim()) throw new Error("no contiene texto legible.");
        setAdjuntos((previos) => [
          ...previos.filter((item) => item.nombre !== archivo.name),
          { nombre: archivo.name, texto },
        ]);
      } catch (error) {
        setEstado(`${archivo.name}: ${error.message}`);
      }
    }
  };

  const generar = async () => {
    const cantidades = cantidadesGenerables(config);
    const total = Object.values(cantidades).reduce((suma, cantidad) => suma + cantidad, 0);
    if (!total) {
      setEstado("Indica arriba cuántas preguntas quieres (opción múltiple, V/F, huecos, cortas, abiertas o casos).");
      return;
    }
    setOcupado(true);
    try {
      setEstado("Leyendo el material...");
      const { contenido, errores } = rutas.length
        ? await leerMaterial(rutas)
        : { contenido: "", errores: [] };
      if (errores.length) throw new Error(errores.join(" "));
      const material = [
        contenido,
        ...adjuntos.map((item) => `=== ${item.nombre} ===\n${item.texto}`),
        textoPegado,
      ]
        .filter((parte) => parte.trim())
        .join("\n\n");
      if (!material) throw new Error("Adjunta un archivo, elige uno de Examinator o pega el texto.");

      setEstado(`Generando ${total} preguntas por bloques en la PC. Puede tardar bastante; no cierres esta ventana.`);
      const { url, headers } = conectar();
      const respuesta = await conSegundoPlano(() => fetch(`${url}/api/generar_con_prompt_chatgpt`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({
          material,
          dificultad,
          modelo: modelo || undefined,
          cantidades_por_tipo: cantidades,
          total_preguntas: total,
          prompt: generarInstrucciones(true),
        }),
      }));
      const datos = await respuesta.json();
      if (!respuesta.ok) throw new Error(datos.detail || `Error HTTP ${respuesta.status}`);
      if (!datos.preguntas?.length) throw new Error("La IA no devolvió preguntas válidas.");
      if (datos.preguntas.length !== total) {
        throw new Error(`La IA generó ${datos.preguntas.length} de ${total} preguntas. No se guardó una práctica incompleta; revisa el material o intenta con otro modelo.`);
      }
      setEstado(`Guardando ${datos.preguntas.length} de ${total} preguntas...`);
      await onGenerado(
        serializarPreguntasGeneradas(datos.preguntas, nombre.trim() || datos.nombre_practica),
      );
      setEstado("");
    } catch (error) {
      setEstado(
        error instanceof TypeError
          ? "Se perdió la conexión con la PC durante la generación."
          : `No se pudo generar: ${error.message}`,
      );
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="config-section" style={{ marginBottom: "1.5rem" }}>
      <h3 style={{ color: "#e2e8f0" }}>
        {esAndroid ? "🖥️ Generar con la IA de mi PC" : "⚡ Generar con mi GPU (Ollama)"}
      </h3>

      {conexion.estado === "probando" && <p className="config-hint">Comprobando la conexión...</p>}
      {conexion.estado === "error" && (
        <div>
          <p className="config-hint" role="alert">{conexion.detalle}</p>
          <button type="button" className="btn-secondary" onClick={probarConexion}>Reintentar</button>{" "}
          {esAndroid && (
            <button type="button" className="btn-primary" onClick={onConfigurar}>
              Configurar conexión con la PC
            </button>
          )}
        </div>
      )}
      {conexion.estado === "lista" && (
        <label style={{ display: "block" }}>
          ✅ {esAndroid ? "PC conectada. " : ""}Modelo
          <select value={modelo} onChange={(e) => setModelo(e.target.value)} style={estiloCampo}>
            <option value="">Modelo activo</option>
            {modelos.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
      )}

      <div style={{ marginTop: "0.75rem" }}>
        <div>Archivos y notas de Examinator</div>
        <button type="button" className="btn-secondary" onClick={() => setSelectorAbierto(true)}>
          📁 Seleccionar archivos y notas
        </button>{" "}
        <span aria-live="polite">{rutas.length} seleccionados</span>
      </div>
      {selectorAbierto && (
        <SelectorMaterialPractica
          carpetaInicial={carpetaInicial}
          listarCarpeta={listarCarpeta}
          notas={notas}
          seleccionados={rutas}
          onChange={setRutas}
          onClose={() => setSelectorAbierto(false)}
        />
      )}

      <label style={{ display: "block", marginTop: "0.75rem" }}>
        Adjuntar desde este dispositivo (PDF, TXT, MD)
        <input type="file" multiple accept=".pdf,.txt,.md" onChange={elegirArchivos} style={estiloCampo} />
      </label>
      {adjuntos.map((item) => (
        <p key={item.nombre} className="config-hint">
          📎 {item.nombre} ({item.texto.length.toLocaleString()} caracteres){" "}
          <button
            type="button"
            onClick={() => setAdjuntos((previos) => previos.filter((otro) => otro !== item))}
          >
            Quitar
          </button>
        </p>
      ))}

      <textarea
        value={textoPegado}
        onChange={(e) => setTextoPegado(e.target.value)}
        rows={3}
        placeholder="O pega aquí el texto de estudio"
        style={{ ...estiloCampo, marginTop: "0.75rem" }}
      />

      <label style={{ display: "block", marginTop: "0.75rem" }}>
        Dificultad
        <select value={dificultad} onChange={(e) => setDificultad(e.target.value)} style={estiloCampo}>
          <option value="facil">Fácil</option>
          <option value="media">Media</option>
          <option value="dificil">Difícil</option>
        </select>
      </label>

      <p className="config-hint">
        Se respetan los tipos, cantidades y formatos elegidos arriba. La IA analiza el material por bloques
        y evita preguntas repetidas; una práctica solo se guarda cuando completa todas las cantidades.
      </p>
      {estado && <p role="status" className="config-hint">{estado}</p>}
      <button
        type="button"
        className="btn-primary"
        style={{ width: "100%", padding: "0.85rem", marginTop: "0.75rem" }}
        disabled={ocupado || conexion.estado !== "lista"}
        onClick={generar}
      >
        {ocupado ? "Generando..." : "🤖 Generar práctica"}
      </button>
    </div>
  );
}
