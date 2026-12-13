import os

from channels.routing import ProtocolTypeRouter, URLRouter
from channels.sessions import SessionMiddlewareStack
from django.conf import settings
from django.urls import re_path
from django.core.asgi import get_asgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
http = get_asgi_application()

# Import models only after Django has initialized its app registry.
from meetings.consumers import MeetingConsumer


async def reject(scope, receive, send):
    await receive()
    await send({"type": "websocket.close", "code": 4403})


sockets = SessionMiddlewareStack(URLRouter([
    re_path(r"^ws/meetings/(?P<public_id>[0-9]{11})/$", MeetingConsumer.as_asgi()),
    re_path(r".*", reject),
]))


async def checked_socket(scope, receive, send):
    origins = [value for name, value in scope["headers"] if name == b"origin"]
    if origins != [settings.FRONTEND_ORIGIN.encode()] or (
        settings.PRODUCTION and scope.get("scheme") != "wss"
    ):
        return await reject(scope, receive, send)
    return await sockets(scope, receive, send)


application = ProtocolTypeRouter({"http": http, "websocket": checked_socket})
