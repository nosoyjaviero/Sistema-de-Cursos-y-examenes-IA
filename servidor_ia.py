"""Servidor ligero de IA: comparte el Ollama y Whisper de esta PC con la red local.

No pide permiso ni cuentas: cualquier dispositivo de la red puede usar los modelos.
Solo expone la generación de texto y la transcripción, nunca archivos ni datos de Examinator.
Abriendo http://IP-DE-LA-PC:11500 en un navegador se transcribe desde cualquier equipo.
"""

import argparse
import ipaddress
import json
import mimetypes
import queue
import shutil
import socket
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import transcripcion
from examinator_discovery import ExaminatorDiscovery, obtener_ip_local_lan

PUERTO = 11500
ESPERA_OLLAMA = 1800
LATIDO_SEGUNDOS = 15
MAXIMO_CUERPO = 20 * 1024 * 1024
RUTAS_GET = {"/api/tags", "/api/version", "/api/ps"}
RUTAS_POST = {"/api/chat", "/api/generate", "/api/show"}
# Orígenes de la app Android. Evita que una web cualquiera use la IA desde un navegador.
ORIGENES_APP = {"http://localhost", "https://localhost", "capacitor://localhost"}


def elegir_modelo(pedido, instalados, predeterminado=None):
    """Cada PC puede tener configurado un modelo que este servidor no tiene."""
    for nombre in (pedido, f"{pedido}:latest"):
        if pedido and nombre in instalados:
            return nombre
    if predeterminado in instalados:
        return predeterminado
    return next((nombre for nombre in instalados if "embed" not in nombre), pedido)


def cliente_permitido(ip):
    direccion = ipaddress.ip_address(ip.split("%")[0])
    return direccion.is_private or direccion.is_loopback or direccion.is_link_local


def mismo_origen(origen, host):
    """La página que sirve este equipo. Exige IP o localhost para evitar DNS rebinding."""
    if not host or origen != f"http://{host}":
        return False
    nombre = urllib.parse.urlsplit(origen).hostname or ""
    try:
        ipaddress.ip_address(nombre)
        return True
    except ValueError:
        return nombre == "localhost"


