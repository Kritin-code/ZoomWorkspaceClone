"""One ASGI worker owns the transient socket directory. SQLite owns attendance."""
import asyncio
import json
from time import monotonic
from types import SimpleNamespace
from uuid import UUID, uuid4

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncWebsocketConsumer
from django.conf import settings
from django.contrib.auth import get_user
from django.core.cache import cache
from django.contrib.sessions.backends.db import SessionStore
from django.utils import timezone

from .models import Meeting, ParticipantVisit
from .services import GRACE, remove_participant


def current_visits(public_id):
    return ParticipantVisit.objects.filter(
        meeting__public_id=public_id, meeting__status=Meeting.Status.ACTIVE,
        meeting__seed_key=None, left_at=None, last_seen_at__gt=timezone.now() - GRACE,
    )


@database_sync_to_async
def authorize(key, public_id, visit_id=None):
    # Read the live session, including expiration or revocation since the handshake.
    session = SessionStore(session_key=key)
    visitor = session.get("visitor") if key else None
    if not visitor:
        return None
    if "guest_visitor" in session and not get_user(SimpleNamespace(session=session)).is_authenticated:
        return None
    visits = current_visits(public_id).filter(visitor_uuid=visitor)
    if visit_id:
        visits = visits.filter(pk=visit_id)
    return visits.select_related("meeting").first()


def parse_frame(text):
    if not text or len(text) > 65536:
        raise ValueError
    data = json.loads(text)
    if not isinstance(data, dict):
        raise ValueError
    kind = data.get("type")
    if kind == "chat" and data.keys() == {"type", "text"}:
        value = data["text"]
        if isinstance(value, str) and value.strip() and len(value.encode("utf-16-le")) <= 2000:
            return {"type": kind, "text": value.strip()}
    elif kind == "reaction" and data.keys() == {"type", "emoji"}:
        if data["emoji"] in ("👍", "👏", "❤️", "😂", "😮", "🎉"):
            return data
    elif kind == "hand" and data.keys() == {"type", "raised"} and isinstance(data["raised"], bool):
        return data
    elif kind == "media" and data.keys() == {"type", "audio", "video", "sharing"}:
        flags = (data["audio"], data["video"], data["sharing"])
        if all(isinstance(flag, bool) for flag in flags):
            return data
    elif kind == "mute_all" and len(data) == 1:
        return data
    elif kind == "remove" and data.keys() == {"type", "target"} and isinstance(data["target"], str):
        return {"type": kind, "target": UUID(data["target"])}
    elif kind in ("offer", "answer", "ice") and isinstance(data.get("to"), str):
        if kind != "ice" and data.keys() == {"type", "to", "sdp"}:
            if isinstance(data["sdp"], str) and data["sdp"].startswith("v=0"):
                return data
        if kind == "ice" and data.keys() == {"type", "to", "candidate"}:
            ice = data["candidate"]
            if not isinstance(ice, dict):
                raise ValueError
            index = ice.get("sdpMLineIndex")
            if (
                ice.keys() <= {"candidate", "sdpMid", "sdpMLineIndex", "usernameFragment"}
                and isinstance(ice.get("candidate"), str) and len(ice["candidate"]) <= 4096
                and all(isinstance(ice.get(k), (str, type(None))) for k in ("sdpMid", "usernameFragment"))
                and (index is not None or ice.get("sdpMid") is not None)
                and (index is None or (type(index) is int and 0 <= index <= 65535))
            ):
                return data
    raise ValueError


