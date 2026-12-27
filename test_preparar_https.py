import ipaddress
import socket
import ssl
import tempfile
import threading
import unittest
from pathlib import Path

from cryptography import x509

from preparar_https import preparar_certificados


class PrepararHttpsTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)

    def test_reuses_authority_when_network_address_changes(self):
        first = preparar_certificados(self.root, "192.168.10.2")
        authority = first["ca"].read_bytes()
        second = preparar_certificados(self.root, "192.168.10.3")
        self.assertEqual(authority, second["ca"].read_bytes())
        certificate = x509.load_pem_x509_certificate(second["certificate"].read_bytes())
        addresses = certificate.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
        self.assertIn(ipaddress.ip_address("192.168.10.3"), addresses.get_values_for_type(x509.IPAddress))
        self.assertNotIn(ipaddress.ip_address("192.168.10.2"), addresses.get_values_for_type(x509.IPAddress))
        self.assertIn("localhost", addresses.get_values_for_type(x509.DNSName))

    def test_missing_authority_file_is_not_replaced(self):
        preparar_certificados(self.root, "192.168.10.2")
        (self.root / "autoridad-publica.crt").unlink()
        original = (self.root / "autoridad-privada.pem").read_bytes()
        with self.assertRaisesRegex(RuntimeError, "incompleta"):
            preparar_certificados(self.root, "192.168.10.2")
        self.assertEqual(original, (self.root / "autoridad-privada.pem").read_bytes())

    def test_tls_verifies_the_authority_and_hostname(self):
        files = preparar_certificados(self.root, "192.168.10.2")
        server = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        server.load_cert_chain(files["certificate"], files["key"])
        client = ssl.create_default_context(cafile=str(files["ca"]))

        def handshake(hostname, context=client, expect_rejection=False):
            with socket.socket() as listener:
                listener.bind(("127.0.0.1", 0))
                listener.listen(1)
                server_errors = []
                def serve():
                    connection, _ = listener.accept()
                    try:
                        with server.wrap_socket(connection, server_side=True) as secure:
                            if secure.recv(1) == b"x":
                                secure.sendall(b"y")
                    except (ssl.SSLError, ConnectionAbortedError) as error:
                        server_errors.append(error)
                thread = threading.Thread(target=serve)
                thread.start()
                try:
                    with socket.create_connection(listener.getsockname(), timeout=5) as raw:
                        with context.wrap_socket(raw, server_hostname=hostname) as secure:
                            secure.sendall(b"x")
                            self.assertEqual(secure.recv(1), b"y")
                finally:
                    thread.join(timeout=5)
                    self.assertFalse(thread.is_alive())
                    if not expect_rejection:
                        self.assertEqual(server_errors, [])
        handshake("localhost")
        with self.assertRaises(ssl.SSLCertVerificationError):
            handshake("otro-servidor.local", expect_rejection=True)
        with self.assertRaises(ssl.SSLCertVerificationError):
            handshake("localhost", context=ssl.create_default_context(), expect_rejection=True)

    def test_rejects_loopback_for_lan_certificate(self):
        with self.assertRaises(ValueError):
            preparar_certificados(self.root, "127.0.0.1")


if __name__ == "__main__":
    unittest.main()
