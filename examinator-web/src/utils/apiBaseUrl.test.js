import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  getApiBaseUrl,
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
