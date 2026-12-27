import argparse
import datetime
import ipaddress
import os
import tempfile
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID


def _write_private(path, data):
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as file:
        file.write(data)


def _private_bytes(key):
    return key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    )


def _replace_file(path, data):
    descriptor, temporary = tempfile.mkstemp(prefix=".examinator-tls-", dir=path.parent)
    try:
        with os.fdopen(descriptor, "wb") as file:
            file.write(data)
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def preparar_certificados(directory, ip):
    directory = Path(directory)
    address = ipaddress.ip_address(ip)
    if address.version != 4 or address.is_loopback or address.is_unspecified:
        raise ValueError("Se necesita una dirección IPv4 de la red local.")
    directory.mkdir(parents=True, exist_ok=True)
    ca_key_path = directory / "autoridad-privada.pem"
    ca_cert_path = directory / "autoridad-publica.crt"
    if ca_key_path.exists() != ca_cert_path.exists():
        raise RuntimeError("La autoridad local está incompleta. Recupera ambos archivos desde una copia segura; no se ha reemplazado ninguno.")

    now = datetime.datetime.now(datetime.timezone.utc)
    if not ca_key_path.exists():
        key = ec.generate_private_key(ec.SECP256R1())
        name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Examinator autoridad local")])
        ca = (x509.CertificateBuilder()
              .subject_name(name).issuer_name(name).public_key(key.public_key())
              .serial_number(x509.random_serial_number())
              .not_valid_before(now - datetime.timedelta(minutes=5))
              .not_valid_after(now + datetime.timedelta(days=3650))
              .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
              .add_extension(x509.KeyUsage(digital_signature=True, content_commitment=False,
                    key_encipherment=False, data_encipherment=False, key_agreement=False,
                    key_cert_sign=True, crl_sign=True, encipher_only=False, decipher_only=False), critical=True)
              .sign(key, hashes.SHA256()))
        _write_private(ca_key_path, _private_bytes(key))
        with ca_cert_path.open("xb") as file:
            file.write(ca.public_bytes(serialization.Encoding.PEM))
    else:
        key = serialization.load_pem_private_key(ca_key_path.read_bytes(), password=None)
        ca = x509.load_pem_x509_certificate(ca_cert_path.read_bytes())
        expected = key.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
        actual = ca.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
        if expected != actual or not ca.extensions.get_extension_for_class(x509.BasicConstraints).value.ca:
            raise ValueError("La clave y el certificado de la autoridad local no coinciden.")
        if ca.not_valid_before_utc > now or ca.not_valid_after_utc <= now + datetime.timedelta(days=31):
            raise ValueError("La autoridad local ha caducado o está próxima a caducar; se requiere renovar la confianza en los dispositivos.")

    server_key = ec.generate_private_key(ec.SECP256R1())
    server = (x509.CertificateBuilder()
              .subject_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Examinator servidor local")]))
              .issuer_name(ca.subject).public_key(server_key.public_key())
              .serial_number(x509.random_serial_number())
              .not_valid_before(now - datetime.timedelta(minutes=5))
              .not_valid_after(now + datetime.timedelta(days=30))
              .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
              .add_extension(x509.SubjectAlternativeName([
                  x509.DNSName("localhost"),
                  x509.IPAddress(ipaddress.ip_address("127.0.0.1")),
                  x509.IPAddress(address),
              ]), critical=False)
              .add_extension(x509.ExtendedKeyUsage([x509.oid.ExtendedKeyUsageOID.SERVER_AUTH]), critical=False)
              .sign(key, hashes.SHA256()))
    server_key_path = directory / "servidor-privado.pem"
    server_cert_path = directory / "servidor-publico.pem"
    _replace_file(server_key_path, _private_bytes(server_key))
    _replace_file(server_cert_path, server.public_bytes(serialization.Encoding.PEM))
    return {
        "ca": ca_cert_path,
        "certificate": server_cert_path,
        "key": server_key_path,
        "fingerprint": ca.fingerprint(hashes.SHA256()).hex(":").upper(),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Preparar HTTPS local para Examinator")
    parser.add_argument("--ip", required=True)
    parser.add_argument("--directorio", required=True)
    args = parser.parse_args()
    result = preparar_certificados(args.directorio, args.ip)
    print(f"Certificado público de la autoridad: {result['ca']}")
    print(f"Huella SHA-256: {result['fingerprint']}")
    print("Protege los archivos *-privado*.pem y nunca los copies al teléfono.")
