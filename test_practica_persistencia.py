import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

import api_server
from account_store import AccountStore


class PersistenciaPracticasTests(unittest.TestCase):
    def setUp(self):
        self.directorio_temporal = tempfile.TemporaryDirectory()
        self.ruta_anterior = api_server.EXTRACCIONES_PATH
        api_server.EXTRACCIONES_PATH = Path(self.directorio_temporal.name) / "extracciones"
        api_server.EXTRACCIONES_PATH.mkdir()
        self.cliente = TestClient(api_server.app)

    def tearDown(self):
        api_server.EXTRACCIONES_PATH = self.ruta_anterior
        self.directorio_temporal.cleanup()

    def crear_practica(self):
        response = self.cliente.post(
            "/datos/practicas/guardar_individual",
            json={
                "carpeta_ruta": "CursoA",
                "practica": {
                    "id": "practica-1",
                    "titulo": "Práctica",
                    "preguntas": [{"pregunta": "1 + 1"}],
                    "completada": False,
                },
            },
        )
        self.assertEqual(response.status_code, 200, response.text)
        resultado = response.json()
        self.assertTrue(resultado["success"])
        self.assertEqual(resultado["practica"]["id"], "practica-1")
        self.assertEqual(resultado["practica"]["carpeta_ruta"], "CursoA")
        return resultado["archivo"]

    @patch.object(api_server, "_account_store")
    @patch.object(api_server, "_account_workspace")
    def test_shared_image_survives_question_deletion_and_is_removed_with_practice(
        self, workspace, store
    ):
        store.return_value.username_from_token.return_value = "test"
        workspace.return_value.root.return_value = api_server.EXTRACCIONES_PATH
        self.cliente.headers["Authorization"] = "Bearer test"
        carpeta = api_server.EXTRACCIONES_PATH / "CursoA"
        carpeta.mkdir()
        imagen = carpeta / "general.png"
        imagen.write_bytes(b"imagen")
        referencia = {"url": "extracciones/CursoA/general.png"}
        response = self.cliente.post(
            "/datos/practicas/guardar_individual",
            json={
                "carpeta_ruta": "CursoA",
                "practica": {
                    "id": "practica-general",
                    "preguntas": [
                        {"pregunta": "Primera", "metadata": {"imagen_general": referencia}},
                        {"pregunta": "Segunda", "metadata": {"imagen_general": referencia}},
                    ],
                },
            },
        )
        self.assertEqual(response.status_code, 200, response.text)
        archivo = response.json()["archivo"]
        response = self.cliente.post(
            "/datos/practicas/eliminar-pregunta",
            json={"practica_id": "practica-general", "pregunta_index": 0,
                  "archivo": archivo, "carpeta_ruta": "CursoA"},
        )
        self.assertEqual(response.status_code, 200, response.text)
        self.assertTrue(imagen.is_file())
        self.assertEqual(
            response.json()["practica_actualizada"]["preguntas"][0]["metadata"]["imagen_general"],
            referencia,
        )
        response = self.cliente.post(
            "/datos/practicas/eliminar",
            json={"archivo": archivo, "carpeta_ruta": "CursoA", "id": "practica-general"},
        )
        self.assertEqual(response.status_code, 200, response.text)
        self.assertFalse(imagen.exists())

    def test_mobile_snapshot_includes_individual_and_container_records(self):
        carpeta = api_server.EXTRACCIONES_PATH / "CursoA"
        carpeta.mkdir()
        registros = {
            "practica_1.json": {"id": "p1", "es_practica": True, "resultados": [{"correcto": False}]},
            "examen_1.json": {"id": "e1", "resultados": [{"correcto": True}]},
            "practicasArchivos.json": [
                {"id": "p2", "es_practica": True},
                {"id": "p1", "es_practica": True, "resultados": []},
            ],
        }
        for nombre, datos in registros.items():
            (carpeta / nombre).write_text(json.dumps(datos), encoding="utf-8")

        response = self.cliente.get("/api/mobile-sync/snapshot")

        self.assertEqual(response.status_code, 200, response.text)
        categorias = response.json()["categories"]
        self.assertEqual(categorias["practicas"]["p1"]["value"], registros["practica_1.json"])
        self.assertEqual(categorias["practicas"]["p2"]["value"], registros["practicasArchivos.json"][0])
        self.assertEqual(categorias["examenes"]["e1"]["value"], registros["examen_1.json"])

    def test_mobile_snapshot_rejects_expired_account_token_locally(self):
        with patch.object(api_server, "_account_username_from_request", return_value=None), \
             patch.object(api_server, "_mobile_pairings") as pairings:
            pairings.return_value.is_authorized.return_value = False
            response = self.cliente.get(
                "/api/mobile-sync/snapshot",
                headers={"Authorization": "Bearer expired"},
            )

        self.assertEqual(response.status_code, 401, response.text)

    def test_copy_javier_requires_local_authenticated_account(self):
        destination = Path(self.directorio_temporal.name) / "javier"
        source_file = api_server.EXTRACCIONES_PATH / "archivo.txt"
        source_file.write_text("contenido", encoding="utf-8")
        with patch.object(api_server, "_account_username_from_request", return_value="javier"), \
             patch.object(api_server, "_mobile_sync_root", return_value=destination):
            response = self.cliente.post("/api/accounts/copy-javier-data")
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual((destination / "archivo.txt").read_text(), "contenido")
            with patch.object(api_server, "_request_is_local", return_value=False):
                response = self.cliente.post("/api/accounts/copy-javier-data")
                self.assertEqual(response.status_code, 403, response.text)

    def test_mobile_sync_keeps_two_accounts_separate(self):
        store = AccountStore(Path(self.directorio_temporal.name) / "accounts.json")
        for username in ("javier", "ana"):
                store.register(username, "clave_segura")
        javier = store.login("javier", "clave_segura")
        ana = store.login("ana", "clave_segura")
        original_dir = os.getcwd()
        try:
                os.chdir(self.directorio_temporal.name)
                with patch.object(api_server, "ACCOUNT_STORE", store):
                    response = self.cliente.post(
                        "/api/mobile-sync/apply",
                        headers={"Authorization": f"Bearer {javier['token']}"},
                        json={"changes": {"categories": [{
                            "category": "notas",
                            "id": "nota-1",
                            "operation": "upsert",
                            "baseVersion": None,
                            "value": {"id": "nota-1", "titulo": "Javier"},
                        }]}},
                    )
                    self.assertEqual(response.status_code, 200, response.text)
                    for account, expected in ((javier, {"nota-1"}), (ana, set())):
                        response = self.cliente.get(
                            "/api/mobile-sync/snapshot",
                            headers={"Authorization": f"Bearer {account['token']}"},
                        )
                        self.assertEqual(response.status_code, 200, response.text)
                        self.assertEqual(set(response.json()["categories"]["notas"]), expected)
        finally:
                os.chdir(original_dir)
        with patch.object(api_server, "_account_username_from_request", return_value="ana"):
            response = self.cliente.post("/api/accounts/copy-javier-data")
            self.assertEqual(response.status_code, 403, response.text)

    def test_move_pause_and_grade_preserve_id_and_completed_state(self):
        archivo = self.crear_practica()
        practica = {
            "id": "practica-1",
            "archivo": archivo,
            "carpeta": "CursoB",
            "carpeta_ruta": "CursoB",
            "preguntas": [{"pregunta": "1 + 1"}],
            "completada": False,
        }

        response = self.cliente.post(
            "/datos/practicas/actualizar_archivo",
            json={"practica": practica},
        )
        self.assertEqual(response.status_code, 200, response.text)
        self.assertFalse((api_server.EXTRACCIONES_PATH / "CursoA" / archivo).exists())
        self.assertTrue((api_server.EXTRACCIONES_PATH / "CursoB" / archivo).exists())

        response = self.cliente.post(
            "/api/examenes/pausar",
            json={
                "es_practica": True,
                "carpeta_ruta": "CursoB",
                "practica_id": "practica-1",
                "archivo_original": archivo,
                "preguntas": practica["preguntas"],
                "respuestas": {"0": "2"},
            },
        )
        self.assertEqual(response.status_code, 200, response.text)
        pausadas = self.cliente.get("/datos/practicas").json()
        practica_pausada = next(item for item in pausadas if item["id"] == "practica-1")
        self.assertFalse(practica_pausada["completada"])
        self.assertEqual(practica_pausada["estado"], "pausada")

        response = self.cliente.post(
            "/datos/practicas/actualizar_archivo",
            json={
                "practica": {
                    **practica_pausada,
                    "completada": True,
                    "estado": "completada",
                    "resultado": {"porcentaje": 100},
                }
            },
        )
        self.assertEqual(response.status_code, 200, response.text)
        completadas = self.cliente.get("/datos/practicas").json()
        practica_completada = next(
            item for item in completadas if item["id"] == "practica-1"
        )
        self.assertTrue(practica_completada["completada"])
        self.assertEqual(practica_completada["estado"], "completada")
        self.assertFalse(
            list((api_server.EXTRACCIONES_PATH / "CursoB").glob("practica_progreso_*.json"))
        )

    @patch.object(api_server, "_account_store")
    @patch.object(api_server, "_account_workspace")
    def test_rename_practice_preserves_questions_and_persists(self, workspace, store):
        store.return_value.username_from_token.return_value = "test"
        workspace.return_value.root.return_value = api_server.EXTRACCIONES_PATH
        self.cliente.headers["Authorization"] = "Bearer test"
        archivo = self.crear_practica()
        response = self.cliente.post(
            "/datos/practicas/actualizar_archivo",
            json={"practica": {
                "id": "practica-1",
                "archivo": archivo,
                "carpeta": "CursoA",
                "carpeta_ruta": "CursoA",
                "titulo": "Nuevo nombre",
                "nombre": "Nuevo nombre",
                "preguntas": [{"pregunta": "1 + 1"}],
                "completada": False,
            }},
        )
        self.assertEqual(response.status_code, 200, response.text)
        practica = next(
            item for item in self.cliente.get("/datos/practicas").json()
            if item["id"] == "practica-1"
        )
        self.assertEqual(practica["titulo"], "Nuevo nombre")
        self.assertEqual(practica["preguntas"][0]["pregunta"], "1 + 1")

    def test_save_to_new_folder_moves_legacy_container_record(self):
        self.cliente.post(
            "/datos/practicas/carpeta",
            json={
                "carpeta": "CursoA",
                "practica": {
                    "id": "legacy-1",
                    "titulo": "Legada",
                    "preguntas": [],
                },
            },
        )
        response = self.cliente.post(
            "/datos/practicas/carpeta",
            json={
                "carpeta": "CursoB",
                "practica": {
                    "id": "legacy-1",
                    "titulo": "Legada actualizada",
                    "preguntas": [],
                },
            },
        )
        self.assertEqual(response.status_code, 200, response.text)
        origen = api_server.EXTRACCIONES_PATH / "CursoA" / "practicasArchivos.json"
        destino = api_server.EXTRACCIONES_PATH / "CursoB" / "practicasArchivos.json"
        self.assertEqual(json.loads(origen.read_text(encoding="utf-8")), [])
        self.assertEqual(
            [item["id"] for item in json.loads(destino.read_text(encoding="utf-8"))],
            ["legacy-1"],
        )

    def test_paused_snapshot_with_images_takes_precedence_over_legacy_container(self):
        self.cliente.post(
            "/datos/practicas/carpeta",
            json={
                "carpeta": "CursoA",
                "practica": {
                    "id": "legacy-pause-1",
                    "titulo": "Práctica antigua",
                    "preguntas": [{"pregunta": "Pregunta original"}],
                },
            },
        )
        preguntas_pausadas = [
            {
                "pregunta": "Pregunta actualizada",
                "metadata": {
                    "imagenes": [
                        {"url": "extracciones/CursoA/imagen-1.png"},
                        {"url": "extracciones/CursoA/imagen-2.png"},
                    ]
                },
            }
        ]

        response = self.cliente.post(
            "/api/examenes/pausar",
            json={
                "es_practica": True,
                "carpeta_ruta": "CursoA",
                "practica_id": "legacy-pause-1",
                "preguntas": preguntas_pausadas,
                "respuestas": {},
            },
        )
        self.assertEqual(response.status_code, 200, response.text)

        pausadas = self.cliente.get("/datos/practicas").json()
        practica = next(item for item in pausadas if item["id"] == "legacy-pause-1")
        self.assertEqual(practica["estado"], "pausada")
        self.assertEqual(
            practica["preguntas"][0]["pregunta"], "Pregunta actualizada"
        )
        self.assertEqual(
            practica["preguntas"][0]["metadata"]["imagenes"],
            preguntas_pausadas[0]["metadata"]["imagenes"],
        )

    def test_deleting_practice_removes_all_attached_image_files(self):
        carpeta = api_server.EXTRACCIONES_PATH / "CursoA"
        carpeta.mkdir()
        rutas_imagenes = [
            carpeta / "imagen-1.png",
            carpeta / "imagen-2.webp",
        ]
        for ruta in rutas_imagenes:
            ruta.write_bytes(b"test image")

        archivo_practica = "practica_progreso_image-cleanup.json"
        practica = {
            "id": "image-cleanup-1",
            "archivo": archivo_practica,
            "es_practica": True,
            "preguntas": [
                {
                    "pregunta": "Pregunta con varias imágenes",
                    "metadata": {
                        "imagenes": [
                            {"url": "extracciones/CursoA/imagen-1.png"},
                            {"url": "extracciones/CursoA/imagen-2.webp"},
                        ]
                    },
                }
            ],
        }
        (carpeta / archivo_practica).write_text(
            json.dumps(practica),
            encoding="utf-8",
        )

        response = self.cliente.post(
            "/datos/practicas/eliminar",
            json={
                "archivo": archivo_practica,
                "carpeta_ruta": "CursoA",
                "id": "image-cleanup-1",
            },
        )

        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(len(response.json()["imagenes_eliminadas"]), 2)
        self.assertTrue(all(not ruta.exists() for ruta in rutas_imagenes))

    def test_mobile_sync_moves_practice_and_restores_original_name_when_completed(self):
        origen = api_server.EXTRACCIONES_PATH / "CursoA" / "practica_original.json"
        origen.parent.mkdir(parents=True)
        origen.write_text(
            json.dumps(
                {
                    "id": "sync-1",
                    "archivo": origen.name,
                    "carpeta": "CursoA",
                    "carpeta_ruta": "CursoA",
                    "es_practica": True,
                    "completada": False,
                }
            ),
            encoding="utf-8",
        )

        movida = {
            "id": "sync-1",
            "archivo": origen.name,
            "carpeta": "CursoB",
            "carpeta_ruta": "CursoB",
            "es_practica": True,
            "completada": False,
        }
        api_server._mobile_sync_write_item("practicas", "sync-1", movida)
        destino = api_server.EXTRACCIONES_PATH / "CursoB" / origen.name
        self.assertFalse(origen.exists())
        self.assertTrue(destino.exists())

        pausada = {
            **movida,
            "archivo": "practica_progreso_2.json",
            "archivo_original": origen.name,
            "estado": "pausada",
        }
        api_server._mobile_sync_write_item("practicas", "sync-1", pausada)
        archivo_pausa = destino.with_name("practica_progreso_2.json")
        self.assertFalse(destino.exists())
        self.assertTrue(archivo_pausa.exists())

        completada = {
            **pausada,
            "completada": True,
            "estado": "completada",
        }
        api_server._mobile_sync_write_item("practicas", "sync-1", completada)
        self.assertFalse(archivo_pausa.exists())
        practica_guardada = json.loads(destino.read_text(encoding="utf-8"))
        self.assertEqual(practica_guardada["archivo"], origen.name)
        self.assertTrue(practica_guardada["completada"])
        self.assertNotIn("archivo_original", practica_guardada)


if __name__ == "__main__":
    unittest.main()
