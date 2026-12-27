import { graficasEnJson } from "../utils/graficasPractica";
import { renderMixedContent } from "../utils/renderMixedContent";

export default function VistaGraficasPractica({ json }) {
  if (!json.trim()) return null;
  let graficas;
  try {
    graficas = graficasEnJson(json);
  } catch (error) {
    return <p role="status">No hay vista previa todavía: {error.message}</p>;
  }
  if (!graficas.length) return <p>No se encontró ningún bloque tikzpicture en los enunciados.</p>;
  return <section aria-label="Vista previa de gráficas">
    <h4>Vista previa de gráficas</h4>
    {graficas.map(({ indice, texto }) => <div key={indice}>
      <strong>Pregunta {indice + 1}</strong>
      {renderMixedContent(texto)}
    </div>)}
    <p>Comprueba la vista contra la imagen original antes de usarla.</p>
  </section>;
}
