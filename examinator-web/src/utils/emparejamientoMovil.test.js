import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import "fake-indexeddb/auto";
import { guardarDatoOffline, leerDatoOffline } from "./offlineStore.js";
import {
  invalidarTokenEmparejado,
  obtenerTokenEmparejado,
} from "./emparejamientoMovil.js";

async function borrarBase() {
  await new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase("examinator-mobile");
    request.onsuccess = resolve;
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("La base de prueba sigue abierta."));
  });
}

beforeEach(async () => {
  await borrarBase();
});

test("reuses a paired server token without requesting another approval", async () => {
  const token = "token-de-prueba";
  await guardarDatoOffline("sincronizacion:token:server-1", token);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("No debe contactar al servidor.");
  };

  try {
    assert.equal(
      await obtenerTokenEmparejado("http://pc:8000", "server-1"),
      token,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("stores the server token only after the PC approves pairing", async () => {
  const requestSecret = "secreto-de-solicitud";
  await guardarDatoOffline("sincronizacion:solicitud:server-2", {
    requestId: "request-1",
    requestSecret,
    createdAt: Date.now(),
  });
  const originalFetch = globalThis.fetch;
  let authorization = "";
  globalThis.fetch = async (_url, options = {}) => {
    authorization = options.headers.Authorization;
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          status: "approved",
          token: "token-autorizado",
          serverId: "server-2",
        };
      },
    };
  };

  try {
    const token = await obtenerTokenEmparejado("http://pc:8000", "server-2");
    assert.equal(token, "token-autorizado");
    assert.equal(authorization, `Bearer ${requestSecret}`);
    assert.equal(
      await leerDatoOffline("sincronizacion:token:server-2", ""),
      token,
    );
    assert.equal(
      await leerDatoOffline("sincronizacion:solicitud:server-2", null),
      null,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("clears a rejected pairing request and reports it as a decision", async () => {
  await guardarDatoOffline("sincronizacion:solicitud:server-3", {
    requestId: "request-3",
    requestSecret: "secreto-de-solicitud",
    createdAt: Date.now(),
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      return { status: "rejected" };
    },
  });

  try {
    await assert.rejects(
      obtenerTokenEmparejado("http://pc:8000", "server-3"),
      (error) => error.code === "PAIRING_REJECTED",
    );
    assert.equal(
      await leerDatoOffline("sincronizacion:solicitud:server-3", null),
      null,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("invalidarTokenEmparejado clears cached token and pending request", async () => {
  await guardarDatoOffline("sincronizacion:token:server-4", "token-viejo");
  await guardarDatoOffline("sincronizacion:solicitud:server-4", {
    requestId: "req-4",
    requestSecret: "secret-4",
    createdAt: Date.now(),
  });

  await invalidarTokenEmparejado("server-4");

  assert.equal(await leerDatoOffline("sincronizacion:token:server-4", ""), null);
  assert.equal(
    await leerDatoOffline("sincronizacion:solicitud:server-4", null),
    null,
  );
});
