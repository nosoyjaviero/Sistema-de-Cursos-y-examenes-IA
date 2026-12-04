import assert from "node:assert/strict";
import test from "node:test";
import {
  eliminarImagenesPracticaNoReferenciadas,
  moverImagenesPracticaOffline,
  quitarReferenciaImagenPractica,
} from "./imagenesPractica.js";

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
