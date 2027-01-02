"""Transcripción de audio y video con Whisper (faster-whisper) en la PC.

La usan api_server.py (pestaña Transcripciones) y servidor_ia.py (móviles y otros
equipos de la red). El audio recibido se borra al terminar: solo se conserva el texto.
"""

import gc
import base64
import os
import queue
import re
import sys
import sysconfig
import tempfile
import threading
import time
import uuid
from pathlib import Path

MODELOS = {
    "tiny": "Tiny · 75 MB",
    "base": "Base · 145 MB",
    "small": "Small · 485 MB",
    "medium": "Medium · 1.5 GB",
    "large-v3-turbo": "Large v3 Turbo · 1.6 GB (recomendado)",
    "large-v3": "Large v3 · 3.1 GB (máxima precisión)",
}
MODELO_PREDETERMINADO = "large-v3-turbo"
MAXIMO_ARCHIVO = 4 * 1024 * 1024 * 1024
CONSERVAR_SEGUNDOS = 24 * 60 * 60
LIBERAR_MODELO_SEGUNDOS = 5 * 60
TERMINADOS = {"listo", "error", "cancelado"}


class Cancelado(Exception):
    pass


def _preparar_cuda():
    """Los paquetes nvidia-* de pip dejan las DLL fuera de la ruta de búsqueda de Windows."""
    if sys.platform != "win32":
        return
    for carpeta in Path(sysconfig.get_paths()["purelib"], "nvidia").glob("*/bin"):
        os.environ["PATH"] = f"{carpeta}{os.pathsep}{os.environ['PATH']}"


class Motor:
    """Carga un modelo a la vez; usa la GPU NVIDIA si puede y si no, la CPU."""

    def __init__(self):
        self._modelo = None
        self._cargado = None
        self._sin_gpu = False

    def modelos_descargados(self):
        try:
            from faster_whisper.utils import download_model
        except ImportError:
            return set()
        descargados = set()
        for nombre in MODELOS:
            try:
                download_model(nombre, local_files_only=True)
                descargados.add(nombre)
            except Exception:  # huggingface_hub lanza varios tipos si no está en caché.
                pass
        return descargados

    def descargar_modelo(self, nombre, avisar):
        from faster_whisper.utils import download_model

        avisar("descargando_modelo")
        download_model(nombre)

    def _cargar(self, nombre, dispositivo, avisar):
        if self._cargado == (nombre, dispositivo):
            return
        from faster_whisper import WhisperModel
        from faster_whisper.utils import download_model

        self.liberar()
        try:
            ruta = download_model(nombre, local_files_only=True)
        except Exception:
            avisar("descargando_modelo")
            ruta = download_model(nombre)
        avisar("cargando_modelo")
        self._modelo = WhisperModel(
            ruta,
            device=dispositivo,
            compute_type="int8_float16" if dispositivo == "cuda" else "int8",
        )
        self._cargado = (nombre, dispositivo)

    def _dispositivo(self):
        if self._sin_gpu:
            return "cpu"
        _preparar_cuda()
        import ctranslate2

        try:
            return "cuda" if ctranslate2.get_cuda_device_count() else "cpu"
        except (RuntimeError, OSError) as error:
            print(f"AVISO: CUDA no está disponible ({error}); se usa la CPU.")
            self._sin_gpu = True
            return "cpu"

    def transcribir(self, ruta, modelo, idioma, avisar, progreso, cancelado):
        try:
            import faster_whisper  # noqa: F401
        except ImportError as error:
            raise RuntimeError(
                f"No se pudo cargar el motor Whisper: {error}. "
                "Si falta, ejecuta instalar_transcripcion.bat; si falta memoria virtual, "
                "cierra programas o amplía el archivo de paginación de Windows."
            ) from error
        dispositivo = self._dispositivo()
        try:
            try:
                return self._transcribir(ruta, modelo, idioma, dispositivo, avisar, progreso, cancelado)
            except Cancelado:
                raise
            except (RuntimeError, OSError, MemoryError) as error:
                if dispositivo == "cpu":
                    raise
                # Faltan las DLL de CUDA o no cabe en la memoria de la GPU.
                print(f"AVISO: la GPU falló ({error}); se usa la CPU.")
                self._sin_gpu = True
                self.liberar()
                return self._transcribir(ruta, modelo, idioma, "cpu", avisar, progreso, cancelado)
        except (MemoryError, RuntimeError) as error:
            if isinstance(error, MemoryError) or any(
                texto in str(error).lower() for texto in ("bad allocation", "out of memory")
            ):
                raise RuntimeError(
                    "No hay suficiente memoria para transcribir. Cierra programas o modelos de IA "
                    "que no uses y vuelve a intentarlo con un modelo Whisper más pequeño, como Small."
                ) from error
            raise

    def _transcribir(self, ruta, modelo, idioma, dispositivo, avisar, progreso, cancelado):
        self._cargar(modelo, dispositivo, avisar)
        avisar("transcribiendo")
        segmentos, informacion = self._modelo.transcribe(
            str(ruta),
            language=None if idioma == "auto" else idioma,
            vad_filter=True,
            condition_on_previous_text=False,
        )
        lineas = []
        for segmento in segmentos:
            if cancelado.is_set():
                raise Cancelado()
            lineas.append(segmento.text.strip())
            if informacion.duration:
                progreso(min(99, int(segmento.end * 100 / informacion.duration)))
        return "\n".join(linea for linea in lineas if linea)

    def liberar(self):
        self._modelo = self._cargado = None
        gc.collect()


