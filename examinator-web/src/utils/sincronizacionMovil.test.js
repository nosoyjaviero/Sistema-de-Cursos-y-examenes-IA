import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import "fake-indexeddb/auto";
import {
  guardarDatoOffline,
  leerDatoOffline,
} from "./offlineStore.js";
import {
  combinarDatosLocalesPendientes,
  compararLineasArchivo,
  diferenciasConflicto,
  etiquetaCampoConflicto,
  resolverConflictoSincronizacion,
  sincronizarDatosMoviles,
  valorLegibleConflicto,
  vistaTextoArchivo,
} from "./sincronizacionMovil.js";
import { buscarImagenFlashcardLocal } from "./imagenFlashcard.js";
import {
  eliminarImagenesPracticaNoReferenciadas,
  moverImagenesPracticaOffline,
} from "./imagenesPractica.js";

globalThis.window = {
  dispatchEvent() {},
};
globalThis.CustomEvent ??= class extends Event {
  constructor(name, options) {
    super(name);
    this.detail = options?.detail;
  }
};

function respuesta(data, status = 200) {
  return {
    ok: status < 400,
    status,
    async json() {
      return structuredClone(data);
    },
  };
}

async function hashBase64(value) {
  const bytes = Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function crearServidorFake() {
  const categories = {
    examenes: {
      e1: { id: "e1", value: { id: "e1", titulo: "PC inicial" }, version: "e1-v1" },
    },
    practicas: {},
    flashcards: {},
    notas: {},
  };
  const files = new Map();
  const folders = ["Curso"];
  const requests = [];
  let version = 1;

  function folderVersions() {
    return Object.fromEntries(
      folders.map((folder) => {
        const prefix = `${folder}/`;
        const folderFiles = [...files.values()]
          .filter(
            (file) =>
              file.path === folder || file.path.startsWith(prefix),
          )
          .map(({ path, version: fileVersion }) => [path, fileVersion])
          .sort(([left], [right]) => left.localeCompare(right));
        const folderCategories = Object.entries(categories).flatMap(
          ([category, items]) =>
            Object.entries(items)
              .filter(([, entity]) => {
                const itemFolder = String(
                  entity.value.carpeta_ruta ||
                    entity.value.carpeta ||
                    entity.value.ruta ||
                    "",
                ).replace(/\\/g, "/");
                return (
                  itemFolder === folder || itemFolder.startsWith(prefix)
                );
              })
              .map(([id, entity]) => [category, id, entity.version]),
        );
        return [
          folder,
          JSON.stringify({
            folders: folders
              .filter(
                (child) => child === folder || child.startsWith(prefix),
              )
              .sort(),
            files: folderFiles,
            categories: folderCategories.sort(),
          }),
        ];
      }),
    );
  }

  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, headers: options.headers || {}, body: options.body });
    if (url.endsWith("/snapshot")) {
      const { knownFileVersions = {} } = JSON.parse(options.body || "{}");
      const responseFiles = [];
      for (const [path, file] of files) {
        const record = { ...file };
        if (knownFileVersions[path] === record.version) {
          delete record.contentBase64;
        }
        responseFiles.push(record);
      }
      return respuesta({
        version: 1,
        categories,
        files: responseFiles,
        folders,
        folderVersions: folderVersions(),
      });
    }

    if (url.endsWith("/apply")) {
      const { changes } = JSON.parse(options.body);
      const conflicts = [];
      for (const change of changes.categories) {
        const current = categories[change.category][change.id];
        if ((current?.version ?? null) !== change.baseVersion) {
          conflicts.push({
            kind: "category",
            category: change.category,
            id: change.id,
            remote: current,
            remoteVersion: current?.version ?? null,
          });
          continue;
        }
        if (change.operation === "delete") {
          delete categories[change.category][change.id];
        } else {
          categories[change.category][change.id] = {
            id: change.id,
            value: change.value,
            version: `v${version++}`,
          };
        }
      }
      for (const change of changes.files) {
        const current = files.get(change.path);
        if ((current?.version ?? null) !== change.baseVersion) {
          conflicts.push({
            kind: "file",
            path: change.path,
            remoteVersion: current?.version ?? null,
          });
          continue;
        }
        if (change.operation === "delete") {
          files.delete(change.path);
        } else {
          files.set(change.path, {
            path: change.path,
            name: change.path.split("/").at(-1),
            folder: change.path.split("/").slice(0, -1).join("/"),
            contentType: "text/plain",
            contentBase64: change.contentBase64,
            version: await hashBase64(change.contentBase64),
          });
        }
      }
      for (const change of changes.folders) {
        const currentVersion = folderVersions()[change.path] ?? null;
        if (currentVersion !== change.baseVersion) {
          conflicts.push({
            kind: "folder",
            path: change.path,
            remote: folders.includes(change.path),
            remoteVersion: currentVersion,
          });
        } else if (change.operation === "create") {
          if (!folders.includes(change.path)) folders.push(change.path);
        } else {
          for (const folder of [...folders]) {
            if (
              folder === change.path ||
              folder.startsWith(`${change.path}/`)
            ) {
              folders.splice(folders.indexOf(folder), 1);
            }
          }
          for (const path of files.keys()) {
            if (path === change.path || path.startsWith(`${change.path}/`)) {
              files.delete(path);
            }
          }
        }
      }
      return respuesta({ ok: true, conflicts });
    }
    throw new Error(`Unexpected request: ${url}`);
  };

  return { categories, files, folders, requests };
}

