import assert from "node:assert/strict";
import test from "node:test";

import { direccionPC } from "./transcripcionAndroid.js";
import { crearColaWeb, nombreTxt } from "./transcripcionWeb.js";

test("el .txt conserva el nombre del audio sin pisar archivos existentes", () => {
  assert.equal(nombreTxt("Clase 3.parte.m4a"), "Clase 3.parte.txt");
  assert.equal(nombreTxt("¿tema?.mp3"), "¿tema_.txt");
  assert.equal(nombreTxt(""), "transcripcion.txt");
  assert.equal(nombreTxt("Voz.wav", new Set(["voz.txt", "voz (2).txt"])), "Voz (3).txt");
});

test("la dirección de la PC admite solo la IP", () => {
  assert.equal(direccionPC(" 192.168.1.9 "), "http://192.168.1.9:11500");
  assert.equal(direccionPC("http://pc.local:8080/"), "http://pc.local:8080");
  assert.equal(direccionPC(""), "");
});

test("la cola remota usa el proxy y conserva sus trabajos separados de los locales", async () => {
  const fetchAnterior = globalThis.fetch;
  const almacenamientoAnterior = globalThis.localStorage;
  const datos = new Map([["examinator_transcripciones", "[]"]]);
  const rutas = [];
  globalThis.localStorage = {
    getItem: (clave) => datos.get(clave),
    setItem: (clave, valor) => datos.set(clave, valor),
  };
  globalThis.fetch = async (url) => {
    rutas.push(url);
    return Response.json(url.endsWith("/modelos")
      ? { modelos: [] }
      : { id: "trabajo", estado: "listo" });
  };
  try {
    const cola = crearColaWeb("https://localhost:8000", true);
    await cola.iniciar();
    cola.agregar([{ name: "audio.mp3" }], { modelo: "tiny", idioma: "es" });
    await new Promise((resolver) => setTimeout(resolver, 0));
    assert.ok(rutas.every((url) => url.startsWith("https://localhost:8000/api/transcripcion-red")));
    assert.equal(JSON.parse(datos.get("examinator_transcripciones")).length, 0);
    assert.equal(JSON.parse(datos.get("examinator_transcripciones_red"))[0].remoto, "trabajo");
  } finally {
    globalThis.fetch = fetchAnterior;
    globalThis.localStorage = almacenamientoAnterior;
  }
});
