import tempfile
import unittest
from pathlib import Path

from account_workspace import AccountWorkspace, MIGRATION_MARKER


class AccountWorkspaceTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        base = Path(temporary.name)
        self.extractions = base / "extracciones"
        self.extractions.mkdir()
        self.old_users = base / "datos_persistentes" / "users"
        self.workspace = AccountWorkspace(self.extractions, self.old_users)

    def test_preparing_copies_existing_account_without_deleting_it(self):
        old = self.old_users / "javier" / "extracciones"
        old.mkdir(parents=True)
        (old / "notas.json").write_text("datos", encoding="utf-8")
        self.assertFalse(self.workspace.status("javier")["ready"])
        self.assertEqual(self.workspace.prepare("javier"), 1)
        self.assertEqual((self.workspace.root("javier") / "notas.json").read_text(), "datos")
        self.assertEqual((old / "notas.json").read_text(), "datos")
        self.assertEqual(self.workspace.prepare("javier"), 0)

    def test_unprepared_or_foreign_directory_is_not_used(self):
        target = self.extractions / "usuarios" / "ana"
        target.mkdir(parents=True)
        (target / "otro.txt").write_text("datos", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "Prepara"):
            self.workspace.root("ana")
        with self.assertRaisesRegex(ValueError, "ya contiene datos"):
            self.workspace.prepare("ana")
        self.assertEqual((target / "otro.txt").read_text(), "datos")

    def test_accounts_stay_separate_and_shared_copy_excludes_accounts(self):
        (self.extractions / "curso.txt").write_text("compartido", encoding="utf-8")
        self.workspace.prepare("ana")
        self.workspace.prepare("javier")
        (self.workspace.root("ana") / "privado.txt").write_text("ana", encoding="utf-8")
        self.workspace.copy_shared("javier")
        javier = self.workspace.root("javier")
        self.assertFalse((javier / "privado.txt").exists())
        self.assertFalse((javier / "usuarios").exists())
        self.assertEqual((javier / "curso.txt").read_text(), "compartido")

    def test_invalid_usernames_are_rejected(self):
        for username in ("../ana", "Ana", "nul", "ana."):
            with self.subTest(username=username), self.assertRaises(ValueError):
                self.workspace.prepare(username)

    def test_interrupted_migration_can_resume_without_overwriting_conflicts(self):
        old = self.old_users / "ana" / "extracciones"
        old.mkdir(parents=True)
        (old / "notas.json").write_text("original", encoding="utf-8")
        target = self.extractions / "usuarios" / "ana"
        target.mkdir(parents=True)
        (target / MIGRATION_MARKER).write_text("", encoding="utf-8")
        (target / "notas.json").write_text("diferente", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "Ya existe otro archivo"):
            self.workspace.prepare("ana")
        self.assertFalse(self.workspace.status("ana")["ready"])
        self.assertEqual((old / "notas.json").read_text(), "original")
        self.assertEqual((target / "notas.json").read_text(), "diferente")

    def test_invalid_legacy_location_does_not_create_empty_account(self):
        previous = self.old_users / "ana"
        previous.mkdir(parents=True)
        (previous / "extracciones").write_text("no es una carpeta", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "ubicación anterior"):
            self.workspace.prepare("ana")
        self.assertFalse((self.extractions / "usuarios" / "ana").exists())


if __name__ == "__main__":
    unittest.main()
