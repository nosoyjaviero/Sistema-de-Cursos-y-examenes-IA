import tempfile
import unittest
from pathlib import Path

from account_migration import copy_existing_data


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


if __name__ == "__main__":
    unittest.main()
