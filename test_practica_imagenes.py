import tempfile
import unittest
from pathlib import Path

from practica_imagenes import reubicar_imagenes_practica


class ReubicarImagenesPracticaTests(unittest.TestCase):
    def test_moves_windows_style_references_into_destination_when_source_is_unknown(self):
        with tempfile.TemporaryDirectory() as temporal:
            raiz = Path(temporal) / "extracciones"
            origen = raiz / "curso" / "unidad" / "Preguntas"
            origen.mkdir(parents=True)
            imagen = origen / "imagen.png"
            imagen.write_bytes(b"image-bytes")
            destino = raiz / "curso" / "nuevo"
            referencia = r"extracciones\curso\unidad\Preguntas\imagen.png"
            practica = {
                "preguntas": [
                    {"metadata": {"imagen": {"url": referencia}}},
                    {"metadata": {"imagen": {"url": referencia}}},
                ]
            }

            actualizada, origenes, copias = reubicar_imagenes_practica(
                practica,
                raiz,
                destino,
            )

            destino_imagen = destino / "imagenes_practica" / "imagen.png"
            nueva_referencia = "extracciones/curso/nuevo/imagenes_practica/imagen.png"
            self.assertEqual(
                actualizada["preguntas"][0]["metadata"]["imagen"]["url"],
                nueva_referencia,
            )
            self.assertEqual(
                actualizada["preguntas"][1]["metadata"]["imagen"]["url"],
                nueva_referencia,
            )
            self.assertEqual(origenes, [imagen.resolve()])
            self.assertEqual(copias, [destino_imagen.resolve()])
            self.assertEqual(destino_imagen.read_bytes(), b"image-bytes")

    def test_preserves_nested_image_paths_and_url_prefix(self):
        with tempfile.TemporaryDirectory() as temporal:
            raiz = Path(temporal) / "extracciones"
            origen = raiz / "curso" / "unidad"
            destino = raiz / "curso" / "destino"
            imagen = origen / "Preguntas" / "imagen.png"
            imagen.parent.mkdir(parents=True)
            imagen.write_bytes(b"image-bytes")
            practica = {
                "preguntas": [
                    {
                        "metadata": {
                            "imagen": {
                                "url": "http://localhost:8000/"
                                "extracciones/curso/unidad/Preguntas/imagen.png"
                            }
                        }
                    }
                ]
            }

            actualizada, origenes, copias = reubicar_imagenes_practica(
                practica,
                raiz,
                destino,
                origen,
            )

            self.assertEqual(
                actualizada["preguntas"][0]["metadata"]["imagen"]["url"],
                "http://localhost:8000/"
                "extracciones/curso/destino/Preguntas/imagen.png",
            )
            self.assertEqual(origenes, [imagen.resolve()])
            self.assertEqual(
                copias,
                [(destino / "Preguntas" / "imagen.png").resolve()],
            )

    def test_finds_image_when_reference_omits_an_existing_subfolder(self):
        with tempfile.TemporaryDirectory() as temporal:
            raiz = Path(temporal) / "extracciones"
            curso = raiz / "curso" / "unidad" / "Preguntas con th"
            imagen = curso / "imagenes" / "imagen_pregunta_2.png"
            imagen.parent.mkdir(parents=True)
            imagen.write_bytes(b"image-bytes")
            destino = raiz / "curso" / "destino"
            practica = {
                "preguntas": [
                    {
                        "metadata": {
                            "imagen": {
                                "url": (
                                    "extracciones/curso/unidad/"
                                    "Preguntas con th/imagen_pregunta_2.png"
                                )
                            }
                        }
                    }
                ]
            }

            actualizada, origenes, copias = reubicar_imagenes_practica(
                practica,
                raiz,
                destino,
                curso,
            )

            destino_imagen = destino / "imagenes" / "imagen_pregunta_2.png"
            self.assertEqual(
                actualizada["preguntas"][0]["metadata"]["imagen"]["url"],
                "extracciones/curso/destino/imagenes/imagen_pregunta_2.png",
            )
            self.assertEqual(origenes, [imagen.resolve()])
            self.assertEqual(copias, [destino_imagen.resolve()])

    def test_does_not_move_practice_json_as_an_image(self):
        with tempfile.TemporaryDirectory() as temporal:
            raiz = Path(temporal) / "extracciones"
            origen = raiz / "curso" / "unidad"
            practica_archivo = origen / "practica_demo.json"
            practica_archivo.parent.mkdir(parents=True)
            practica_archivo.write_text('{"id":"demo"}', encoding="utf-8")
            imagen = origen / "imagenes" / "pregunta.png"
            imagen.parent.mkdir()
            imagen.write_bytes(b"image-bytes")
            destino = raiz / "curso" / "destino"
            practica = {
                "archivo": "practica_demo.json",
                "preguntas": [
                    {
                        "metadata": {
                            "imagen": {
                                "url": "extracciones/curso/unidad/imagenes/pregunta.png"
                            }
                        }
                    }
                ],
            }

            actualizada, origenes, copias = reubicar_imagenes_practica(
                practica,
                raiz,
                destino,
                origen,
            )

            self.assertEqual(origenes, [imagen.resolve()])
            self.assertEqual(copias, [(destino / "imagenes" / "pregunta.png").resolve()])
            self.assertEqual(actualizada["archivo"], "practica_demo.json")
            self.assertTrue(practica_archivo.is_file())


if __name__ == "__main__":
    unittest.main()
