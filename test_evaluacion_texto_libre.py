import unittest
from unittest.mock import Mock

from generador_examenes import PreguntaExamen
from generador_unificado import GeneradorUnificado


class EvaluacionTextoLibreTests(unittest.TestCase):
    def generador(self, salida, usar_ollama=True):
        generador = GeneradorUnificado.__new__(GeneradorUnificado)
        generador.usar_ollama = usar_ollama
        generador._generar_ollama = Mock(return_value=salida)
        generador._generar_gguf = Mock(return_value=salida)
        return generador

    def test_alternativas_no_se_califican_por_coincidencia_literal(self):
        for tipo in ("short_answer", "open_question", "writing_sentence_builder"):
            for ollama in (True, False):
                with self.subTest(tipo=tipo, ollama=ollama):
                    generador = self.generador('{"puntos": 2, "feedback": "Correcta"}', ollama)
                    pregunta = PreguntaExamen(
                        tipo=tipo, pregunta="Escribe una oración negativa con any y plural",
                        respuesta_correcta="There aren't any books", puntos=2,
                        palabras_clave=["books"], metadata={"criterio": "usar any"},
                    )
                    resultado = generador.evaluar_respuesta(pregunta, "There aren't any cars")
                    self.assertEqual(resultado["puntos_obtenidos"], 2)
                    metodo = generador._generar_ollama if ollama else generador._generar_gguf
                    prompt = metodo.call_args.args[0]
                    self.assertIn("no plantillas obligatorias", prompt)
                    self.assertIn("usar any", prompt)
                    self.assertIn("There aren't any cars", prompt)

    def test_un_modelo_invalido_no_inventa_una_calificacion(self):
        pregunta = PreguntaExamen(tipo="short_answer", pregunta="Pregunta", puntos=2)
        for salida in (None, "no sé", '{"puntos": 3, "feedback": "bien"}',
                       '{"puntos": 1}', '{"puntos": true, "feedback": "bien"}'):
            with self.subTest(salida=salida), self.assertRaisesRegex(ValueError, "no se calificó"):
                self.generador(salida).evaluar_respuesta(pregunta, "respuesta")


if __name__ == "__main__":
    unittest.main()
