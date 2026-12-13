from datetime import timedelta
from io import StringIO
from unittest.mock import patch

from django.core.management import call_command
from django.db import IntegrityError, OperationalError, transaction
from django.db.models.deletion import ProtectedError
from rest_framework.test import APIClient

from meetings.models import Meeting, ParticipantVisit
from .base import APITest


class IntegrityTests(APITest):
    def test_csrf_required_on_anonymous_session_writes(self):
        client = APIClient(enforce_csrf_checks=True)
        url = "/api/meetings/"
        token = client.get("/api/session/").json()["csrf_token"]
        missing = client.post(url, {"kind": "instant"}, format="json")
        self.assertEqual(missing.status_code, 403)
        self.error(missing.json(), "csrf_failed")
        client.credentials(HTTP_X_CSRFTOKEN=token)
        forged = client.post(url, {"kind": "instant"}, format="json", HTTP_ORIGIN="https://wrong.invalid")
        self.assertEqual(forged.status_code, 403)
        result = client.post(url, {"kind": "instant"}, format="json")
        self.assertEqual(result.status_code, 201)
        client.credentials()
        self.assertEqual(client.post(url + result.json()["meeting"]["id"] + "/end/").status_code, 403)
        self.assertEqual(Meeting.objects.get().status, "active")

    def test_cors_is_restricted_to_frontend(self):
        response = self.host.get("/api/session/", HTTP_ORIGIN="http://localhost:3000")
        self.assertEqual(response["Access-Control-Allow-Origin"], "http://localhost:3000")
        self.assertEqual(response["Access-Control-Allow-Credentials"], "true")
        response = self.host.get("/api/session/", HTTP_ORIGIN="https://wrong.invalid")
        self.assertNotIn("Access-Control-Allow-Origin", response)

    def test_error_shapes_and_health(self):
        self.assertEqual(self.host.get("/api/health/").json(), {"status": "ok"})
        for result, status in [
            (self.host.get("/api/unknown/"), 404),
            (self.host.delete("/api/meetings/"), 405),
            (self.host.post("/api/meetings/", "{", content_type="application/json"), 400),
        ]:
            self.assertEqual(result.status_code, status)
            self.assertEqual(set(result.json()["error"]), {"message", "code", "fields"})

    def test_database_busy_returns_retryable_error(self):
        with patch("meetings.services.create_meeting", side_effect=OperationalError("database is locked")):
            self.error(self.post(self.host, "", {"kind": "instant"}, 503), "busy")

    def test_meeting_constraints(self):
        self.create(self.schedule)
        for change in [
            {"status": "active"}, {"status": "unknown"}, {"duration_minutes": 0},
            {"duration_minutes": None}, {"scheduled_at": None}, {"public_id": "x"}, {"title": ""},
            {"status": "ended", "started_at": self.start, "ended_at": self.start - timedelta(seconds=1)},
        ]:
            with self.subTest(change=change), self.assertRaises(IntegrityError), transaction.atomic():
                Meeting.objects.update(**change)
        meeting = Meeting.objects.get()
        meeting.pk = None
        with self.assertRaises(IntegrityError), transaction.atomic():
            meeting.save(force_insert=True)

    def test_visit_constraints_and_protected_meeting(self):
        self.create()
        visit = ParticipantVisit.objects.get()
        with self.assertRaises(IntegrityError), transaction.atomic():
            ParticipantVisit.objects.create(
                meeting=visit.meeting, visitor_uuid=visit.visitor_uuid,
                joined_at=visit.joined_at, last_seen_at=visit.joined_at, display_name="Pat",
            )
        with self.assertRaises(IntegrityError), transaction.atomic():
            ParticipantVisit.objects.update(left_at=visit.joined_at - timedelta(seconds=1))
        with self.assertRaises(ProtectedError):
            visit.meeting.delete()

    def test_seed_is_repeatable_isolated_and_read_only(self):
        self.create()
        call_command("seed_meetings", stdout=StringIO())
        ids = set(Meeting.objects.values_list("public_id", flat=True))
        visits = set(ParticipantVisit.objects.values_list("pk", flat=True))
        call_command("seed_meetings", stdout=StringIO())
        self.assertEqual(ids, set(Meeting.objects.values_list("public_id", flat=True)))
        self.assertEqual(visits, set(ParticipantVisit.objects.values_list("pk", flat=True)))
        self.assertEqual(len(ids), 5)
        self.assertEqual(len(visits), 7)
        result = self.guest.get("/api/meetings/").json()
        self.assertEqual(len(result["upcoming"]), 2)
        self.assertEqual(len(result["recent"]), 2)
        self.assertFalse(result["active"])
        sample = result["upcoming"][0]
        self.assertTrue(sample["is_demo"])
        self.assertFalse(sample["is_host"])
        self.post(self.guest, sample["id"] + "/start/", status=403)
        self.post(self.guest, sample["id"] + "/join/", {"display_name": "Sam"}, 403)