class MeetingConsumer(AsyncWebsocketConsumer):
    # Accessed only on the ASGI event loop. A reload supersedes the old tab.
    online = {}
    closed = False
    removal_pending = False
    visit_id = None

    async def connect(self):
        self.public_id = self.scope["url_route"]["kwargs"]["public_id"]
        self.key = self.scope["session"].session_key
        visit = await authorize(self.key, self.public_id)
        if not visit:
            await self.close(4403)
            return

        self.visit_id = str(visit.pk)
        self.slot = (self.public_id, self.visit_id)
        self.connection = uuid4().hex
        self.group = f"room.{self.public_id}"
        self.raised = False
        self.media = {"audio": False, "video": False, "sharing": False}
        self.window = monotonic()
        self.messages = 0
        await self.channel_layer.group_add(self.group, self.channel_name)
        self.online[self.slot] = self
        await self.accept()
        await self.emit(type="hello", id=self.visit_id, connection=self.connection, ice=settings.ICE_SERVERS)
        await self.refresh()
        self.schedule_check()

    def schedule_check(self):
        # Also expire silent sockets whose browser stops sending REST heartbeats.
        def enqueue():
            asyncio.create_task(self.channel_layer.send(self.channel_name, {"type": "visit.check"}))
        self.timer = asyncio.get_running_loop().call_later(30, enqueue)

    async def visit_check(self, event):
        if await self.current():
            self.schedule_check()

    async def disconnect(self, code):
        if not self.visit_id:
            return
        if hasattr(self, "timer"):
            self.timer.cancel()
        await self.channel_layer.group_discard(self.group, self.channel_name)
        if self.online.get(self.slot) is self:
            del self.online[self.slot]
            await self.refresh()

    async def emit(self, **message):
        await self.send(text_data=json.dumps(message))

    async def refresh(self):
        await self.channel_layer.group_send(self.group, {"type": "room.roster"})

    async def current(self, removed=None):
        if self.closed or not self.visit_id:
            return None
        visit = await authorize(self.key, self.public_id, self.visit_id)
        if self.online.get(self.slot) is not self:
            reason = "replaced"
        elif visit:
            return visit
        elif self.removal_pending or removed == self.visit_id:
            reason = "removed"
        elif await Meeting.objects.filter(public_id=self.public_id, status=Meeting.Status.ENDED).aexists():
            reason = "ended"
        else:
            reason = "expired"
        self.closed = True
        await self.emit(type=reason)
        await self.close(4403)
        return None

    async def room_roster(self, event):
        me = await self.current(event.get("removed"))
        if not me:
            return
        people = []
        async for v in current_visits(self.public_id).order_by("joined_at"):
            peer = self.online.get((self.public_id, str(v.pk)))
            people.append({
                "id": str(v.pk), "display_name": v.display_name, "joined_at": v.joined_at.isoformat(),
                "is_self": v.pk == me.pk, "is_host": v.visitor_uuid == me.meeting.owner_uuid,
                "raised": bool(peer and peer.raised),
                "connection": peer.connection if peer else None,
                **(peer.media if peer else {"audio": False, "video": False, "sharing": False}),
            })
        await self.emit(type="roster", participants=people)

    async def room_deliver(self, event):
        if await self.current():
            await self.emit(**event["payload"])

    async def broadcast(self, **payload):
        await self.channel_layer.group_send(self.group, {"type": "room.deliver", "payload": payload})

    async def receive(self, text_data=None, bytes_data=None):
        if monotonic() - self.window >= 10:
            self.messages = 0
            self.window = monotonic()
        self.messages += 1
        if self.messages > 200:
            self.closed = True
            await self.close(4429)
            return
        me = await self.current()
        if not me:
            return
        try:
            data = parse_frame(text_data)
        except (ValueError, RecursionError):
            await self.emit(type="error", code="invalid_message")
            return
        kind = data["type"]
        if kind == "chat":
            await self.broadcast(**data, sender=self.visit_id, name=me.display_name, at=timezone.now().isoformat())
        elif kind == "reaction":
            # One reaction per visit per second, including across reconnects.
            if not await cache.aadd(f"reaction.{self.visit_id}", True, timeout=1):
                await self.emit(type="error", code="reaction_limit")
                return
            await self.broadcast(**data, sender=self.visit_id, connection=self.connection)
        elif kind == "hand":
            if self.raised != data["raised"]:
                self.raised = data["raised"]
                await self.broadcast(**data, sender=self.visit_id, connection=self.connection)
        elif kind == "media":
            self.media = {k: data[k] for k in ("audio", "video", "sharing")}
            await self.broadcast(**data, sender=self.visit_id, connection=self.connection)
        elif kind in ("mute_all", "remove"):
            if me.visitor_uuid != me.meeting.owner_uuid:
                await self.emit(type="error", code="host_only")
            elif kind == "mute_all":
                await self.broadcast(type=kind, host=self.visit_id)
            else:
                # A queued ICE frame may notice revocation before the roster event arrives.
                peer = self.online.get((self.public_id, str(data["target"])))
                if peer:
                    peer.removal_pending = True
                if not await database_sync_to_async(remove_participant)(self.public_id, me.pk, data["target"]):
                    if peer:
                        peer.removal_pending = False
                    await self.emit(type="error", code="invalid_target")
        else:
            # A random connection token is valid only in this room and for this connection.
            target = data.pop("to")
            peer = next((p for (room, _), p in self.online.items()
                         if room == self.public_id and p.connection == target), None)
            if peer and peer is not self:
                await self.channel_layer.send(peer.channel_name, {
                    "type": "room.deliver", "payload": {**data, "sender": self.connection},
                })
            else:
                await self.emit(type="error", code="peer_unavailable")