class Trabajo:
    def __init__(self, nombre, modelo, idioma, carpeta_temporal):
        self.id = uuid.uuid4().hex
        self.nombre = nombre
        self.modelo = modelo
        self.idioma = idioma
        extension = re.sub(r"[^a-z0-9.]", "", Path(nombre).suffix.lower())[:12]
        self.ruta = Path(carpeta_temporal) / f"{self.id}{extension}"
        self.estado = "subiendo"
        self.progreso = 0
        self.texto = ""
        self.error = ""
        self.terminado_en = 0
        self.cancelado = threading.Event()
        self.solo_modelo = False

    def resumen(self):
        return {
            "id": self.id,
            "nombre": self.nombre,
            "modelo": self.modelo,
            "estado": self.estado,
            "progreso": self.progreso,
            "texto": self.texto,
            "error": self.error,
            "solo_modelo": self.solo_modelo,
        }


class GestorTranscripciones:
    """Cola de un solo trabajo a la vez; sigue aunque el cliente se desconecte."""

    def __init__(self, motor=None, carpeta_temporal=None):
        self.motor = motor or Motor()
        self._carpeta = Path(carpeta_temporal or Path(tempfile.gettempdir()) / "examinator-transcripciones")
        self._trabajos = {}
        self._cola = queue.Queue()
        self._cerrojo = threading.Lock()
        self._hilo = None

    def modelos(self):
        descargados = self.motor.modelos_descargados()
        with self._cerrojo:
            descargas = {
                trabajo.modelo: trabajo.resumen()
                for trabajo in self._trabajos.values() if trabajo.solo_modelo
            }
        return [
            {"id": clave, "nombre": nombre, "descargado": clave in descargados,
             "predeterminado": clave == MODELO_PREDETERMINADO,
             "descarga": descargas.get(clave)}
            for clave, nombre in MODELOS.items()
        ]

    def descargar_modelo(self, modelo):
        trabajo = self.nuevo(f"Modelo {modelo}", modelo, "auto")
        trabajo.solo_modelo = True
        with self._cerrojo:
            existente = next((otro for otro in self._trabajos.values()
                              if otro is not trabajo and otro.solo_modelo
                              and otro.modelo == modelo and otro.estado not in TERMINADOS), None)
            if existente:
                del self._trabajos[trabajo.id]
                return existente
        self.encolar(trabajo)
        return trabajo

    def nuevo(self, nombre, modelo="", idioma="es"):
        """Reserva el trabajo; quien llama escribe el archivo en .ruta y luego lo encola."""
        modelo = modelo or MODELO_PREDETERMINADO
        idioma = (idioma or "auto").lower()
        if modelo not in MODELOS:
            raise ValueError("Modelo de Whisper no válido.")
        if idioma != "auto" and not re.fullmatch(r"[a-z]{2,3}", idioma):
            raise ValueError("Idioma no válido.")
        self._limpiar()
        self._carpeta.mkdir(parents=True, exist_ok=True)
        nombre = str(nombre or "audio").replace("\\", "/").rsplit("/", 1)[-1][:200] or "audio"
        trabajo = Trabajo(nombre, modelo, idioma, self._carpeta)
        with self._cerrojo:
            self._trabajos[trabajo.id] = trabajo
        return trabajo

    def encolar(self, trabajo):
        trabajo.estado = "en_cola"
        with self._cerrojo:
            if not self._hilo:
                self._hilo = threading.Thread(target=self._trabajar, daemon=True)
                self._hilo.start()
        self._cola.put(trabajo)

    def descartar(self, trabajo):
        with self._cerrojo:
            self._trabajos.pop(trabajo.id, None)
        self._borrar(trabajo)

    def obtener(self, identificador):
        with self._cerrojo:
            return self._trabajos.get(identificador)

    def cancelar(self, identificador):
        trabajo = self.obtener(identificador)
        if not trabajo:
            return False
        if trabajo.estado in TERMINADOS:
            self.descartar(trabajo)
        else:
            trabajo.cancelado.set()
            if trabajo.estado == "en_cola":
                self._terminar(trabajo, "cancelado")
        return True

    def _borrar(self, trabajo):
        try:
            trabajo.ruta.unlink(missing_ok=True)
        except OSError as error:
            print(f"AVISO: no se pudo borrar {trabajo.ruta}: {error}")

    def _terminar(self, trabajo, estado, error=""):
        self._borrar(trabajo)
        trabajo.error = error
        trabajo.terminado_en = time.time()
        trabajo.estado = estado

    def _limpiar(self):
        limite = time.time() - CONSERVAR_SEGUNDOS
        with self._cerrojo:
            for clave, trabajo in list(self._trabajos.items()):
                if trabajo.estado in TERMINADOS and trabajo.terminado_en < limite:
                    del self._trabajos[clave]

    def _trabajar(self):
        while True:
            try:
                trabajo = self._cola.get(timeout=LIBERAR_MODELO_SEGUNDOS)
            except queue.Empty:
                self.motor.liberar()
                continue
            self._procesar(trabajo)

    def _procesar(self, trabajo):
        if trabajo.cancelado.is_set():
            return

        def avisar(estado):
            trabajo.estado = estado

        def progreso(porcentaje):
            trabajo.progreso = porcentaje

        try:
            if trabajo.solo_modelo:
                self.motor.descargar_modelo(trabajo.modelo, avisar)
            else:
                trabajo.texto = self.motor.transcribir(
                    trabajo.ruta, trabajo.modelo, trabajo.idioma, avisar, progreso, trabajo.cancelado)
            if trabajo.cancelado.is_set():
                raise Cancelado()
            trabajo.progreso = 100
            self._terminar(trabajo, "listo")
        except Cancelado:
            self._terminar(trabajo, "cancelado")
        except Exception as error:  # Un archivo dañado no debe detener la cola.
            print(f"AVISO: no se pudo transcribir {trabajo.nombre}: {error}")
            self._terminar(trabajo, "error", f"No se pudo transcribir: {error}")


