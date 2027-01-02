import assert from "node:assert/strict";
import test from "node:test";
import {
  crearAvisosRepaso,
  programarAvisosAndroid,
  revisarAvisosWeb,
} from "./avisosRepaso.js";

const ahora = new Date(2026, 0, 10, 12, 0);

const crearStorage = () => {
  const datos = new Map();
  return {
    getItem: (clave) => datos.get(clave) ?? null,
    setItem: (clave, valor) => datos.set(clave, valor),
  };
};

const practica = {
  id: "p1",
  titulo: "Fotosíntesis",
  resultados: [
    { correcto: false, puntos: 0, puntos_maximos: 1, proximaRevision: "2026-01-11" },
    { correcto: false, puntos: 0, puntos_maximos: 1, proximaRevision: "2026-01-11" },
    { correcto: true, puntos: 1, puntos_maximos: 1, proximaRevision: "2026-01-13" },
  ],
};

test("crea un aviso por elemento, sesión y día con su nombre", () => {
  const avisos = crearAvisosRepaso({
    practicas: [practica],
    notas: [{ id: "n1", titulo: "Célula", proximaRevision: "2026-01-12" }],
    hora: "09:30",
  });

  assert.deepEqual(
    avisos.map(({ title, body }) => [title, body]),
    [
      ["Repaso de fallos: Fotosíntesis", "Práctica «Fotosíntesis»: 2 preguntas."],
      ["Repaso: Célula", "Nota «Célula»: toca repasar."],
      ["Repaso de aciertos: Fotosíntesis", "Práctica «Fotosíntesis»: 1 pregunta."],
    ],
  );
  assert.deepEqual(avisos[0].at, new Date(2026, 0, 11, 9, 30));
  assert.equal(new Set(avisos.map(({ id }) => id)).size, 3);
});

test("Android ignora lo atrasado y solo cancela avisos aún no entregados", async () => {
  const storage = crearStorage();
  const cancelados = [];
  const programados = [];
  const notificaciones = {
    cancel: async ({ notifications }) => cancelados.push(...notifications),
    schedule: async ({ notifications }) => programados.push(notifications),
  };
  const avisos = crearAvisosRepaso({
    flashcards: [
      { id: "vieja", frente: "Vieja", proximaRevision: "2026-01-01" },
      { id: "manana", frente: "Mañana", proximaRevision: "2026-01-11" },
      { id: "luego", frente: "Luego", proximaRevision: "2026-01-20" },
    ],
  });

  await programarAvisosAndroid(notificaciones, avisos, { storage, ahora });
  assert.deepEqual(programados[0].map((n) => n.title), ["Repaso: Mañana", "Repaso: Luego"]);

  await programarAvisosAndroid(notificaciones, [], {
    storage,
    ahora: new Date(2026, 0, 15),
  });
  assert.deepEqual(cancelados, [{ id: programados[0][1].id }]);
});

test("la web avisa una vez al vencer lo que se registró como futuro", () => {
  const storage = crearStorage();
  const enviados = [];
  const avisos = crearAvisosRepaso({
    flashcards: [
      { id: "vieja", frente: "Vieja", proximaRevision: "2026-01-01" },
      { id: "manana", frente: "Mañana", proximaRevision: "2026-01-11" },
    ],
  });
  const revisar = (fecha) =>
    revisarAvisosWeb(avisos, (aviso) => enviados.push(aviso.title), {
      storage,
      ahora: fecha,
    });

  revisar(ahora);
  revisar(new Date(2026, 0, 11, 9, 1));
  revisar(new Date(2026, 0, 11, 9, 2));

  assert.deepEqual(enviados, ["Repaso: Mañana"]);
});
