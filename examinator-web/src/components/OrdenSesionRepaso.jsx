import { contarFallosSesionRepaso } from "../utils/ordenSesionRepaso";

export default function OrdenSesionRepaso({ tipo, item, orden, onChange }) {
  return (
    <div className="orden-sesion-repaso">
      <label>
        Orden de los siguientes:
        <select value={orden} onChange={(event) => onChange(event.target.value)}>
          <option value="original">Orden original de carga</option>
          <option value="revision_asc">Próximo repaso: más antiguo primero</option>
          <option value="revision_desc">Próximo repaso: más reciente primero</option>
          <option value="fallos">Más fallados primero</option>
        </select>
      </label>
      <span>Fallos registrados de este elemento: {contarFallosSesionRepaso(item, tipo)}</span>
      <small>El elemento actual se mantiene; el orden se aplica a los siguientes.</small>
    </div>
  );
}
