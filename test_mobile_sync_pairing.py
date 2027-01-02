import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from mobile_sync_pairing import MobilePairingStore


class MobilePairingStoreTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.store_path = Path(self.temp_dir.name) / "pairings.json"
        self.store = MobilePairingStore(self.store_path)

    def tearDown(self):
        self.temp_dir.cleanup()

    def test_pairing_requires_approval_and_authenticates_the_requester(self):
        request_secret = "a" * 48
        request = self.store.create_request("Mi teléfono", request_secret)

        self.assertEqual(self.store.request_status(request["requestId"], "x" * 48), None)
        self.assertEqual(
            self.store.request_status(request["requestId"], request_secret),
            {"status": "pending"},
        )
        self.assertEqual(self.store.pending_requests()[0]["deviceName"], "Mi teléfono")
        self.assertFalse(self.store.is_authorized(request_secret))

        self.assertTrue(self.store.approve(request["requestId"]))
        approved = self.store.request_status(request["requestId"], request_secret)
        self.assertEqual(approved["status"], "approved")
        self.assertTrue(self.store.is_authorized(approved["token"]))
        self.assertFalse(self.store.is_authorized(request_secret))
        saved = self.store_path.read_text(encoding="utf-8")
        self.assertNotIn(request_secret, saved)
        self.assertNotIn(approved["token"], saved)

    def test_server_identity_and_authorized_tokens_survive_restart(self):
        request = self.store.create_request("Teléfono", "b" * 48)
        self.store.approve(request["requestId"])
        token = self.store.request_status(request["requestId"], "b" * 48)["token"]

        restarted_store = MobilePairingStore(self.store_path)

        self.assertEqual(restarted_store.server_id, self.store.server_id)
        self.assertTrue(restarted_store.is_authorized(token))

    def test_store_copied_to_another_pc_gets_its_own_identity(self):
        request = self.store.create_request("Teléfono", "d" * 48)
        self.store.approve(request["requestId"])
        token = self.store.request_status(request["requestId"], "d" * 48)["token"]

        with patch("mobile_sync_pairing.socket.gethostname", return_value="otra-pc"):
            copied = MobilePairingStore(self.store_path)
            restarted = MobilePairingStore(self.store_path)

        self.assertNotEqual(copied.server_id, self.store.server_id)
        self.assertFalse(copied.is_authorized(token))
        self.assertEqual(restarted.server_id, copied.server_id)

    def test_rejected_pairing_cannot_be_authorized(self):
        request_secret = "c" * 48
        request = self.store.create_request("Teléfono", request_secret)

        self.assertTrue(self.store.reject(request["requestId"]))
        self.assertEqual(
            self.store.request_status(request["requestId"], request_secret),
            {"status": "rejected"},
        )
        self.assertFalse(self.store.is_authorized(request_secret))


if __name__ == "__main__":
    unittest.main()
