import assert from "node:assert/strict";
import test from "node:test";
import {
  anexarImagenGeneralPreguntas,
  anexarImagenesPregunta,
  eliminarImagenesPracticaNoReferenciadas,
  moverImagenesPracticaOffline,
  obtenerImagenesPregunta,
  quitarReferenciaImagenPractica,
} from "./imagenesPractica.js";

test("shares a general image across all questions and preserves individual images in reviews", () => {
  const general = { url: "extracciones/curso/general.png" };
  const preguntas = anexarImagenGeneralPreguntas(
    [
      { tipo: "mcq", metadata: { imagen: { url: "extracciones/curso/individual.png" } } },
      { tipo: "cloze" },
    ],
    general,
  );
  const resultadoGuardado = JSON.parse(JSON.stringify({ preguntas }));

  for (const [indice, original] of resultadoGuardado.preguntas.entries()) {
    for (const tipoRepaso of ["aciertos", "errores"]) {
      const resultado = { tipo: original.tipo, tipoRepaso, metadata: {} };
      const repaso = anexarImagenesPregunta(
        { metadata: { ...original.metadata, ...resultado.metadata } },
        [...obtenerImagenesPregunta(resultado), ...obtenerImagenesPregunta(original)],
      );
      const fuentes = obtenerImagenesPregunta(repaso).map((imagen) => imagen.url);
      assert.equal(fuentes.filter((url) => url === general.url).length, 1);
      assert.equal(fuentes.includes("extracciones/curso/individual.png"), indice === 0);
    }
  }
});

test("removes shared image references without removing individual images", () => {
  const general = { url: "extracciones/curso/general.png" };
  const practica = {
    preguntas: anexarImagenGeneralPreguntas(
      [{ metadata: { imagen: { url: "extracciones/curso/individual.png" } } }, {}],
      general,
    ),
  };
  const actualizada = quitarReferenciaImagenPractica(practica, general.url);
  assert.deepEqual(obtenerImagenesPregunta(actualizada.preguntas[0]), [
    { url: "extracciones/curso/individual.png" },
  ]);
  assert.deepEqual(obtenerImagenesPregunta(actualizada.preguntas[1]), []);
});

test("removes an image from the question and saved review snapshots", () => {
  const ruta = "extracciones/curso/Preguntas/imagen.png";
  const practica = {
    preguntas: [
      {
        metadata: {
          imagen: {
            url: "extracciones\\curso\\Preguntas\\imagen.png",
            prompt_generador_imagen: "Ilustración para el ejercicio",
          },
        },
      },
    ],
    resultado: {
      resultados: [
        {
          metadata: {
            imagen: {
              url: "http://localhost:8000/extracciones/curso/Preguntas/imagen.png",
            },
          },
        },
      ],
    },
  };

  const actualizada = quitarReferenciaImagenPractica(practica, ruta);

  assert.deepEqual(actualizada.preguntas[0].metadata.imagen, {
    prompt_generador_imagen: "Ilustración para el ejercicio",
  });
  assert.deepEqual(actualizada.resultado.resultados[0].metadata.imagen, {});
});

test("appends multiple images to an individual question without replacing existing ones", () => {
  const pregunta = {
    metadata: {
      imagen: { url: "extracciones/curso/pregunta/primera.png" },
    },
  };
  const actualizada = anexarImagenesPregunta(pregunta, [
    { url: "extracciones/curso/pregunta/segunda.png" },
    { url: "extracciones/curso/pregunta/tercera.png" },
    { url: "extracciones/curso/pregunta/segunda.png" },
  ]);

  assert.deepEqual(
    obtenerImagenesPregunta(actualizada).map((imagen) => imagen.url),
    [
      "extracciones/curso/pregunta/primera.png",
      "extracciones/curso/pregunta/segunda.png",
      "extracciones/curso/pregunta/tercera.png",
    ],
  );
  assert.equal(pregunta.metadata.imagen.url, "extracciones/curso/pregunta/primera.png");
});

test("keeps image collections separate for questions of the same type", () => {
  const preguntas = [
    { tipo: "mcq", enunciado: "Primera" },
    { tipo: "mcq", enunciado: "Segunda" },
  ];
  preguntas[0] = anexarImagenesPregunta(preguntas[0], [
    { url: "extracciones/curso/pregunta-1/foto.png" },
  ]);

  assert.equal(obtenerImagenesPregunta(preguntas[0]).length, 1);
  assert.equal(obtenerImagenesPregunta(preguntas[1]).length, 0);
});

