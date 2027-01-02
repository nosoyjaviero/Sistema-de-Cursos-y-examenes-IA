import json
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import Mock, patch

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

    def test_control_de_apagado_rechaza_origenes_y_exige_confirmacion(self):
        for headers in ({}, {"X-Examinator-Control": "detener-ia", "Origin": "http://localhost"}):
            pedido = urllib.request.Request(
                self.url + "/api/control/detener", data=b"", headers=headers,
            )
            with self.assertRaises(urllib.error.HTTPError) as error:
                urllib.request.urlopen(pedido, timeout=5)
            self.assertEqual(error.exception.code, 403)
            error.exception.close()

    def test_control_de_apagado_detiene_el_servidor_local(self):
        servidor, url = _servir(servidor_ia.ManejadorIA)
        self.addCleanup(servidor.server_close)
        pedido = urllib.request.Request(
            url + "/api/control/detener", data=b"",
            headers={"X-Examinator-Control": "detener-ia"},
        )
        with urllib.request.urlopen(pedido, timeout=5) as respuesta:
            self.assertTrue(json.load(respuesta)["deteniendo"])
        for _ in range(100):
            if servidor._BaseServer__is_shut_down.is_set():
                break
            time.sleep(0.01)
        self.assertTrue(servidor._BaseServer__is_shut_down.is_set())


class MotorFalso:
    def __init__(self):
        self.soltar = threading.Event()

    def transcribir(self, ruta, modelo, idioma, avisar, progreso, cancelado):
        avisar("transcribiendo")
        self.soltar.wait(5)
        return ruta.read_bytes().decode()

    def liberar(self):
        pass

    def modelos_descargados(self):
        return set()