class ManejadorIA(BaseHTTPRequestHandler):
    ollama = "http://127.0.0.1:11434"
    modelo = None
    gestor = None
    web = Path(__file__).resolve().parent / "examinator-web" / "dist"

    def _ruta(self):
        return urllib.parse.urlsplit(self.path)

    def _es_transcripcion(self):
        ruta = self._ruta().path
        return ruta == "/api/transcripcion" or ruta.startswith("/api/transcripcion/")

    def _permitido(self):
        origen = self.headers.get("Origin")
        if cliente_permitido(self.client_address[0]) and (
                not origen or origen in ORIGENES_APP
                or mismo_origen(origen, self.headers.get("Host"))):
            return True
        self._error(403, "Solo se admite la red local.")
        return False

    def _json(self, estado, datos):
        self._responder(estado, json.dumps(datos).encode())

    def _web(self):
        """Sirve solo la página de transcripción compilada y sus recursos."""
        ruta = urllib.parse.unquote(self._ruta().path)
        raiz = self.web.resolve()
        if ruta in ("/", "/transcripcion.html"):
            archivo = raiz / "transcripcion.html"
        else:
            archivo = (raiz / ruta.lstrip("/")).resolve()
            if not archivo.is_relative_to(raiz / "assets"):
                return self._error(404, "No existe.")
        if not archivo.is_file():
            return self._error(404, "Falta compilar la web: npm run build en examinator-web.")
        tipo = "text/javascript" if archivo.suffix == ".js" else mimetypes.guess_type(archivo.name)[0]
        contenido = archivo.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", tipo or "application/octet-stream")
        self.send_header("Content-Length", str(len(contenido)))
        self.end_headers()
        self.wfile.write(contenido)

    def _consultar_transcripcion(self):
        identificador = self._ruta().path.rsplit("/", 1)[-1]
        if identificador == "salud":
            return self._json(200, {"servicio": "examinator-ia"})
        if identificador == "modelos":
            return self._json(200, {"modelos": self.gestor.modelos()})
        trabajo = self.gestor.obtener(identificador)
        if not trabajo:
            return self._error(404, "La PC ya no tiene esa transcripción.")
        self._json(200, trabajo.resumen())

    def _descartar_cuerpo(self, maximo):
        """Sin leer la subida rechazada, Windows corta la conexión y el motivo no llega."""
        try:
            pendiente = min(int(self.headers.get("Content-Length", 0)), maximo)
            while pendiente > 0:
                parte = self.rfile.read(min(pendiente, 1 << 20))
                if not parte:
                    return
                pendiente -= len(parte)
        except (ValueError, OSError):
            return

    def _crear_transcripcion(self):
        try:
            longitud = int(self.headers.get("Content-Length", 0))
        except ValueError:
            longitud = 0
        if not 0 < longitud <= transcripcion.MAXIMO_ARCHIVO:
            return self._error(413, "El archivo está vacío o supera los 4 GB.")
        opciones = dict(urllib.parse.parse_qsl(self._ruta().query))
        try:
            trabajo = self.gestor.nuevo(
                opciones.get("nombre"), opciones.get("modelo"), opciones.get("idioma", "es"))
        except ValueError as error:
            self._descartar_cuerpo(longitud)
            return self._error(400, str(error))
        try:
            with trabajo.ruta.open("wb") as destino:
                while longitud:
                    parte = self.rfile.read(min(longitud, 1 << 20))
                    if not parte:
                        raise OSError("La subida se interrumpió.")
                    destino.write(parte)
                    longitud -= len(parte)
        except OSError as error:
            self.gestor.descartar(trabajo)
            return self._error(400, str(error))
        self.gestor.encolar(trabajo)
        print(f"[{time.strftime('%H:%M:%S')}] {self.client_address[0]} transcribe {trabajo.nombre}")
        self._json(200, trabajo.resumen())

    def _cors(self):
        origen = self.headers.get("Origin")
        if origen:
            self.send_header("Access-Control-Allow-Origin", origen)
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")

    def _responder(self, estado, cuerpo):
        self.send_response(estado)
        self._cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(cuerpo)))
        self.end_headers()
        self.wfile.write(cuerpo)

    def _error(self, estado, mensaje):
        self._responder(estado, json.dumps({"error": mensaje}).encode())

    def _autorizado(self, rutas):
        origen = self.headers.get("Origin")
        if not cliente_permitido(self.client_address[0]) or (origen and origen not in ORIGENES_APP):
            self._error(403, "Solo se admite la red local.")
        elif self.path not in rutas:
            self._error(404, "Este servidor solo ofrece la IA.")
        else:
            return True
        return False

    def _abrir(self, cuerpo=None):
        peticion = urllib.request.Request(
            self.ollama + self.path,
            data=cuerpo,
            headers={"Content-Type": "application/json"},
        )
        return urllib.request.urlopen(peticion, timeout=ESPERA_OLLAMA)

    def _reenviar(self, cuerpo=None):
        try:
            with self._abrir(cuerpo) as respuesta:
                estado, contenido = respuesta.status, respuesta.read()
        except urllib.error.HTTPError as error:
            estado, contenido = error.code, error.read()
        except OSError as error:
            return self._error(502, f"Ollama no responde en la PC de IA: {error}")
        self._responder(estado, contenido)

    def _transmitir(self, cuerpo):
        """Responde de inmediato y envía líneas vacías mientras el modelo piensa,
        para que ningún dispositivo corte la conexión por inactividad."""
        lineas = queue.Queue()
        cancelado = threading.Event()

        def leer():
            try:
                with self._abrir(cuerpo) as respuesta:
                    for linea in respuesta:
                        if cancelado.is_set():
                            return
                        lineas.put(linea)
            except urllib.error.HTTPError as error:
                detalle = error.read().decode(errors="replace")
                lineas.put(json.dumps({"error": detalle}).encode() + b"\n")
            except OSError as error:
                lineas.put(json.dumps({"error": f"Ollama no responde: {error}"}).encode() + b"\n")
            finally:
                lineas.put(None)

        self.send_response(200)
        self._cors()
        self.send_header("Content-Type", "application/x-ndjson")
        self.end_headers()
        threading.Thread(target=leer, daemon=True).start()
        try:
            while True:
                try:
                    linea = lineas.get(timeout=LATIDO_SEGUNDOS)
                except queue.Empty:
                    linea = b"\n"
                if linea is None:
                    return
                self.wfile.write(linea)
                self.wfile.flush()
        except OSError:
            cancelado.set()

    def _modelos_instalados(self):
        with urllib.request.urlopen(f"{self.ollama}/api/tags", timeout=10) as respuesta:
            return [modelo["name"] for modelo in json.load(respuesta).get("models", [])]

    def do_OPTIONS(self):
        if self._es_transcripcion():
            if self._permitido():
                self._responder(200, b"")
        elif self._autorizado(RUTAS_GET | RUTAS_POST):
            self._responder(200, b"")

    def do_GET(self):
        ruta = self._ruta().path
        if self._es_transcripcion():
            if self._permitido():
                self._consultar_transcripcion()
        elif ruta in ("/", "/transcripcion.html") or ruta.startswith("/assets/"):
            if self._permitido():
                self._web()
        elif self._autorizado(RUTAS_GET):
            self._reenviar()

    def do_DELETE(self):
        if not self._es_transcripcion():
            return self._error(404, "Este servidor solo ofrece la IA.")
        if self._permitido():
            self._json(200, {"ok": self.gestor.cancelar(self._ruta().path.rsplit("/", 1)[-1])})

    def do_POST(self):
        if self._ruta().path == "/api/control/detener":
            host = self.headers.get("Host", "").split(":")[0]
            if (not ipaddress.ip_address(self.client_address[0]).is_loopback
                    or host != "127.0.0.1" or self.headers.get("Origin")
                    or self.headers.get("X-Examinator-Control") != "detener-ia"):
                return self._error(403, "El control solo está disponible en esta PC.")
            self._json(200, {"deteniendo": True})
            threading.Thread(target=self.server.shutdown, daemon=True).start()
            return
        if self._ruta().path == "/api/transcripcion":
            if self._permitido():
                self._crear_transcripcion()
            else:
                self._descartar_cuerpo(1 << 20)
            return
        if not self._autorizado(RUTAS_POST):
            return
        try:
            longitud = int(self.headers.get("Content-Length", 0))
            if not 0 < longitud <= MAXIMO_CUERPO:
                return self._error(413, "La petición está vacía o es demasiado grande.")
            datos = json.loads(self.rfile.read(longitud))
            if not isinstance(datos, dict):
                raise ValueError("se esperaba un objeto")
        except ValueError as error:
            return self._error(400, f"Petición no válida: {error}")

        if self.path == "/api/show":
            return self._reenviar(json.dumps(datos).encode())
        try:
            datos["model"] = elegir_modelo(datos.get("model"), self._modelos_instalados(), self.modelo)
        except OSError as error:
            return self._error(502, f"Ollama no responde en la PC de IA: {error}")
        cuerpo = json.dumps(datos).encode()
        print(f"[{time.strftime('%H:%M:%S')}] {self.client_address[0]} usa {datos['model']}")
        if datos.get("stream", True):
            self._transmitir(cuerpo)
        else:
            self._reenviar(cuerpo)

    def log_message(self, formato, *argumentos):
        pass


