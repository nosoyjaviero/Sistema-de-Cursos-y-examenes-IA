import asyncio
import os
import sys
import tempfile
import types
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi import HTTPException


class EvaluacionRespuestaTextualTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory()
        cls.original_directory = os.getcwd()
        os.chdir(cls.temporary.name)
        import api_server
        cls.api = api_server

    @classmethod
    def tearDownClass(cls):
        os.chdir(cls.original_directory)
        cls.temporary.cleanup()

    def evaluar(self, salida):
        respuesta = MagicMock(status_code=200)
        respuesta.json.return_value = {"response": salida}
        cliente = MagicMock()
        cliente.post = AsyncMock(return_value=respuesta)
        contexto = MagicMock()
        contexto.__aenter__ = AsyncMock(return_value=cliente)
        contexto.__aexit__ = AsyncMock(return_value=False)
        httpx = types.ModuleType("httpx")
        httpx.AsyncClient = MagicMock(return_value=contexto)
        httpx.RequestError = type("RequestError", (Exception,), {})
        with patch.dict(sys.modules, {"httpx": httpx}):
            resultado = asyncio.run(self.api.evaluar_respuesta_textual({
                "pregunta": "Pregunta",
                "respuesta_usuario": "Respuesta",
                "modelo": "modelo",
            }))
        self.prompt = cliente.post.await_args.kwargs["json"]["prompt"]
        return resultado

    def test_prompt_no_exige_contexto_ni_penaliza_intentos_anteriores(self):
        self.evaluar('{"puntuacion": 10, "feedback": "Correcta"}')
        self.assertIn("Una respuesta breve puede ser completa", self.prompt)
        self.assertIn("Un ejemplo específico es válido", self.prompt)
        self.assertIn("Juzga el intento actual por sí mismo", self.prompt)

    def test_respeta_puntuacion_y_umbral(self):
        evaluacion = self.evaluar(
            '{"puntuacion": 8.9, "aprobada": true, "feedback": "Incompleta"}'
        )["evaluacion"]
        self.assertFalse(evaluacion["aprobada"])
        evaluacion = self.evaluar(
            '{"puntuacion": 9, "aprobada": false, "feedback": "Correcta"}'
        )["evaluacion"]
        self.assertTrue(evaluacion["aprobada"])

    def test_rechaza_formato_y_puntuacion_invalidos(self):
        for salida in [
            "No puedo evaluar",
            '{"puntuacion": -1}',
            '{"puntuacion": 90}',
            '{"puntuacion": true}',
            '{"feedback": "Sin puntuación"}',
        ]:
            with self.subTest(salida=salida):
                with self.assertRaises(HTTPException) as error:
                    self.evaluar(salida)
                self.assertEqual(error.exception.status_code, 502)


if __name__ == "__main__":
    unittest.main()
