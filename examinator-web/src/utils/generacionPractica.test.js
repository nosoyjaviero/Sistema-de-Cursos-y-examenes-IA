import assert from "node:assert/strict";
import test from "node:test";
import { crearSolicitudPractica } from "./generacionPractica.js";

test("incluye el material seleccionado y las instrucciones del formato", () => {
  const solicitud = crearSolicitudPractica({
    tipo: "mcq",
    dificultad: "media",
    numeroPreguntas: 3,
    material: "La fotosíntesis ocurre en los cloroplastos.",
  });

  assert.match(solicitud.prompt, /La fotosíntesis ocurre en los cloroplastos/);
  assert.match(solicitud.prompt, /exactamente 3 preguntas/);
  assert.match(solicitud.prompt, /cuatro opciones/);
  assert.equal(solicitud.total_preguntas, 3);
  assert.deepEqual(solicitud.cantidades_por_tipo, { mcq: 3 });
});

test("mapea los casos de estudio al tipo que espera el generador", () => {
  const solicitud = crearSolicitudPractica({
    tipo: "caso_estudio",
    dificultad: "difícil",
    numeroPreguntas: 5,
    material: "Contenido de estudio",
  });

  assert.deepEqual(solicitud.cantidades_por_tipo, { case_study: 5 });
  assert.match(solicitud.prompt, /"tipo": "case_study"/);
});

test("rechaza material vacío en lugar de generar ejercicios genéricos", () => {
  assert.throws(
    () =>
      crearSolicitudPractica({
        tipo: "mcq",
        dificultad: "media",
        numeroPreguntas: 3,
        material: "  ",
      }),
    /No se pudo cargar el contenido/,
  );
});
