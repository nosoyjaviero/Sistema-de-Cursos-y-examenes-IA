// import { useRef, useState } from "react";
// import { AjustesSeguridad, huellaCertificado, normalizarHuella, presentarHuella } from "../utils/certificadoLocal";

// export default function CertificadoSincronizacion({ primeraVez }) {
//   const [archivo, setArchivo] = useState(null);
//   const [esperada, setEsperada] = useState(import.meta.env.VITE_CERT_SHA256 || "");
//   const [mensaje, setMensaje] = useState("");
//   const [verificado, setVerificado] = useState(false);
//   const [abierto, setAbierto] = useState(Boolean(primeraVez));
//   const version = useRef(0);

//   const verificar = async () => {
//     const intento = ++version.current;
//     setVerificado(false);
//     try {
//       const huella = await huellaCertificado(archivo);
//       if (intento !== version.current) return;
//       if (huella !== normalizarHuella(esperada)) {
//         throw new Error("La huella no coincide. No instales este archivo; comprueba el certificado directamente en la PC.");
//       }
//       setVerificado(true);
//       setMensaje(`Huella coincidente: ${presentarHuella(huella)}. Abre Ajustes e instala este mismo archivo como certificado de CA.`);
//     } catch (error) {
//       if (intento === version.current) setMensaje(error.message);
//     }
//   };

//   return <details open={abierto} onToggle={(event) => setAbierto(event.currentTarget.open)} style={{ margin: "1rem 0" }}>
//     <summary>🔒 Preparar conexión HTTPS</summary>
//     <ol>
//       <li>En la PC inicia Examinator y deja visible la huella SHA-256 que muestra la ventana.</li>
//       <li>Conecta y desbloquea el teléfono por USB; si Android lo solicita, permite la transferencia de archivos.</li>
//       <li>En Windows pulsa Win+R, escribe <code>%LOCALAPPDATA%\Examinator\tls</code> y pulsa Aceptar.
//         Copia únicamente <code>autoridad-publica.crt</code> a Descargas del teléfono.
//         No copies los archivos privados.</li>
//       <li>Selecciona abajo el archivo de Descargas y compara su huella con la de la ventana de la PC,
//         no con un dato recibido por la red.</li>
//       <li>Si coincide, abre Ajustes e instala el mismo archivo como certificado de CA.
//         Después vuelve aquí y usa «Probar conexión».</li>
//     </ol>
//     <p>Instalar una autoridad amplía la confianza del teléfono. Android 11 o posterior exige
//       que la instales tú desde Ajustes; Examinator no puede hacerlo automáticamente.</p>
//     <label>Certificado público de la PC
//       <input type="file" accept=".crt,.cer,.pem,application/x-x509-ca-cert"
//         onChange={(event) => {
//           version.current += 1;
//           setArchivo(event.target.files?.[0] || null);
//           setVerificado(false);
//           setMensaje("");
//         }} />
//     </label>
//     <label>Huella SHA-256 mostrada en la PC
//       <input value={esperada} onChange={(event) => {
//         version.current += 1;
//         setEsperada(event.target.value);
//         setVerificado(false);
//         setMensaje("");
//       }} autoCapitalize="characters" autoCorrect="off" />
//     </label>
//     <div className="api-connection-actions">
//       <button type="button" className="btn-secondary" disabled={!archivo || !esperada.trim()} onClick={verificar}>
//         Comparar huella
//       </button>
//       <button type="button" className="btn-secondary" disabled={!verificado} onClick={async () => {
//         try {
//           await AjustesSeguridad.openSecuritySettings();
//           setMensaje("En Ajustes, elige instalar un certificado de CA y selecciona el mismo archivo verificado. Después vuelve y usa «Probar conexión».");
//         } catch (error) {
//           setMensaje(`No se pudieron abrir los ajustes: ${error.message}. Abre los ajustes de seguridad manualmente.`);
//         }
//       }}>
//         Abrir ajustes de seguridad
//       </button>
//     </div>
//     {mensaje && <p role="status">{mensaje}</p>}
//   </details>;
// }
export default function CertificadoSincronizacion() {
  return null;
}