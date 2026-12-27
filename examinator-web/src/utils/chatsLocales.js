import { guardarDatoOffline, leerDatoOffline } from "./offlineStore.js";

const CLAVE = "chats:locales";
let cola = Promise.resolve();

export function solicitarChatLocal(ruta, opciones = {}) {
  const cuenta = cuentaActual();
  const operacion = cola.then(() => procesar(ruta, opciones, cuenta));
  cola = operacion.catch(() => {});
  return operacion;
}

function cuentaActual() {
  return `${localStorage.getItem("examinator_cuenta_usuario") || ""}\0${localStorage.getItem("examinator_cuenta_id") || ""}`;
}

function verificarCuenta(cuenta) {
  if (cuentaActual() !== cuenta) throw new Error("La cuenta cambió durante la operación del chat.");
}

async function procesar(ruta, opciones, cuenta) {
  verificarCuenta(cuenta);
  const url = new URL(ruta, "http://localhost");
  const metodo = opciones.method || "GET";
  const chats = await leerDatoOffline(CLAVE, []);
  verificarCuenta(cuenta);
  if (!Array.isArray(chats)) throw new Error("El historial local de chats no es válido.");
  const resumen = () => chats.map((chat) => ({
    id: chat.id,
    nombre: chat.nombre,
    fecha: chat.fecha,
    mensajes_count: chat.mensajes.length,
    ruta: `${chat.id}.json`,
  })).sort((a, b) => b.fecha.localeCompare(a.fecha));
  let resultado;
  if (metodo === "GET" && url.pathname === "/api/chats/historial") {
    resultado = { chats: resumen() };
  } else if (metodo === "GET" && url.pathname === "/api/chats/contenido") {
    if (url.searchParams.get("ruta")) throw new Error("Las carpetas de chats locales aún no están disponibles.");
    resultado = { chats: resumen(), carpetas: [], ruta_actual: "" };
  } else if (metodo === "GET" && url.pathname === "/api/chats/carpetas") {
    resultado = { carpetas: [] };
  } else if (metodo === "POST" && url.pathname === "/api/chats/guardar") {
    const data = JSON.parse(opciones.body);
    if (!Array.isArray(data.mensajes) || !data.nombre || data.carpeta) {
      throw new Error("El chat local no es válido o solicita una carpeta no compatible.");
    }
    const id = data.id || crypto.randomUUID();
    const chat = { id, nombre: data.nombre, mensajes: data.mensajes, carpeta: "", fecha: new Date().toISOString() };
    const actualizados = chats.filter((item) => item.id !== id);
    actualizados.push(chat);
    verificarCuenta(cuenta);
    await guardarDatoOffline(CLAVE, actualizados);
    resultado = { success: true, id };
  } else {
    const match = url.pathname.match(/^\/api\/chats\/([^/]+)$/);
    if (!match) throw new Error("Esta función de organización de chats locales aún no está disponible.");
    const id = decodeURIComponent(match[1]);
    const chat = chats.find((item) => item.id === id);
    if (!chat) throw new Error("El chat local ya no existe.");
    if (metodo === "GET") resultado = chat;
    else if (metodo === "DELETE") {
      verificarCuenta(cuenta);
      await guardarDatoOffline(CLAVE, chats.filter((item) => item.id !== id));
      resultado = { success: true };
    } else throw new Error("Esta función de organización de chats locales aún no está disponible.");
  }
  return new Response(JSON.stringify(resultado), { headers: { "Content-Type": "application/json" } });
}
