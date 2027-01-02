import { createElement } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";

const remarkPlugins = [remarkGfm, remarkMath];
const rehypePlugins = [rehypeKatex];

export default function MensajeChat({ texto }) {
  return createElement(ReactMarkdown, {
    children: texto,
    remarkPlugins,
    rehypePlugins,
    skipHtml: true,
  });
}