def crear_router(gestor):
    """Las mismas rutas que ofrece servidor_ia.py, para FastAPI."""
    from fastapi import APIRouter, HTTPException, Request
    from fastapi.concurrency import run_in_threadpool

    router = APIRouter(prefix="/api/transcripcion")

    @router.get("/modelos")
    async def modelos():
        return {"modelos": await run_in_threadpool(gestor.modelos)}

    @router.post("/modelos/{modelo}")
    async def descargar_modelo(modelo: str):
        try:
            trabajo = gestor.descargar_modelo(modelo)
        except ValueError as error:
            raise HTTPException(status_code=400, detail=str(error)) from error
        return trabajo.resumen()

    @router.post("")
    async def crear(request: Request, nombre: str = "audio", modelo: str = "", idioma: str = "es"):
        try:
            trabajo = gestor.nuevo(nombre, modelo, idioma)
        except ValueError as error:
            raise HTTPException(status_code=400, detail=str(error)) from error
        recibido = 0
        completo = False
        try:
            with trabajo.ruta.open("wb") as destino:
                async for parte in request.stream():
                    recibido += len(parte)
                    if recibido > MAXIMO_ARCHIVO:
                        raise HTTPException(status_code=413, detail="El archivo supera los 4 GB.")
                    await run_in_threadpool(destino.write, parte)
            if not recibido:
                raise HTTPException(status_code=400, detail="El archivo está vacío.")
            completo = True
        finally:
            if not completo:
                gestor.descartar(trabajo)
        gestor.encolar(trabajo)
        return trabajo.resumen()

    @router.get("/{identificador}")
    async def estado(identificador: str):
        trabajo = gestor.obtener(identificador)
        if not trabajo:
            raise HTTPException(status_code=404, detail="La PC ya no tiene esa transcripción.")
        return trabajo.resumen()

    @router.delete("/{identificador}")
    async def cancelar(identificador: str):
        return {"ok": gestor.cancelar(identificador)}

    return router