async function borrarBase() {
  await new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase("examinator-mobile");
    request.onsuccess = resolve;
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("La base de prueba sigue abierta."));
  });
}

beforeEach(borrarBase);

test("downloads each unchanged file only once and preserves empty files", async () => {
  const server = crearServidorFake();
  for (const [path, contentBase64] of [
    ["Curso/guia.txt", btoa("contenido")],
    ["Curso/vacio.txt", ""],
  ]) {
    server.files.set(path, {
      path,
      name: path.split("/").at(-1),
      folder: "Curso",
      contentType: "text/plain",
      contentBase64,
      version: await hashBase64(contentBase64),
    });
  }
  await sincronizarDatosMoviles("http://pc:8000");
  const snapshots = server.requests.filter(({ url }) => url.endsWith("/snapshot"));
  const versions = JSON.parse(snapshots[1].body).knownFileVersions;
  assert.equal(versions["Curso/guia.txt"], server.files.get("Curso/guia.txt").version);
  assert.equal(versions["Curso/vacio.txt"], server.files.get("Curso/vacio.txt").version);
  const archivos = await leerDatoOffline("archivos:locales", []);
  assert.equal(archivos.find((file) => file.ruta === "Curso/guia.txt").contenido, "contenido");
  assert.equal(archivos.find((file) => file.ruta === "Curso/vacio.txt").contenido, "");
});

test("preserves both versions when the PC changes during an upload", async () => {
  const server = crearServidorFake();
  await sincronizarDatosMoviles("http://pc:8000");
  await guardarDatoOffline("datos:examenes", [{ id: "e1", titulo: "Teléfono" }]);
  const fetchServidor = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (url.endsWith("/apply")) {
      server.categories.examenes.e1 = {
        id: "e1", value: { id: "e1", titulo: "PC concurrente" }, version: "concurrente",
      };
    }
    return fetchServidor(url, options);
  };
  const resultado = await sincronizarDatosMoviles("http://pc:8000");
  assert.equal(resultado.conflicts.length, 1);
  assert.equal(resultado.conflicts[0].local.titulo, "Teléfono");
  assert.equal(resultado.conflicts[0].remote.titulo, "PC concurrente");
  assert.equal((await leerDatoOffline("datos:examenes", []))[0].titulo, "Teléfono");
});

test("reports a stalled confirmation without saving a completed baseline", async () => {
  crearServidorFake();
  const fetchServidor = globalThis.fetch;
  const setTimeoutOriginal = globalThis.setTimeout;
  let snapshots = 0;
  globalThis.setTimeout = (callback, ms, ...args) =>
    setTimeoutOriginal(callback, ms === 180000 ? 10 : ms, ...args);
  globalThis.fetch = (url, options) => {
    if (url.endsWith("/snapshot") && ++snapshots === 2) {
      return new Promise((resolve, reject) => {
        options.signal.addEventListener("abort", () => reject(new DOMException("Abortado", "AbortError")));
      });
    }
    return fetchServidor(url, options);
  };
  try {
    await assert.rejects(
      sincronizarDatosMoviles("http://pc:8000"),
      /tardó demasiado/,
    );
    assert.equal(await leerDatoOffline("sincronizacion:baseline", null), null);
  } finally {
    globalThis.setTimeout = setTimeoutOriginal;
  }
});

test("reports exact category fields changed between mobile and PC versions", () => {
  const differences = diferenciasConflicto(
    { id: "n1", titulo: "Título móvil", carpeta: "Biologia" },
    { id: "n1", titulo: "Título PC", carpeta: "Biologia" },
    { id: "n1", titulo: "Título base", carpeta: "Biologia" },
  );

  assert.deepEqual(differences, [
    {
      campo: "titulo",
      telefono: "Título móvil",
      pc: "Título PC",
      base: "Título base",
    },
  ]);
});

