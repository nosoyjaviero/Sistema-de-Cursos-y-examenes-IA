import { normalizarRutaBusqueda } from "./busquedaPestana.js";

export const obtenerRutaPadreCarpeta = (ruta, separador = "/") =>
  normalizarRutaBusqueda(ruta).split("/").slice(0, -1).join(separador);
