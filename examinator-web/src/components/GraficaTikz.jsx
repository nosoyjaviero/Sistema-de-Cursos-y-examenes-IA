import { leerTikz, muestrearGrafica } from "../utils/graficas";

export default function GraficaTikz({ codigo }) {
  let grafica;
  let segmentos;
  try {
    grafica = leerTikz(codigo);
    segmentos = muestrearGrafica(grafica);
  } catch (error) {
    return <div role="alert">
      <p>No se pudo representar esta gráfica TikZ: {error.message}</p>
      <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{codigo}</pre>
    </div>;
  }
  const { xmin, xmax, ymin, ymax } = grafica;
  const px = (x) => 45 + (x - xmin) / (xmax - xmin) * 520;
  const py = (y) => 330 - (y - ymin) / (ymax - ymin) * 300;
  return (
    <figure style={{ margin: "1rem 0", maxWidth: 650 }}>
      <svg viewBox="0 0 600 360" role="img" aria-label={`Gráfica aproximada de ${grafica.expresion}`}
        style={{ width: "100%", background: "#fff", borderRadius: 8 }}>
        <title>Gráfica aproximada de {grafica.expresion}</title>
        <rect x="45" y="30" width="520" height="300" fill="#fff" stroke="#64748b" />
        {Array.from({ length: 6 }, (_, index) => {
          const x = xmin + (xmax - xmin) * index / 5;
          const y = ymin + (ymax - ymin) * index / 5;
          return <g key={index} fontSize="10" fill="#334155">
            <line x1={px(x)} x2={px(x)} y1="30" y2="330" stroke="#e2e8f0" />
            <line x1="45" x2="565" y1={py(y)} y2={py(y)} stroke="#e2e8f0" />
            <text x={px(x)} y="346" textAnchor="middle">{Number(x.toPrecision(4))}</text>
            <text x="40" y={py(y) + 3} textAnchor="end">{Number(y.toPrecision(4))}</text>
          </g>;
        })}
        {xmin <= 0 && xmax >= 0 && <line x1={px(0)} x2={px(0)} y1="30" y2="330" stroke="#334155" />}
        {ymin <= 0 && ymax >= 0 && <line x1="45" x2="565" y1={py(0)} y2={py(0)} stroke="#334155" />}
        {grafica.verticales.filter((x) => x >= xmin && x <= xmax).map((x, index) =>
          <line key={`v${index}`} x1={px(x)} x2={px(x)} y1="30" y2="330" stroke="#dc2626" strokeDasharray="6 4" />)}
        {grafica.horizontales.filter((y) => y >= ymin && y <= ymax).map((y, index) =>
          <line key={`h${index}`} x1="45" x2="565" y1={py(y)} y2={py(y)} stroke="#dc2626" strokeDasharray="6 4" />)}
        {segmentos.map((segmento, index) => <polyline key={index}
          points={segmento.map(({ x, y }) => `${px(x)},${py(y)}`).join(" ")}
          fill="none" stroke="#2563eb" strokeWidth="2" />)}
        {grafica.puntos.filter(({ x, y }) => x >= xmin && x <= xmax && y >= ymin && y <= ymax)
          .map((punto, index) => <circle key={index} cx={px(punto.x)} cy={py(punto.y)} r="5"
            fill={punto.abierto ? "#fff" : "#2563eb"} stroke="#2563eb" strokeWidth="2">
            <title>{punto.abierto ? "Punto abierto" : "Punto cerrado"} ({punto.x}, {punto.y})</title>
          </circle>)}
      </svg>
      <figcaption>
        Vista numérica aproximada; las asíntotas y puntos indicados son manuales.
        {!segmentos.length && " No se detectaron segmentos visibles de la función en estos límites."}
      </figcaption>
    </figure>
  );
}
