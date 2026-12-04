from pathlib import Path
import shutil
import uuid


EXTENSIONES_IMAGEN = {
    ".avif",
    ".bmp",
    ".gif",
    ".heic",
    ".jpeg",
    ".jpg",
    ".png",
    ".svg",
    ".tif",
    ".tiff",
    ".webp",
}


def reubicar_imagenes_practica(
    practica,
    extracciones_path,
    carpeta_destino,
    carpeta_origen=None,
):
    raiz = Path(extracciones_path).resolve()
    destino = Path(carpeta_destino).resolve()
    try:
        destino.relative_to(raiz)
    except ValueError as error:
        raise ValueError("La carpeta destino de las imágenes debe estar dentro de extracciones.") from error

    origen_practica = Path(carpeta_origen).resolve() if carpeta_origen else None
    rutas_reubicadas = {}
    imagenes_origen = []
    imagenes_copiadas = []

    def resolver_archivo_imagen(origen_esperado):
        origen_esperado = origen_esperado.resolve()
        if origen_esperado.is_file():
            return origen_esperado

        carpeta_busqueda = origen_esperado.parent
        while carpeta_busqueda != raiz and not carpeta_busqueda.is_dir():
            carpeta_busqueda = carpeta_busqueda.parent
        if carpeta_busqueda == raiz:
            return None

        coincidencias = [
            candidato.resolve()
            for candidato in carpeta_busqueda.rglob(origen_esperado.name)
            if candidato.is_file()
        ]
        return coincidencias[0] if len(coincidencias) == 1 else None

    def reubicar(valor, contexto_imagen=False):
        if isinstance(valor, dict):
            return {
                clave: reubicar(
                    contenido,
                    contexto_imagen
                    or any(
                        indicador in str(clave).lower()
                        for indicador in ("image", "imagen", "foto")
                    ),
                )
                for clave, contenido in valor.items()
            }
        if isinstance(valor, list):
            return [reubicar(elemento, contexto_imagen) for elemento in valor]
        if not isinstance(valor, str):
            return valor

        normalizada = valor.replace("\\", "/")
        ruta_sin_query = normalizada.split("?", 1)[0].split("#", 1)[0]
        if (
            not contexto_imagen
            and Path(ruta_sin_query).suffix.lower() not in EXTENSIONES_IMAGEN
        ):
            return valor

        indice_extracciones = normalizada.find("extracciones/")
        if indice_extracciones >= 0:
            prefijo = normalizada[:indice_extracciones] + "extracciones/"
            ruta_relativa = normalizada[
                indice_extracciones + len("extracciones/") :
            ]
            origen_imagen = resolver_archivo_imagen(raiz / ruta_relativa)
            if origen_imagen is None:
                return valor
        else:
            if normalizada.startswith(("http://", "https://", "data:")):
                return valor
            prefijo = "extracciones/"
            candidatos = []
            if origen_practica:
                candidatos.append(origen_practica / normalizada)
            candidatos.append(raiz / normalizada)
            origen_imagen = None
            for candidato in candidatos:
                origen_imagen = resolver_archivo_imagen(candidato)
                if origen_imagen is not None:
                    break
            if origen_imagen is None:
                return valor

        try:
            origen_imagen.relative_to(raiz)
        except ValueError:
            return valor
        if not origen_imagen.is_file():
            return valor

        if origen_imagen in rutas_reubicadas:
            destino_imagen = rutas_reubicadas[origen_imagen]
        else:
            try:
                ruta_dentro_curso = origen_imagen.relative_to(origen_practica)
            except (ValueError, TypeError):
                ruta_dentro_curso = Path("imagenes_practica") / origen_imagen.name

            destino_imagen = (destino / ruta_dentro_curso).resolve()
            try:
                destino_imagen.relative_to(raiz)
            except ValueError as error:
                raise ValueError("La ruta destino de una imagen sale de extracciones.") from error
            if destino_imagen == origen_imagen:
                return valor
            if destino_imagen.exists():
                destino_imagen = destino_imagen.with_name(
                    f"{destino_imagen.stem}_{uuid.uuid4().hex[:8]}{destino_imagen.suffix}"
                )
            destino_imagen.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(origen_imagen, destino_imagen)
            rutas_reubicadas[origen_imagen] = destino_imagen
            imagenes_origen.append(origen_imagen)
            imagenes_copiadas.append(destino_imagen)

        ruta_nueva = destino_imagen.relative_to(raiz).as_posix()
        return f"{prefijo}{ruta_nueva}"

    try:
        practica_actualizada = reubicar(practica)
    except Exception:
        for imagen in imagenes_copiadas:
            imagen.unlink(missing_ok=True)
        raise

    return practica_actualizada, imagenes_origen, imagenes_copiadas