def arrancar_ollama(url):
    def responde():
        try:
            with urllib.request.urlopen(f"{url}/api/tags", timeout=2):
                return True
        except OSError:
            return False

    if responde():
        return True
    ejecutable = shutil.which("ollama")
    if not ejecutable:
        return False
    subprocess.Popen([ejecutable, "serve"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(15):
        time.sleep(1)
        if responde():
            return True
    return False


def main():
    argumentos = argparse.ArgumentParser(description=__doc__)
    argumentos.add_argument("--puerto", type=int, default=PUERTO)
    argumentos.add_argument("--modelo", help="Modelo a usar cuando un dispositivo pide uno que no está instalado.")
    opciones = argumentos.parse_args()

    ManejadorIA.modelo = opciones.modelo
    ManejadorIA.gestor = transcripcion.GestorTranscripciones()
    if not arrancar_ollama(ManejadorIA.ollama):
        print("AVISO: Ollama no responde. Instálalo desde https://ollama.com/download y descarga un modelo.")

    servidor = ThreadingHTTPServer(("0.0.0.0", opciones.puerto), ManejadorIA)
    descubrimiento = ExaminatorDiscovery()
    identificador = f"ia-{uuid.uuid5(uuid.NAMESPACE_DNS, socket.gethostname()).hex}"
    try:
        descubrimiento.start(identificador, "http", port=opciones.puerto, rol="ia")
        print(f"Servidor de IA visible en la red: http://{obtener_ip_local_lan()}:{opciones.puerto}")
    except OSError as error:
        print(f"AVISO: no se pudo anunciar en la red local: {error}")
    print(f"Transcripciones desde cualquier navegador: http://{obtener_ip_local_lan()}:{opciones.puerto}")
    print(f"En esta PC (permite elegir carpeta): http://localhost:{opciones.puerto}")
    print("Cualquier dispositivo de esta red puede usarlo. Cierra esta ventana para detenerlo.")
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        descubrimiento.stop()
        servidor.server_close()


if __name__ == "__main__":
    main()
