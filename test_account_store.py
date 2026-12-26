import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from account_store import AccountStore


class AccountStoreTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.store = AccountStore(Path(temp.name) / "accounts.json")

    def test_password_is_hashed_and_login_requires_credentials(self):
        self.store.register("felipe", "clave_segura", "Felipe")

        saved = self.store.path.read_text(encoding="utf-8")
        self.assertNotIn("clave_segura", saved)
        self.assertIsNone(self.store.login("felipe", "incorrecta"))
        session = self.store.login("felipe", "clave_segura")
        self.assertIsNotNone(session)
        self.assertEqual(
            self.store.username_from_token(session["token"]),
            "felipe",
        )

    def test_duplicate_username_and_short_password_are_rejected(self):
        self.store.register("usuario", "clave_segura")

        with self.assertRaises(ValueError):
            self.store.register("usuario", "otra_clave_segura")
        with self.assertRaises(ValueError):
            self.store.register("nuevo_usuario", "123")

    def test_session_survives_restart_and_logout_revokes_it(self):
        account_id = self.store.register("javier", "clave_segura")
        session = self.store.login("javier", "clave_segura")
        token = session["token"]
        self.assertEqual(session["accountId"], account_id)
        self.assertNotIn(token, self.store.path.read_text(encoding="utf-8"))

        restarted = AccountStore(self.store.path)
        self.assertEqual(restarted.username_from_token(token), "javier")
        restarted.logout(token)
        self.assertIsNone(AccountStore(self.store.path).username_from_token(token))

    def test_session_expires_without_accepting_old_token(self):
        self.store.register("javier", "clave_segura")
        with patch("account_store.time.time", return_value=1000):
            token = self.store.login("javier", "clave_segura")["token"]
        with patch(
            "account_store.time.time",
            return_value=1000 + self.store.SESSION_LIFETIME_SECONDS,
        ):
            self.assertIsNone(AccountStore(self.store.path).username_from_token(token))

    def test_existing_account_file_without_sessions_can_be_loaded(self):
        self.store.register("javier", "clave_segura")
        data = json.loads(self.store.path.read_text(encoding="utf-8"))
        del data["sessions"]
        self.store.path.write_text(json.dumps(data), encoding="utf-8")

        restarted = AccountStore(self.store.path)
        self.assertIsNotNone(restarted.login("javier", "clave_segura"))

    def test_rejects_usernames_that_cannot_be_isolated_as_folders(self):
        for username in ("a/b", "con", "nombre."):
            with self.subTest(username=username), self.assertRaises(ValueError):
                self.store.register(username, "clave_segura")
        self.store.register("javier", "clave_segura")
        self.assertEqual(self.store.storage_username("javier"), "javier")


if __name__ == "__main__":
    unittest.main()
