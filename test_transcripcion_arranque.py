import os
import tempfile
import unittest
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
