import { useCallback, useEffect, useState } from "react";
import { exigirHttpsRemoto, getApiBaseUrl, saveApiBaseUrl } from "../utils/apiBaseUrl";
import "./EspacioCuenta.css";

const SESSION_KEY = "examinator_pc_cuenta_temporal";
const CATEGORIAS = [
  ["notas", "Notas"],
  ["flashcards", "Flashcards"],
  ["practicas", "Prácticas"],
  ["examenes", "Exámenes"],
];

function leerSesion() {
  try {
    const data = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null");
    return data?.token && data?.username ? data : null;
  } catch {
    return null;
  }
}

async function solicitar(path, { token, ...options } = {}) {
  const headers = new Headers(options.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const servidor = exigirHttpsRemoto(getApiBaseUrl());
  let response;
  try {
    response = await fetch(`${servidor}${path}`, { ...options, headers });
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw new Error(
      `No se pudo conectar con ${servidor}. Inicia el servidor de Examinator y comprueba la dirección. ` +
      "Para HTTPS, instala la autoridad de esta PC y verifica que no haya otro servidor usando el puerto 8000.",
      { cause: error },
    );
  }
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(`El servidor devolvió una respuesta inválida (HTTP ${response.status}).`);
  }
  if (!response.ok) {
    const error = new Error(data.detail || data.error || `Error HTTP ${response.status}.`);
    error.status = response.status;
    throw error;
  }
  return data;
}

function titulo(item) {
  return String(item.titulo || item.nombre || item.pregunta || item.tema || "Sin título");
}

function textoVisible(value) {
  if (typeof value === "string") return value;
  if (value == null) return "";
  return JSON.stringify(value, null, 2);
}

