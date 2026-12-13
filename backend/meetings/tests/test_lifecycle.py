from datetime import timedelta
from unittest.mock import patch

from django.conf import settings
from django.utils import timezone
from rest_framework.test import APIClient

from meetings.models import Meeting, ParticipantVisit
from meetings.services import GRACE
from .base import APITest


class LifecycleTests(APITest):
    def test_instant_registers_owner_and_returns_invite(self):
        result = self.create()
        meeting = Meeting.objects.get()
        self.assertRegex(meeting.public_id, r"^[0-9]{11}$")
        self.assertEqual(result["meeting"]["invite_url"], f"{settings.FRONTEND_ORIGIN}/join/?meeting={meeting.public_id}")
        self.assertEqual(meeting.status, "active")
        self.assertEqual(meeting.started_at, meeting.visits.get().joined_at)
        self.assertEqual(meeting.owner_uuid, meeting.visits.get().visitor_uuid)
        self.assertTrue(result["participants"][0]["is_host"])
        self.assertTrue(result["participants"][0]["is_self"])

    @patch("meetings.services.secrets.randbelow", side_effect=[42, 42, 43])
    def test_collision_retries_and_preserves_leading_zeros(self, draw):
        first = self.create()["meeting"]["id"]
        second = self.create()["meeting"]["id"]
        self.assertEqual(first, str(42).zfill(11))
        self.assertNotEqual(first, second)
        self.assertEqual(draw.call_count, 3)

    @patch("meetings.services.secrets.randbelow", return_value=42)
    def test_collision_retry_limit_rolls_back(self, draw):
        self.create()
        self.error(self.post(self.host, "", {"kind": "instant"}, 503), "id_unavailable")
        self.assertEqual(draw.call_count, 6)
        self.assertEqual(ParticipantVisit.objects.count(), 1)

    def test_joins_by_link_and_grouped_id_are_idempotent(self):
        meeting = self.create()["meeting"]
        value = meeting["id"]
        grouped = f"{value[:3]} {value[3:7]} {value[7:]}"
        self.assertEqual(self.post(self.guest, "resolve/", {"meeting": grouped})["id"], value)
        for invite in (meeting["invite_url"], grouped):
            result = self.post(self.guest, "join/", {"meeting": invite, "display_name": "  Pat  "})
            self.assertFalse(result["meeting"]["is_host"])
            self.assertEqual(len(result["participants"]), 2)
        self.assertEqual(ParticipantVisit.objects.filter(display_name="Pat").count(), 1)

    def test_unknown_or_invalid_invitation(self):
        missing = "0" * 11
        self.error(self.post(self.guest, missing + "/join/", {"display_name": "Sam"}, 404), "not_found")
        url = f"{settings.FRONTEND_ORIGIN}/join/?meeting={missing}"
        for invalid in ("", "123", "A" * 11, "https://wrong.invalid/join/?meeting=" + missing,
                        url + "&meeting=" + missing, url + "&role=host", 123, "http://["):
            self.post(self.guest, "resolve/", {"meeting": invalid}, 400)
        self.assertFalse(ParticipantVisit.objects.exists())

    def test_same_display_name_different_sessions(self):
        self.create()
        result = self.join()
        visits = ParticipantVisit.objects.all()
        self.assertEqual(len({v.visitor_uuid for v in visits}), 2)
        self.assertEqual(len({v.display_name for v in visits}), 1)
        self.assertEqual(len([p for p in result["participants"] if p["is_host"]]), 1)
        self.assertFalse(next(p for p in result["participants"] if p["is_self"])["is_host"])
        self.assertNotIn("visitor_uuid", str(result))
        self.assertNotIn("owner_uuid", str(result))

    def test_roster_requires_open_visit_and_is_private(self):
        self.create()
        path = "/api/meetings/" + self.path
        self.assertEqual(self.guest.get(path + "room/").status_code, 403)
        self.assertNotIn("title", self.guest.get(path).json())
        self.post(self.guest, self.path + "heartbeat/", status=403)
        self.post(self.guest, self.path + "leave/", status=403)
        self.join()
        room = self.guest.get(path + "room/")
        self.assertEqual(len(room.json()["participants"]), 2)
        self.assertIn("no-store", room["Cache-Control"])
        self.post(self.guest, self.path + "leave/")
        self.assertEqual(self.guest.get(path + "room/").status_code, 403)

    def test_rejects_forged_identity_and_blank_name(self):
        self.create()
        for data in ({"is_host": True}, {"visitor_uuid": "fake"}, {"role": "host"},
                     {"display_name": "   "}, {"display_name": "X" * 81}, {"display_name": 123}):
            self.post(self.guest, self.path + "join/", {"display_name": "Sam", **data}, 400)
        self.assertEqual(ParticipantVisit.objects.count(), 1)

    def test_only_creator_may_edit_cancel_start_and_end(self):
        self.create(self.schedule)
        for action in ("start/", "cancel/"):
            self.error(self.post(self.guest, self.path + action, status=403), "host_only")
        response = self.guest.patch("/api/meetings/" + self.path, {"title": "Changed"}, format="json")
        self.assertEqual(response.status_code, 403)
        self.post(self.host, self.path + "start/")
        self.join()
        self.error(self.post(self.guest, self.path + "end/", status=403), "host_only")
        self.assertEqual(Meeting.objects.get().status, "active")

    def test_host_can_leave_and_return_without_promoting_guest(self):
        self.create()
        self.join()
        for _ in range(2):
            self.assertEqual(self.post(self.host, self.path + "leave/")["status"], "active")
        self.post(self.guest, self.path + "end/", status=403)
        result = self.post(self.host, self.path + "join/", {"display_name": "Host"})
        self.assertTrue(result["meeting"]["is_host"])
        self.assertEqual(ParticipantVisit.objects.count(), 3)
        self.assertEqual(ParticipantVisit.objects.filter(left_at=None).count(), 2)

    def test_end_closes_all_visits_and_blocks_reentry(self):
        self.create()
        self.join()
        self.post(self.host, self.path + "end/")
        meeting = Meeting.objects.get()
        self.assertEqual(meeting.status, "ended")
        self.assertEqual(meeting.visits.filter(left_at=meeting.ended_at).count(), 2)
        self.error(self.post(self.guest, self.path + "join/", {"display_name": "Sam"}, 410), "ended")
        self.assertEqual(self.guest.get("/api/meetings/" + self.path + "room/").status_code, 410)
        self.assertEqual(meeting.visits.count(), 2)

    def test_last_leave_ends_room(self):
        self.create()
        self.assertEqual(self.post(self.host, self.path + "leave/")["status"], "ended")
        self.assertEqual(Meeting.objects.get().ended_at, ParticipantVisit.objects.get().left_at)
        self.post(self.host, self.path + "leave/")

    def test_stale_join_cannot_resurrect_room(self):
        self.create()
        last_seen = ParticipantVisit.objects.get().last_seen_at
        with patch("django.utils.timezone.now", return_value=last_seen + GRACE):
            self.post(self.guest, self.path + "join/", {"display_name": "Sam"}, 410)
        self.assertEqual(Meeting.objects.get().ended_at, last_seen + GRACE)

    def test_heartbeat_and_scoped_reconciliation(self):
        self.create()
        self.join()
        now = timezone.now()
        with patch("django.utils.timezone.now", return_value=now + timedelta(seconds=90)):
            self.post(self.guest, self.path + "heartbeat/")
        with patch("django.utils.timezone.now", return_value=now + timedelta(seconds=130)):
            self.post(APIClient(), "reconcile/")
            self.assertEqual(ParticipantVisit.objects.filter(left_at=None).count(), 2)
            self.post(self.host, "reconcile/")
            self.assertEqual(ParticipantVisit.objects.filter(left_at=None).count(), 1)
            self.assertEqual(Meeting.objects.get().status, "active")
            self.post(self.host, self.path + "heartbeat/", status=403)
        with patch("django.utils.timezone.now", return_value=now + timedelta(minutes=5)):
            self.post(self.guest, "reconcile/")
            self.assertEqual(Meeting.objects.get().ended_at, now + timedelta(seconds=90) + GRACE)

    def test_expired_heartbeat_closes_only_stale_visit(self):
        self.create()
        self.join()
        now = timezone.now()
        with patch("django.utils.timezone.now", return_value=now + timedelta(minutes=1)):
            self.post(self.host, self.path + "heartbeat/")
        with patch("django.utils.timezone.now", return_value=now + GRACE):
            self.post(self.guest, self.path + "heartbeat/", status=403)
        remaining = ParticipantVisit.objects.get(left_at=None)
        self.assertEqual(remaining.visitor_uuid, Meeting.objects.get().owner_uuid)
