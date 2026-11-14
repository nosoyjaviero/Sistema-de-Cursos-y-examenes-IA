import assert from "node:assert/strict";
import test from "node:test";
import {
  buscarImagenFlashcardLocal,
  obtenerFuenteImagenFlashcard,
  obtenerRutaImagenFlashcard,
} from "./imagenFlashcard.js";

test("reads image sources from supported flashcard formats", () => {
  assert.equal(obtenerFuenteImagenFlashcard("data:image/png;base64,abc"), "data:image/png;base64,abc");
  assert.equal(
    obtenerFuenteImagenFlashcard({ data: "data:image/png;base64,abc" }),
    "data:image/png;base64,abc",
  );
  assert.equal(obtenerFuenteImagenFlashcard({}), "");
});

test("extracts synced file paths from image metadata and API URLs", () => {
  assert.equal(
    obtenerRutaImagenFlashcard({
      ruta: "Curso/imagenes/mi imagen.png",
      url: "http://pc:8000/api/imagen/Curso/imagenes/mi%20imagen.png",
    }),
    "Curso/imagenes/mi imagen.png",
  );
  assert.equal(
    obtenerRutaImagenFlashcard(
      "http://pc:8000/api/imagen/extracciones/Curso/imagenes/foto.png",
    ),
    "Curso/imagenes/foto.png",
  );
  assert.equal(obtenerRutaImagenFlashcard("data:image/png;base64,abc"), "");
});

test("matches the flashcard image to a locally synced file", () => {
  const archivo = {
    ruta: "Curso/imagenes/foto.png",
    blob: new Blob(["image"]),
  };

  assert.equal(
    buscarImagenFlashcardLocal(
      { url: "http://pc/api/imagen/Curso/imagenes/foto.png" },
      [archivo],
    ),
    archivo,
  );
  assert.equal(
    buscarImagenFlashcardLocal(
      { url: "http://pc/api/imagen/Otro/foto.png" },
      [archivo],
    ),
    null,
  );
});
