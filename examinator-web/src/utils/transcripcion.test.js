import assert from "node:assert/strict";
import test from "node:test";

import { direccionPC } from "./transcripcionAndroid.js";
import { nombreTxt } from "./transcripcionWeb.js";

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
