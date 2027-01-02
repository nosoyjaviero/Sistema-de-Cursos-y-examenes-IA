import os
import shutil
import subprocess
import sys
import tempfile
import unittest
import venv
from pathlib import Path


@unittest.skipUnless(os.name == "nt", "El lanzador es específico de Windows.")
class VerificarHttpxTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.environment = os.environ.copy()
        self.environment.pop("PYTHONPATH", None)
        self.environment.pop("PYTHONHOME", None)
        venv.create(self.root / "venv", with_pip=False)
        self.python = self.root / "venv" / "Scripts" / "python.exe"
        self.site = self.root / "venv" / "Lib" / "site-packages"
        pip = self.site / "pip"
        pip.mkdir()
        (pip / "__init__.py").write_text("", encoding="utf-8")
        (pip / "__main__.py").write_text(
            "import os, pathlib, sys\n"
            "assert sys.argv[1:] == ['install', 'httpx>=0.24.0']\n"
            "site = pathlib.Path(__file__).parent.parent\n"
            "(site / 'pip_called').touch()\n"
            "if os.environ.get('PIP_TEST_FAIL'):\n"
            "    sys.exit(1)\n"
            "if not os.environ.get('PIP_TEST_NO_MODULE'):\n"
            "    (site / 'httpx.py').write_text('')\n",
            encoding="utf-8",
        )

    def verificar(self):
        script = Path(__file__).resolve().with_name("verificar_httpx.bat")
        return subprocess.run(
            [os.environ["COMSPEC"], "/d", "/c", str(script), str(self.python)],
            cwd=self.root, env=self.environment, capture_output=True, text=True, timeout=30,
        )

    def test_instala_dependencia_faltante(self):
        result = self.verificar()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertTrue((self.site / "httpx.py").exists())
        self.assertTrue((self.site / "pip_called").exists())

    def test_no_reinstala_dependencia_existente(self):
        (self.site / "httpx.py").write_text("", encoding="utf-8")
        result = self.verificar()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertFalse((self.site / "pip_called").exists())

    def test_fallo_de_instalacion_detiene_arranque(self):
        self.environment["PIP_TEST_FAIL"] = "1"
        result = self.verificar()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("No se pudo instalar httpx", result.stdout)
        self.assertFalse((self.site / "httpx.py").exists())

    def test_instalacion_sin_modulo_importable_detiene_arranque(self):
        self.environment["PIP_TEST_NO_MODULE"] = "1"
        result = self.verificar()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("no se puede importar", result.stdout)