def crear_router_red(resolver_url):
    """Reenvía la transcripción al servidor de IA configurado, sin almacenar el audio."""
    import httpx
    from fastapi import APIRouter, HTTPException, Request
    from ia_remota import OLLAMA_LOCAL

    router = APIRouter(prefix="/api/transcripcion-red")

    def destino():
        url = resolver_url()
        if url == OLLAMA_LOCAL:
            raise HTTPException(status_code=503, detail="No hay un servidor de IA de la red disponible.")
        return url

    def codificar(url, identificador):
        origen = base64.urlsafe_b64encode(url.encode()).decode().rstrip("=")
        return f"{origen}.{identificador}"

    def trabajo(identificador):
        try:
            origen, remoto = identificador.split(".", 1)
            url = base64.b64decode(origen + "=" * (-len(origen) % 4), altchars=b"-_", validate=True).decode()
            if uuid.UUID(hex=remoto).hex != remoto:
                raise ValueError
        except (ValueError, UnicodeError):
            raise HTTPException(status_code=400, detail="Identificador de transcripción inválido.")
        if url != destino():
            raise HTTPException(status_code=409, detail="Cambió el servidor de IA de esta transcripción.")
        return url, remoto

    async def reenviar(metodo, url, **opciones):
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(60, connect=5), trust_env=False) as cliente:
                respuesta = await cliente.request(metodo, url, **opciones)
            try:
                datos = respuesta.json()
            except ValueError as error:
                raise HTTPException(status_code=502, detail="El servidor de transcripción devolvió una respuesta inválida.") from error
            if not isinstance(datos, dict):
                raise HTTPException(status_code=502, detail="El servidor de transcripción devolvió una respuesta inválida.")
            if not respuesta.is_success:
                raise HTTPException(status_code=respuesta.status_code, detail=datos.get("error", "Error del servidor de transcripción."))
            return datos
        except httpx.RequestError as error:
            raise HTTPException(status_code=503, detail=f"No se pudo conectar al servidor de transcripción: {error}") from error

    @router.get("/modelos")
    async def modelos_red():
        return await reenviar("GET", f"{destino()}/api/transcripcion/modelos")

    @router.post("")
    async def crear_red(request: Request):
        try:
            longitud = int(request.headers.get("content-length", "0"))
        except ValueError as error:
            raise HTTPException(status_code=400, detail="Tamaño de audio inválido.") from error
        if not 0 < longitud <= MAXIMO_ARCHIVO:
            raise HTTPException(status_code=413, detail="El archivo está vacío o supera los 4 GB.")
        url = destino()
        datos = await reenviar(
            "POST", f"{url}/api/transcripcion", params=request.query_params,
            content=request.stream(), headers={"Content-Length": str(longitud), "Content-Type": "application/octet-stream"},
        )
        try:
            if uuid.UUID(hex=datos["id"]).hex != datos["id"]:
                raise ValueError
        except (KeyError, ValueError, TypeError, AttributeError) as error:
            raise HTTPException(status_code=502, detail="El servidor de transcripción devolvió un identificador inválido.") from error
        datos["id"] = codificar(url, datos["id"])
        return datos

    @router.get("/{identificador}")
    async def estado_red(identificador: str):
        url, remoto = trabajo(identificador)
        return await reenviar("GET", f"{url}/api/transcripcion/{remoto}")

    @router.delete("/{identificador}")
    async def cancelar_red(identificador: str):
        url, remoto = trabajo(identificador)
        return await reenviar("DELETE", f"{url}/api/transcripcion/{remoto}")

    return router
