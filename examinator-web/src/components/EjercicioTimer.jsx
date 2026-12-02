import React, { useEffect, useId, useRef, useState } from "react";
import "./EjercicioTimer.css";

const DURACION_INICIAL_MINUTOS = 5;

const formatearTiempo = (segundos) => {
  const minutos = Math.floor(segundos / 60);
  const restoSegundos = segundos % 60;
  return `${String(minutos).padStart(2, "0")}:${String(restoSegundos).padStart(2, "0")}`;
};

const normalizarDuracion = (minutos) => {
  const valor = Number(minutos);
  if (!Number.isFinite(valor) || valor < 1) return DURACION_INICIAL_MINUTOS;
  return Math.min(Math.floor(valor), 180);
};

export default function EjercicioTimer({
  contador,
  variante = "",
  autoStart = true,
}) {
  const identificador = useId();
  const [tiempoTranscurrido, setTiempoTranscurrido] = useState(0);
  const [cronometroActivo, setCronometroActivo] = useState(autoStart);
  const [minutosLimite, setMinutosLimite] = useState(
    String(DURACION_INICIAL_MINUTOS),
  );
  const [tiempoRestante, setTiempoRestante] = useState(
    DURACION_INICIAL_MINUTOS * 60,
  );
  const [temporizadorActivo, setTemporizadorActivo] = useState(false);
  const [tiempoAgotado, setTiempoAgotado] = useState(false);
  const inicioCronometroRef = useRef(null);
  const inicioTemporizadorRef = useRef(null);
  const baseTemporizadorRef = useRef(DURACION_INICIAL_MINUTOS * 60);

  useEffect(() => {
    if (!cronometroActivo) return undefined;
    if (inicioCronometroRef.current === null) {
      inicioCronometroRef.current = Date.now();
    }

    const actualizarCronometro = () => {
      setTiempoTranscurrido(
        Math.floor((Date.now() - inicioCronometroRef.current) / 1000),
      );
    };
    const intervalo = window.setInterval(actualizarCronometro, 1000);
    return () => window.clearInterval(intervalo);
  }, [cronometroActivo]);

  useEffect(() => {
    if (!temporizadorActivo) return undefined;

    const actualizarTemporizador = () => {
      const transcurrido = Math.floor(
        (Date.now() - inicioTemporizadorRef.current) / 1000,
      );
      const restante = Math.max(0, baseTemporizadorRef.current - transcurrido);
      setTiempoRestante(restante);

      if (restante === 0) {
        setTemporizadorActivo(false);
        setTiempoAgotado(true);
      }
    };
    const intervalo = window.setInterval(actualizarTemporizador, 250);
    return () => window.clearInterval(intervalo);
  }, [temporizadorActivo]);

  const iniciarTemporizador = () => {
    if (tiempoRestante === 0) {
      const nuevaDuracion = normalizarDuracion(minutosLimite) * 60;
      setTiempoRestante(nuevaDuracion);
      baseTemporizadorRef.current = nuevaDuracion;
      setTiempoAgotado(false);
    } else {
      baseTemporizadorRef.current = tiempoRestante;
    }

    inicioTemporizadorRef.current = Date.now();
    setTemporizadorActivo(true);
    setTiempoAgotado(false);
  };

  const reiniciarTemporizador = () => {
    const nuevaDuracion = normalizarDuracion(minutosLimite) * 60;
    setMinutosLimite(String(normalizarDuracion(minutosLimite)));
    setTiempoRestante(nuevaDuracion);
    baseTemporizadorRef.current = nuevaDuracion;
    setTemporizadorActivo(false);
    setTiempoAgotado(false);
  };

  const alternarCronometro = () => {
    if (cronometroActivo) {
      setTiempoTranscurrido(
        Math.floor((Date.now() - inicioCronometroRef.current) / 1000),
      );
      setCronometroActivo(false);
      return;
    }

    inicioCronometroRef.current =
      Date.now() - tiempoTranscurrido * 1000;
    setCronometroActivo(true);
  };

  const reiniciarCronometro = () => {
    setTiempoTranscurrido(0);
    inicioCronometroRef.current = Date.now();
  };

  const actualizarDuracion = (valor) => {
    setMinutosLimite(valor);
    if (temporizadorActivo) return;

    const nuevaDuracion = normalizarDuracion(valor) * 60;
    setTiempoRestante(nuevaDuracion);
    baseTemporizadorRef.current = nuevaDuracion;
    setTiempoAgotado(false);
  };

  return (
    <section
      className={`ejercicio-timer ${variante}`.trim()}
      aria-label="Temporizador y cronómetro del ejercicio"
    >
      <div className="ejercicio-timer-cabecera">
        <span className="ejercicio-timer-titulo">⏱️ Tiempo del ejercicio</span>
        {contador && <span className="ejercicio-timer-contador">{contador}</span>}
      </div>

      <div className="ejercicio-timer-controles">
        <div className="ejercicio-timer-reloj">
          <span className="ejercicio-timer-etiqueta">Transcurrido</span>
          <strong aria-live="off">{formatearTiempo(tiempoTranscurrido)}</strong>
          <button
            type="button"
            className="ejercicio-timer-boton secundario"
            onClick={alternarCronometro}
          >
            {cronometroActivo
              ? "Pausar"
              : tiempoTranscurrido === 0
                ? "Iniciar"
                : "Continuar"}
          </button>
          <button
            type="button"
            className="ejercicio-timer-boton secundario"
            onClick={reiniciarCronometro}
            aria-label="Reiniciar cronómetro"
          >
            Reiniciar
          </button>
        </div>

        <div className="ejercicio-timer-reloj cuenta-regresiva">
          <label
            className="ejercicio-timer-etiqueta"
            htmlFor={`duracion-ejercicio-${identificador}`}
          >
            Tiempo límite
          </label>
          <strong
            className={tiempoRestante <= 60 ? "tiempo-casi-agotado" : ""}
            aria-live="off"
          >
            {formatearTiempo(tiempoRestante)}
          </strong>
          <div className="ejercicio-timer-ajustes">
            <input
              id={`duracion-ejercicio-${identificador}`}
              type="number"
              min="1"
              max="180"
              step="1"
              value={minutosLimite}
              onChange={(evento) => actualizarDuracion(evento.target.value)}
              disabled={temporizadorActivo}
              aria-label="Duración del temporizador en minutos"
            />
            <span>min</span>
            <button
              type="button"
              className="ejercicio-timer-boton"
              onClick={
                temporizadorActivo
                  ? () => setTemporizadorActivo(false)
                  : iniciarTemporizador
              }
            >
              {temporizadorActivo ? "Pausar" : "Iniciar"}
            </button>
            <button
              type="button"
              className="ejercicio-timer-boton secundario"
              onClick={reiniciarTemporizador}
              aria-label="Reiniciar temporizador"
            >
              Reiniciar
            </button>
          </div>
        </div>
      </div>

      {tiempoAgotado && (
        <div className="ejercicio-timer-alerta" role="alert">
          <span>⏰ Se acabó el tiempo de este ejercicio.</span>
          <button
            type="button"
            className="ejercicio-timer-boton"
            onClick={iniciarTemporizador}
          >
            Iniciar de nuevo
          </button>
        </div>
      )}
    </section>
  );
}
