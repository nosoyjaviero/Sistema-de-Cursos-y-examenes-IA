import os
import tempfile
import unittest
from unittest.mock import Mock, patch

from fastapi import HTTPException
from starlette.requests import Request

def peticion(ip):
    return Request({"type": "http", "method": "POST", "path": "/", "headers": [],
                    "client": (ip, 1234), "server": ("localhost", 8000), "scheme": "http"})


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


if __name__ == "__main__":
    unittest.main()
