import assert from "node:assert/strict";
import test from "node:test";
import { conexionIAPC, conexionIAPCConCuenta, obtenerModeloIAPC } from "./conexionIAPC.js";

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

test("la comprobación de IA usa la sesión de cuenta y nunca el token de emparejamiento", () => {
  const servidor = { baseUrl: "https://192.168.1.2:8000", token: "emparejamiento" };
  assert.throws(() => conexionIAPCConCuenta(true, "", servidor, ""), /Inicia sesión/);
  assert.throws(() => conexionIAPCConCuenta(true, "", null, "cuenta"), /PC autorizada/);
  assert.deepEqual(conexionIAPCConCuenta(true, "", servidor, "cuenta"), {
    url: servidor.baseUrl,
    headers: { Authorization: "Bearer cuenta" },
  });
});

test("consulta el modelo activo de Ollama con la sesión de cuenta", async () => {
  const anterior = globalThis.fetch;
  const conexion = { url: "https://pc:8000", headers: { Authorization: "Bearer cuenta" } };
  try {
    globalThis.fetch = async (url, opciones) => {
      assert.equal(url, "https://pc:8000/api/config");
      assert.deepEqual(opciones.headers, conexion.headers);
      return Response.json({ modelo_activo: true, tipo_motor: "ollama", modelo_cargado: "modelo-real" });
    };
    assert.equal(await obtenerModeloIAPC(conexion), "modelo-real");
    globalThis.fetch = async () => Response.json({}, { status: 401 });
    await assert.rejects(obtenerModeloIAPC(conexion), /sesión.*expiró/i);
    globalThis.fetch = async () => Response.json({ modelo_activo: true, tipo_motor: "gguf", modelo_cargado: "modelo" });
    await assert.rejects(obtenerModeloIAPC(conexion), /Ollama/);
  } finally {
    globalThis.fetch = anterior;
  }
});
