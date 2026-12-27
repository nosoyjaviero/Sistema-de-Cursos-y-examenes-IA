import { registerPlugin } from "@capacitor/core";

export const AjustesSeguridad = registerPlugin("SecuritySettings");

export function normalizarHuella(valor) {
  const texto = String(valor || "").trim();
  if (!/^[\da-fA-F:\s-]+$/.test(texto)) throw new Error("La huella debe contener 64 dígitos hexadecimales.");
  const huella = texto.replace(/[:\s-]/g, "").toUpperCase();
  if (!/^[\dA-F]{64}$/.test(huella)) throw new Error("La huella debe contener 64 dígitos hexadecimales.");
  return huella;
}

export async function huellaCertificado(archivo) {
  if (!archivo || archivo.size === 0 || archivo.size > 65536) {
    throw new Error("Selecciona un certificado público de hasta 64 KB.");
  }
  const bytes = new Uint8Array(await archivo.arrayBuffer());
  let der = bytes;
  if (bytes[0] !== 0x30) {
    let texto;
    try {
      texto = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw new Error("El archivo no contiene un certificado público PEM o DER.");
    }
    const pem = texto.match(/^\s*-----BEGIN CERTIFICATE-----\s*([A-Za-z0-9+/=\r\n]+)\s*-----END CERTIFICATE-----\s*$/);
    if (!pem) throw new Error("El archivo debe contener un solo certificado público, no una clave privada.");
    let binario;
    try {
      binario = atob(pem[1].replace(/\s/g, ""));
    } catch {
      throw new Error("El certificado público no está codificado correctamente.");
    }
    der = Uint8Array.from(binario, (caracter) => caracter.charCodeAt(0));
    if (der[0] !== 0x30) throw new Error("El certificado público no tiene un formato DER válido.");
  }
  if (!globalThis.crypto?.subtle) throw new Error("Android no permite calcular la huella del certificado.");
  const digest = await crypto.subtle.digest("SHA-256", der);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0").toUpperCase()).join("");
}

export function presentarHuella(huella) {
  return normalizarHuella(huella).match(/.{2}/g).join(":");
}