test("shows nested changes as readable field differences instead of whole JSON objects", () => {
  const differences = diferenciasConflicto(
    { pregunta: { enunciado: "Móvil", opciones: ["A", "B"] } },
    { pregunta: { enunciado: "PC", opciones: ["A", "C"] } },
    { pregunta: { enunciado: "Base", opciones: ["A", "Base"] } },
  );

  assert.deepEqual(differences, [
    {
      campo: "pregunta.enunciado",
      telefono: "Móvil",
      pc: "PC",
      base: "Base",
    },
    {
      campo: "pregunta.opciones[1]",
      telefono: "B",
      pc: "C",
      base: "Base",
    },
  ]);
  assert.equal(
    etiquetaCampoConflicto("fecha_pausa"),
    "Fecha de pausa",
  );
  assert.equal(
    etiquetaCampoConflicto("preguntas[0].opciones[1]"),
    "Preguntas · elemento 1 · Opciones · elemento 2",
  );
  assert.equal(valorLegibleConflicto(null), "Sin valor");
  assert.equal(valorLegibleConflicto(true), "Sí");
});

test("extracts readable text previews from conflicted mobile and PC files", () => {
  const contentBase64 = btoa("Contenido actualizado");
  assert.equal(
    vistaTextoArchivo({
      path: "Curso/apuntes.txt",
      contentType: "text/plain",
      contentBase64,
    }),
    "Contenido actualizado",
  );
  assert.equal(
    vistaTextoArchivo({
      path: "Curso/imagen.png",
      contentType: "image/png",
      contentBase64,
    }),
    null,
  );
});

test("compares specific lines between mobile and PC file versions", () => {
  const rows = compararLineasArchivo(
    "Título\nTexto antiguo\nFinal",
    "Título\nTexto nuevo\nFinal",
  );

  assert.ok(rows.some((row) => row.tipo === "eliminado" && row.movil === "Texto antiguo"));
  assert.ok(rows.some((row) => row.tipo === "agregado" && row.pc === "Texto nuevo"));
});

test("keeps local-only and unsynced category records while refreshing from PC", () => {
  const baseline = {
    examenes: {
      synced: { value: { id: "synced", titulo: "Base" }, version: "v1" },
      edited: { value: { id: "edited", titulo: "Original" }, version: "v1" },
      deleted: { value: { id: "deleted", titulo: "Eliminar" }, version: "v1" },
    },
  };
  const local = [
    { id: "synced", titulo: "Base" },
    { id: "edited", titulo: "Editado en Android" },
    { id: "local-only", titulo: "Creado sin conexión" },
  ];
  const remote = [
    { id: "synced", titulo: "Actualizado en PC" },
    { id: "edited", titulo: "Original" },
    { id: "deleted", titulo: "Eliminar" },
  ];

  const result = combinarDatosLocalesPendientes(
    "examenes",
    local,
    remote,
    baseline,
  );

  assert.deepEqual(result, [
    { id: "synced", titulo: "Actualizado en PC" },
    { id: "edited", titulo: "Editado en Android" },
    { id: "local-only", titulo: "Creado sin conexión" },
  ]);
});

