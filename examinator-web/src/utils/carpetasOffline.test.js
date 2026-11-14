import test from "node:test";
import assert from "node:assert/strict";
import {
  agregarCarpetaOffline,
  filtrarArchivosPorCarpetaOffline,
  filtrarItemsPorCarpetaOffline,
  listarSubcarpetasOffline,
} from "./carpetasOffline.js";

test("lists immediate folders from mixed Windows and URL-style paths", () => {
  const folders = listarSubcarpetasOffline(
    [
      { carpeta: "Cursos\\Matemáticas\\Álgebra" },
      { carpeta: "Cursos/Matemáticas/Geometría" },
      { carpeta: "Cursos/Física" },
      { carpeta: "Cursos" },
    ],
    "Cursos",
  );

  assert.deepEqual(folders, [
    { nombre: "Matemáticas", ruta: "Cursos/Matemáticas", num_subcarpetas: 2 },
    { nombre: "Física", ruta: "Cursos/Física", num_subcarpetas: 0 },
  ]);
});

test("filters items in the exact current folder", () => {
  const items = [
    { id: 1, carpeta: "" },
    { id: 2, carpeta: "Curso/Unidad 1" },
    { id: 3, carpeta_ruta: "Curso\\Unidad 1" },
    { id: 4, carpeta: "Curso/Unidad 2" },
  ];

  assert.deepEqual(
    filtrarItemsPorCarpetaOffline(items, "Curso/Unidad 1").map((item) => item.id),
    [2, 3],
  );
  assert.deepEqual(
    filtrarItemsPorCarpetaOffline(items).map((item) => item.id),
    [1],
  );
});

test("filters offline files by folder or by the parent of their saved path", () => {
  const files = [
    { nombre: "a.txt", carpeta: "Curso/Unidad 1", ruta: "a.txt" },
    { nombre: "b.txt", path: "Curso\\Unidad 1\\b.txt" },
    { nombre: "c.txt", ruta: "Curso/Unidad 10/c.txt" },
  ];

  assert.deepEqual(
    filtrarArchivosPorCarpetaOffline(files, "Curso/Unidad 1").map(
      (file) => file.nombre,
    ),
    ["a.txt", "b.txt"],
  );
  assert.deepEqual(filtrarArchivosPorCarpetaOffline(files).map((file) => file.nombre), []);
});

test("creates and lists a saved empty folder", () => {
  const folders = agregarCarpetaOffline([], "Cursos\\Ciencias", "Química");

  assert.deepEqual(
    listarSubcarpetasOffline([], "Cursos/Ciencias", folders),
    [{ nombre: "Química", ruta: "Cursos/Ciencias/Química", num_subcarpetas: 0 }],
  );
  assert.throws(
    () => agregarCarpetaOffline(folders, "", "../privado"),
    /nombre de carpeta válido/,
  );
});
