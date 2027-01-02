import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import MensajeChat from "./MensajeChat.js";

test("muestra Markdown y fórmulas de la respuesta", () => {
  const texto = String.raw`---

### 1. ¿Qué es la fotosíntesis?

La **luz solar** convierte el **dióxido de carbono ($\text{CO}_2$)**.

$$
\text{CO}_2 + \text{H}_2\text{O} \rightarrow \text{O}_2
$$

* **Reactivos:** agua
* **Productos:** oxígeno

$$\text{Energía Solar} + 6\text{CO}_2 \rightarrow 6\text{O}_2$$`;
  const html = renderToStaticMarkup(createElement(MensajeChat, { texto }));
  assert.match(html, /<h3>1\. ¿Qué es la fotosíntesis\?<\/h3>/);
  assert.match(html, /<strong>luz solar<\/strong>/);
  assert.match(html, /<strong>dióxido de carbono \(<span class="katex">/);
  assert.match(html, /class="katex-display"/);
  assert.match(html, /<ul>/);
  assert.match(html, /<strong>Reactivos:<\/strong>/);
  assert.match(html, /Energía Solar/);
  assert.doesNotMatch(html, /\$\$/);
});

test("conserva código y texto sin ejecutar HTML ni interpretar fórmulas dentro del código", () => {
  const texto = '```js\nconst precio = "$5";\n```\n\nTexto normal\nsegunda línea\n\n<script>alert(1)</script>';
  const html = renderToStaticMarkup(createElement(MensajeChat, { texto }));
  assert.match(html, /<code class="language-js">/);
  assert.match(html, /const precio = &quot;\$5&quot;/);
  assert.match(html, /Texto normal\nsegunda línea/);
  assert.doesNotMatch(html, /<script|class="katex"/);
});
