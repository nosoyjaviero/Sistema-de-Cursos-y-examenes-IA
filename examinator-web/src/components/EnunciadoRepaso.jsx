import { ejercicioRequiereCorreccionLatex } from "../utils/correccionesLatex";
import { contieneGraficaTikz } from "../utils/graficasPractica";
import { renderMixedContent } from "../utils/renderMixedContent";

export default function EnunciadoRepaso({ item }) {
  const pregunta = item?.pregunta;
  if (ejercicioRequiereCorreccionLatex(item) || contieneGraficaTikz(pregunta)) {
    return <div className="question-text" role="heading" aria-level={3}>
      {renderMixedContent(pregunta)}
    </div>;
  }
  return <h3 className="question-text">{pregunta}</h3>;
}
