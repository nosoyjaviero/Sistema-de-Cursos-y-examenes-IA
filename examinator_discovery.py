import socket

from zeroconf import IPVersion, ServiceInfo, Zeroconf


SERVICE_TYPE = "_examinator._tcp.local."
SERVICE_PORT = 8000


def _lan_ipv4_address():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        probe.connect(("192.0.2.1", 80))
        address = probe.getsockname()[0]
    if address.startswith("127.") or address.startswith("169.254."):
        raise OSError("No hay una dirección IPv4 de red local disponible.")
    return socket.inet_aton(address)


def obtener_ip_local_lan():
    return socket.inet_ntoa(_lan_ipv4_address())


class ExaminatorDiscovery:
    def __init__(self):
        self._zeroconf = None
        self._service_info = None

    def start(self, server_id, scheme="https", port=SERVICE_PORT, rol=None):
        if self._zeroconf:
            return
        if scheme not in ("http", "https"):
            raise ValueError("El protocolo anunciado no es válido.")

        address = _lan_ipv4_address()
        instance = f"Examinator-{server_id[:11 if rol else 8]}.{SERVICE_TYPE}"
        address_label = socket.inet_ntoa(address).replace(".", "-")
        server = f"examinator-{server_id}-{address_label}.local."
        properties = {
            "serverId": server_id.encode("ascii"),
            "protocol": b"1",
            "scheme": scheme.encode("ascii"),
            # Nombre del equipo para distinguir varias PC en el teléfono.
            "equipo": socket.gethostname()[:63].encode("utf-8"),
        }
        if rol:
            properties["rol"] = rol.encode("ascii")
        service_info = ServiceInfo(
            SERVICE_TYPE,
            instance,
            addresses=[address],
            port=port,
            properties=properties,
            server=server,
        )
        zeroconf = Zeroconf(
            interfaces=[socket.inet_ntoa(address)],
            ip_version=IPVersion.V4Only,
        )
        registered = False
        try:
            zeroconf.register_service(service_info, allow_name_change=True)
            registered = True
        finally:
            if not registered:
                zeroconf.close()

        self._zeroconf = zeroconf
        self._service_info = service_info

    def stop(self):
        if not self._zeroconf:
            return
        zeroconf = self._zeroconf
        service_info = self._service_info
        self._zeroconf = None
        self._service_info = None
        try:
            zeroconf.unregister_service(service_info)
        finally:
            zeroconf.close()