export default function EspacioCuenta() {
  const [sesion, setSesion] = useState(leerSesion);
  const [usuario, setUsuario] = useState("");
  const [clave, setClave] = useState("");
  const [servidor, setServidor] = useState(getApiBaseUrl);
  const [estado, setEstado] = useState(null);
  const [datos, setDatos] = useState(null);
  const [pendientes, setPendientes] = useState([]);
  const [categoria, setCategoria] = useState("notas");
  const [consulta, setConsulta] = useState("");
  const [seleccionado, setSeleccionado] = useState(null);
  const [edicionNota, setEdicionNota] = useState(null);
  const [mensaje, setMensaje] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const actualizar = useCallback(async () => {
    if (!sesion) return;
    const opciones = { token: sesion.token };
    const nuevoEstado = await solicitar("/api/accounts/workspace-status", opciones);
    const nuevosDatos = nuevoEstado.ready
      ? await solicitar("/api/accounts/workspace-data", opciones)
      : null;
    const solicitudes = await solicitar("/api/mobile-sync/pair/pending", opciones);
    if (leerSesion()?.token !== sesion.token) return;
    setEstado(nuevoEstado);
    setDatos(nuevosDatos);
    setPendientes(solicitudes.requests);
  }, [sesion]);

  useEffect(() => {
    if (!sesion) return undefined;
    let activo = true;
    const cargar = () => actualizar().catch((error) => {
      if (activo && leerSesion()?.token === sesion.token) {
        if (error.status === 401) {
          sessionStorage.removeItem(SESSION_KEY);
          setSesion(null);
          setDatos(null);
          setEstado(null);
        }
        setMensaje(error.message);
      }
    });
    cargar();
    const intervalo = setInterval(cargar, 15000);
    return () => { activo = false; clearInterval(intervalo); };
  }, [sesion, actualizar]);

  const autenticar = async (registro) => {
    setOcupado(true);
    setMensaje("");
    try {
      const direccion = exigirHttpsRemoto(servidor);
      setServidor(saveApiBaseUrl(direccion));
      const body = JSON.stringify({ username: usuario, password: clave, displayName: usuario });
      const opciones = { method: "POST", headers: { "Content-Type": "application/json" }, body };
      if (registro) {
        await solicitar("/api/accounts/register", opciones);
        setMensaje("Cuenta creada. Ahora inicia sesión.");
      } else {
        const data = await solicitar("/api/accounts/login", opciones);
        if (!data.token || !data.username || !data.accountId) throw new Error("La sesión recibida no es válida.");
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(data));
        setSesion(data);
        setClave("");
      }
    } catch (error) {
      setMensaje(error.message);
    } finally {
      setOcupado(false);
    }
  };

  const ejecutar = async (accion) => {
    setOcupado(true);
    setMensaje("");
    try {
      const respuesta = await accion();
      if (respuesta) setMensaje(respuesta);
      await actualizar();
    } catch (error) {
      setMensaje(error.message);
    } finally {
      setOcupado(false);
    }
  };

  if (!sesion) {
    return (
      <main className="cuenta-pc">
        <h1>Examinator · Cuentas</h1>
        <p>Usa la misma cuenta que en el teléfono. Si aún no tienes una, elige
          un usuario y contraseña nuevos y pulsa «Crear cuenta»; no hay credenciales predeterminadas.</p>
        <p>Para el servidor seguro usa https://localhost:8000 tras instalar su autoridad local.</p>
        <label>Servidor de Examinator
          <input value={servidor} onChange={(event) => setServidor(event.target.value)} />
        </label>
        <button type="button" disabled={ocupado} onClick={() => {
          try {
            setServidor(saveApiBaseUrl(servidor));
            setMensaje("Dirección del servidor guardada.");
          } catch (error) {
            setMensaje(error.message);
          }
        }}>Guardar dirección</button>
        <form onSubmit={(event) => { event.preventDefault(); autenticar(false); }}>
          <p>Para crear una cuenta: usuario de 3 a 40 caracteres, sin espacios
            (letras, números, punto, guion o guion bajo), y contraseña de al menos 8 caracteres.</p>
          <label>Usuario<input autoComplete="username" value={usuario} onChange={(event) => setUsuario(event.target.value)} required /></label>
          <label>Contraseña<input type="password" autoComplete="current-password" value={clave} onChange={(event) => setClave(event.target.value)} required /></label>
          <div className="cuenta-acciones">
            <button type="submit" disabled={ocupado}>Iniciar sesión</button>
            <button type="button" disabled={ocupado || !usuario || !clave} onClick={() => autenticar(true)}>Crear cuenta</button>
          </div>
        </form>
        {mensaje && <p role="alert">{mensaje}</p>}
      </main>
    );
  }

  const elementos = datos?.[categoria] || [];
  const filtrados = elementos.filter((item) =>
    JSON.stringify(item).toLocaleLowerCase().includes(consulta.trim().toLocaleLowerCase()),
  );
  const revisiones = CATEGORIAS.flatMap(([tipo, etiqueta]) =>
    (datos?.[tipo] || []).filter((item) => item.proximaRevision || item.proxima_revision)
      .map((item) => ({ tipo: etiqueta, nombre: titulo(item), fecha: item.proximaRevision || item.proxima_revision })),
  ).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));

  return (
    <main className="cuenta-pc">
      <header className="cuenta-cabecera">
        <div><h1>Examinator · {sesion.username}</h1><p>Datos de esta cuenta en la PC</p></div>
        <button type="button" disabled={ocupado} onClick={async () => {
          if (edicionNota && !window.confirm("¿Descartar los cambios de la nota y cerrar sesión?")) return;
          setOcupado(true);
          try {
            await solicitar("/api/accounts/logout", { method: "POST", token: sesion.token });
            sessionStorage.removeItem(SESSION_KEY);
            setSesion(null);
            setDatos(null);
            setEstado(null);
            setSeleccionado(null);
            setEdicionNota(null);
            setMensaje("");
          } catch (error) {
            setMensaje(`No se pudo cerrar la sesión: ${error.message}`);
          } finally {
            setOcupado(false);
          }
        }}>Cerrar sesión</button>
      </header>
      <p className="cuenta-aviso">
        Modo de transición: puedes editar notas de esta cuenta. Las demás funciones de
        edición, las prácticas y la IA de la PC siguen bloqueadas hasta terminar su aislamiento.
        Android conserva sus datos locales.
      </p>
      {mensaje && <p role="status">{mensaje}</p>}
      {!estado && <p>Comprobando la cuenta…</p>}
      {estado && !estado.ready && (
        <section>
          <h2>Preparar datos de esta cuenta</h2>
          <p>{estado.legacyExists
            ? "Hay datos de esta cuenta en la ubicación anterior. Se copiarán sin borrar los originales; no se sobrescribirán conflictos."
            : "Se creará una carpeta vacía para esta cuenta sin modificar los datos antiguos compartidos."}</p>
          <button type="button" disabled={ocupado} onClick={() => {
            if (!window.confirm("¿Preparar la carpeta de esta cuenta?")) return;
            ejecutar(async () => {
              const result = await solicitar("/api/accounts/prepare-workspace", { method: "POST", token: sesion.token });
              return `Carpeta preparada; ${result.copied} archivo(s) copiados.`;
            });
          }}>Preparar carpeta de cuenta</button>
        </section>
      )}
      {estado?.ready && (
        <>
          <button type="button" disabled={ocupado} onClick={() => ejecutar(async () => "Datos actualizados.")}>
            Actualizar datos
          </button>
          {sesion.username === "javier" && <button type="button" disabled={ocupado} onClick={() => {
            if (!window.confirm("¿Copiar los datos compartidos anteriores a Javier sin borrar los originales?")) return;
            ejecutar(async () => {
              const result = await solicitar("/api/accounts/copy-javier-data", { method: "POST", token: sesion.token });
              return `Copia completada: ${result.copied} archivo(s) nuevos.`;
            });
          }}>Copiar datos compartidos a Javier</button>}
          <section>
            <h2>Solicitudes de teléfono</h2>
            {!pendientes.length && <p>No hay solicitudes pendientes.</p>}
            {pendientes.map((solicitud) => (
              <div key={solicitud.id} className="cuenta-acciones">
                <span>{solicitud.deviceName || "Teléfono"}</span>
                {["approve", "reject"].map((accion) => (
                  <button type="button" key={accion} disabled={ocupado} onClick={() => ejecutar(async () => {
                    await solicitar(`/api/mobile-sync/pair/pending/${encodeURIComponent(solicitud.id)}/${accion}`, { method: "POST", token: sesion.token });
                    return accion === "approve" ? "Teléfono autorizado." : "Solicitud rechazada.";
                  })}>{accion === "approve" ? "Autorizar" : "Rechazar"}</button>
                ))}
              </div>
            ))}
          </section>
          <section>
            <h2>Próximas revisiones</h2>
            {!revisiones.length ? <p>No hay revisiones guardadas para mostrar.</p> : (
              <ul>{revisiones.slice(0, 30).map((item, index) => <li key={`${item.tipo}:${index}`}>{item.fecha} · {item.tipo} · {item.nombre}</li>)}</ul>
            )}
          </section>
          <section>
            <h2>Contenido sincronizado</h2>
            <nav className="cuenta-acciones">{CATEGORIAS.map(([claveCategoria, nombre]) => (
              <button type="button" key={claveCategoria} aria-pressed={categoria === claveCategoria}
                onClick={() => {
                  if (edicionNota && !window.confirm("¿Descartar los cambios de la nota?")) return;
                  setCategoria(claveCategoria); setSeleccionado(null); setEdicionNota(null);
                }}>{nombre} ({datos?.[claveCategoria]?.length || 0})</button>
            ))}</nav>
            <label>Buscar<input type="search" value={consulta} onChange={(event) => setConsulta(event.target.value)} /></label>
            {!filtrados.length && <p>No hay elementos en esta categoría.</p>}
            <ul>{filtrados.map((item, index) => (
              <li key={`${item.id ?? index}:${index}`}>
                <button type="button" onClick={() => {
                  if (edicionNota && !window.confirm("¿Descartar los cambios de la nota?")) return;
                  setEdicionNota(null);
                  setSeleccionado(item);
                }}>{titulo(item)}</button>
                {" "}<small>{item.carpeta_ruta || item.carpeta || "Raíz"}</small>
              </li>
            ))}</ul>
            {seleccionado && <article>
              <h3>{titulo(seleccionado)}</h3>
              {categoria === "notas" && seleccionado.id != null && !edicionNota && (
                <button type="button" onClick={() => {
                  const actual = datos.notas.find((nota) => String(nota.id) === String(seleccionado.id));
                  if (!actual) {
                    setMensaje("Esta nota ya no existe. Actualiza los datos.");
                    return;
                  }
                  setEdicionNota({
                    nota: actual,
                    version: datos.noteVersions[String(actual.id)],
                    titulo: actual.titulo || "",
                    contenido: actual.contenido || "",
                  });
                }}>Editar nota</button>
              )}
              {edicionNota ? (
                <form onSubmit={async (event) => {
                  event.preventDefault();
                  setOcupado(true);
                  setMensaje("");
                  try {
                    if (!edicionNota.titulo.trim()) throw new Error("Escribe un título para la nota.");
                    const nota = {
                      ...edicionNota.nota,
                      titulo: edicionNota.titulo.trim(),
                      contenido: edicionNota.contenido,
                      fechaModificacion: new Date().toISOString(),
                    };
                    const result = await solicitar("/api/mobile-sync/apply", {
                      method: "POST",
                      token: sesion.token,
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ changes: { categories: [{
                        category: "notas", id: String(nota.id), operation: "upsert",
                        baseVersion: edicionNota.version, value: nota,
                      }] } }),
                    });
                    if (result.conflicts?.length || result.applied?.categories !== 1) {
                      throw new Error("La nota cambió en otro dispositivo. Copia tus cambios y actualiza antes de volver a editar.");
                    }
                    setSeleccionado(nota);
                    setEdicionNota(null);
                    setMensaje("Nota guardada. Se sincronizará con el teléfono.");
                    await actualizar();
                  } catch (error) {
                    setMensaje(error.message);
                  } finally {
                    setOcupado(false);
                  }
                }}>
                  <label>Título<input value={edicionNota.titulo} required onChange={(event) => setEdicionNota({ ...edicionNota, titulo: event.target.value })} /></label>
                  <label>Contenido (el formato existente se muestra como HTML)
                    <textarea value={edicionNota.contenido} required rows={10} onChange={(event) => setEdicionNota({ ...edicionNota, contenido: event.target.value })} />
                  </label>
                  <div className="cuenta-acciones">
                    <button type="submit" disabled={ocupado}>Guardar nota</button>
                    <button type="button" disabled={ocupado} onClick={() => {
                      if (window.confirm("¿Descartar los cambios de la nota?")) setEdicionNota(null);
                    }}>Cancelar</button>
                  </div>
                </form>
              ) : <pre>{textoVisible(seleccionado)}</pre>}
            </article>}
          </section>
        </>
      )}
    </main>
  );
}