class DescargaModeloTests(unittest.TestCase):
    def test_controlador_cuda_incompatible_usa_cpu(self):
        motor = transcripcion.Motor()
        with patch("ctranslate2.get_cuda_device_count", side_effect=RuntimeError("controlador")):
            self.assertEqual(motor._dispositivo(), "cpu")

    def test_error_de_memoria_en_gpu_reintenta_en_cpu(self):
        motor = transcripcion.Motor()
        with patch.dict("sys.modules", {"faster_whisper": object()}), \
             patch.object(motor, "_dispositivo", return_value="cuda"), \
             patch.object(motor, "_transcribir", side_effect=[MemoryError("bad allocation"), "texto"]) as ejecutar:
            resultado = motor.transcribir("audio", "small", "es", lambda _: None, lambda _: None, threading.Event())
        self.assertEqual(resultado, "texto")
        self.assertEqual([llamada.args[3] for llamada in ejecutar.call_args_list], ["cuda", "cpu"])

    def test_error_de_memoria_en_cpu_explicita_como_reintentar(self):
        motor = transcripcion.Motor()
        with patch.dict("sys.modules", {"faster_whisper": object()}), \
             patch.object(motor, "_dispositivo", return_value="cpu"), \
             patch.object(motor, "_transcribir", side_effect=RuntimeError("bad allocation")):
            with self.assertRaisesRegex(RuntimeError, "memoria.*Small"):
                motor.transcribir("audio", "large-v3-turbo", "es", lambda _: None, lambda _: None, threading.Event())

    def test_descarga_una_sola_vez_y_publica_el_resultado(self):
        class MotorDescarga:
            def __init__(self):
                self.inicio = threading.Event()
                self.soltar = threading.Event()
                self.descargados = set()

            def modelos_descargados(self):
                return self.descargados

            def descargar_modelo(self, modelo, avisar):
                avisar("descargando_modelo")
                self.inicio.set()
                self.soltar.wait(5)
                self.descargados.add(modelo)

            def liberar(self):
                pass

        with tempfile.TemporaryDirectory() as carpeta:
            motor = MotorDescarga()
            gestor = transcripcion.GestorTranscripciones(motor, carpeta)
            self.addCleanup(motor.soltar.set)
            primero = gestor.descargar_modelo("tiny")
            self.assertTrue(motor.inicio.wait(2))
            self.assertEqual(gestor.descargar_modelo("tiny").id, primero.id)
            modelo = next(m for m in gestor.modelos() if m["id"] == "tiny")
            self.assertEqual(modelo["descarga"]["estado"], "descargando_modelo")
            motor.soltar.set()
            for _ in range(100):
                if primero.estado == "listo":
                    break
                time.sleep(0.01)
            self.assertEqual(primero.estado, "listo")
            self.assertTrue(next(m for m in gestor.modelos() if m["id"] == "tiny")["descargado"])
            self.assertEqual(list(Path(carpeta).iterdir()), [])
            with self.assertRaises(ValueError):
                gestor.descargar_modelo("../invalido")

    def test_api_descarga_modelos_y_valida_identificadores(self):
        from fastapi import FastAPI
        from fastapi.testclient import TestClient

        class MotorDescarga:
            def modelos_descargados(self):
                return set()

            def descargar_modelo(self, modelo, avisar):
                avisar("descargando_modelo")

            def liberar(self):
                pass

        with tempfile.TemporaryDirectory() as carpeta:
            gestor = transcripcion.GestorTranscripciones(MotorDescarga(), carpeta)
            app = FastAPI()
            app.include_router(transcripcion.crear_router(gestor))
            with TestClient(app) as cliente:
                respuesta = cliente.post("/api/transcripcion/modelos/tiny")
                self.assertEqual(respuesta.status_code, 200)
                self.assertTrue(respuesta.json()["solo_modelo"])
                self.assertEqual(cliente.post("/api/transcripcion/modelos/desconocido").status_code, 400)
                self.assertEqual(len(cliente.get("/api/transcripcion/modelos").json()["modelos"]), 6)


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

    def test_salud_identifica_servidor_de_red(self):
        self.assertEqual(self._pedir("/salud"), {"servicio": "examinator-ia"})

    def test_pestana_pc_transcribe_en_servidor_remoto(self):
        from fastapi import FastAPI
        from fastapi.testclient import TestClient

        destino = [self.url]
        app = FastAPI()
        app.include_router(transcripcion.crear_router_red(lambda: destino[0]))
        with TestClient(app) as cliente:
            self.assertEqual(len(cliente.get("/api/transcripcion-red/modelos").json()["modelos"]), 6)
            respuesta = cliente.post(
                "/api/transcripcion-red?nombre=nota.m4a&modelo=tiny&idioma=es",
                content=b"hola",
            )
            self.assertEqual(respuesta.status_code, 200, respuesta.text)
            identificador = respuesta.json()["id"]
            self.motor.soltar.set()
            for _ in range(100):
                resultado = cliente.get(f"/api/transcripcion-red/{identificador}")
                if resultado.json()["estado"] == "listo":
                    break
                time.sleep(0.02)
            self.assertEqual(resultado.json()["texto"], "hola")
            self.assertTrue(cliente.delete(f"/api/transcripcion-red/{identificador}").json()["ok"])
            self.assertEqual(cliente.get(f"/api/transcripcion-red/{identificador}").status_code, 404)
            destino[0] = "http://192.168.1.99:11500"
            self.assertEqual(cliente.get(f"/api/transcripcion-red/{identificador}").status_code, 409)

    def test_proxy_rechaza_destino_y_audio_invalidos(self):
        from fastapi import FastAPI
        from fastapi.testclient import TestClient

        app = FastAPI()
        app.include_router(transcripcion.crear_router_red(lambda: self.url))
        with TestClient(app) as cliente:
            self.assertEqual(cliente.post("/api/transcripcion-red", content=b"").status_code, 413)
            self.assertEqual(cliente.get("/api/transcripcion-red/invalido").status_code, 400)
            self.assertEqual(cliente.post(
                "/api/transcripcion-red?nombre=x.mp3&modelo=incorrecto", content=b"audio",
            ).status_code, 400)