@unittest.skipUnless(os.name == "nt", "El lanzador es específico de Windows.")
class IniciarBatHttpsTests(unittest.TestCase):
    def test_launcher_continues_if_original_is_replaced(self):
        source = Path(__file__).resolve().with_name("iniciar.bat").read_text(encoding="utf-8")
        bootstrap = source.split("\n:iniciar_copia\n", 1)[0]
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            launcher = root / "iniciar.bat"
            replacement = root / "replacement.bat"
            replacement.write_text("@echo off\necho replacement\n", encoding="utf-8")
            launcher.write_text(
                bootstrap
                + '\n:iniciar_copia\ncd /d "%EXAMINATOR_RAIZ%"\n'
                + 'copy /y replacement.bat iniciar.bat >nul\n'
                + 'echo LAUNCHER_CONTINUED\n',
                encoding="utf-8",
            )
            result = subprocess.run(
                [os.environ["COMSPEC"], "/d", "/c", str(launcher)],
                cwd=root, capture_output=True, text=True, timeout=30,
            )
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertIn("LAUNCHER_CONTINUED", result.stdout)
            self.assertEqual(launcher.read_text(encoding="utf-8"), replacement.read_text(encoding="utf-8"))

    def run_https_section(self, exit_code):
        source = Path(__file__).resolve().with_name("iniciar.bat").read_text(encoding="utf-8")
        section = source.split("REM PREPARAR HTTPS PARA LA DIRECCION ACTUAL DE LA RED", 1)[1]
        section = section.split("REM PREPARAR CERTIFICADO EN ANDROID", 1)[0]

        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            tls = root / "Examinator" / "tls"
            tls.mkdir(parents=True)
            for name in ("autoridad-publica.crt", "servidor-publico.pem", "servidor-privado.pem"):
                (tls / name).write_text("existing", encoding="utf-8")
            (root / "configurar_https_windows.ps1").write_text(
                f"Set-Content -LiteralPath 'configured.txt' -Value 'called'\nexit {exit_code}\n",
                encoding="utf-8",
            )
            launcher = root / "test-launcher.bat"
            launcher.write_text(
                f'@echo off\nsetlocal enabledelayedexpansion\nset "PYTHON_VENV={sys.executable}"\n'
                + section
                + "\nexit /b 0\n",
                encoding="utf-8",
            )
            environment = os.environ.copy()
            environment["LOCALAPPDATA"] = str(root)
            result = subprocess.run(
                [os.environ["COMSPEC"], "/d", "/c", str(launcher)],
                cwd=root, env=environment, capture_output=True, text=True, timeout=30,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertTrue((root / "configured.txt").is_file())
            return result.stdout

    def test_existing_certificates_are_prepared_again(self):
        self.assertIn("Certificados HTTPS preparados", self.run_https_section(0))

    def test_configuration_failure_warns_about_sync(self):
        self.assertIn("La sincronizacion puede no funcionar", self.run_https_section(1))


class IniciarBatVenvTests(unittest.TestCase):
    def test_launchers_do_not_identify_venv_by_username(self):
        root = Path(__file__).resolve().parent
        for launcher_name in ("iniciar.bat", "iniciar_simple.bat"):
            with self.subTest(launcher=launcher_name):
                source = (root / launcher_name).read_text(encoding="utf-8")
                self.assertNotIn('findstr /C:"%USERNAME%" "venv\\pyvenv.cfg"', source)


@unittest.skipUnless(
    os.name == "nt" and shutil.which("git") and shutil.which("powershell"),
    "La actualizacion requiere Windows, Git y PowerShell.",
)
class IniciarBatUpdateTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.remote = self.root / "remote.git"
        self.seed = self.root / "seed"
        self.local = self.root / "local"
        self.git(self.root, "init", "--bare", str(self.remote))
        self.git(self.root, "init", "-b", "Flashcards", str(self.seed))
        self.git(self.seed, "config", "user.name", "Test")
        self.git(self.seed, "config", "user.email", "test@example.invalid")
        (self.seed / "tracked.txt").write_text("original\n", encoding="utf-8")
        (self.seed / ".gitignore").write_text("ignored.txt\n", encoding="utf-8")
        self.git(self.seed, "add", ".")
        self.git(self.seed, "commit", "-m", "initial")
        self.git(self.seed, "remote", "add", "origin", str(self.remote))
        self.git(self.seed, "push", "-u", "origin", "Flashcards")
        self.git(self.root, "clone", "-b", "Flashcards", str(self.remote), str(self.local))
        self.git(self.local, "config", "user.name", "Test")
        self.git(self.local, "config", "user.email", "test@example.invalid")
        self.old_commit = self.git(self.local, "rev-parse", "HEAD")
        (self.seed / "remote.txt").write_text("remote\n", encoding="utf-8")
        self.git(self.seed, "add", "remote.txt")
        self.git(self.seed, "commit", "-m", "update")
        self.git(self.seed, "push")
        self.new_commit = self.git(self.seed, "rev-parse", "HEAD")

    def git(self, cwd, *args):
        result = subprocess.run(
            ["git", *args], cwd=cwd, capture_output=True, text=True, timeout=30
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        return result.stdout.strip()

    def update(self, answer):
        script = Path(__file__).resolve().with_name("actualizar_iniciador.ps1")
        return subprocess.run(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(script)],
            cwd=self.local, input=answer + "\n", capture_output=True, text=True, timeout=30,
        )

    def test_update_isolates_and_recovers_tracked_staged_and_untracked_changes(self):
        (self.local / "tracked.txt").write_text("staged\n", encoding="utf-8")
        self.git(self.local, "add", "tracked.txt")
        (self.local / "tracked.txt").write_text("unstaged\n", encoding="utf-8")
        (self.local / "new.txt").write_text("new\n", encoding="utf-8")
        (self.local / "ignored.txt").write_text("ignored\n", encoding="utf-8")

        result = self.update("A")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(self.git(self.local, "rev-parse", "HEAD"), self.new_commit)
        self.assertEqual((self.local / "tracked.txt").read_text(), "original\n")
        self.assertFalse((self.local / "new.txt").exists())
        self.assertTrue((self.local / "ignored.txt").exists())
        self.assertIn("Examinator antes de actualizar", self.git(self.local, "stash", "list"))
        self.git(self.local, "stash", "apply", "--index", "stash@{0}")
        self.assertEqual((self.local / "tracked.txt").read_text(), "unstaged\n")
        self.assertEqual((self.local / "new.txt").read_text(), "new\n")
        self.assertIn("tracked.txt", self.git(self.local, "diff", "--cached", "--name-only"))

    def test_detached_commit_can_be_kept_then_updated(self):
        self.git(self.local, "checkout", "--detach", self.old_commit)
        (self.local / "new.txt").write_text("local\n", encoding="utf-8")
        result = self.update("C")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(self.git(self.local, "rev-parse", "HEAD"), self.old_commit)
        self.assertTrue((self.local / "new.txt").exists())
        self.assertEqual(self.git(self.local, "stash", "list"), "")

        result = self.update("A")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(self.git(self.local, "rev-parse", "HEAD"), self.new_commit)
        self.assertEqual(self.git(self.local, "branch", "--show-current"), "")

    def test_divergent_history_does_not_stash_or_update(self):
        (self.local / "local-commit.txt").write_text("local\n", encoding="utf-8")
        self.git(self.local, "add", "local-commit.txt")
        self.git(self.local, "commit", "-m", "local")
        local_commit = self.git(self.local, "rev-parse", "HEAD")
        (self.local / "new.txt").write_text("uncommitted\n", encoding="utf-8")
        result = self.update("A")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.git(self.local, "rev-parse", "HEAD"), local_commit)
        self.assertTrue((self.local / "new.txt").exists())
        self.assertEqual(self.git(self.local, "stash", "list"), "")

    def test_other_branch_is_not_updated(self):
        self.git(self.local, "checkout", "-b", "another-branch")
        result = self.update("A")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.git(self.local, "rev-parse", "HEAD"), self.old_commit)

    def test_fetch_failure_keeps_local_changes(self):
        self.git(self.local, "remote", "set-url", "origin", str(self.root / "missing.git"))
        (self.local / "new.txt").write_text("local\n", encoding="utf-8")
        result = self.update("A")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.git(self.local, "rev-parse", "HEAD"), self.old_commit)
        self.assertTrue((self.local / "new.txt").exists())
        self.assertEqual(self.git(self.local, "stash", "list"), "")

    def test_ignored_file_is_not_overwritten_and_stash_is_retained(self):
        (self.seed / "ignored.txt").write_text("remote\n", encoding="utf-8")
        self.git(self.seed, "add", "-f", "ignored.txt")
        self.git(self.seed, "commit", "-m", "add ignored file")
        self.git(self.seed, "push")
        (self.local / "ignored.txt").write_text("local\n", encoding="utf-8")
        (self.local / "new.txt").write_text("untracked\n", encoding="utf-8")

        result = self.update("A")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.git(self.local, "rev-parse", "HEAD"), self.old_commit)
        self.assertEqual((self.local / "ignored.txt").read_text(), "local\n")
        self.assertIn("Examinator antes de actualizar", self.git(self.local, "stash", "list"))
        self.git(self.local, "stash", "apply", "stash@{0}")
        self.assertEqual((self.local / "new.txt").read_text(), "untracked\n")


if __name__ == "__main__":
    unittest.main()
