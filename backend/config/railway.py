"""ASGI entry for one service behind Railway's HTTPS edge, without a TCP proxy."""
from ipaddress import ip_address
from urllib.parse import urlsplit

from django.conf import settings

from .asgi import application as django_app, reject


async def application(scope, receive, send):
    if scope["type"] not in ("http", "websocket"):
        return await django_app(scope, receive, send)

    def header(name):
        values = [value for key, value in scope["headers"] if key == name]
        return values[0] if len(values) == 1 else b""

    host = header(b"host").lower()
    public = urlsplit(settings.FRONTEND_ORIGIN).netloc.lower().encode()
    probe_host, _, port = host.partition(b":")
    probe = (
        scope["type"] == "http" and scope["method"] in ("GET", "HEAD")
        and scope["path"] == "/api/health/" and bool(settings.RAILWAY_HEALTHCHECK_HOST)
        and probe_host == settings.RAILWAY_HEALTHCHECK_HOST.encode() and (not port or port.isdigit())
    )
    if not probe and (host not in (public, public + b":443") or header(b"x-forwarded-proto") != b"https"):
        if scope["type"] == "websocket":
            return await reject(scope, receive, send)
        await send({"type": "http.response.start", "status": 400, "headers": []})
        return await send({"type": "http.response.body", "body": b"Bad request"})

    # Railway terminates TLS and sets X-Forwarded-Proto and X-Real-IP.
    # Ignore arbitrary X-Forwarded-For and X-Forwarded-Host chains.
    if not probe:
        scope = dict(scope, scheme="wss" if scope["type"] == "websocket" else "https")
        try:
            address = ip_address(header(b"x-real-ip").decode("ascii"))
        except ValueError:
            pass  # Retain the socket address when the edge did not supply a valid IP.
        else:
            scope["client"] = (str(address), 0)
    return await django_app(scope, receive, send)