test("removes one image from a question image list and its saved review snapshot", () => {
  const practica = {
    preguntas: [
      {
        metadata: {
          imagenes: [
            { url: "extracciones/curso/pregunta/primera.png" },
            { url: "extracciones/curso/pregunta/segunda.png" },
          ],
        },
      },
    ],
    resultado: {
      resultados: [
        {
          metadata: {
            imagenes: [
              { url: "extracciones/curso/pregunta/primera.png" },
              { url: "extracciones/curso/pregunta/segunda.png" },
            ],
          },
        },
      ],
    },
  };

  const actualizada = quitarReferenciaImagenPractica(
    practica,
    "extracciones/curso/pregunta/primera.png",
  );

  assert.deepEqual(actualizada.preguntas[0].metadata.imagenes, [
    { url: "extracciones/curso/pregunta/segunda.png" },
  ]);
  assert.deepEqual(actualizada.resultado.resultados[0].metadata.imagenes, [
    { url: "extracciones/curso/pregunta/segunda.png" },
  ]);
});

test("moves image references and local files with an offline practice", () => {
  const blob = new Blob(["image"]);
  const practica = {
    carpeta_ruta: "Curso/Antigua",
    preguntas: [
      {
        metadata: {
          imagen: {
            url: "extracciones/Curso/Antigua/imagenes/foto.png",
          },
        },
      },
    ],
  };
  const archivos = [
    {
      ruta: "Curso/Antigua/imagenes/foto.png",
      carpeta: "Curso/Antigua/imagenes",
      blob,
    },
  ];

  const resultado = moverImagenesPracticaOffline(
    practica,
    "Curso/Antigua",
    "Curso/Nueva",
    archivos,
  );

  assert.equal(
    resultado.practica.preguntas[0].metadata.imagen.url,
    "extracciones/Curso/Nueva/imagenes/foto.png",
  );
  assert.equal(resultado.archivos[0].ruta, "Curso/Nueva/imagenes/foto.png");
  assert.equal(resultado.archivos[0].carpeta, "Curso/Nueva/imagenes");
  assert.equal(resultado.archivos[0].blob, blob);
  assert.equal(resultado.cantidad, 1);
});

test("keeps the original image file when another item still references it", () => {
  const practica = {
    preguntas: [
      {
        metadata: {
          imagen: { url: "extracciones/Curso/Antigua/foto.png" },
        },
      },
    ],
  };
  const archivo = { ruta: "Curso/Antigua/foto.png", contenido: "imagen" };
  const otroItem = {
    preguntas: [
      {
        metadata: {
          imagen: { url: "extracciones/Curso/Antigua/foto.png" },
        },
      },
    ],
  };

  const resultado = moverImagenesPracticaOffline(
    practica,
    "Curso/Antigua",
    "Curso/Nueva",
    [archivo],
    [otroItem],
  );

  assert.deepEqual(
    resultado.archivos.map((item) => item.ruta),
    ["Curso/Antigua/foto.png", "Curso/Nueva/foto.png"],
  );
});

test("deletes only image files that are no longer referenced", () => {
  const practicaEliminada = {
    preguntas: [
      {
        metadata: {
          imagen: { url: "extracciones/Curso/Antigua/foto.png" },
        },
      },
      {
        metadata: {
          imagen: { url: "extracciones/Curso/Antigua/huérfana.png" },
        },
      },
    ],
  };
  const itemsRestantes = [
    {
      preguntas: [
        {
          metadata: {
            imagen: { url: "extracciones/Curso/Antigua/foto.png" },
          },
        },
      ],
    },
  ];
  const archivos = [
    { ruta: "Curso/Antigua/foto.png" },
    { ruta: "Curso/Antigua/huérfana.png" },
    { ruta: "Curso/Antigua/otra.png" },
  ];

  const restantes = eliminarImagenesPracticaNoReferenciadas(
    archivos,
    practicaEliminada,
    itemsRestantes,
  );

  assert.deepEqual(
    restantes.map((item) => item.ruta),
    ["Curso/Antigua/foto.png", "Curso/Antigua/otra.png"],
  );
});
