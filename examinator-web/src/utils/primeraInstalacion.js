/** Modelos que faltan en una instalación nueva: el recomendado según la RAM y el de NPU si lo hay. */
export function modelosPendientes(estado) {
  if (!estado?.supported) return [];
  return [estado.recomendado, "npu"]
    .filter((clave) => {
      const modelo = estado[clave];
      return modelo?.supported && modelo.descargable && !modelo.available;
    })
    .map((clave) => ({ clave, nombre: estado[clave].nombre, bytes: estado[clave].bytes }));
}
