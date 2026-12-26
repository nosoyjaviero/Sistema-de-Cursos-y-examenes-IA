export const normalizarBusquedaPestana = (valor) =>
  String(valor ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase();

export const normalizarRutaBusqueda = (ruta) =>
  String(ruta ?? "").replace(/\\/g, "/").split("/").filter(Boolean).join("/");

export const estaEnCarpetaBusqueda = (ruta, base) => {
  const actual = normalizarRutaBusqueda(ruta);
  const carpeta = normalizarRutaBusqueda(base);
  return !carpeta || actual === carpeta || actual.startsWith(`${carpeta}/`);
};

export const contieneTextoBusqueda = (valor, consulta) => {
  const termino = normalizarBusquedaPestana(consulta).trim();
  if (!termino) return false;
  const contiene = (dato) => {
    if (typeof dato === "string") {
      return !dato.startsWith("data:") && normalizarBusquedaPestana(dato).includes(termino);
    }
    if (Array.isArray(dato)) return dato.some(contiene);
    if (dato && typeof dato === "object" && !(dato instanceof Blob)) {
      return Object.values(dato).some(contiene);
    }
    return false;
  };
  return contiene(valor);
};
