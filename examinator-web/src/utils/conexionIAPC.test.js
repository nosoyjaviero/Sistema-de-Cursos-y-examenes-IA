import assert from "node:assert/strict";
import test from "node:test";
import { conexionIAPC } from "./conexionIAPC.js";

test("en Android requiere una PC autorizada y usa su token", () => {
  assert.throws(() => conexionIAPC(true, "http://localhost:8000", null), /PC autorizada/);
  assert.deepEqual(conexionIAPC(true, "http://localhost:8000", {
    baseUrl: "http://192.168.1.2:8000",
    token: "prueba",
  }), {
    url: "http://192.168.1.2:8000",
    headers: { Authorization: "Bearer prueba" },
  });
});

test("en PC conserva el servidor configurado", () => {
  assert.deepEqual(conexionIAPC(false, "http://localhost:8000", null), {
    url: "http://localhost:8000",
    headers: {},
  });
});
