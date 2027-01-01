import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./VisorImagen.css";

export default function VisorImagen() {
  const [imagen, setImagen] = useState(null);
  const [imagenEditable, setImagenEditable] = useState(null);
  const [escala, setEscala] = useState(1);
  const [anchoBase, setAnchoBase] = useState(0);
  const cerrarRef = useRef(null);
  const origenRef = useRef(null);
  const areaRef = useRef(null);

  useEffect(() => {
    const abrir = (event) => {
      if (event.target.closest?.(".visor-imagen-accion")) return;
      const editable = event.target.closest?.(".editor-html-simple[contenteditable='true'] img");
      if (editable) {
        setImagenEditable(editable);
        return;
      }
      if (!event.target.closest?.(".editor-html-simple, .controles-imagen")) {
        setImagenEditable(null);
      }
      const img = event.target.closest?.(
        "img[data-visor-imagen], .nota-repaso-contenido img, .editor-html-simple[contenteditable='false'] img",
      );
      if (!img || !img.currentSrc || !img.naturalWidth) return;
      event.preventDefault();
      event.stopPropagation();
      origenRef.current = img;
      setEscala(1);
      setAnchoBase(0);
      setImagen({ src: img.currentSrc, alt: img.alt || "Imagen ampliada" });
    };
    document.addEventListener("click", abrir, true);
    const activar = (event) => {
      if ((event.key === "Enter" || event.key === " ") && event.target.matches?.("img[data-visor-imagen]")) {
        event.preventDefault();
        event.target.click();
      }
    };
    document.addEventListener("keydown", activar, true);
    return () => {
      document.removeEventListener("click", abrir, true);
      document.removeEventListener("keydown", activar, true);
    };
  }, []);

  useEffect(() => {
    if (!imagen) return undefined;
    cerrarRef.current?.focus();
    const teclado = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setImagen(null);
      }
    };
    document.addEventListener("keydown", teclado, true);
    return () => {
      document.removeEventListener("keydown", teclado, true);
      origenRef.current?.focus();
    };
  }, [imagen]);

  if (!imagen) {
    if (!imagenEditable?.isConnected) return null;
    return createPortal(
      <button
        type="button"
        className="visor-imagen-accion"
        onClick={(event) => {
          event.stopPropagation();
          if (!imagenEditable.isConnected || !imagenEditable.currentSrc || !imagenEditable.naturalWidth) {
            setImagenEditable(null);
            return;
          }
          origenRef.current = event.currentTarget;
          setEscala(1);
          setAnchoBase(0);
          setImagen({ src: imagenEditable.currentSrc, alt: imagenEditable.alt || "Imagen ampliada" });
        }}
      >
        Ampliar imagen
      </button>,
      document.body,
    );
  }
  return createPortal(
    <div className="visor-imagen" role="dialog" aria-modal="true" aria-label="Visor de imagen" onClick={() => setImagen(null)}>
      <div className="visor-imagen-barra" onClick={(event) => event.stopPropagation()}>
        <button type="button" aria-label="Reducir imagen" onClick={() => setEscala((valor) => Math.max(0.5, valor - 0.25))}>−</button>
        <span aria-live="polite">{Math.round(escala * 100)}%</span>
        <button type="button" aria-label="Ampliar imagen" onClick={() => setEscala((valor) => Math.min(5, valor + 0.25))}>+</button>
        <button type="button" onClick={() => setEscala(1)}>Restablecer</button>
        <button type="button" ref={cerrarRef} onClick={() => setImagen(null)}>Cerrar</button>
      </div>
      <div ref={areaRef} className="visor-imagen-area" onClick={(event) => event.stopPropagation()}>
        <img
          src={imagen.src}
          alt={imagen.alt}
          onLoad={(event) => {
            const img = event.currentTarget;
            const area = areaRef.current;
            setAnchoBase(img.naturalWidth * Math.min(1, area.clientWidth / img.naturalWidth, area.clientHeight / img.naturalHeight));
          }}
          style={{ width: anchoBase ? `${anchoBase * escala}px` : "auto", maxWidth: anchoBase ? "none" : "100%" }}
        />
      </div>
      <p>Usa + y − para ampliar. En Android, también puedes pellizcar la pantalla.</p>
    </div>,
    document.body,
  );
}
