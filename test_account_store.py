import tempfile
import unittest
from pathlib import Path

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


if __name__ == "__main__":
    unittest.main()
