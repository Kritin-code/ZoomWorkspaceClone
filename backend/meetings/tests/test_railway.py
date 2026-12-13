"""Ingress contract for the single Railway service."""
from io import StringIO

from asgiref.testing import ApplicationCommunicator
from django.core.management import call_command
from django.test import TransactionTestCase, override_settings

from config.railway import application
from meetings.models import Meeting, ParticipantVisit
from .base import APITest


@override_settings(
    FRONTEND_ORIGIN="https://public.example", RAILWAY_HEALTHCHECK_HOST="probe.example",
    ALLOWED_HOSTS=["public.example", "probe.example"], SECURE_SSL_REDIRECT=True,
    SECURE_REDIRECT_EXEMPT=[r"^api/health/$"], SESSION_COOKIE_SECURE=True, CSRF_COOKIE_SECURE=True,
)
class EdgeTests(TransactionTestCase):
    async def request(self, path, host=b"public.example", proto=b"https", method="GET"):
        headers = [(b"host", host), (b"x-forwarded-host", b"forged.example")]
        if proto:
            headers.append((b"x-forwarded-proto", proto))
        client = ApplicationCommunicator(application, {
            "type": "http", "http_version": "1.1", "scheme": "http", "method": method,
            "headers": headers, "path": path, "query_string": b"", "client": ("127.0.0.1", 1234),
        })
        await client.send_input({"type": "http.request", "body": b""})
        response = await client.receive_output(3)
        await client.wait(3)
        return response

    async def test_probe_is_health_only(self):
        result = await self.request("/api/health/", b"probe.example:8080", None)
        self.assertEqual(result["status"], 200)
        for path in ("/", "/api/session/", "/api/meetings/"):
            self.assertEqual((await self.request(path, b"probe.example"))["status"], 400)
        self.assertEqual((await self.request("/api/health/", b"probe.example", method="POST"))["status"], 400)

    async def test_edge_preserves_secure_session(self):
        result = await self.request("/api/session/")
        self.assertEqual(result["status"], 200)
        cookies = [v for k, v in result["headers"] if k.lower() == b"set-cookie"]
        self.assertEqual(len(cookies), 2)
        self.assertTrue(all(b"Secure" in cookie for cookie in cookies))

    async def test_bad_host_and_untrusted_schemes(self):
        for proto in (None, b"http", b"https,http"):
            self.assertEqual((await self.request("/api/session/", proto=proto))["status"], 400)
        self.assertEqual((await self.request("/api/session/", b"forged.example"))["status"], 400)

    async def test_unsecured_upgrade_rejected(self):
        ws = ApplicationCommunicator(application, {
            "type": "websocket", "headers": [(b"host", b"public.example")], "path": "/ws/meetings/",
        })
        await ws.send_input({"type": "websocket.connect"})
        self.assertEqual((await ws.receive_output())["type"], "websocket.close")
        await ws.wait()


class InitialSeedTests(APITest):
    def test_startup_keeps_every_existing_row(self):
        self.create()
        self.join()
        call_command("seed_meetings", initial=True, stdout=StringIO())
        Meeting.objects.filter(seed_key="planning").update(title="Existing sample")
        meetings = list(Meeting.objects.order_by("pk").values())
        visits = list(ParticipantVisit.objects.order_by("pk").values())
        self.assertEqual((len(meetings), len(visits)), (5, 8))
        call_command("seed_meetings", initial=True, stdout=StringIO())
        self.assertEqual(meetings, list(Meeting.objects.order_by("pk").values()))
        self.assertEqual(visits, list(ParticipantVisit.objects.order_by("pk").values()))
