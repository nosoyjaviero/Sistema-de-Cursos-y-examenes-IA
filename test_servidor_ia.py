import json
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

import ia_remota
import servidor_ia
import transcripcion


class OllamaFalso(BaseHTTPRequestHandler):
    def _json(self, datos):
        cuerpo = json.dumps(datos).encode() + b"\n"
        self.send_response(200)
        self.send_header("Content-Length", str(len(cuerpo)))
        self.end_headers()
        self.wfile.write(cuerpo)

    def do_GET(self):
        self._json({"models": [{"name": "nomic-embed-text:latest"}, {"name": "llama3:8b"}]})

    def do_POST(self):
        pedido = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        time.sleep(0.3)
        self._json({"message": {"content": pedido["model"]}, "done": True})

    def log_message(self, *argumentos):
        pass


def _servir(manejador):
    servidor = ThreadingHTTPServer(("127.0.0.1", 0), manejador)
    threading.Thread(target=servidor.serve_forever, daemon=True).start()
    return servidor, f"http://127.0.0.1:{servidor.server_address[1]}"


class ServidorIATests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.ollama, url_ollama = _servir(OllamaFalso)

        class Manejador(servidor_ia.ManejadorIA):
            ollama = url_ollama

        cls.ia, cls.url = _servir(Manejador)

    @classmethod
    def tearDownClass(cls):
        for servidor in (cls.ia, cls.ollama):
            servidor.shutdown()
            servidor.server_close()

    def _pedir(self, ruta, datos=None, origen=None):
        peticion = urllib.request.Request(
            self.url + ruta,
            data=None if datos is None else json.dumps(datos).encode(),
            headers={"Origin": origen} if origen else {},
        )
        with urllib.request.urlopen(peticion, timeout=5) as respuesta:
            return respuesta.read()

    @patch("servidor_ia.LATIDO_SEGUNDOS", 0.05)
    def test_streaming_envia_latidos_y_sustituye_un_modelo_ausente(self):
        cuerpo = self._pedir("/api/chat", {"model": "", "stream": True}, "http://localhost")
        self.assertTrue(cuerpo.startswith(b"\n"))
        self.assertEqual(json.loads(cuerpo.strip())["message"]["content"], "llama3:8b")

    def test_sin_streaming_respeta_el_modelo_instalado(self):
        cuerpo = self._pedir("/api/generate", {"model": "nomic-embed-text", "stream": False})
        self.assertEqual(json.loads(cuerpo)["message"]["content"], "nomic-embed-text:latest")

    def test_no_permite_borrar_modelos_ni_webs_ajenas(self):
        for ruta, origen, estado in (("/api/delete", None, 404), ("/api/tags", "https://web.example", 403)):
            with self.assertRaises(urllib.error.HTTPError) as error:
                self._pedir(ruta, origen=origen)
            self.assertEqual(error.exception.code, estado)
            error.exception.close()

    def test_solo_admite_direcciones_de_red_local(self):
        self.assertTrue(servidor_ia.cliente_permitido("192.168.1.20"))
        self.assertFalse(servidor_ia.cliente_permitido("8.8.8.8"))


class MotorFalso:
    def __init__(self):
        self.soltar = threading.Event()

    def transcribir(self, ruta, modelo, idioma, avisar, progreso, cancelado):
        avisar("transcribiendo")
        self.soltar.wait(5)
        return ruta.read_bytes().decode()

    def liberar(self):
        pass


class TranscripcionTests(unittest.TestCase):
    def setUp(self):
        carpeta = tempfile.TemporaryDirectory()
        self.addCleanup(carpeta.cleanup)
        self.carpeta = Path(carpeta.name)
        self.motor = MotorFalso()
        gestor_falso = transcripcion.GestorTranscripciones(self.motor, self.carpeta)

        class Manejador(servidor_ia.ManejadorIA):
            gestor = gestor_falso

            def log_message(self, *argumentos):
                pass

        self.servidor, self.url = _servir(Manejador)
        self.addCleanup(self.servidor.server_close)
        self.addCleanup(self.servidor.shutdown)
        self.addCleanup(self.motor.soltar.set)

    def _pedir(self, ruta, metodo="GET", datos=None, origen=None):
        peticion = urllib.request.Request(
            self.url + "/api/transcripcion" + ruta, data=datos, method=metodo,
            headers={"Origin": origen} if origen else {},
        )
        with urllib.request.urlopen(peticion, timeout=5) as respuesta:
            return json.loads(respuesta.read())

    def _esperar(self, identificador, estado):
        for _ in range(200):
            trabajo = self._pedir(f"/{identificador}")
            if trabajo["estado"] == estado:
                return trabajo
            time.sleep(0.02)
        self.fail(f"El trabajo no llegó a {estado}")

    def test_transcribe_sin_cliente_conectado_y_borra_el_audio(self):
        trabajo = self._pedir("?nombre=nota.m4a", "POST", b"hola", self.url)
        self._esperar(trabajo["id"], "transcribiendo")
        self.motor.soltar.set()
        self.assertEqual(self._esperar(trabajo["id"], "listo")["texto"], "hola")
        self.assertEqual(list(self.carpeta.iterdir()), [])

    def test_cancela_un_trabajo_en_cola(self):
        self._pedir("?nombre=a.mp3", "POST", b"a")
        segundo = self._pedir("?nombre=b.mp3", "POST", b"b")
        self._pedir(f"/{segundo['id']}", "DELETE")
        self.assertEqual(self._pedir(f"/{segundo['id']}")["estado"], "cancelado")

    def test_rechaza_webs_ajenas_y_modelos_desconocidos(self):
        for ruta, origen, estado in (("?nombre=a.mp3", "https://web.example", 403),
                                     ("?nombre=a.mp3&modelo=..%2Fotro", None, 400)):
            with self.assertRaises(urllib.error.HTTPError) as error:
                self._pedir(ruta, "POST", b"a", origen)
            self.assertEqual(error.exception.code, estado)
            error.exception.close()
        self.assertEqual(list(self.carpeta.iterdir()), [])


class IARemotaTests(unittest.TestCase):
    @patch.dict("os.environ", {"EXAMINATOR_IA_URL": "local"})
    def test_la_variable_local_ignora_el_servidor_de_la_red(self):
        self.assertEqual(ia_remota.url_ollama(), ia_remota.OLLAMA_LOCAL)

    @patch.dict("os.environ", {"EXAMINATOR_IA_URL": ""})
    @patch("ia_remota.iniciar")
    def test_usa_el_servidor_detectado_y_vuelve_al_local_si_cae(self, _iniciar):
        with patch.dict(ia_remota._servidores, {"ia": "http://192.168.1.9:11500"}, clear=True):
            with patch("ia_remota._responde", return_value=True):
                self.assertEqual(ia_remota.url_ollama(), "http://192.168.1.9:11500")
            with patch("ia_remota._responde", return_value=False):
                self.assertEqual(ia_remota.url_ollama(), ia_remota.OLLAMA_LOCAL)


if __name__ == "__main__":
    unittest.main()
