"""Decide qué Ollama usa esta PC: el del servidor de IA de la red o el propio.

La variable EXAMINATOR_IA_URL fuerza una dirección (p. ej. http://192.168.1.50:11500);
con el valor "local" nunca se usa el servidor de la red.
"""

import os
import json
import socket
import threading
import time
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

import requests
from zeroconf import IPVersion, ServiceBrowser, Zeroconf

from examinator_discovery import SERVICE_TYPE

OLLAMA_LOCAL = "http://localhost:11434"
VIGENCIA_COMPROBACION = 10
CONFIGURACION_CLIENTE = Path("datos_persistentes") / "servidor_ia_cliente.json"

_servidores = {}
_encontrado = threading.Event()
_cerrojo = threading.Lock()
_iniciado = False
_comprobado = {}
_generacion = 0
_zeroconf = None
_navegador = None


def validar_configuracion(modo, url=""):
    if modo not in ("automatico", "local", "manual"):
        raise ValueError("Selecciona un modo de conexión válido.")
    if modo != "manual":
        return {"modo": modo, "url": ""}
    if not isinstance(url, str):
        raise ValueError("Escribe una dirección válida del servidor de IA.")
    url = url.strip().rstrip("/")
    try:
        partes = urlsplit(url)
        puerto = partes.port
        if (partes.scheme not in ("http", "https") or not partes.hostname
                or partes.username is not None or partes.password is not None
                or partes.path or partes.query or partes.fragment
                or puerto == 0 or any(c.isspace() for c in url)):
            raise ValueError
    except ValueError as error:
        raise ValueError("Usa una dirección como http://192.168.1.35:11500, sin rutas ni credenciales.") from error
    return {"modo": modo, "url": url}


def cargar_configuracion():
    try:
        with CONFIGURACION_CLIENTE.open(encoding="utf-8") as archivo:
            config = json.load(archivo)
    except FileNotFoundError:
        return {"modo": "automatico", "url": ""}
    if not isinstance(config, dict):
        raise ValueError("La configuración del servidor de IA no es válida.")
    return validar_configuracion(config.get("modo"), config.get("url", ""))


def guardar_configuracion(modo, url=""):
    config = validar_configuracion(modo, url)
    CONFIGURACION_CLIENTE.parent.mkdir(parents=True, exist_ok=True)
    temporal = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w", encoding="utf-8", dir=CONFIGURACION_CLIENTE.parent,
            delete=False,
        ) as archivo:
            temporal = Path(archivo.name)
            json.dump(config, archivo, ensure_ascii=False)
        os.replace(temporal, CONFIGURACION_CLIENTE)
    finally:
        if temporal is not None:
            temporal.unlink(missing_ok=True)
    if config["modo"] != "automatico":
        detener()
    return config


class _Escucha:
    def __init__(self, generacion):
        self.generacion = generacion

    def add_service(self, zeroconf, tipo, nombre):
        info = zeroconf.get_service_info(tipo, nombre)
        if not info or (info.properties or {}).get(b"rol") != b"ia":
            return
        direcciones = info.parsed_addresses(IPVersion.V4Only)
        if direcciones:
            with _cerrojo:
                if self.generacion == _generacion:
                    _servidores[nombre] = f"http://{direcciones[0]}:{info.port}"
                    _encontrado.set()

    update_service = add_service

    def remove_service(self, zeroconf, tipo, nombre):
        with _cerrojo:
            if self.generacion == _generacion:
                _servidores.pop(nombre, None)


def _buscar(generacion):
    # En un hilo propio: zeroconf falla si se crea dentro del bucle de FastAPI.
    global _zeroconf, _navegador, _iniciado
    zeroconf = None
    try:
        zeroconf = Zeroconf(ip_version=IPVersion.V4Only)
        navegador = ServiceBrowser(zeroconf, SERVICE_TYPE, _Escucha(generacion))
    except OSError as error:
        if zeroconf is not None:
            zeroconf.close()
        with _cerrojo:
            if generacion == _generacion:
                _iniciado = False
        print(f"⚠️ No se puede buscar el servidor de IA en la red: {error}")
        return
    with _cerrojo:
        vigente = generacion == _generacion
        if vigente:
            _zeroconf, _navegador = zeroconf, navegador
    if not vigente:
        try:
            navegador.cancel()
        finally:
            zeroconf.close()


def detener():
    global _generacion, _iniciado, _zeroconf, _navegador
    with _cerrojo:
        _generacion += 1
        _iniciado = False
        zeroconf, navegador = _zeroconf, _navegador
        _zeroconf, _navegador = None, None
        _servidores.clear()
        _comprobado.clear()
        _encontrado.clear()
    try:
        if navegador is not None:
            navegador.cancel()
    finally:
        if zeroconf is not None:
            zeroconf.close()


def iniciar():
    global _iniciado
    with _cerrojo:
        if (_iniciado or os.environ.get("EXAMINATOR_IA_URL")
                or cargar_configuracion()["modo"] != "automatico"):
            return
        _iniciado = True
        generacion = _generacion
    threading.Thread(target=_buscar, args=(generacion,), daemon=True).start()
    _encontrado.wait(1.5)


def _responde(url):
    momento, correcto = _comprobado.get(url, (0, False))
    if time.monotonic() - momento > VIGENCIA_COMPROBACION:
        try:
            correcto = requests.get(f"{url}/api/tags", timeout=2).ok
        except requests.RequestException:
            correcto = False
        _comprobado[url] = (time.monotonic(), correcto)
    return correcto


def url_ollama():
    forzada = os.environ.get("EXAMINATOR_IA_URL", "").strip().rstrip("/")
    if forzada:
        return OLLAMA_LOCAL if forzada.lower() == "local" else forzada
    config = cargar_configuracion()
    if config["modo"] == "local":
        return OLLAMA_LOCAL
    if config["modo"] == "manual":
        return config["url"]
    iniciar()
    return next((url for url in list(_servidores.values()) if _responde(url)), OLLAMA_LOCAL)
