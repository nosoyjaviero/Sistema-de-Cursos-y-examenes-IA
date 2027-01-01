const normalizarRutaImagen = (ruta) => {
  const normalizada = String(ruta ?? "").trim().replace(/\\/g, "/");
  const indiceExtracciones = normalizada.lastIndexOf("extracciones/");
  if (indiceExtracciones >= 0) {
    return normalizada.slice(indiceExtracciones);
  }
  return normalizada
    .replace(/^[a-z][a-z\d+.-]*:\/\/[^/]+/i, "")
    .replace(/^\/+/, "");
};

export const obtenerFuenteImagenPregunta = (imagen) => {
  if (typeof imagen === "string") return imagen;
  return imagen?.url || imagen?.data || imagen?.base64 || "";
};

export const obtenerImagenesPregunta = (pregunta) => {
  const candidatas = [
    ...(Array.isArray(pregunta?.metadata?.imagenes)
      ? pregunta.metadata.imagenes
      : []),
    ...(Array.isArray(pregunta?.imagenes) ? pregunta.imagenes : []),
    pregunta?.metadata?.imagen_general,
    pregunta?.metadata?.imagen,
    pregunta?.metadata?.imagen_url,
    pregunta?.metadata?.imagen_archivo,
    pregunta?.imagen,
    pregunta?.imagen_url,
    pregunta?.imagen_archivo,
  ];
  const imagenes = [];
  const fuentes = new Set();
  for (const candidata of candidatas) {
    if (!candidata) continue;
    const fuente = obtenerFuenteImagenPregunta(candidata);
    if (!fuente || fuentes.has(fuente)) continue;
    fuentes.add(fuente);
    imagenes.push(candidata);
  }
  return imagenes;
};

export const anexarImagenGeneralPreguntas = (preguntas, imagen) =>
  preguntas.map((pregunta) => ({
    ...pregunta,
    metadata: {
      ...(pregunta.metadata || {}),
      imagen_general: imagen,
    },
  }));

export const anexarImagenesPregunta = (pregunta, nuevasImagenes = []) => {
  const existentes = obtenerImagenesPregunta(pregunta);
  const fuentes = new Set(
    existentes.map(obtenerFuenteImagenPregunta).filter(Boolean),
  );
  const agregadas = nuevasImagenes.filter((imagen) => {
    const fuente = obtenerFuenteImagenPregunta(imagen);
    if (!fuente || fuentes.has(fuente)) return false;
    fuentes.add(fuente);
    return true;
  });
  return {
    ...pregunta,
    metadata: {
      ...(pregunta?.metadata || {}),
      imagenes: [...existentes, ...agregadas],
    },
  };
};

const esCampoImagen = (campo) => {
  const nombre = String(campo).toLocaleLowerCase();
  return (
    /(imagen|image|foto|picture)/.test(nombre) &&
    !/(prompt|instruccion|instruction|descripcion|description|texto|text|alt)/.test(
      nombre,
    )
  );
};

const CAMPOS_RUTA_IMAGEN = new Set([
  "archivo",
  "path",
  "ruta",
  "src",
  "uri",
  "url",
]);

