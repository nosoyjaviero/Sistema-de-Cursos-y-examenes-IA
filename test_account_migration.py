import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from account_migration import copy_existing_data, copy_shared_data_to_account


class AccountMigrationTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name)
        self.source = self.base / "original"
        self.target = self.base / "usuario"
        (self.source / "curso").mkdir(parents=True)
        (self.source / "vacia").mkdir()
        (self.source / "curso" / "notas.json").write_text("original", encoding="utf-8")

    def test_copies_without_deleting_originals_and_can_be_repeated(self):
        self.assertEqual(copy_existing_data(self.source, self.target), 1)
        self.assertTrue((self.target / "vacia").is_dir())
        self.assertEqual((self.target / "curso" / "notas.json").read_text(), "original")
        self.assertEqual((self.source / "curso" / "notas.json").read_text(), "original")
        self.assertEqual(copy_existing_data(self.source, self.target), 0)

    def test_conflict_does_not_overwrite_or_copy_other_files(self):
        (self.source / "curso" / "otro.txt").write_text("nuevo")
        (self.target / "curso").mkdir(parents=True)
        (self.target / "curso" / "notas.json").write_text("diferente")
        with self.assertRaisesRegex(ValueError, "Ya existe otro archivo"):
            copy_existing_data(self.source, self.target)
        self.assertEqual((self.target / "curso" / "notas.json").read_text(), "diferente")
        self.assertFalse((self.target / "curso" / "otro.txt").exists())

    def test_rejects_recursive_destination(self):
        with self.assertRaises(ValueError):
            copy_existing_data(self.source, self.source / "javier")

    def test_copies_shared_data_inside_extracciones_without_copying_other_accounts(self):
        usuarios = self.source / "usuarios"
        (usuarios / "ana").mkdir(parents=True)
        (usuarios / "ana" / "privado.txt").write_text("privado", encoding="utf-8")

        self.assertEqual(copy_shared_data_to_account(self.source, "javier"), 1)
        javier = usuarios / "javier"
        self.assertEqual((javier / "curso" / "notas.json").read_text(), "original")
        self.assertTrue((javier / "vacia").is_dir())
        self.assertFalse((javier / "usuarios").exists())
        self.assertFalse((javier / "ana").exists())
        self.assertTrue((usuarios / "ana" / "privado.txt").exists())
        self.assertEqual(copy_shared_data_to_account(self.source, "javier"), 0)

    def test_shared_copy_does_not_overwrite_account_conflicts(self):
        target = self.source / "usuarios" / "javier" / "curso"
        target.mkdir(parents=True)
        (target / "notas.json").write_text("cambiado", encoding="utf-8")
        (self.source / "curso" / "otro.txt").write_text("nuevo", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "Ya existe otro archivo"):
            copy_shared_data_to_account(self.source, "javier")
        self.assertFalse((target / "otro.txt").exists())
        self.assertEqual((target / "notas.json").read_text(), "cambiado")

    def test_shared_copy_rejects_usernames_that_escape_account_directory(self):
        for username in ("..", "../ana", "a\\b", "C:usuario", "", "nul", "ana.", " Ana "):
            with self.subTest(username=username), self.assertRaises(ValueError):
                copy_shared_data_to_account(self.source, username)

    def test_shared_copy_rejects_symlinked_account_directory(self):
        try:
            (self.source / "usuarios").symlink_to(self.target, target_is_directory=True)
        except OSError:
            self.skipTest("El sistema no permite crear enlaces simbólicos.")
        with self.assertRaisesRegex(ValueError, "enlace"):
            copy_shared_data_to_account(self.source, "javier")

    def test_shared_copy_checks_account_directory_for_links(self):
        usuarios = self.source / "usuarios"
        original_is_symlink = Path.is_symlink
        with patch.object(
            Path,
            "is_symlink",
            autospec=True,
            side_effect=lambda path: path == usuarios or original_is_symlink(path),
        ):
            with self.assertRaisesRegex(ValueError, "enlace"):
                copy_shared_data_to_account(self.source, "javier")


if __name__ == "__main__":
    unittest.main()
