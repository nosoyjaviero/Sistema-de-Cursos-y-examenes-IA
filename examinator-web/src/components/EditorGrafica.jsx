import { useState } from "react";
import { generarTikz } from "../utils/graficas";
import GraficaTikz from "./GraficaTikz";

const inicial = {
  expresion: "x^2", xmin: "-5", xmax: "5", ymin: "-5", ymax: "5",
  dominioMin: "-5", dominioMax: "5", puntos: "", verticales: "", horizontales: "",
};

function leerLista(texto) {
  return texto.trim() ? texto.split(",").map((valor) => valor.trim()) : [];
}

function prepararDatos(datos) {
  const puntos = datos.puntos.trim() ? datos.puntos.split("\n").map((linea) => {
    const campos = linea.split(",").map((valor) => valor.trim().toLowerCase());
    if (campos.length !== 3 || !["abierto", "cerrado"].includes(campos[2])) {
      throw new Error("Cada punto debe escribirse como x,y,abierto o x,y,cerrado.");
    }
    return { x: campos[0], y: campos[1], abierto: campos[2] === "abierto" };
  }) : [];
  return { ...datos, puntos, verticales: leerLista(datos.verticales), horizontales: leerLista(datos.horizontales) };
}

export default function EditorGrafica({ onInsertar }) {
  const [datos, setDatos] = useState(inicial);
  let codigo = "";
  let error = "";
  try {
    codigo = generarTikz(prepararDatos(datos));
  } catch (fallo) {
    error = fallo.message;
  }
  const campo = (nombre, etiqueta) => <label key={nombre}>{etiqueta}
    <input type="number" step="any" value={datos[nombre]}
      onChange={(evento) => setDatos((actual) => ({ ...actual, [nombre]: evento.target.value }))} />
  </label>;
  return (
    <details style={{ margin: "1rem 0" }}>
      <summary>📈 Editor de funciones y gráficas PGFPlots</summary>
      <p>Usa x, pi, e, +, -, *, /, ^ y funciones como sin, cos, tan, sqrt, abs, ln y log10.
        Los ángulos están en radianes. Indica los puntos e intersecciones manualmente.</p>
      <label>Función f(x)
        <input value={datos.expresion} onChange={(evento) => setDatos((actual) => ({ ...actual, expresion: evento.target.value }))} />
      </label>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem" }}>
        {campo("xmin", "Eje x mínimo")}{campo("xmax", "Eje x máximo")}
        {campo("ymin", "Eje y mínimo")}{campo("ymax", "Eje y máximo")}
        {campo("dominioMin", "Dominio desde")}{campo("dominioMax", "Dominio hasta")}
      </div>
      <p>El dominio y los ejes son finitos en la vista. Para extremos abiertos o cerrados, agrega puntos manuales.</p>
      <label>Puntos: uno por línea, por ejemplo <code>1,2,abierto</code>
        <textarea value={datos.puntos} onChange={(evento) => setDatos((actual) => ({ ...actual, puntos: evento.target.value }))} />
      </label>
      <label>Asíntotas verticales (x, separadas por comas)
        <input value={datos.verticales} onChange={(evento) => setDatos((actual) => ({ ...actual, verticales: evento.target.value }))} />
      </label>
      <label>Asíntotas horizontales (y, separadas por comas)
        <input value={datos.horizontales} onChange={(evento) => setDatos((actual) => ({ ...actual, horizontales: evento.target.value }))} />
      </label>
      {error ? <p role="alert">{error}</p> : <GraficaTikz codigo={codigo} />}
      <button type="button" disabled={Boolean(error)} onClick={() => onInsertar(codigo)}>
        Insertar gráfica en el editor seleccionado
      </button>
      <p>La vista admite el formato PGFPlots generado aquí, no todos los comandos TikZ.</p>
    </details>
  );
}
