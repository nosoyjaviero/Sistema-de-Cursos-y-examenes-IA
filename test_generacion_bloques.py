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
        self.assertEqual(resultado["pendientes"], {})

    def test_incluye_las_instrucciones_de_examinator_en_cada_bloque(self):
        prompts = []

        def llamar(prompt, _tokens):
            prompts.append(prompt)
            return json.dumps([{"tipo": "mcq", "pregunta": f"Concepto {len(prompts)}"}])

        resultado = generar_por_bloques(
            "Material de estudio",
            {"mcq": 2},
            llamar,
            json.loads,
            instrucciones='Formato personalizado: "opciones" y "respuesta_correcta".',
        )

        self.assertEqual(len(resultado["preguntas"]), 2)
        self.assertTrue(all("Formato personalizado" in prompt for prompt in prompts))

    def test_informa_las_cantidades_que_no_pudo_completar(self):
        resultado = generar_por_bloques(
            "Material de estudio",
            {"mcq": 2},
            lambda _prompt, _tokens: json.dumps([
                {"tipo": "mcq", "pregunta": "La misma pregunta"}
            ]),
            json.loads,
        )
        self.assertEqual(resultado["pendientes"], {"mcq": 1})

    def test_sigue_generando_mas_de_tres_rondas_hasta_completar(self):
        llamadas = []

        def llamar(_prompt, _tokens):
            llamadas.append(len(llamadas) + 1)
            return json.dumps([{"tipo": "mcq", "pregunta": f"Concepto único {len(llamadas)}"}])

        resultado = generar_por_bloques(
            "Un único fragmento de material.",
            {"mcq": 4},
            llamar,
            json.loads,
        )

        self.assertEqual(len(resultado["preguntas"]), 4)
        self.assertEqual(len(llamadas), 4)
        self.assertEqual(resultado["pendientes"], {})


if __name__ == "__main__":
    unittest.main()
