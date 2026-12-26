import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

import api_server


class PersistenciaNotasTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name) / "extracciones"
        self.root.mkdir()
        previous = api_server.EXTRACCIONES_PATH
        api_server.EXTRACCIONES_PATH = self.root
        self.addCleanup(setattr, api_server, "EXTRACCIONES_PATH", previous)
        self.client = TestClient(api_server.app)

    def guardar(self, carpeta, notas):
        folder = self.root / carpeta
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "notas.json").write_text(json.dumps(notas), encoding="utf-8")

    def leer(self, carpeta):
        return json.loads((self.root / carpeta / "notas.json").read_text(encoding="utf-8"))

    def test_move_to_root_and_nested_folder_preserves_note(self):
        nota = {"id": "n1", "titulo": "Apuntes", "contenido": "datos", "carpeta": "Curso/Unidad"}
        self.guardar("Curso/Unidad", [nota])

        response = self.client.post("/datos/notas/mover", json={
            "id": "n1", "origen": "Curso\\Unidad", "destino": "",
        })
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(self.leer("Curso/Unidad"), [])
        self.assertEqual(self.leer("")[0]["contenido"], "datos")
        self.assertEqual(self.leer("")[0]["carpeta"], "")
        self.assertEqual(self.client.get("/datos/notas").json()[0]["carpeta"], "")

        response = self.client.post("/datos/notas/mover", json={
            "id": "n1", "origen": "", "destino": "Otro/Subcarpeta",
        })
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(self.leer(""), [])
        self.assertEqual(self.leer("Otro/Subcarpeta")[0]["contenido"], "datos")

    def test_failed_destination_write_keeps_original(self):
        nota = {"id": "n1", "titulo": "Original", "carpeta": "Curso"}
        self.guardar("Curso", [nota])
        with patch.object(api_server, "_write_note_json_atomic", side_effect=OSError("disco lleno")):
            response = self.client.post("/datos/notas/mover", json={
                "id": "n1", "origen": "Curso", "destino": "Otro",
            })
        self.assertEqual(response.status_code, 500)
        self.assertEqual(self.leer("Curso"), [nota])

    def test_existing_destination_id_is_not_overwritten(self):
        origen = {"id": "n1", "titulo": "Origen"}
        destino = {"id": "n1", "titulo": "Destino"}
        self.guardar("Curso", [origen])
        self.guardar("Otro", [destino])
        response = self.client.post("/datos/notas/mover", json={
            "id": "n1", "origen": "Curso", "destino": "Otro",
        })
        self.assertEqual(response.status_code, 409)
        self.assertEqual(self.leer("Curso"), [origen])
        self.assertEqual(self.leer("Otro"), [destino])

    def test_failure_after_destination_write_keeps_both_copies(self):
        nota = {"id": "n1", "titulo": "Original", "carpeta": "Curso"}
        self.guardar("Curso", [nota])
        write_atomic = api_server._write_note_json_atomic

        def fail_on_source(path, value):
            if path.parent == self.root / "Curso":
                raise OSError("no se pudo actualizar el origen")
            return write_atomic(path, value)

        with patch.object(api_server, "_write_note_json_atomic", side_effect=fail_on_source):
            response = self.client.post("/datos/notas/mover", json={
                "id": "n1", "origen": "Curso", "destino": "Otro",
            })
        self.assertEqual(response.status_code, 500)
        self.assertEqual(self.leer("Curso"), [nota])
        self.assertEqual(self.leer("Otro")[0]["titulo"], "Original")

    def test_offline_sync_writes_root_notes_to_the_root(self):
        api_server._mobile_sync_write_item("notas", "n1", {"id": "n1", "carpeta": ""})
        self.assertEqual(self.leer("")[0]["id"], "n1")

    def test_saving_a_note_in_root_keeps_it_visible_in_root(self):
        response = self.client.post("/datos/notas/carpeta", json={
            "nota": {"id": "n1", "titulo": "Nueva", "carpeta": ""},
            "carpeta": "",
        })
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(self.leer("")[0]["id"], "n1")
        self.assertEqual(self.client.get("/datos/notas").json()[0]["carpeta"], "")


if __name__ == "__main__":
    unittest.main()
