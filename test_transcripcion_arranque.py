import asyncio
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from fastapi import HTTPException
from starlette.requests import Request

def peticion(ip, headers=None, scheme="http"):
    return Request({"type": "http", "method": "POST", "path": "/", "headers": headers or [],
                    "client": (ip, 1234), "server": ("localhost", 8000), "scheme": scheme})


class ArranqueServidorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        global api_server
        cls.carpeta = tempfile.TemporaryDirectory()
        cls.anterior = os.getcwd()
        os.chdir(cls.carpeta.name)
        import api_server

    @classmethod
    def tearDownClass(cls):
        os.chdir(cls.anterior)
        cls.carpeta.cleanup()

    @patch("api_server.subprocess.Popen")
    @patch("api_server.requests.get")
    def test_reutiliza_servidor_en_marcha(self, get, lanzar):
        get.return_value = Mock(ok=True, json=lambda: {"servicio": "examinator-ia"})
        resultado = api_server.iniciar_servidor_transcripcion(peticion("127.0.0.1"))
        self.assertFalse(resultado["iniciado"])
        lanzar.assert_not_called()

    @patch("api_server.subprocess.Popen")
    def test_rechaza_inicio_remoto(self, lanzar):
        with self.assertRaises(HTTPException) as error:
            api_server.iniciar_servidor_transcripcion(peticion("192.168.1.10"))
        self.assertEqual(error.exception.status_code, 403)
        lanzar.assert_not_called()

    @patch("api_server.subprocess.Popen")
    @patch("api_server.requests.get")
    def test_inicia_y_comprueba_disponibilidad(self, get, lanzar):
        get.side_effect = [
            api_server.requests.ConnectionError("no disponible"),
            Mock(ok=True, json=lambda: {"servicio": "examinator-ia"}),
        ]
        resultado = api_server.iniciar_servidor_transcripcion(peticion("127.0.0.1"))
        self.assertTrue(resultado["iniciado"])
        lanzar.assert_called_once()

    def test_pausar_detiene_servidor_y_bloquea_arranque_automatico(self):
        cabeceras = [(b"origin", b"http://localhost:5173"), (b"x-examinator-control", b"android")]
        solicitud = peticion("127.0.0.1", cabeceras)
        with patch.object(api_server, "_servidor_ia_pausado", False), \
             patch.object(api_server, "_servidor_ia_disponible", side_effect=[True, False]), \
             patch("api_server.requests.post") as post, \
             patch("api_server.subprocess.Popen") as lanzar:
            self.assertTrue(api_server.pausar_servidor_ia(solicitud)["pausado"])
            self.assertTrue(api_server.iniciar_servidor_transcripcion(solicitud, automatico=True)["pausado"])
            lanzar.assert_not_called()
            post.assert_called_once()

    def test_reanudar_permite_arranque_automatico_de_nuevo(self):
        with patch.object(api_server, "_servidor_ia_pausado", True), \
             patch.object(api_server, "_servidor_ia_disponible", return_value=True):
            self.assertFalse(api_server.iniciar_servidor_transcripcion(peticion("127.0.0.1"))["iniciado"])
            self.assertFalse(api_server._servidor_ia_pausado)

    def test_pausa_rechaza_control_remoto_y_errores_de_detencion(self):
        cabeceras = [(b"origin", b"http://localhost:5173"), (b"x-examinator-control", b"android")]
        with self.assertRaises(HTTPException) as error:
            api_server.pausar_servidor_ia(peticion("192.168.1.10", cabeceras))
        self.assertEqual(error.exception.status_code, 403)
        with patch.object(api_server, "_servidor_ia_pausado", False), \
             patch.object(api_server, "_servidor_ia_disponible", return_value=True), \
             patch("api_server.requests.post", side_effect=api_server.requests.ConnectionError):
            with self.assertRaises(HTTPException) as error:
                api_server.pausar_servidor_ia(peticion("127.0.0.1", cabeceras))
            self.assertEqual(error.exception.status_code, 503)
            self.assertFalse(api_server._servidor_ia_pausado)

    def test_control_android_requiere_origen_local_y_confirmacion(self):
        cabeceras = [(b"origin", b"http://localhost:5173"), (b"x-examinator-control", b"android")]
        for solicitud in (
            peticion("192.168.1.10", cabeceras),
            peticion("127.0.0.1", [(b"origin", b"https://example.com"), cabeceras[1]]),
            peticion("127.0.0.1"),
        ):
            with self.assertRaises(HTTPException) as error:
                api_server.estado_servidor_android(solicitud)
            self.assertEqual(error.exception.status_code, 403)

    def test_configuracion_ia_requiere_control_local_y_valida_direccion(self):
        cabeceras = [(b"origin", b"http://localhost:5173"), (b"x-examinator-control", b"android")]
        with self.assertRaises(HTTPException) as error:
            api_server.configurar_conexion_ia(peticion("192.168.1.10", cabeceras), {"modo": "local"})
        self.assertEqual(error.exception.status_code, 403)
        with self.assertRaises(HTTPException) as error:
            api_server.configurar_conexion_ia(
                peticion("127.0.0.1", cabeceras), {"modo": "manual", "url": "no es una URL"},
            )
        self.assertEqual(error.exception.status_code, 400)

    @patch("api_server.url_ollama", return_value="http://192.168.1.9:11500")
    @patch("api_server.requests.get")
    @patch("api_server.subprocess.Popen")
    def test_arranque_detecta_servidor_remoto_sin_ollama_local(self, lanzar, get, _url):
        get.return_value = Mock()
        with patch.object(api_server, "OLLAMA_DISPONIBLE", False):
            self.assertTrue(api_server.verificar_y_arrancar_ollama())
            self.assertTrue(api_server.OLLAMA_DISPONIBLE)
        get.assert_called_once_with("http://192.168.1.9:11500/api/tags", timeout=5)
        lanzar.assert_not_called()

    @patch("api_server.url_ollama", return_value="http://192.168.1.9:11500")
    @patch("api_server.requests.get", side_effect=ConnectionError("sin conexión"))
    def test_comprobar_conexion_informa_error(self, get, _url):
        cabeceras = [(b"origin", b"http://localhost:5173"), (b"x-examinator-control", b"android")]
        get.side_effect = api_server.requests.ConnectionError("sin conexión")
        with self.assertRaises(HTTPException) as error:
            api_server.comprobar_conexion_ia(peticion("127.0.0.1", cabeceras))
        self.assertEqual(error.exception.status_code, 503)

    def test_cliente_configura_y_carga_modelos_de_servidor_remoto(self):
        from test_servidor_ia import OllamaFalso, _servir

        servidor, url = _servir(OllamaFalso)
        self.addCleanup(servidor.server_close)
        self.addCleanup(servidor.shutdown)
        cabeceras = [(b"origin", b"http://localhost:5173"), (b"x-examinator-control", b"android")]
        solicitud = peticion("127.0.0.1", cabeceras)
        with tempfile.TemporaryDirectory() as carpeta, \
             patch.object(api_server.ia_remota, "CONFIGURACION_CLIENTE", Path(carpeta) / "cliente.json"), \
             patch.dict(os.environ, {"EXAMINATOR_IA_URL": ""}), \
             patch.object(api_server, "OLLAMA_DISPONIBLE", False), \
             patch.object(api_server, "MODELOS_OLLAMA_DISPONIBLES", []):
            api_server.configurar_conexion_ia(solicitud, {"modo": "manual", "url": url})
            self.assertEqual(api_server.obtener_conexion_ia(solicitud)["url"], url)
            self.assertEqual(api_server.comprobar_conexion_ia(solicitud)["modelos"], 2)
            self.assertTrue(api_server.verificar_y_arrancar_ollama())
            self.assertEqual(api_server.obtener_modelos_ollama(), ["nomic-embed-text:latest", "llama3:8b"])

    def test_chat_usa_servidor_configurado_en_vez_de_ollama_local(self):
        from test_servidor_ia import OllamaFalso, _servir

        servidor, url = _servir(OllamaFalso)
        self.addCleanup(servidor.server_close)
        self.addCleanup(servidor.shutdown)
        with tempfile.TemporaryDirectory() as carpeta, \
             patch.object(api_server.ia_remota, "CONFIGURACION_CLIENTE", Path(carpeta) / "cliente.json"), \
             patch.dict(os.environ, {"EXAMINATOR_IA_URL": ""}):
            api_server.ia_remota.guardar_configuracion("manual", url)
            generador = api_server.GeneradorUnificado(usar_ollama=True, modelo_ollama="llama3:8b")
            with patch.object(api_server, "generador_actual", generador):
                resultado = asyncio.run(api_server.chat_con_modelo({"mensaje": "hola"}))
            self.assertEqual(resultado["respuesta"], "llama3:8b")

    def test_chat_informa_si_ia_configurada_no_responde(self):
        generador = Mock(usar_ollama=True, llm=None)
        with patch.object(api_server, "generador_actual", generador), \
             patch.object(api_server, "url_ollama", return_value="http://192.168.1.9:11500"), \
             patch.object(api_server.requests, "get", side_effect=api_server.requests.ConnectionError):
            resultado = asyncio.run(api_server.chat_con_modelo({"mensaje": "hola"}))
        self.assertIn("Comprueba la conexión", resultado["respuesta"])
        generador._generar_ollama_chat.assert_not_called()

    def test_practica_y_evaluacion_usan_la_ia_remota(self):
        from test_servidor_ia import OllamaFalso, _servir
        import servidor_ia

        pedidos = []

        class OllamaPractica(OllamaFalso):
            def do_POST(self):
                pedido = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                pedidos.append(pedido)
                if "Eres un evaluador" in pedido["prompt"]:
                    contenido = json.dumps({"puntuacion": 10, "feedback": "Correcta"})
                else:
                    contenido = json.dumps([{
                        "tipo": "short_answer", "pregunta": "¿Cuánto es 2+2?",
                        "respuesta_correcta": "4", "puntos": 3,
                    }])
                self._json({"response": contenido, "done": True})

        ollama, url_ollama = _servir(OllamaPractica)

        class Manejador(servidor_ia.ManejadorIA):
            ollama = url_ollama

        servidor, url = _servir(Manejador)
        for servicio in (ollama, servidor):
            self.addCleanup(servicio.server_close)
            self.addCleanup(servicio.shutdown)
        with tempfile.TemporaryDirectory() as carpeta, \
             patch.object(api_server.ia_remota, "CONFIGURACION_CLIENTE", Path(carpeta) / "cliente.json"), \
             patch.dict(os.environ, {"EXAMINATOR_IA_URL": ""}), \
             patch.object(api_server, "cargar_config", return_value={"usar_ollama": True, "modelo_ollama_activo": "llama3:8b"}), \
             patch.object(api_server, "generador_actual", None), \
             patch.object(api_server, "GPU_DISPONIBLE", False):
            api_server.ia_remota.guardar_configuracion("manual", url)
            practica = asyncio.run(api_server.generar_practica({
                "prompt": "Aritmética básica", "num_respuesta_corta": 1,
            }))
            self.assertEqual(len(practica["preguntas"]), 1)
            self.assertNotEqual(pedidos[0]["options"].get("num_gpu"), 0)
            resultado = asyncio.run(api_server.evaluar_respuesta_textual({
                "pregunta": "¿Cuánto es 2+2?", "respuesta_usuario": "4", "modelo": "llama3:8b",
            }))
            self.assertEqual(resultado["evaluacion"]["puntuacion"], 10)

    def test_cliente_sin_gpu_no_fuerza_cpu_en_la_ia_remota(self):
        with patch.object(api_server, "GPU_DISPONIBLE", False), \
             patch.object(api_server, "url_ollama", return_value="http://192.168.1.9:11500"):
            self.assertEqual(api_server._capas_gpu_para_motor(True, {}), 35)
            self.assertEqual(api_server._capas_gpu_para_motor(True, {"n_gpu_layers": 0}), 0)
            self.assertEqual(api_server._capas_gpu_para_motor(False, {}), 0)
        with patch.object(api_server, "GPU_DISPONIBLE", False), \
             patch.object(api_server, "url_ollama", return_value=api_server.ia_remota.OLLAMA_LOCAL):
            self.assertEqual(api_server._capas_gpu_para_motor(True, {}), 0)

    def test_estado_android_exige_https_y_anuncio_seguro(self):
        cabeceras = [(b"origin", b"http://localhost:5173"), (b"x-examinator-control", b"android")]
        with patch.object(api_server.MOBILE_DISCOVERY, "_service_info", Mock(properties={b"scheme": b"https"})):
            self.assertTrue(api_server.estado_servidor_android(peticion("127.0.0.1", cabeceras, "https"))["activo"])
            self.assertFalse(api_server.estado_servidor_android(peticion("127.0.0.1", cabeceras))["activo"])
        with patch.object(api_server.MOBILE_DISCOVERY, "_service_info", Mock(properties={b"scheme": b"http"})):
            self.assertFalse(api_server.estado_servidor_android(peticion("127.0.0.1", cabeceras, "https"))["activo"])

    @unittest.skipUnless(os.name == "nt", "El iniciador es específico de Windows.")
    @patch("api_server.subprocess.Popen")
    def test_reinicio_android_inicia_una_sola_vez(self, lanzar):
        cabeceras = [(b"origin", b"http://localhost:5173"), (b"x-examinator-control", b"android")]
        solicitud = peticion("127.0.0.1", cabeceras)
        with patch.object(api_server, "_reinicio_android_solicitado", False):
            self.assertTrue(api_server.iniciar_servidor_android(solicitud)["iniciando"])
            with self.assertRaises(HTTPException) as error:
                api_server.iniciar_servidor_android(solicitud)
            self.assertEqual(error.exception.status_code, 409)
        self.assertIn(str(os.getpid()), lanzar.call_args.args[0])
        lanzar.assert_called_once()


if __name__ == "__main__":
    unittest.main()
