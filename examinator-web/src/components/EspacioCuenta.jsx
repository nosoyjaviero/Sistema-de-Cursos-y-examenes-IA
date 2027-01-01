import { useCallback, useEffect, useState } from "react";
import { exigirHttpsRemoto, getApiBaseUrl, saveApiBaseUrl } from "../utils/apiBaseUrl";
import "./EspacioCuenta.css";

const SESSION_KEY = "examinator_pc_cuenta_temporal";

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
    response = await fetch(`${servidor}${path}`, {
      ...options,
      headers,
      credentials: "include",
    });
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
  const [mensaje, setMensaje] = useState("");
  const [mensajeTipo, setMensajeTipo] = useState("info");
  const [ocupado, setOcupado] = useState(false);
  const [modoAuth, setModoAuth] = useState("login");
  const [verClave, setVerClave] = useState(false);
  const [mostrarRestaurar, setMostrarRestaurar] = useState(false);
  const [necesitaSetup, setNecesitaSetup] = useState(false);
  const [setupClave, setSetupClave] = useState("");
  const [setupClaveConfirm, setSetupClaveConfirm] = useState("");
  const [archivoZip, setArchivoZip] = useState(null);
  const [zipSuperusuario, setZipSuperusuario] = useState("admin");
  const [zipClave, setZipClave] = useState("");
  const [recuperacionUsuario, setRecuperacionUsuario] = useState("");
  const [recuperacionNuevaClave, setRecuperacionNuevaClave] = useState("");
  const [mostrarRecuperacion, setMostrarRecuperacion] = useState(false);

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
    if (sesion) return undefined;
    let activo = true;
    solicitar("/api/setup/status")
      .then((data) => {
        if (activo && data?.needsSetup) {
          setNecesitaSetup(true);
        }
      })
      .catch(() => {
        // Si el servidor aún no responde, se mantiene el login normal.
      });
    return () => { activo = false; };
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

  const configurarAdminInicial = async (event) => {
    event.preventDefault();
    setOcupado(true);
    setMensaje("");
    setMensajeTipo("info");
    try {
      if (setupClave.length < 8) {
        throw new Error("La contraseña debe tener al menos 8 caracteres.");
      }
      if (setupClave !== setupClaveConfirm) {
        throw new Error("Las contraseñas no coinciden.");
      }
      const direccion = exigirHttpsRemoto(servidor);
      setServidor(saveApiBaseUrl(direccion));
      await solicitar("/api/setup/init-admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: setupClave }),
      });
      setNecesitaSetup(false);
      setUsuario("admin");
      setClave("");
      setSetupClave("");
      setSetupClaveConfirm("");
      setModoAuth("login");
      setMensajeTipo("ok");
      setMensaje('Superusuario "admin" configurado correctamente. Ya puedes iniciar sesión.');
    } catch (error) {
      setMensajeTipo("error");
      setMensaje(error.message);
    } finally {
      setOcupado(false);
    }
  };

  const restaurarDesdeZip = async (event) => {
    event.preventDefault();
    setOcupado(true);
    setMensaje("");
    setMensajeTipo("info");
    try {
      if (!archivoZip) {
        throw new Error("Selecciona el archivo de respaldo global (.zip).");
      }
      if (!zipSuperusuario.trim() || !zipClave) {
        throw new Error("Ingresa el superusuario y la contraseña del respaldo.");
      }
      const direccion = exigirHttpsRemoto(servidor);
      setServidor(saveApiBaseUrl(direccion));
      const formData = new FormData();
      formData.append("file", archivoZip);
      formData.append("username", zipSuperusuario.trim());
      formData.append("password", zipClave);
      const data = await solicitar("/api/backup/bootstrap-import", {
        method: "POST",
        body: formData,
      });
      setUsuario(data.username || zipSuperusuario.trim());
      setClave("");
      setZipClave("");
      setArchivoZip(null);
      setMostrarRestaurar(false);
      setNecesitaSetup(false);
      setModoAuth("login");
      setMensajeTipo("ok");
      setMensaje(
        `Respaldo restaurado (${data.archivos_restaurados} archivos y ${data.usuarios_restaurados} cuenta(s)). ` +
        `El superusuario activo ahora es "${data.username}". Ya puedes iniciar sesión.`,
      );
    } catch (error) {
      setMensajeTipo("error");
      setMensaje(error.message);
    } finally {
      setOcupado(false);
    }
  };

  const descargarArchivoRecuperacion = async () => {
    setOcupado(true);
    setMensaje("");
    setMensajeTipo("info");
    try {
      if (!zipSuperusuario.trim() || !zipClave) {
        throw new Error("Ingresa el superusuario y la contraseña maestra del respaldo.");
      }
      const direccion = exigirHttpsRemoto(servidor);
      setServidor(saveApiBaseUrl(direccion));
      const headers = new Headers({
        "X-Master-Backup-User": zipSuperusuario.trim(),
        "X-Master-Backup-Password": zipClave,
      });
      const response = await fetch(`${direccion}/api/backup/export?scope=global`, {
        method: "GET",
        headers,
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.detail || "No se pudo crear el archivo de recuperación.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `examinator-recuperacion-${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMensajeTipo("ok");
      setMensaje("Archivo de recuperación descargado. Guárdalo en un lugar privado.");
      setZipClave("");
    } catch (error) {
      setMensajeTipo("error");
      setMensaje(error.message);
    } finally {
      setOcupado(false);
    }
  };

  const restablecerClaveRecuperacion = async (event) => {
    event.preventDefault();
    setOcupado(true);
    setMensaje("");
    setMensajeTipo("info");
    try {
      if (!zipSuperusuario.trim() || !zipClave) {
        throw new Error("Ingresa el superusuario y la contraseña maestra.");
      }
      if (!recuperacionUsuario.trim()) {
        throw new Error("Ingresa el usuario cuya contraseña quieres restablecer.");
      }
      if (recuperacionNuevaClave.length < 8) {
        throw new Error("La nueva contraseña debe tener al menos 8 caracteres.");
      }
      const direccion = exigirHttpsRemoto(servidor);
      setServidor(saveApiBaseUrl(direccion));
      const response = await fetch(`${direccion}/api/admin/reset-password`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Master-Backup-User": zipSuperusuario.trim(),
          "X-Master-Backup-Password": zipClave,
        },
        body: JSON.stringify({
          username: recuperacionUsuario.trim(),
          new_password: recuperacionNuevaClave,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "No se pudo restablecer la contraseña.");
      }
      setRecuperacionNuevaClave("");
      setZipClave("");
      setMensajeTipo("ok");
      setMensaje(`Contraseña de "${data.username}" restablecida correctamente.`);
    } catch (error) {
      setMensajeTipo("error");
      setMensaje(error.message);
    } finally {
      setOcupado(false);
    }
  };

  if (!sesion && necesitaSetup) {
    return (
      <div className="cuenta-auth-page">
        <div className="cuenta-auth-glow cuenta-auth-glow-1" aria-hidden="true" />
        <div className="cuenta-auth-glow cuenta-auth-glow-2" aria-hidden="true" />

        <main className="cuenta-auth-card">
          <header className="cuenta-auth-header">
            <div className="cuenta-auth-logo" aria-hidden="true">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 2L2 7l10 5 10-5-10-5z" />
                <path d="M2 17l10 5 10-5" />
                <path d="M2 12l10 5 10-5" />
              </svg>
            </div>
            <div>
              <h1>Bienvenido a Examinator</h1>
              <p>Configura el superusuario inicial o importa un respaldo</p>
            </div>
          </header>

          <div className="cuenta-auth-tabs" role="tablist" aria-label="Configuración inicial">
            <button
              type="button"
              role="tab"
              aria-selected={!mostrarRestaurar}
              className={!mostrarRestaurar ? "active" : ""}
              onClick={() => {
                setMostrarRestaurar(false);
                setMensaje("");
              }}
            >
              Configurar admin
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mostrarRestaurar}
              className={mostrarRestaurar ? "active" : ""}
              onClick={() => {
                setMostrarRestaurar(true);
                setMensaje("");
              }}
            >
              Importar respaldo (.zip)
            </button>
          </div>

          {!mostrarRestaurar ? (
            <form className="cuenta-auth-form" onSubmit={configurarAdminInicial}>
              <p className="cuenta-hint">
                Crea la contraseña del superusuario <code>admin</code> (mínimo 8 caracteres). También servirá como contraseña maestra para respaldos globales.
              </p>
              <div className="cuenta-field">
                <label htmlFor="setup-pass">Contraseña para admin</label>
                <div className="cuenta-password-wrap">
                  <input
                    id="setup-pass"
                    type={verClave ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="Mínimo 8 caracteres"
                    value={setupClave}
                    onChange={(event) => setSetupClave(event.target.value)}
                    required
                  />
                  <button
                    type="button"
                    className="cuenta-password-toggle"
                    onClick={() => setVerClave((prev) => !prev)}
                  >
                    {verClave ? "Ocultar" : "Ver"}
                  </button>
                </div>
              </div>
              <div className="cuenta-field">
                <label htmlFor="setup-pass-confirm">Confirmar contraseña</label>
                <input
                  id="setup-pass-confirm"
                  type={verClave ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="Repite la contraseña"
                  value={setupClaveConfirm}
                  onChange={(event) => setSetupClaveConfirm(event.target.value)}
                  required
                />
              </div>
              <button type="submit" className="cuenta-btn-primary" disabled={ocupado}>
                {ocupado ? "Guardando…" : "Guardar contraseña de admin"}
              </button>
            </form>
          ) : (
            <form className="cuenta-auth-form" onSubmit={restaurarDesdeZip}>
              <p className="cuenta-hint">
                Selecciona tu respaldo global (<code>.zip</code>) e introduce el superusuario y la contraseña que vienen guardados en ese respaldo. Ese usuario quedará activo como superusuario.
              </p>
              <div className="cuenta-field">
                <label htmlFor="setup-zip">Archivo de respaldo (.zip)</label>
                <input
                  id="setup-zip"
                  type="file"
                  accept=".zip,application/zip"
                  onChange={(event) => setArchivoZip(event.target.files?.[0] || null)}
                  required
                />
              </div>
              <div className="cuenta-field">
                <label htmlFor="setup-zip-user">Superusuario del respaldo</label>
                <input
                  id="setup-zip-user"
                  autoComplete="off"
                  value={zipSuperusuario}
                  onChange={(event) => setZipSuperusuario(event.target.value)}
                  required
                />
              </div>
              <div className="cuenta-field">
                <label htmlFor="setup-zip-pass">Contraseña del respaldo</label>
                <input
                  id="setup-zip-pass"
                  type="password"
                  autoComplete="off"
                  value={zipClave}
                  onChange={(event) => setZipClave(event.target.value)}
                  required
                />
              </div>
              <button
                type="submit"
                className="cuenta-btn-primary"
                disabled={ocupado || !archivoZip || !zipSuperusuario.trim() || !zipClave}
              >
                {ocupado ? "Importando…" : "Importar respaldo y activar superusuario"}
              </button>
            </form>
          )}

          {mensaje && (
            <div role="alert" className={`cuenta-alert cuenta-alert-${mensajeTipo === "ok" ? "ok" : "error"}`}>
              {mensaje}
            </div>
          )}

          <div className="cuenta-auth-divider">
            <span>¿Ya tienes cuenta?</span>
          </div>
          <button
            type="button"
            className="cuenta-btn-ghost"
            onClick={() => {
              setNecesitaSetup(false);
              setMostrarRestaurar(false);
              setMensaje("");
            }}
          >
            <span>Ir al inicio de sesión</span>
            <span aria-hidden="true">→</span>
          </button>
        </main>
      </div>
    );
  }

  if (!sesion) {
    const esRegistro = modoAuth === "register";
    return (
      <div className="cuenta-auth-page">
        <div className="cuenta-auth-glow cuenta-auth-glow-1" aria-hidden="true" />
        <div className="cuenta-auth-glow cuenta-auth-glow-2" aria-hidden="true" />

        <main className="cuenta-auth-card">
          <header className="cuenta-auth-header">
            <div className="cuenta-auth-logo" aria-hidden="true">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 2L2 7l10 5 10-5-10-5z" />
                <path d="M2 17l10 5 10-5" />
                <path d="M2 12l10 5 10-5" />
              </svg>
            </div>
            <div>
              <h1>Examinator</h1>
              <p>Accede a tus cursos, notas, flashcards y exámenes</p>
            </div>
          </header>

          <div className="cuenta-auth-tabs" role="tablist" aria-label="Tipo de acceso">
            <button
              type="button"
              role="tab"
              aria-selected={!esRegistro}
              className={!esRegistro ? "active" : ""}
              onClick={() => {
                setModoAuth("login");
                setMensaje("");
              }}
            >
              Iniciar sesión
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={esRegistro}
              className={esRegistro ? "active" : ""}
              onClick={() => {
                setModoAuth("register");
                setMensaje("");
              }}
            >
              Crear cuenta
            </button>
          </div>

          <form
            className="cuenta-auth-form"
            onSubmit={async (event) => {
              event.preventDefault();
              setMensajeTipo(esRegistro ? "ok" : "error");
              await autenticar(esRegistro);
            }}
          >
            <div className="cuenta-field">
              <label htmlFor="auth-usuario">Usuario</label>
              <input
                id="auth-usuario"
                autoComplete="username"
                placeholder="Ej. javier o admin"
                value={usuario}
                onChange={(event) => setUsuario(event.target.value)}
                required
              />
            </div>

            <div className="cuenta-field">
              <label htmlFor="auth-clave">Contraseña</label>
              <div className="cuenta-password-wrap">
                <input
                  id="auth-clave"
                  type={verClave ? "text" : "password"}
                  autoComplete={esRegistro ? "new-password" : "current-password"}
                  placeholder={esRegistro ? "Mínimo 8 caracteres" : "Tu contraseña"}
                  value={clave}
                  onChange={(event) => setClave(event.target.value)}
                  required
                />
                <button
                  type="button"
                  className="cuenta-password-toggle"
                  onClick={() => setVerClave((prev) => !prev)}
                  aria-label={verClave ? "Ocultar contraseña" : "Mostrar contraseña"}
                >
                  {verClave ? "Ocultar" : "Ver"}
                </button>
              </div>
            </div>

            {esRegistro && (
              <p className="cuenta-hint">
                Usuario de 3 a 40 caracteres sin espacios (letras, números, punto, guion o guion bajo). Contraseña mínima de 8 caracteres.
              </p>
            )}

            <button type="submit" className="cuenta-btn-primary" disabled={ocupado}>
              {ocupado
                ? "Procesando…"
                : esRegistro
                  ? "Crear cuenta"
                  : "Iniciar sesión"}
            </button>
          </form>

          {mensaje && (
            <div
              role="alert"
              className={`cuenta-alert cuenta-alert-${
                mensaje.toLowerCase().includes("creada") ||
                mensaje.toLowerCase().includes("guardada") ||
                mensaje.toLowerCase().includes("restaurado") ||
                mensajeTipo === "ok"
                  ? "ok"
                  : "error"
              }`}
            >
              {mensaje}
            </div>
          )}

          <div className="cuenta-auth-divider">
            <span>Opciones de recuperación y servidor</span>
          </div>

          <div className="cuenta-auth-extras">
            <button
              type="button"
              className="cuenta-btn-ghost"
              disabled={ocupado}
              onClick={() => setMostrarRestaurar((prev) => !prev)}
            >
              <span>📦 {mostrarRestaurar ? "Ocultar restauración desde .zip" : "Restaurar desde respaldo global (.zip)"}</span>
              <span aria-hidden="true">{mostrarRestaurar ? "▲" : "▼"}</span>
            </button>

            {mostrarRestaurar && (
              <form className="cuenta-restore-panel" onSubmit={restaurarDesdeZip}>
                <p className="cuenta-hint">
                  Selecciona tu respaldo global (<code>.zip</code>) e introduce el superusuario y la contraseña guardados dentro. Ese usuario quedará activo como superusuario.
                </p>
                <div className="cuenta-field">
                  <label htmlFor="restore-zip">Archivo de respaldo (.zip)</label>
                  <input
                    id="restore-zip"
                    type="file"
                    accept=".zip,application/zip"
                    onChange={(event) => setArchivoZip(event.target.files?.[0] || null)}
                    required
                  />
                </div>
                <div className="cuenta-field">
                  <label htmlFor="restore-user">Superusuario del respaldo</label>
                  <input
                    id="restore-user"
                    autoComplete="off"
                    value={zipSuperusuario}
                    onChange={(event) => setZipSuperusuario(event.target.value)}
                    required
                  />
                </div>
                <div className="cuenta-field">
                  <label htmlFor="restore-pass">Contraseña del respaldo</label>
                  <input
                    id="restore-pass"
                    type="password"
                    autoComplete="off"
                    value={zipClave}
                    onChange={(event) => setZipClave(event.target.value)}
                    required
                  />
                </div>
                <button
                  type="submit"
                  className="cuenta-btn-secondary"
                  disabled={ocupado || !archivoZip || !zipSuperusuario.trim() || !zipClave}
                >
                  Importar respaldo y activar superusuario
                </button>
              </form>
            )}

            <button
              type="button"
              className="cuenta-btn-ghost"
              disabled={ocupado}
              onClick={() => setMostrarRecuperacion((prev) => !prev)}
            >
              <span>🔐 {mostrarRecuperacion ? "Ocultar recuperación" : "Recuperar cuenta o contraseña"}</span>
              <span aria-hidden="true">{mostrarRecuperacion ? "▲" : "▼"}</span>
            </button>

            {mostrarRecuperacion && (
              <div className="cuenta-restore-panel">
                <p className="cuenta-hint">
                  Usa el usuario superusuario y su contraseña maestra para descargar un respaldo global o restablecer la contraseña de una cuenta. Las contraseñas se almacenan cifradas y no pueden mostrarse.
                </p>
                <div className="cuenta-field">
                  <label htmlFor="recovery-superuser">Superusuario</label>
                  <input
                    id="recovery-superuser"
                    autoComplete="off"
                    value={zipSuperusuario}
                    onChange={(event) => setZipSuperusuario(event.target.value)}
                  />
                </div>
                <div className="cuenta-field">
                  <label htmlFor="recovery-master-password">Contraseña maestra</label>
                  <input
                    id="recovery-master-password"
                    type="password"
                    autoComplete="off"
                    value={zipClave}
                    onChange={(event) => setZipClave(event.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="cuenta-btn-secondary"
                  disabled={ocupado || !zipSuperusuario.trim() || !zipClave}
                  onClick={descargarArchivoRecuperacion}
                >
                  Descargar archivo de recuperación (.zip)
                </button>

                <form className="cuenta-auth-form" onSubmit={restablecerClaveRecuperacion}>
                  <div className="cuenta-field">
                    <label htmlFor="recovery-username">Cuenta a recuperar</label>
                    <input
                      id="recovery-username"
                      autoComplete="off"
                      placeholder="Ej. javier"
                      value={recuperacionUsuario}
                      onChange={(event) => setRecuperacionUsuario(event.target.value)}
                      required
                    />
                  </div>
                  <div className="cuenta-field">
                    <label htmlFor="recovery-new-password">Nueva contraseña</label>
                    <input
                      id="recovery-new-password"
                      type="password"
                      autoComplete="new-password"
                      placeholder="Mínimo 8 caracteres"
                      value={recuperacionNuevaClave}
                      onChange={(event) => setRecuperacionNuevaClave(event.target.value)}
                      required
                    />
                  </div>
                  <button
                    type="submit"
                    className="cuenta-btn-primary"
                    disabled={ocupado || !zipSuperusuario.trim() || !zipClave || !recuperacionUsuario.trim() || recuperacionNuevaClave.length < 8}
                  >
                    Restablecer contraseña
                  </button>
                </form>
              </div>
            )}

            <details className="cuenta-server-details">
              <summary>⚙️ Dirección del servidor ({servidor})</summary>
              <div className="cuenta-server-body">
                <p className="cuenta-hint">
                  Para conexión segura usa <code>https://localhost:8000</code> tras instalar su autoridad local.
                </p>
                <div className="cuenta-server-row">
                  <input
                    aria-label="Servidor de Examinator"
                    value={servidor}
                    onChange={(event) => setServidor(event.target.value)}
                  />
                  <button
                    type="button"
                    className="cuenta-btn-secondary"
                    disabled={ocupado}
                    onClick={() => {
                      try {
                        setServidor(saveApiBaseUrl(servidor));
                        setMensajeTipo("ok");
                        setMensaje("Dirección del servidor guardada.");
                      } catch (error) {
                        setMensajeTipo("error");
                        setMensaje(error.message);
                      }
                    }}
                  >
                    Guardar
                  </button>
                </div>
              </div>
            </details>
          </div>
        </main>
      </div>
    );
  }

  const inicialUsuario = String(sesion.username || "?").trim().charAt(0).toUpperCase();

  return (
    <div className="cuenta-pc-page">
      <div className="cuenta-auth-glow cuenta-auth-glow-1" aria-hidden="true" />
      <div className="cuenta-auth-glow cuenta-auth-glow-2" aria-hidden="true" />

      <main className="cuenta-pc">
        <header className="cuenta-cabecera">
          <div className="cuenta-cabecera-identidad">
            <div className="cuenta-avatar" aria-hidden="true">{inicialUsuario}</div>
            <div>
              <h1>Examinator · {sesion.username}</h1>
              <p>Datos de esta cuenta en la PC</p>
            </div>
          </div>
          <button
            type="button"
            className="cuenta-btn-secondary"
            disabled={ocupado}
            onClick={async () => {
              setOcupado(true);
              try {
                await solicitar("/api/accounts/logout", { method: "POST", token: sesion.token });
                sessionStorage.removeItem(SESSION_KEY);
                setSesion(null);
                setDatos(null);
                setEstado(null);
                setMensaje("");
              } catch (error) {
                setMensaje(`No se pudo cerrar la sesión: ${error.message}`);
              } finally {
                setOcupado(false);
              }
            }}
          >
            Cerrar sesión
          </button>
        </header>

        <p className="cuenta-aviso">
          Modo de transición: puedes administrar tu cuenta y autorizar teléfonos aquí.
          Para usar todas las herramientas de estudio pulsa «Ir a la aplicación».
        </p>

        {mensaje && <p className="cuenta-status-banner" role="status">{mensaje}</p>}
        {!estado && <p className="cuenta-muted">Comprobando la cuenta…</p>}

        {estado && !estado.ready && (
          <section className="cuenta-card">
            <h2>Preparar datos de esta cuenta</h2>
            <p className="cuenta-muted">{estado.legacyExists
              ? "Hay datos de esta cuenta en la ubicación anterior. Se copiarán sin borrar los originales; no se sobrescribirán conflictos."
              : "Se creará una carpeta vacía para esta cuenta sin modificar los datos antiguos compartidos."}</p>
            <button
              type="button"
              className="cuenta-btn-primary cuenta-btn-inline"
              disabled={ocupado}
              onClick={() => {
                if (!window.confirm("¿Preparar la carpeta de esta cuenta?")) return;
                ejecutar(async () => {
                  const result = await solicitar("/api/accounts/prepare-workspace", { method: "POST", token: sesion.token });
                  return `Carpeta preparada; ${result.copied} archivo(s) copiados.`;
                });
              }}
            >
              Preparar carpeta de cuenta
            </button>
          </section>
        )}

        {estado?.ready && (
          <>
            <div className="cuenta-toolbar">
              <button
                type="button"
                className="cuenta-btn-secondary"
                disabled={ocupado}
                onClick={() => ejecutar(async () => "Datos actualizados.")}
              >
                ↻ Actualizar datos
              </button>
              {sesion.username === "javier" && (
                <button
                  type="button"
                  className="cuenta-btn-secondary"
                  disabled={ocupado}
                  onClick={() => {
                    if (!window.confirm("¿Copiar los datos compartidos anteriores a Javier sin borrar los originales?")) return;
                    ejecutar(async () => {
                      const result = await solicitar("/api/accounts/copy-javier-data", { method: "POST", token: sesion.token });
                      return `Copia completada: ${result.copied} archivo(s) nuevos.`;
                    });
                  }}
                >
                  Copiar datos compartidos a Javier
                </button>
              )}
            </div>

            <section className="cuenta-card">
              <div className="cuenta-card-header">
                <h2>Solicitudes de teléfono</h2>
                <span className="cuenta-badge">{pendientes.length}</span>
              </div>
              {!pendientes.length && <p className="cuenta-muted">No hay solicitudes pendientes.</p>}
              {pendientes.map((solicitud) => (
                <div key={solicitud.id} className="cuenta-solicitud-row">
                  <span>{solicitud.deviceName || "Teléfono"}</span>
                  <div className="cuenta-acciones-inline">
                    {["approve", "reject"].map((accion) => (
                      <button
                        type="button"
                        key={accion}
                        className={accion === "approve" ? "cuenta-btn-primary cuenta-btn-inline" : "cuenta-btn-secondary"}
                        disabled={ocupado}
                        onClick={() => ejecutar(async () => {
                          await solicitar(`/api/mobile-sync/pair/pending/${encodeURIComponent(solicitud.id)}/${accion}`, { method: "POST", token: sesion.token });
                          return accion === "approve" ? "Teléfono autorizado." : "Solicitud rechazada.";
                        })}
                      >
                        {accion === "approve" ? "Autorizar" : "Rechazar"}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