test("downloads PC data, uploads offline edits, and keeps both conflict versions", async () => {
  const server = crearServidorFake();
  const originalFetch = globalThis.fetch;
  const contentBase64 = btoa("texto original");
  server.files.set("Curso/guia.txt", {
    path: "Curso/guia.txt",
    name: "guia.txt",
    folder: "Curso",
    contentType: "text/plain",
    contentBase64,
    version: await hashBase64(contentBase64),
  });

  try {
    await sincronizarDatosMoviles("http://pc:8000");
    assert.equal(
      (await leerDatoOffline("datos:examenes", []))[0].titulo,
      "PC inicial",
    );
    assert.equal(
      (await leerDatoOffline("archivos:locales", []))[0].contenido,
      "texto original",
    );

    const examenes = await leerDatoOffline("datos:examenes", []);
    examenes[0].titulo = "Cambio del teléfono";
    await guardarDatoOffline("datos:examenes", examenes);
    const files = await leerDatoOffline("archivos:locales", []);
    files[0].contenido = "texto editado";
    await guardarDatoOffline("archivos:locales", files);
    const upload = await sincronizarDatosMoviles("http://pc:8000");
    assert.equal(upload.conflicts.length, 0);
    assert.equal(
      server.categories.examenes.e1.value.titulo,
      "Cambio del teléfono",
    );
    assert.equal(
      atob(server.files.get("Curso/guia.txt").contentBase64),
      "texto editado",
    );

    const localAfterUpload = await leerDatoOffline("datos:examenes", []);
    localAfterUpload[0].titulo = "Edición móvil";
    await guardarDatoOffline("datos:examenes", localAfterUpload);
    server.categories.examenes.e1 = {
      id: "e1",
      value: { id: "e1", titulo: "Edición PC" },
      version: "edicion-pc",
    };
    const conflictResult = await sincronizarDatosMoviles("http://pc:8000");
    assert.equal(conflictResult.conflicts.length, 1);
    assert.equal(
      (await leerDatoOffline("datos:examenes", []))[0].titulo,
      "Edición móvil",
    );
    assert.equal(server.categories.examenes.e1.value.titulo, "Edición PC");

    await resolverConflictoSincronizacion("examenes:e1", {
      choice: "pc",
      remoteVersion: "edicion-pc",
    });
    const resolution = await sincronizarDatosMoviles("http://pc:8000");
    assert.equal(resolution.conflicts.length, 0);
    assert.equal(
      (await leerDatoOffline("datos:examenes", []))[0].titulo,
      "Edición PC",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("syncs offline practice image moves and deletions to the PC", async () => {
  const server = crearServidorFake();
  const originalFetch = globalThis.fetch;
  const rutaOriginal = "Curso/Antigua/imagenes/foto.png";
  const contenido = btoa("imagen");
  const practica = {
    id: "p1",
    carpeta: "Curso/Antigua",
    carpeta_ruta: "Curso/Antigua",
    preguntas: [
      {
        metadata: {
          imagen: { url: `extracciones/${rutaOriginal}` },
        },
      },
    ],
  };
  server.categories.practicas.p1 = {
    id: "p1",
    value: practica,
    version: "p1-v1",
  };
  server.files.set(rutaOriginal, {
    path: rutaOriginal,
    name: "foto.png",
    folder: "Curso/Antigua/imagenes",
    contentType: "image/png",
    contentBase64: contenido,
    version: await hashBase64(contenido),
  });

  try {
    await sincronizarDatosMoviles("http://pc:8000");

    const practicas = await leerDatoOffline("datos:practicas", []);
    const archivos = await leerDatoOffline("archivos:locales", []);
    const movimiento = moverImagenesPracticaOffline(
      practicas[0],
      "Curso/Antigua",
      "Curso/Nueva",
      archivos,
    );
    movimiento.practica.carpeta = "Curso/Nueva";
    movimiento.practica.carpeta_ruta = "Curso/Nueva";
    await guardarDatoOffline("datos:practicas", [movimiento.practica]);
    await guardarDatoOffline("archivos:locales", movimiento.archivos);

    const resultadoMovimiento = await sincronizarDatosMoviles("http://pc:8000");
    const rutaNueva = "Curso/Nueva/imagenes/foto.png";
    assert.equal(resultadoMovimiento.conflicts.length, 0);
    assert.equal(server.categories.practicas.p1.value.carpeta_ruta, "Curso/Nueva");
    assert.equal(
      server.categories.practicas.p1.value.preguntas[0].metadata.imagen.url,
      `extracciones/${rutaNueva}`,
    );
    assert.equal(server.files.has(rutaOriginal), false);
    assert.equal(atob(server.files.get(rutaNueva).contentBase64), "imagen");

    const archivosMovidos = await leerDatoOffline("archivos:locales", []);
    await guardarDatoOffline("datos:practicas", []);
    await guardarDatoOffline(
      "archivos:locales",
      eliminarImagenesPracticaNoReferenciadas(
        archivosMovidos,
        movimiento.practica,
        [],
      ),
    );
    const resultadoEliminacion = await sincronizarDatosMoviles("http://pc:8000");

    assert.equal(resultadoEliminacion.conflicts.length, 0);
    assert.equal(server.categories.practicas.p1, undefined);
    assert.equal(server.files.has(rutaNueva), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("uploads an offline-created exam on the first sync", async () => {
  const server = crearServidorFake();
  const examenOffline = {
    id: "android-exam-1",
    titulo: "Examen calificado sin conexión",
    carpeta: "Curso",
    carpeta_ruta: "Curso",
    completado: true,
    resultado: {
      puntos_obtenidos: 7,
      puntos_totales: 10,
      resultados: [{ pregunta: "Pregunta 1", correcto: false }],
    },
  };
  await guardarDatoOffline("datos:examenes", [examenOffline]);

  const resultado = await sincronizarDatosMoviles("http://pc:8000");

  assert.equal(resultado.conflicts.length, 0);
  assert.deepEqual(
    server.categories.examenes["android-exam-1"].value,
    examenOffline,
  );
  assert.ok(
    (await leerDatoOffline("datos:examenes", [])).some(
      (examen) => examen.id === "android-exam-1",
    ),
  );
});

test("sends the paired-device token with every synchronization request", async () => {
  const server = crearServidorFake();
  const token = "paired-device-token";
  await sincronizarDatosMoviles("http://pc:8000", token);
  const examenes = await leerDatoOffline("datos:examenes", []);
  examenes[0].titulo = "Cambio desde Android";
  await guardarDatoOffline("datos:examenes", examenes);

  await sincronizarDatosMoviles("http://pc:8000", token);

  assert.ok(server.requests.some(({ url }) => url.endsWith("/apply")));
  assert.ok(
    server.requests.every(
      ({ headers }) => headers.Authorization === `Bearer ${token}`,
    ),
  );
});

test("downloads flashcard images as locally matchable offline assets", async () => {
  const server = crearServidorFake();
  const contentBase64 = btoa("imagen de flashcard");
  server.files.set("Curso/imagenes/flashcard.png", {
    path: "Curso/imagenes/flashcard.png",
    name: "flashcard.png",
    folder: "Curso/imagenes",
    contentType: "image/png",
    contentBase64,
    version: await hashBase64(contentBase64),
  });

  const resultado = await sincronizarDatosMoviles("http://pc:8000");
  assert.equal(resultado.downloadedImages, 1);

  const archivos = await leerDatoOffline("archivos:locales", []);
  const imagen = buscarImagenFlashcardLocal(
    {
      url: "http://pc:8000/api/imagen/Curso/imagenes/flashcard.png",
      ruta: "Curso/imagenes/flashcard.png",
    },
    archivos,
  );
  assert.ok(imagen?.blob instanceof Blob);
  assert.equal(
    await imagen.blob.text(),
    "imagen de flashcard",
  );
});

test("syncs an offline-created empty folder", async () => {
  const server = crearServidorFake();

  await sincronizarDatosMoviles("http://pc:8000");
  await guardarDatoOffline("carpetas:locales", [
    { ruta: "Curso" },
    { ruta: "Curso/Viaje", nombre: "Viaje" },
  ]);

  const result = await sincronizarDatosMoviles("http://pc:8000");
  assert.equal(result.conflicts.length, 0);
  assert.ok(server.folders.includes("Curso/Viaje"));
});

test("resolves a folder deletion conflict by restoring the PC version", async () => {
  const server = crearServidorFake();
  const contentBase64 = btoa("version original");
  server.files.set("Curso/guia.txt", {
    path: "Curso/guia.txt",
    name: "guia.txt",
    folder: "Curso",
    contentType: "text/plain",
    contentBase64,
    version: await hashBase64(contentBase64),
  });
  await sincronizarDatosMoviles("http://pc:8000");

  await guardarDatoOffline("carpetas:locales", []);
  await guardarDatoOffline("archivos:locales", []);
  const pcContent = btoa("version actualizada en PC");
  server.files.set("Curso/guia.txt", {
    ...server.files.get("Curso/guia.txt"),
    contentBase64: pcContent,
    version: await hashBase64(pcContent),
  });

  const conflictResult = await sincronizarDatosMoviles("http://pc:8000");
  assert.equal(conflictResult.conflicts.length, 1);
  const [conflict] = conflictResult.conflicts;
  assert.equal(conflict.kind, "folder");
  assert.equal(conflict.local, false);
  assert.equal(conflict.remote, true);
  assert.equal((await leerDatoOffline("archivos:locales", [])).length, 0);

  await resolverConflictoSincronizacion(conflict.key, {
    choice: "pc",
    remoteVersion: conflict.remoteVersion,
  });
  const resolution = await sincronizarDatosMoviles("http://pc:8000");
  assert.equal(resolution.conflicts.length, 0);
  assert.ok(server.folders.includes("Curso"));
  assert.equal(
    (await leerDatoOffline("archivos:locales", []))[0].contenido,
    "version actualizada en PC",
  );
});

test("propagates HTTP 401 status when snapshot authorization is rejected", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: false,
    status: 401,
    async json() {
      return { detail: "Empareja este dispositivo con Examinator para sincronizar." };
    },
  });

  try {
    await assert.rejects(
      sincronizarDatosMoviles("http://pc:8000", "token-invalido"),
      (error) => error.status === 401,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
