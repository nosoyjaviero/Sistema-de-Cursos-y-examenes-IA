import test from "node:test";
import assert from "node:assert/strict";
import { leerPgfplots } from "./graficasPgfplots.js";

const codigo = String.raw`\begin{tikzpicture}
\begin{axis}[
width=16cm,height=9.2cm,xmin=-9.2,xmax=9.3,ymin=-3.4,ymax=7.3,
axis lines=middle,xlabel={$x$},ylabel={$y$},grid=both,minor tick num=4,
major grid style={gray!35},minor grid style={gray!15},xtick={-9,-8,...,9},
ytick={-3,-2,...,7},tick label style={font=\small},axis line style={->},clip=false
]
% Rama izquierda: recta
\addplot[black,very thick,domain=-8:-5,samples=100] {-3*x-18};
\addplot[black,very thick] coordinates {(-5,-3) (-4,-3)};
\addplot[black,very thick,smooth] coordinates {
(-4,-3) (-3.5,-2.7) (-3,-2.1) (-2.5,-1.3) (-2,0)
(-1.7,1) (-1.4,2.7) (-1.2,4.5) (-1.08,6.4)};
\draw[->,black,very thick] (axis cs:-1.08,6.1)--(axis cs:-1.04,6.55);
\addplot[purple,dashed,thick] coordinates {(-1,-3.4) (-1,7.2)};
\addplot[brown,dashed,thick] coordinates {(-9.2,3) (9.2,3)};
\addplot[black,very thick,smooth] coordinates {
(0,0) (0.5,0.8) (1,1.3) (1.5,1.55) (2,1.6) (2.5,1.45)
(3,1) (3.4,0) (3.7,-1) (4,-2) (4.4,-1.9) (4.7,-1.7)
(5,-1.5) (5.3,-1.1) (5.6,-0.4) (5.8,0.5) (6,2)
(6.3,2.55) (7,2.8) (8,2.92) (9,2.98)};
\addplot[only marks,mark=*,mark size=2.5pt] coordinates {(-6,0) (-2,0) (0,0)};
\addplot[only marks,mark=*,mark size=2.5pt] coordinates {(4,-2)};
\addplot[only marks,mark=o,mark size=2.5pt,mark options={fill=white,draw=black}] coordinates {(5,-1.5)};
\addplot[only marks,mark=*,mark size=2.5pt] coordinates {(5,2)};
\draw[->,black,very thick] (axis cs:8.7,2.97)--(axis cs:9.1,2.98);
\end{axis}
\end{tikzpicture}`;

test("interpreta los trazos, asíntotas, puntos y flechas de la gráfica", () => {
  const grafica = leerPgfplots(codigo);
  assert.deepEqual([grafica.xmin, grafica.xmax, grafica.ymin, grafica.ymax], [-9.2, 9.3, -3.4, 7.3]);
  assert.deepEqual([grafica.xticks.length, grafica.yticks.length, grafica.minor], [19, 11, 4]);
  assert.equal(grafica.trazos.length, 12);
  assert.deepEqual(grafica.trazos[0].puntos[0], { x: -8, y: 6 });
  assert.equal(grafica.trazos[2].smooth, true);
  assert.equal(grafica.trazos[3].flecha, true);
  assert.equal(grafica.trazos[4].color, "#800080");
  assert.equal(grafica.trazos[5].dashed, true);
  assert.deepEqual(grafica.trazos[9].puntos, [{ x: 5, y: -1.5 }]);
  assert.equal(grafica.trazos[9].abierto, true);
  assert.deepEqual(grafica.trazos[10].puntos, [{ x: 5, y: 2 }]);
  assert.equal(grafica.trazos[10].abierto, false);
});

test("rechaza opciones, comandos y coordenadas que no puede representar", () => {
  for (const cambiado of [
    codigo.replace("grid=both", "grid=invalid"),
    codigo.replace("\\end{axis}", "\\input{archivo}\n\\end{axis}"),
    codigo.replace("(-5,-3) (-4,-3)", "(-5,-3) basura (-4,-3)"),
    codigo.replace("xtick={-9,-8,...,9}", "xtick={-9,-9,...,9}"),
    codigo.replace("-3*x-18", "sin(x)"),
  ]) assert.throws(() => leerPgfplots(cambiado));
});
