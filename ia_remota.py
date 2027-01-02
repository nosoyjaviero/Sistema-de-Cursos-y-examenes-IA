"""Decide qué Ollama usa esta PC: el del servidor de IA de la red o el propio.

La variable EXAMINATOR_IA_URL fuerza una dirección (p. ej. http://192.168.1.50:11500);
con el valor "local" nunca se usa el servidor de la red.
"""

import os
import socket
import threading
import time

import requests
from zeroconf import IPVersion, ServiceBrowser, Zeroconf

from examinator_discovery import SERVICE_TYPE

OLLAMA_LOCAL = "http://localhost:11434"
VIGENCIA_COMPROBACION = 10

_servidores = {}
_encontrado = threading.Event()
_cerrojo = threading.Lock()
_iniciado = False
_comprobado = {}


class _Escucha:
    def add_service(self, zeroconf, tipo, nombre):
        info = zeroconf.get_service_info(tipo, nombre)
        if not info or (info.properties or {}).get(b"rol") != b"ia":
            return
        direcciones = info.parsed_addresses(IPVersion.V4Only)
        if direcciones:
            _servidores[nombre] = f"http://{direcciones[0]}:{info.port}"
            _encontrado.set()

    update_service = add_service

    def remove_service(self, zeroconf, tipo, nombre):
        _servidores.pop(nombre, None)


def _buscar():
    # En un hilo propio: zeroconf falla si se crea dentro del bucle de FastAPI.
    try:
        _buscar.zeroconf = Zeroconf(ip_version=IPVersion.V4Only)
        _buscar.navegador = ServiceBrowser(_buscar.zeroconf, SERVICE_TYPE, _Escucha())
    except OSError as error:
        print(f"⚠️ No se puede buscar el servidor de IA en la red: {error}")


def iniciar():
    global _iniciado
    with _cerrojo:
        if _iniciado or os.environ.get("EXAMINATOR_IA_URL"):
            return
        _iniciado = True
    threading.Thread(target=_buscar, daemon=True).start()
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
    iniciar()
    return next((url for url in list(_servidores.values()) if _responde(url)), OLLAMA_LOCAL)
