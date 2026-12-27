import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  getApiBaseUrl,
  exigirHttpsMovil,
  exigirHttpsRemoto,
  normalizeApiBaseUrl,
  saveApiBaseUrl,
} from "./apiBaseUrl.js";

const storage = new Map();

globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
};

beforeEach(() => storage.clear());

test("normalizes a host and port to HTTP", () => {
  assert.equal(
    normalizeApiBaseUrl("192.168.1.20:8000"),
    "http://192.168.1.20:8000",
  );
});

test("rejects paths, credentials, and non-HTTP protocols", () => {
  for (const value of [
    "http://192.168.1.20:8000/api",
    "http://user:pass@192.168.1.20:8000",
    "ftp://192.168.1.20:8000",
  ]) {
    assert.throws(() => normalizeApiBaseUrl(value));
  }
});

test("persists the selected server address", () => {
  assert.equal(saveApiBaseUrl("192.168.1.20:8000"), "http://192.168.1.20:8000");
  assert.equal(getApiBaseUrl(), "http://192.168.1.20:8000");
});

test("requiere HTTPS para las cuentas y la sincronización móvil", () => {
  assert.equal(exigirHttpsMovil("https://192.168.1.20:8000"), "https://192.168.1.20:8000");
  assert.throws(() => exigirHttpsMovil("http://192.168.1.20:8000"), /requieren HTTPS/);
  assert.throws(() => exigirHttpsMovil("192.168.1.20:8000"), /requieren HTTPS/);
});

test("en la PC solo permite HTTP para el servidor local", () => {
  assert.equal(exigirHttpsRemoto("http://127.0.0.1:8000"), "http://127.0.0.1:8000");
  assert.equal(exigirHttpsRemoto("https://192.168.1.20:8000"), "https://192.168.1.20:8000");
  assert.throws(() => exigirHttpsRemoto("http://192.168.1.20:8000"), /requiere HTTPS/);
});
