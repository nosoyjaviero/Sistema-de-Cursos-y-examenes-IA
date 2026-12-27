import unittest

from mobile_sync import (
    canonical_json,
    is_internal_path,
    is_sync_category_file,
    is_sync_document_file,
    safe_relative_path,
    sync_version,
)


class MobileSyncTests(unittest.TestCase):
    def test_versions_use_canonical_object_order(self):
        self.assertEqual(
            canonical_json({"b": 2, "a": 1}),
            canonical_json({"a": 1, "b": 2}),
        )
        self.assertEqual(
            sync_version({"b": 2, "a": 1}),
            sync_version({"a": 1, "b": 2}),
        )

    def test_rejects_paths_outside_sync_root(self):
        self.assertEqual(safe_relative_path(""), "")
        for value in (".", "./", ".\\", "../secret.txt", "a/../../secret.txt", "/absolute.txt"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                safe_relative_path(value)

    def test_normalizes_windows_paths_and_filters_internal_data(self):
        self.assertEqual(
            safe_relative_path("curso\\unidad\\archivo.pdf"),
            "curso/unidad/archivo.pdf",
        )
        self.assertTrue(is_internal_path("curso/resultados_examenes/examen.json"))
        self.assertTrue(is_sync_category_file("Curso/notas.json"))
        self.assertTrue(is_sync_category_file("Curso/examen_20261105.json"))
        self.assertFalse(is_sync_category_file("Curso/apuntes.json"))

    def test_includes_flashcard_images_in_mobile_file_sync(self):
        for path in (
            "Curso/imagenes/diagrama.png",
            "Curso/imagenes/foto.JPG",
            "Curso/imagenes/imagen.webp",
            "Curso\\imagenes\\captura.gif",
        ):
            with self.subTest(path=path):
                self.assertTrue(is_sync_document_file(path))


if __name__ == "__main__":
    unittest.main()
