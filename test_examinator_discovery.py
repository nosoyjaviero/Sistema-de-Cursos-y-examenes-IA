import socket
import unittest
from unittest.mock import patch

from zeroconf import IPVersion

from examinator_discovery import ExaminatorDiscovery, obtener_ip_local_lan


class ExaminatorDiscoveryTests(unittest.TestCase):
    @patch("examinator_discovery._lan_ipv4_address")
    @patch("examinator_discovery.Zeroconf")
    def test_announces_only_on_the_selected_lan_interface(
        self, zeroconf_class, lan_address
    ):
        address = "192.168.0.9"
        lan_address.return_value = socket.inet_aton(address)
        discovery = ExaminatorDiscovery()

        discovery.start("server-id", "https")

        zeroconf_class.assert_called_once_with(
            interfaces=[address],
            ip_version=IPVersion.V4Only,
        )
        zeroconf_class.return_value.register_service.assert_called_once()
        info = zeroconf_class.return_value.register_service.call_args.args[0]
        self.assertEqual(info.properties[b"scheme"], b"https")
        self.assertEqual(info.server, "examinator-server-id-192-168-0-9.local.")
        zeroconf_class.return_value.close.assert_not_called()

        discovery.stop()
        zeroconf_class.return_value.unregister_service.assert_called_once()
        zeroconf_class.return_value.close.assert_called_once()

    @patch("examinator_discovery._lan_ipv4_address")
    @patch("examinator_discovery.Zeroconf")
    def test_registration_failure_closes_zeroconf_and_propagates_error(
        self, zeroconf_class, lan_address
    ):
        lan_address.return_value = socket.inet_aton("192.168.0.9")
        zeroconf_class.return_value.register_service.side_effect = OSError("red no disponible")
        discovery = ExaminatorDiscovery()

        with self.assertRaisesRegex(OSError, "red no disponible"):
            discovery.start("server-id", "https")

        zeroconf_class.return_value.close.assert_called_once()
        discovery.stop()
        zeroconf_class.return_value.unregister_service.assert_not_called()

    def test_rejects_unknown_schemes(self):
        with self.assertRaises(ValueError):
            ExaminatorDiscovery().start("server-id", "ftp")

    @patch("examinator_discovery._lan_ipv4_address")
    def test_returns_detected_lan_ip_as_string(self, lan_address):
        lan_address.return_value = socket.inet_aton("192.168.0.8")
        self.assertEqual(obtener_ip_local_lan(), "192.168.0.8")

    @patch("examinator_discovery._lan_ipv4_address")
    @patch("examinator_discovery.Zeroconf")
    def test_servers_with_same_id_and_different_ips_use_distinct_hosts(
        self, zeroconf_class, lan_address
    ):
        lan_address.side_effect = [
            socket.inet_aton("192.168.1.35"),
            socket.inet_aton("192.168.1.43"),
        ]
        ExaminatorDiscovery().start("same-id")
        ExaminatorDiscovery().start("same-id")
        hosts = [
            call.args[0].server
            for call in zeroconf_class.return_value.register_service.call_args_list
        ]
        self.assertNotEqual(*hosts)


if __name__ == "__main__":
    unittest.main()
