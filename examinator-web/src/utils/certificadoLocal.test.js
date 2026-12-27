import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { huellaCertificado, normalizarHuella, presentarHuella } from "./certificadoLocal.js";

test("calcula la misma huella SHA-256 para un certificado PEM y DER", async () => {
  const der = Uint8Array.from([0x30, 0x03, 0x02, 0x01, 0x01]);
  const pem = `-----BEGIN CERTIFICATE-----\n${btoa(String.fromCharCode(...der))}\n-----END CERTIFICATE-----`;
  const esperada = createHash("sha256").update(der).digest("hex").toUpperCase();
  assert.equal(await huellaCertificado(new Blob([der])), esperada);
  assert.equal(await huellaCertificado(new Blob([pem])), esperada);
  assert.equal(normalizarHuella(presentarHuella(esperada)), esperada);
});

test("rechaza huellas inválidas y archivos que no son certificados públicos", async () => {
  assert.throws(() => normalizarHuella("XX"), /64 dígitos/);
  await assert.rejects(huellaCertificado(new Blob(["-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----"])), /certificado público/);
  await assert.rejects(huellaCertificado(new Blob([])), /64 KB/);
});