const normalizarRutaArchivoImagen = (ruta) => {
  const normalizada = String(ruta ?? "").trim().replace(/\\/g, "/");
  const indiceExtracciones = normalizada.lastIndexOf("extracciones/");
  if (indiceExtracciones >= 0) {
    return normalizada
      .slice(indiceExtracciones + "extracciones/".length)
      .split(/[?#]/, 1)[0]
      .replace(/^\/+/, "");
  }
  const indiceApiImagen = normalizada.indexOf("/api/imagen/");
  if (indiceApiImagen >= 0) {
    return normalizada
      .slice(indiceApiImagen + "/api/imagen/".length)
      .split(/[?#]/, 1)[0]
      .replace(/^\/+/, "");
  }
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(normalizada)) return "";
  return normalizada
    .split(/[?#]/, 1)[0]
    .replace(/^\/+/, "");
};

const normalizarCarpetaImagen = (carpeta) =>
  String(carpeta ?? "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .replace(/^extracciones\//i, "");

const mapearReferenciasImagen = (valor, transformar, contextoImagen = false) => {
  if (Array.isArray(valor)) {
    return valor.map((elemento) =>
      mapearReferenciasImagen(elemento, transformar, contextoImagen),
    );
  }
  if (!valor || typeof valor !== "object") return valor;

  return Object.fromEntries(
    Object.entries(valor).map(([clave, contenido]) => {
      const claveImagen = esCampoImagen(clave);
      const enContextoImagen = contextoImagen || claveImagen;
      const esReferencia =
        claveImagen ||
        (contextoImagen &&
          CAMPOS_RUTA_IMAGEN.has(String(clave).toLocaleLowerCase()));
      return [
        clave,
        esReferencia && typeof contenido === "string"
          ? transformar(contenido)
          : mapearReferenciasImagen(contenido, transformar, enContextoImagen),
      ];
    }),
  );
};

export const obtenerRutasImagenesPractica = (practica) => {
  const rutas = new Set();
  mapearReferenciasImagen(practica, (referencia) => {
    const ruta = normalizarRutaArchivoImagen(referencia);
    if (ruta) rutas.add(ruta);
    return referencia;
  });
  return rutas;
};

export const moverImagenesPracticaOffline = (
  practica,
  carpetaOrigen,
  carpetaDestino,
  archivos = [],
  otrosItems = [],
) => {
  const origen = normalizarCarpetaImagen(carpetaOrigen);
  const destino = normalizarCarpetaImagen(carpetaDestino);
  const rutasMovidas = new Map();
  if (!origen || !destino || origen === destino) {
    return { practica, archivos, cantidad: 0 };
  }

  const practicaMovida = mapearReferenciasImagen(practica, (referencia) => {
    const normalizada = String(referencia).trim().replace(/\\/g, "/");
    const ruta = normalizarRutaArchivoImagen(normalizada);
    if (!ruta || !(ruta === origen || ruta.startsWith(`${origen}/`))) {
      return referencia;
    }

    const rutaNueva = `${destino}${ruta.slice(origen.length)}`;
    rutasMovidas.set(ruta, rutaNueva);
    const indiceExtracciones = normalizada.lastIndexOf("extracciones/");
    if (indiceExtracciones >= 0) {
      return `${normalizada.slice(0, indiceExtracciones + "extracciones/".length)}${rutaNueva}`;
    }
    const indiceApiImagen = normalizada.indexOf("/api/imagen/");
    if (indiceApiImagen >= 0) {
      return `${normalizada.slice(0, indiceApiImagen + "/api/imagen/".length)}${rutaNueva}`;
    }
    return rutaNueva;
  });

  const rutasEnUsoPorOtrosItems = new Set(
    otrosItems.flatMap((item) => [...obtenerRutasImagenesPractica(item)]),
  );
  const archivosMovidos = [];
  for (const archivo of archivos) {
    const rutaOriginal = normalizarRutaArchivoImagen(
      archivo?.ruta || archivo?.path,
    );
    const rutaNueva = rutasMovidas.get(rutaOriginal);
    if (!rutaNueva) {
      archivosMovidos.push(archivo);
      continue;
    }

    const archivoMovido = {
      ...archivo,
      ruta: rutaNueva,
      carpeta: rutaNueva.split("/").slice(0, -1).join("/"),
    };
    if (Object.prototype.hasOwnProperty.call(archivo, "path")) {
      archivoMovido.path = rutaNueva;
    }
    if (rutasEnUsoPorOtrosItems.has(rutaOriginal)) {
      archivosMovidos.push(archivo, archivoMovido);
    } else {
      archivosMovidos.push(archivoMovido);
    }
  }

  return {
    practica: practicaMovida,
    archivos: archivosMovidos,
    cantidad: rutasMovidas.size,
  };
};

export const eliminarImagenesPracticaNoReferenciadas = (
  archivos,
  practicaEliminada,
  otrosItems = [],
) => {
  const rutasObjetivo = obtenerRutasImagenesPractica(practicaEliminada);
  if (rutasObjetivo.size === 0) return archivos;

  const rutasEnUso = new Set(
    otrosItems.flatMap((item) => [...obtenerRutasImagenesPractica(item)]),
  );
  return archivos.filter((archivo) => {
    const ruta = normalizarRutaArchivoImagen(archivo?.ruta || archivo?.path);
    return !rutasObjetivo.has(ruta) || rutasEnUso.has(ruta);
  });
};

export const quitarReferenciaImagenPractica = (practica, rutaImagen) => {
  const rutaNormalizada = normalizarRutaImagen(rutaImagen);
  if (!rutaNormalizada) return practica;

  const limpiar = (valor, contextoImagen = false) => {
    if (Array.isArray(valor)) {
      return valor
        .filter(
          (elemento) =>
            !contextoImagen ||
            normalizarRutaImagen(
              obtenerFuenteImagenPregunta(elemento),
            ) !== rutaNormalizada,
        )
        .map((elemento) => limpiar(elemento, contextoImagen));
    }
    if (!valor || typeof valor !== "object") return valor;

    return Object.fromEntries(
      Object.entries(valor).flatMap(([clave, contenido]) => {
        const claveImagen = esCampoImagen(clave);
        const enContextoImagen = contextoImagen || claveImagen;
        const esReferencia =
          claveImagen ||
          (contextoImagen &&
            CAMPOS_RUTA_IMAGEN.has(String(clave).toLocaleLowerCase()));
        if (
          esReferencia &&
          typeof contenido === "string" &&
          normalizarRutaImagen(contenido) === rutaNormalizada
        ) {
          return [];
        }
        return [[clave, limpiar(contenido, enContextoImagen)]];
      }),
    );
  };

  return limpiar(practica);
};
