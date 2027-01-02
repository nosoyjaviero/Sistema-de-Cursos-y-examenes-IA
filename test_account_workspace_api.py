import asyncio
import json
import os
import socket
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import requests
import uvicorn
from fastapi.testclient import TestClient
from mobile_sync import sync_version
from preparar_https import preparar_certificados


class AccountWorkspaceApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory()
        cls.original_directory = os.getcwd()
        os.chdir(cls.temporary.name)
        import api_server
        cls.api = api_server
        cls.client = TestClient(api_server.app)

    @classmethod
    def tearDownClass(cls):
        cls.client.close()
        os.chdir(cls.original_directory)
        cls.temporary.cleanup()

    def register_and_login(self, username):
        response = self.client.post("/api/accounts/register", json={
            "username": username, "password": "clave-segura"
        })
        self.assertEqual(response.status_code, 200, response.text)
        response = self.client.post("/api/accounts/login", json={
            "username": username, "password": "clave-segura"
        })
        self.assertEqual(response.status_code, 200, response.text)
        return {"Authorization": f"Bearer {response.json()['token']}"}

    def test_https_serves_real_account_endpoints_with_trusted_certificate(self):
        with tempfile.TemporaryDirectory() as temporary, socket.socket() as listener:
            files = preparar_certificados(temporary, "192.168.10.2")
            listener.bind(("127.0.0.1", 0))
            listener.listen(128)
            url = f"https://127.0.0.1:{listener.getsockname()[1]}"
            config = uvicorn.Config(
                self.api.app, lifespan="off", log_level="error", loop="none",
                ssl_certfile=str(files["certificate"]), ssl_keyfile=str(files["key"]),
                timeout_graceful_shutdown=2,
            )
            server = uvicorn.Server(config)
            thread = threading.Thread(target=server.run, kwargs={"sockets": [listener]}, daemon=True)
            policy = asyncio.get_event_loop_policy()
            if hasattr(asyncio, "WindowsSelectorEventLoopPolicy"):
                asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
            try:
                thread.start()
                deadline = time.monotonic() + 10
                while not server.started and thread.is_alive() and time.monotonic() < deadline:
                    time.sleep(0.01)
                self.assertTrue(server.started, "El servidor HTTPS de prueba no arrancó.")
                with requests.Session() as session:
                    session.trust_env = False
                    session.verify = str(files["ca"])
                    session.headers["Connection"] = "close"
                    credentials = {"username": "prueba-https", "password": "clave-segura"}
                    response = session.post(f"{url}/api/accounts/register", json=credentials, timeout=5)
                    self.assertEqual(response.status_code, 200, response.text)
                    response = session.post(f"{url}/api/accounts/login", json=credentials, timeout=5)
                    self.assertEqual(response.status_code, 200, response.text)
                    headers = {"Authorization": f"Bearer {response.json()['token']}"}
                    response = session.post(f"{url}/api/accounts/prepare-workspace", headers=headers, timeout=5)
                    self.assertEqual(response.status_code, 200, response.text)
                    response = session.get(f"{url}/api/mobile-sync/snapshot", headers=headers, timeout=5)
                    self.assertEqual(response.status_code, 200, response.text)
            finally:
                server.should_exit = True
                thread.join(timeout=5)
                asyncio.set_event_loop_policy(policy)
                self.assertFalse(thread.is_alive(), "El servidor HTTPS de prueba no se detuvo.")

    def test_account_isolation_migration_and_blocked_legacy_endpoints(self):
        original = Path("extracciones") / "notas.json"
        original.parent.mkdir(parents=True, exist_ok=True)
        original.write_text('[{"id":"compartida","titulo":"Original"}]', encoding="utf-8")
        previous = Path("datos_persistentes") / "users" / "javier" / "extracciones"
        previous.mkdir(parents=True)
        (previous / "notas.json").write_text('[{"id":"j","titulo":"Javier"}]', encoding="utf-8")

        javier = self.register_and_login("javier")
        ana = self.register_and_login("ana")
        self.assertEqual(self.client.get("/api/mobile-sync/snapshot").status_code, 401)
        self.assertEqual(self.client.get("/datos/notas", headers=javier).status_code, 409)
        self.assertEqual(self.client.get("/extracciones/notas.json", headers=javier).status_code, 409)
        self.assertEqual(self.client.get("/api/docs", headers=javier).status_code, 409)
        self.assertEqual(self.client.get("/api/mobile-sync/snapshot", headers=javier).status_code, 409)

        status = self.client.get("/api/accounts/workspace-status", headers=javier).json()
        self.assertTrue(status["legacyExists"])
        self.assertFalse(status["ready"])
        self.assertEqual(self.client.post("/api/accounts/prepare-workspace", headers=javier).json()["copied"], 1)
        self.assertEqual(self.client.post("/api/accounts/prepare-workspace", headers=ana).status_code, 200)

        javier_notes = self.client.get("/api/accounts/workspace-data", headers=javier).json()["notas"]
        ana_notes = self.client.get("/api/accounts/workspace-data", headers=ana).json()["notas"]
        self.assertEqual([item["id"] for item in javier_notes], ["j"])
        self.assertEqual(ana_notes, [])

        change = {"changes": {"categories": [{
            "category": "notas", "id": "ana", "operation": "upsert",
            "baseVersion": None, "value": {"id": "ana", "titulo": "Ana"}
        }]}}
        self.assertEqual(self.client.post("/api/mobile-sync/apply", headers=ana, json=change).status_code, 200)
        root_delete = {"changes": {"folders": [{"path": ".", "operation": "delete", "baseVersion": None}]}}
        self.assertEqual(self.client.post("/api/mobile-sync/apply", headers=ana, json=root_delete).status_code, 400)
        self.assertEqual(self.client.get("/api/accounts/workspace-data", headers=ana).json()["notas"][0]["id"], "ana")
        self.assertEqual(self.client.get("/api/accounts/workspace-data", headers=javier).json()["notas"][0]["id"], "j")
        self.assertTrue(previous.joinpath("notas.json").is_file())
        self.assertEqual(original.read_text(encoding="utf-8"), '[{"id":"compartida","titulo":"Original"}]')
        self.assertTrue(Path("extracciones", "usuarios", "javier", "notas.json").is_file())

    def test_calendar_data_endpoints_stay_account_scoped(self):
        ana = self.register_and_login("calendario-ana")
        beto = self.register_and_login("calendario-beto")
        self.assertEqual(
            self.client.post("/api/accounts/prepare-workspace", headers=ana).status_code,
            200,
        )
        self.assertEqual(
            self.client.post("/api/accounts/prepare-workspace", headers=beto).status_code,
            200,
        )

        ana_root = Path("extracciones", "usuarios", "calendario-ana")
        beto_root = Path("extracciones", "usuarios", "calendario-beto")
        for root, suffix in ((ana_root, "ana"), (beto_root, "beto")):
            root.mkdir(parents=True, exist_ok=True)
            (root / "notas.json").write_text(
                json.dumps([{"id": f"nota-{suffix}", "titulo": suffix}]),
                encoding="utf-8",
            )
            flashcards = root / "flashcards"
            flashcards.mkdir(parents=True, exist_ok=True)
            (flashcards / "flashcards.json").write_text(
                json.dumps([{"id": f"flashcard-{suffix}"}]),
                encoding="utf-8",
            )
            practicas = root / "practicas"
            practicas.mkdir(parents=True, exist_ok=True)
            (practicas / "practicas.json").write_text(
                json.dumps([{"id": f"practica-{suffix}", "es_practica": True}]),
                encoding="utf-8",
            )
            examenes = root / "examenes"
            examenes.mkdir(parents=True, exist_ok=True)
            (examenes / "examen_2026.json").write_text(
                json.dumps({"id": f"examen-{suffix}", "es_practica": False}),
                encoding="utf-8",
            )

        for headers, suffix in ((ana, "ana"), (beto, "beto")):
            notas = self.client.get("/datos/notas", headers=headers).json()
            flashcards = self.client.get("/datos/flashcards", headers=headers).json()
            practicas = self.client.get("/datos/practicas", headers=headers).json()
            examenes = self.client.get("/datos/examenes", headers=headers).json()
            self.assertEqual([item["id"] for item in notas], [f"nota-{suffix}"])
            self.assertEqual([item["id"] for item in flashcards], [f"flashcard-{suffix}"])
            self.assertIn(f"practica-{suffix}", [item["id"] for item in practicas])
            self.assertIn(f"examen-{suffix}", [item["id"] for item in examenes])

    def test_browser_image_requests_use_the_session_cookie_and_stay_account_scoped(self):
        self.client.cookies.clear()
        self.assertEqual(
            self.client.get("/api/imagen/curso/foto.png").status_code,
            401,
        )

        image_paths = {}
        for username, content in (
            ("imagen-cookie-a", b"imagen de A"),
            ("imagen-cookie-b", b"imagen de B"),
        ):
            headers = self.register_and_login(username)
            self.assertEqual(
                self.client.post(
                    "/api/accounts/prepare-workspace",
                    headers=headers,
                ).status_code,
                200,
            )
            image_path = (
                Path("extracciones")
                / "usuarios"
                / username
                / "curso"
                / "foto.png"
            )
            image_path.parent.mkdir(parents=True, exist_ok=True)
            image_path.write_bytes(content)
            image_paths[username] = content

            response = self.client.get("/api/imagen/curso/foto.png")
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.content, content)

        response = self.client.get("/extracciones/curso/foto.png")
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.content, image_paths["imagen-cookie-b"])
        self.assertEqual(
            self.client.get("/extracciones/curso/notas.json").status_code,
            401,
        )

    def test_backup_reports_referenced_images_that_are_missing(self):
        headers = self.register_and_login("respaldo")
        self.client.post("/api/accounts/prepare-workspace", headers=headers)
        root = Path("extracciones", "usuarios", "respaldo")
        root.joinpath("curso").mkdir(parents=True, exist_ok=True)
        root.joinpath("curso", "foto (1).png").write_bytes(b"png")
        root.joinpath("notas.json").write_text(json.dumps([{
            "contenido": '<img src="https://localhost:8000/api/imagen/curso/foto%20(1).png">',
            "imagenes": ["extracciones/curso/perdida.jpg"],
        }]), encoding="utf-8")

        self.assertEqual(
            self.api._imagenes_referenciadas_faltantes(root),
            ["curso/perdida.jpg"],
        )

    def test_pairing_token_alone_cannot_access_an_account(self):
        secret = "un-secreto-de-prueba-suficientemente-largo"
        requested = self.client.post("/api/mobile-sync/pair/request", json={
            "deviceName": "Prueba", "requestSecret": secret,
        }).json()
        self.assertTrue(self.api._mobile_pairings().approve(requested["requestId"]))
        status = self.client.get(
            f"/api/mobile-sync/pair/status/{requested['requestId']}",
            headers={"Authorization": f"Bearer {secret}"},
        ).json()
        self.assertEqual(
            self.client.get("/api/mobile-sync/snapshot", headers={
                "Authorization": f"Bearer {status['token']}"
            }).status_code,
            401,
        )

    def test_corrupt_account_data_does_not_appear_as_an_empty_list(self):
        headers = self.register_and_login("berta")
        self.assertEqual(self.client.post("/api/accounts/prepare-workspace", headers=headers).status_code, 200)
        Path("extracciones", "usuarios", "berta", "notas.json").write_text("{", encoding="utf-8")
        response = self.client.get("/api/accounts/workspace-data", headers=headers)
        self.assertEqual(response.status_code, 500)
        self.assertIn("No se pudo leer", response.json()["detail"])

    def test_failed_move_does_not_delete_original_note(self):
        headers = self.register_and_login("carlos")
        self.client.post("/api/accounts/prepare-workspace", headers=headers)
        original = {"id": "nota", "titulo": "Apunte", "carpeta": "origen"}
        change = {"changes": {"categories": [{
            "category": "notas", "id": "nota", "operation": "upsert",
            "baseVersion": None, "value": original
        }]}}
        self.assertEqual(self.client.post("/api/mobile-sync/apply", headers=headers, json=change).status_code, 200)
        moved = {**original, "carpeta": "destino"}
        change["changes"]["categories"][0].update({
            "baseVersion": sync_version(original), "value": moved
        })
        with patch.object(self.api, "_write_note_json_atomic", side_effect=OSError("sin espacio")):
            response = self.client.post("/api/mobile-sync/apply", headers=headers, json=change)
        self.assertEqual(response.status_code, 400)
        notes = self.client.get("/api/accounts/workspace-data", headers=headers).json()["notas"]
        self.assertEqual(notes, [original])

    def test_editing_a_note_preserves_account_and_rejects_stale_version(self):
        headers = self.register_and_login("diana")
        self.client.post("/api/accounts/prepare-workspace", headers=headers)
        original = {"id": "nota", "titulo": "Original", "contenido": "Texto", "repeticiones": 3}
        change = {"category": "notas", "id": "nota", "operation": "upsert",
                  "baseVersion": None, "value": original}
        self.assertEqual(self.client.post("/api/mobile-sync/apply", headers=headers, json={
            "changes": {"categories": [change]}
        }).status_code, 200)
        data = self.client.get("/api/accounts/workspace-data", headers=headers).json()
        self.assertEqual(data["noteVersions"]["nota"], sync_version(original))
        change["baseVersion"] = data["noteVersions"]["nota"]
        change["value"] = {**original, "titulo": "Editada"}
        response = self.client.post("/api/mobile-sync/apply", headers=headers, json={
            "changes": {"categories": [change]}
        }).json()
        self.assertEqual(response["applied"]["categories"], 1)
        change["value"] = {**original, "titulo": "Versión obsoleta"}
        response = self.client.post("/api/mobile-sync/apply", headers=headers, json={
            "changes": {"categories": [change]}
        }).json()
        self.assertEqual(response["applied"]["categories"], 0)
        self.assertEqual(len(response["conflicts"]), 1)
        note = self.client.get("/api/accounts/workspace-data", headers=headers).json()["notas"][0]
        self.assertEqual(note["titulo"], "Editada")
        self.assertEqual(note["repeticiones"], 3)


if __name__ == "__main__":
    unittest.main()
