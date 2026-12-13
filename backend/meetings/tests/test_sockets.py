"""Exercise the real ASGI stack with independent Django session cookies."""
import json
from contextlib import asynccontextmanager
from datetime import timedelta

from asgiref.sync import sync_to_async
from asgiref.testing import ApplicationCommunicator
from django.conf import settings
from django.contrib.sessions.models import Session
from django.core.cache import cache
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from config.asgi import application
from meetings.models import ParticipantVisit


class Socket(ApplicationCommunicator):
    async def send(self, **frame):
        await self.send_input({"type": "websocket.receive", "text": json.dumps(frame)})

    async def read(self, kind):
        event = await self.receive_output(3)
        assert event["type"] == "websocket.send", event
        frame = json.loads(event["text"])
        assert frame["type"] == kind, (kind, frame["type"])
        return frame


class SocketTests(TransactionTestCase):
    def setUp(self):
        cache.clear()
        self.host = APIClient()
        self.guest = APIClient()
        self.other = APIClient()
        url = "/api/meetings/"
        room = self.host.post(url, {"kind": "instant"}, format="json").json()
        self.id = room["meeting"]["id"]
        self.host_id = room["participants"][0]["id"]
        self.path = url + self.id + "/"
        self.guest_id = self.join()
        self.other_id = self.other.post(url, {"kind": "instant"}, format="json").json()["meeting"]["id"]

    def join(self):
        body = self.guest.post(self.path + "join/", {"display_name": "Jamie"}, format="json").json()
        return next(p["id"] for p in body["participants"] if p["is_self"])

    @asynccontextmanager
    async def socket(self, client, meeting=None, origin=None, accept=True, scheme="ws"):
        headers = [(b"origin", (origin or settings.FRONTEND_ORIGIN).encode())]
        if client:
            headers.append((b"cookie", client.cookies.output(header="", sep=";").strip().encode()))
        ws = Socket(application, {
            "type": "websocket", "scheme": scheme, "path": f"/ws/meetings/{meeting or self.id}/",
            "headers": headers, "query_string": b"",
        })
        await ws.send_input({"type": "websocket.connect"})
        try:
            response = await ws.receive_output(3)
            self.assertEqual(response["type"], "websocket.accept" if accept else "websocket.close")
            if accept:
                ws.hello = await ws.read("hello")
                ws.people = (await ws.read("roster"))["participants"]
            yield ws
        finally:
            await ws.send_input({"type": "websocket.disconnect", "code": 1000})
            await ws.wait(3)

    @asynccontextmanager
    async def pair(self):
        async with self.socket(self.host) as host, self.socket(self.guest) as guest:
            await host.read("roster")
            yield host, guest

    async def test_identity_from_session(self):
        async with self.socket(self.guest) as guest:
            self.assertEqual(guest.hello["id"], self.guest_id)
            self.assertEqual(len(guest.people), 2)
            self.assertFalse(next(p for p in guest.people if p["is_self"])["is_host"])
            self.assertNotIn("visitor_uuid", str(guest.people))

    async def test_unauthorized(self):
        for client in (None, self.other):
            async with self.socket(client, accept=False):
                pass

    async def test_wrong_origin(self):
        async with self.socket(self.host, origin="https://other.invalid", accept=False):
            pass

    @override_settings(PRODUCTION=True, FRONTEND_ORIGIN="https://meeting.example")
    async def test_secure_transport(self):
        async with self.socket(self.host, accept=False):
            pass
        async with self.socket(self.host, scheme="wss"):
            pass

    async def test_invalid_meeting(self):
        for meeting in ("bad", "00000000000"):
            async with self.socket(self.host, meeting, accept=False):
                pass

    async def test_ended(self):
        await sync_to_async(self.host.post)(self.path + "end/")
        async with self.socket(self.host, accept=False):
            pass

    async def test_offers_answers_and_ice(self):
        async with self.pair() as (host, guest):
            for sender, target, data in (
                (host, guest, {"type": "offer", "sdp": "v=0\r\n"}),
                (guest, host, {"type": "answer", "sdp": "v=0\r\n"}),
                (guest, host, {"type": "ice", "candidate": {"candidate": "candidate:test", "sdpMLineIndex": 0}}),
            ):
                await sender.send(to=target.hello["connection"], **data)
                self.assertEqual(await target.read(data["type"]), dict(data, sender=sender.hello["connection"]))

    async def test_isolation(self):
        async with self.socket(self.host) as host, self.socket(self.other, self.other_id) as other:
            await host.send(type="offer", sdp="v=0", to=other.hello["connection"])
            self.assertEqual((await host.read("error"))["code"], "peer_unavailable")
            await host.send(type="chat", text="Private")
            await host.read("chat")
            await host.send(type="remove", target=other.hello["id"])
            self.assertEqual((await host.read("error"))["code"], "invalid_target")
            self.assertTrue(await other.receive_nothing(0.1))

    async def test_invalid_messages(self):
        async with self.socket(self.guest) as ws:
            for value in ["[", "null", "[]", "{}", '{"type":"remove","target":"bad"}',
                          '{"type":"media","audio":1,"video":false,"sharing":false}', '{"type":"ice","to":"a","candidate":[]}',
                          '{"type":"offer","to":"a","sdp":false}', '{"type":"chat","text":" "}',
                          json.dumps({"type": "chat", "text": "a"*1001}),
                          '{"type":"chat","text":"fake","sender":"host"}', '{"type":"mute_all","is_host":true}']:
                await ws.send_input({"type": "websocket.receive", "text": value})
                self.assertEqual((await ws.read("error"))["code"], "invalid_message")
            await ws.send_input({"type": "websocket.receive", "bytes": b"invalid"})
            await ws.read("error")
            await ws.send(type="chat", text="Still connected")
            await ws.read("chat")

    async def test_chat_and_media(self):
        async with self.pair() as (host, guest):
            await guest.send(type="chat", text="  <b>Hello</b>  ")
            chat = await host.read("chat")
            self.assertEqual(chat, await guest.read("chat"))
            self.assertEqual((chat["sender"], chat["name"], chat["text"]), (self.guest_id, "Jamie", "<b>Hello</b>"))
            self.assertTrue(chat["at"])
            await guest.send(type="media", audio=True, video=False, sharing=False)
            self.assertTrue((await host.read("media"))["audio"])

    async def test_guest_cannot_moderate(self):
        async with self.pair() as (host, guest):
            await guest.send(type="mute_all")
            await guest.send(type="remove", target=self.host_id)
            for _ in range(2):
                self.assertEqual((await guest.read("error"))["code"], "host_only")
            self.assertTrue(await host.receive_nothing(0.1))

    async def test_host_mute(self):
        async with self.pair() as (host, guest):
            await host.send(type="mute_all")
            self.assertEqual((await guest.read("mute_all"))["host"], self.host_id)

    async def test_host_remove_and_fresh_rejoin(self):
        async with self.pair() as (host, guest):
            await host.send(type="remove", target=self.guest_id)
            await guest.read("removed")
            self.assertEqual((await guest.receive_output())["type"], "websocket.close")
            self.assertEqual(len((await host.read("roster"))["participants"]), 1)
            self.assertTrue(await ParticipantVisit.objects.filter(pk=self.guest_id, left_at__isnull=False).aexists())
            async with self.socket(self.guest, accept=False):
                pass
            new_id = await sync_to_async(self.join)()
            self.assertNotEqual(new_id, self.guest_id)
            await host.read("roster")
            await guest.send(type="chat", text="stale")
            self.assertTrue(await host.receive_nothing(0.1))

    async def test_rest_end_notifies_both(self):
        async with self.pair() as pair:
            await sync_to_async(self.host.post)(self.path + "end/")
            for ws in pair:
                await ws.read("ended")
                self.assertEqual((await ws.receive_output())["type"], "websocket.close")

    async def test_disconnect_preserves_attendance(self):
        async with self.socket(self.host) as host:
            async with self.socket(self.guest):
                await host.read("roster")
            people = (await host.read("roster"))["participants"]
            self.assertEqual(len(people), 2)
            self.assertIsNone(next(p for p in people if not p["is_self"])["connection"])

    async def test_replacement_and_revocation(self):
        async with self.socket(self.guest) as old, self.socket(self.guest) as new:
            await old.read("replaced")
            await Session.objects.filter(pk=self.guest.cookies["sessionid"].value).adelete()
            await new.send(type="chat", text="no")
            await new.read("expired")

    async def test_stale_visit(self):
        await ParticipantVisit.objects.filter(pk=self.guest_id).aupdate(
            joined_at=timezone.now()-timedelta(minutes=5), last_seen_at=timezone.now()-timedelta(minutes=3),
        )
        async with self.socket(self.guest, accept=False):
            pass

    async def test_reaction_identity_limit_and_validation(self):
        async with self.pair() as (host, guest):
            for body in ({"emoji": "👍", "sender": self.host_id}, {"emoji": "fake"}, {"emoji": []}):
                await guest.send(type="reaction", **body)
                self.assertEqual((await guest.read("error"))["code"], "invalid_message")
            await guest.send(type="reaction", emoji="👏")
            data = await host.read("reaction")
            self.assertEqual(data, await guest.read("reaction"))
            self.assertEqual((data["sender"], data["emoji"]), (self.guest_id, "👏"))
            await guest.send(type="reaction", emoji="🎉")
            self.assertEqual((await guest.read("error"))["code"], "reaction_limit")
            self.assertTrue(await host.receive_nothing(0.1))

    async def test_hand_in_snapshot_and_lowering(self):
        async with self.socket(self.guest) as guest:
            await guest.send(type="hand", raised=1)
            await guest.read("error")
            await guest.send(type="hand", raised=True)
            self.assertTrue((await guest.read("hand"))["raised"])
            async with self.socket(self.host) as host:
                self.assertTrue(next(p for p in host.people if p["id"] == self.guest_id)["raised"])
                await guest.send(type="hand", raised=False)
                self.assertFalse((await host.read("hand"))["raised"])

    async def test_screen_does_not_require_camera(self):
        async with self.pair() as (host, guest):
            await guest.send(type="media", audio=True, video=False, sharing=True)
            state = await host.read("media")
            self.assertTrue(state["sharing"])
            self.assertFalse(state["video"])
