import { leerTikz, muestrearGrafica } from "../utils/graficas";
import { leerPgfplots } from "../utils/graficasPgfplots";

function GraficaPgfplots({ grafica }) {
  const { xmin, xmax, ymin, ymax, xticks, yticks, grid, minor, trazos } = grafica;
  const px = (x) => 45 + (x - xmin) / (xmax - xmin) * 520;
  const py = (y) => 330 - (y - ymin) / (ymax - ymin) * 300;
  const curva = (puntos) => {
    const coords = puntos.map(({ x, y }) => [px(x), py(y)]);
    return coords.slice(1).reduce((path, actual, i) => {
      const previo = coords[i];
      const antes = coords[i - 1] || previo;
      const despues = coords[i + 2] || actual;
      return `${path} C ${previo[0] + (actual[0] - antes[0]) / 6} ${previo[1] + (actual[1] - antes[1]) / 6}, ${actual[0] - (despues[0] - previo[0]) / 6} ${actual[1] - (despues[1] - previo[1]) / 6}, ${actual[0]} ${actual[1]}`;
    }, `M ${coords[0][0]} ${coords[0][1]}`);
  };
  const subdivisiones = (marcas, min, max) => {
    if (!minor || marcas.length < 2) return [];
    const paso = marcas[1] - marcas[0];
    if (paso <= 0 || !marcas.every((valor, i) => i === 0 || Math.abs(valor - marcas[i - 1] - paso) < 1e-8)) return [];
    const pequeno = paso / (minor + 1);
    const inicio = Math.ceil((min - marcas[0]) / pequeno);
    const fin = Math.floor((max - marcas[0]) / pequeno);
    if (fin - inicio > 1000) return [];
    return Array.from({ length: fin - inicio + 1 }, (_, i) => marcas[0] + (inicio + i) * pequeno)
      .filter((valor) => !marcas.some((marca) => Math.abs(marca - valor) < 1e-8));
  };
  return <figure style={{ margin: "1rem 0", maxWidth: 650 }}>
    <svg viewBox="0 0 600 360" role="img" aria-label="Gráfica PGFPlots aproximada"
      style={{ width: "100%", background: "#fff", borderRadius: 8 }}>
      <title>Gráfica PGFPlots aproximada</title>
      <rect x="45" y="30" width="520" height="300" fill="#fff" stroke="#64748b" />
      {grid === "both" && subdivisiones(xticks, xmin, xmax).map((x, i) => <line key={`mx${i}`} x1={px(x)} x2={px(x)} y1="30" y2="330" stroke="#ededed" />)}
      {grid === "both" && subdivisiones(yticks, ymin, ymax).map((y, i) => <line key={`my${i}`} x1="45" x2="565" y1={py(y)} y2={py(y)} stroke="#ededed" />)}
      {xticks.map((x, i) => <g key={`x${i}`} fontSize="10" fill="#334155">
        {grid !== "none" && <line x1={px(x)} x2={px(x)} y1="30" y2="330" stroke="#c0c0c0" />}
        <text x={px(x)} y="346" textAnchor="middle">{Number(x.toPrecision(4))}</text>
      </g>)}
      {yticks.map((y, i) => <g key={`y${i}`} fontSize="10" fill="#334155">
        {grid !== "none" && <line x1="45" x2="565" y1={py(y)} y2={py(y)} stroke="#c0c0c0" />}
        <text x="40" y={py(y) + 3} textAnchor="end">{Number(y.toPrecision(4))}</text>
      </g>)}
      {xmin <= 0 && xmax >= 0 && <line x1={px(0)} x2={px(0)} y1="30" y2="330" stroke="#334155" />}
      {ymin <= 0 && ymax >= 0 && <line x1="45" x2="565" y1={py(0)} y2={py(0)} stroke="#334155" />}
      {grafica.flechasEjes && xmin <= 0 && xmax >= 0 && <polygon points={`${px(0)},30 ${px(0) - 4},38 ${px(0) + 4},38`} fill="#334155" />}
      {grafica.flechasEjes && ymin <= 0 && ymax >= 0 && <polygon points={`565,${py(0)} 557,${py(0) - 4} 557,${py(0) + 4}`} fill="#334155" />}
      {grafica.xlabel && <text x="575" y={ymin <= 0 && ymax >= 0 ? py(0) + 4 : 330} fill="#334155" fontSize="13">x</text>}
      {grafica.ylabel && <text x={xmin <= 0 && xmax >= 0 ? px(0) + 6 : 45} y="20" fill="#334155" fontSize="13">y</text>}
      {trazos.map((trazo, i) => trazo.tipo === "puntos"
        ? <g key={i}>{trazo.puntos.map((p, j) => <circle key={j} cx={px(p.x)} cy={py(p.y)} r="4"
          fill={trazo.abierto ? "#fff" : trazo.color} stroke={trazo.color} strokeWidth="1.5">
          <title>{trazo.abierto ? "Punto abierto" : "Punto cerrado"} ({p.x}, {p.y})</title>
        </circle>)}</g>
        : <g key={i}>
          {trazo.smooth && trazo.puntos.length > 1
            ? <path d={curva(trazo.puntos)} fill="none" stroke={trazo.color} strokeWidth={trazo.ancho} strokeDasharray={trazo.dashed ? "6 4" : undefined} />
            : <polyline points={trazo.puntos.map(({ x, y }) => `${px(x)},${py(y)}`).join(" ")} fill="none" stroke={trazo.color} strokeWidth={trazo.ancho} strokeDasharray={trazo.dashed ? "6 4" : undefined} />}
          {trazo.flecha && trazo.puntos.length === 2 && (() => {
            const [a, b] = trazo.puntos;
            const angulo = Math.atan2(py(b.y) - py(a.y), px(b.x) - px(a.x));
            const x = px(b.x), y = py(b.y);
            return <polygon fill={trazo.color} points={`${x},${y} ${x - 9 * Math.cos(angulo - 0.4)},${y - 9 * Math.sin(angulo - 0.4)} ${x - 9 * Math.cos(angulo + 0.4)},${y - 9 * Math.sin(angulo + 0.4)}`} />;
          })()}
        </g>)}
    </svg>
    <figcaption>Vista aproximada de los trazos proporcionados; compara la gráfica con el original.</figcaption>
  </figure>;
}

export default function GraficaTikz({ codigo }) {
  let grafica;
  let segmentos;
  let graficaPgfplots;
  let errorPgfplots;
  try {
    grafica = leerTikz(codigo);
    segmentos = muestrearGrafica(grafica);
  } catch {
    try {
      graficaPgfplots = leerPgfplots(codigo);
    } catch (error) {
      errorPgfplots = error;
    }
  }
  if (errorPgfplots) return <div role="alert">
    <p>No se pudo representar esta gráfica TikZ: {errorPgfplots.message}</p>
    <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{codigo}</pre>
  </div>;
  if (graficaPgfplots) return <GraficaPgfplots grafica={graficaPgfplots} />;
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
