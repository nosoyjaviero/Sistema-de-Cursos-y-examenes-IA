import { useState } from "react";
import "./BarraSincronizacion.css";

const ICONOS = { buscando: "🔍", activo: "🔄", ok: "✅", aviso: "⚠️", error: "❌" };

export function SelectorServidor({ servidores, actual, elegir, buscar }) {
  return (
    <div className="selector-servidor">
      {servidores.length === 0 && <span>No se ha encontrado ninguna PC en esta red.</span>}
      {servidores.length > 1 && !actual && (
        <strong>Hay {servidores.length} PC con Examinator. Elige la tuya:</strong>
      )}
      {servidores.map((servidor) => (
        <button key={servidor.serverId} type="button"
          className={actual?.serverId === servidor.serverId ? "btn-primary" : "btn-secondary"}
          aria-pressed={actual?.serverId === servidor.serverId}
          onClick={() => elegir(servidor)}>
          🖥️ {servidor.equipo || servidor.name} · {servidor.host}
        </button>
      ))}
      <button type="button" className="btn-secondary" onClick={buscar}>Buscar de nuevo</button>
    </div>
  );
}

export default function BarraSincronizacion({ estado, texto, reintentar, verConexion, selector }) {
  const [minimizada, setMinimizada] = useState(false);
  const { tipo, porcentaje = 0 } = estado;
  const porElegir = !selector.actual && selector.servidores.length > 0;
  const barra = (tipo === "activo" || tipo === "buscando") && (
    <progress aria-label="Progreso de la sincronización" max="100"
      value={tipo === "activo" ? porcentaje : undefined} />
  );

  if (minimizada) {
    return (
      <button type="button" className={`barra-sync barra-sync-mini ${tipo}`}
        onClick={() => setMinimizada(false)}>
        {ICONOS[tipo]} {tipo === "activo" ? `${porcentaje} %` : tipo === "error" ? "Error de sincronización" : "Sincronización"}
        {barra}
      </button>
    );
  }
  return (
    <div className={`barra-sync ${tipo}`} role={tipo === "error" ? "alert" : "status"}>
      <div className="barra-sync-fila">
        <span className="barra-sync-texto">{ICONOS[tipo]} {texto}</span>
        <button type="button" className="barra-sync-minimizar" aria-label="Minimizar"
          onClick={() => setMinimizada(true)}>—</button>
      </div>
      {barra}
      {porElegir && <SelectorServidor {...selector} />}
      <div className="barra-sync-acciones">
        {(tipo === "error" || tipo === "aviso") && reintentar && (
          <button type="button" className="btn-secondary" onClick={reintentar}>Reintentar</button>
        )}
        {verConexion && (
          <button type="button" className="btn-secondary" onClick={verConexion}>Ver conexión</button>
        )}
      </div>
    </div>
  );
}
