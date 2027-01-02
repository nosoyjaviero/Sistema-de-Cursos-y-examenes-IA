import json
import unittest

from generacion_bloques import dividir_material, es_repetida, generar_por_bloques


class GeneracionBloquesTest(unittest.TestCase):
    def test_divide_sin_superar_el_maximo_ni_perder_texto(self):
        texto = "\n\n".join(f"Párrafo {i}. " + "palabra " * 30 for i in range(20))
        bloques = dividir_material(texto, 600)
        self.assertTrue(all(len(b) <= 600 for b in bloques))
        self.assertTrue(all(any(f"Párrafo {i}." in b for b in bloques) for i in range(20)))

    def test_detecta_reformulaciones_sin_confundir_conceptos(self):
        self.assertTrue(es_repetida("¿Qué es la mitosis?", ["que es LA mitosis"]))
        self.assertFalse(es_repetida("¿Qué es la mitosis?", ["¿Qué es la meiosis?"]))

    def test_completa_cantidades_sin_repetir_y_nombra(self):
        prompts = []
        temas = iter(["uno", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete"])

        def llamar(prompt, _tokens):
            prompts.append(prompt)
            return json.dumps([
                {"tipo": "mcq", "pregunta": f"Concepto {next(temas)}", "nombre_practica": "Biología"},
                {"tipo": "mcq", "pregunta": f"Concepto {next(temas)}"},
            ])

        material = "\n\n".join("texto " * 900 for _ in range(3))
        resultado = generar_por_bloques(material, {"mcq": 4}, llamar, json.loads)
        textos = [p["pregunta"] for p in resultado["preguntas"]]
        self.assertEqual(len(textos), 4)
        self.assertEqual(len(set(textos)), 4)
        self.assertEqual(resultado["nombre_practica"], "Biología")
        self.assertNotIn("nombre_practica", resultado["preguntas"][0])
        self.assertIn("no las repitas", prompts[1])


if __name__ == "__main__":
    unittest.main()