class IARemotaTests(unittest.TestCase):
    def setUp(self):
        self.carpeta_config = tempfile.TemporaryDirectory()
        self.addCleanup(self.carpeta_config.cleanup)
        parche = patch.object(ia_remota, "CONFIGURACION_CLIENTE", Path(self.carpeta_config.name) / "cliente.json")
        parche.start()
        self.addCleanup(parche.stop)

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

    @patch.dict("os.environ", {"EXAMINATOR_IA_URL": ""})
    def test_configuracion_manual_persiste_y_no_recurre_a_ollama_local(self):
        ia_remota.guardar_configuracion("manual", " http://192.168.1.9:11500/ ")
        self.assertEqual(ia_remota.cargar_configuracion(), {"modo": "manual", "url": "http://192.168.1.9:11500"})
        with patch("ia_remota._responde", return_value=False), patch("ia_remota.iniciar") as iniciar:
            self.assertEqual(ia_remota.url_ollama(), "http://192.168.1.9:11500")
            iniciar.assert_not_called()
        ia_remota.guardar_configuracion("local")
        self.assertEqual(ia_remota.url_ollama(), ia_remota.OLLAMA_LOCAL)

    @patch.dict("os.environ", {"EXAMINATOR_IA_URL": ""})
    def test_al_elegir_pc_manual_se_detiene_la_busqueda_y_se_ignoran_eventos_antiguos(self):
        zeroconf, navegador = Mock(), Mock()
        with patch("ia_remota.Zeroconf", return_value=zeroconf), \
             patch("ia_remota.ServiceBrowser", return_value=navegador) as crear_navegador:
            ia_remota._buscar(ia_remota._generacion)
            escucha = crear_navegador.call_args.args[2]
            info = Mock(properties={b"rol": b"ia"}, port=11500)
            info.parsed_addresses.return_value = ["192.168.1.9"]
            zeroconf.get_service_info.return_value = info
            escucha.add_service(zeroconf, "tipo", "pc")
            self.assertIn("pc", ia_remota._servidores)

            ia_remota.guardar_configuracion("manual", "http://192.168.1.9:11500")
            navegador.cancel.assert_called_once()
            zeroconf.close.assert_called_once()
            escucha.add_service(zeroconf, "tipo", "pc")
            self.assertEqual(ia_remota._servidores, {})
            with patch("ia_remota.threading.Thread") as hilo:
                ia_remota.iniciar()
                hilo.assert_not_called()
            self.assertEqual(ia_remota.url_ollama(), "http://192.168.1.9:11500")

    @patch.dict("os.environ", {"EXAMINATOR_IA_URL": ""})
    def test_busqueda_que_termina_de_iniciar_despues_de_elegir_pc_se_cierra(self):
        zeroconf, navegador = Mock(), Mock()

        def crear_navegador(*_args):
            ia_remota.guardar_configuracion("manual", "http://192.168.1.9:11500")
            return navegador

        with patch("ia_remota.Zeroconf", return_value=zeroconf), \
             patch("ia_remota.ServiceBrowser", side_effect=crear_navegador):
            ia_remota._buscar(ia_remota._generacion)
        navegador.cancel.assert_called_once()
        zeroconf.close.assert_called_once()

    @patch.dict("os.environ", {"EXAMINATOR_IA_URL": "local"})
    def test_variable_de_entorno_tiene_prioridad_sobre_configuracion(self):
        ia_remota.guardar_configuracion("manual", "http://192.168.1.9:11500")
        self.assertEqual(ia_remota.url_ollama(), ia_remota.OLLAMA_LOCAL)

    def test_rechaza_direcciones_invalidas_sin_sobrescribir_configuracion(self):
        ia_remota.guardar_configuracion("local")
        for url in ("", "192.168.1.9:11500", "file://host", "http://host/ruta",
                    "http://usuario:clave@host", "http://host:99999", "http://host?x=1"):
            with self.subTest(url=url), self.assertRaises(ValueError):
                ia_remota.guardar_configuracion("manual", url)
        self.assertEqual(ia_remota.cargar_configuracion()["modo"], "local")


if __name__ == "__main__":
    unittest.main()
