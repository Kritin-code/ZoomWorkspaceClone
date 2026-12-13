from datetime import UTC, datetime, timedelta
from unittest.mock import patch

from django.test import override_settings
from django.utils import timezone

from meetings.models import Meeting, ParticipantVisit
from .base import APITest


class ScheduleTests(APITest):
    def test_scheduled_meeting_round_trip(self):
        result = self.create({**self.schedule, "title": "  Planning  "})["meeting"]
        meeting = Meeting.objects.get()
        self.assertEqual(meeting.scheduled_at, self.start)
        self.assertEqual(meeting.title, "Planning")
        self.assertEqual(result["description"], "Review mockups")
        self.assertEqual(result["duration_minutes"], 45)
        self.assertFalse(meeting.visits.exists())
        self.assertIsNone(meeting.started_at)
        self.assertEqual(result["status"], "scheduled")

    def test_india_time_converts_to_previous_utc_day(self):
        year = timezone.now().year + 1
        result = self.create({
            **self.schedule, "local_start": f"{year}-05-04T02:15", "time_zone": "Asia/Kolkata",
        })["meeting"]
        self.assertEqual(result["scheduled_at"], f"{year}-05-03T20:45:00Z")
        self.assertEqual(Meeting.objects.get().time_zone, "Asia/Kolkata")

    @patch("django.utils.timezone.now", return_value=datetime(2025, 1, 1, tzinfo=UTC))
    def test_daylight_saving_gap_and_fold(self, clock):
        for local in ("2026-03-08T02:30", "2026-11-01T01:30"):
            result = self.post(self.host, "", {
                **self.schedule, "local_start": local, "time_zone": "America/New_York",
            }, 400)
            self.assertIn("local_start", result["error"]["fields"])

    def test_invalid_schedule_fields(self):
        for key, invalid in {
            "local_start": ["bad", "2020-01-01T10:00", "2035-02-30T00:00", "2035-02-20T01:00Z"],
            "time_zone": ["Mars/Base", "", 0],
            "title": [" ", "x" * 121, 3],
            "description": ["x" * 2001],
            "duration_minutes": [0, -1, 1441, 1.5, None, True, "30"],
            "owner_uuid": ["fake"],
        }.items():
            for value in invalid:
                with self.subTest(key=key, value=value):
                    self.error(self.post(self.host, "", {**self.schedule, key: value}, 400), "invalid")
        self.assertFalse(Meeting.objects.exists())

    def test_patch_changes_schedule_and_preserves_id(self):
        original = self.create(self.schedule)["meeting"]
        url = "/api/meetings/" + self.path
        for data in ({}, {"time_zone": "UTC"}, {"status": "active"}, {"kind": "instant"}):
            self.assertEqual(self.host.patch(url, data, format="json").status_code, 400)
        response = self.host.patch(url, {"title": "New title", "duration_minutes": 25}, format="json")
        self.assertEqual(response.status_code, 200)
        meeting = response.json()["meeting"]
        self.assertEqual(meeting["invite_url"], original["invite_url"])
        self.assertEqual(meeting["title"], "New title")
        self.assertEqual(meeting["duration_minutes"], 25)
        self.assertEqual(meeting["scheduled_at"], original["scheduled_at"])

    def test_early_join_then_start_and_conflicting_actions(self):
        original = self.create(self.schedule)["meeting"]
        self.error(self.post(self.guest, self.path + "join/", {"display_name": "Sam"}, 409), "not_started")
        self.assertFalse(ParticipantVisit.objects.exists())
        result = self.post(self.host, self.path + "start/")
        self.assertEqual(result["meeting"]["invite_url"], original["invite_url"])
        self.assertEqual(result["meeting"]["status"], "active")
        self.assertTrue(result["participants"][0]["is_host"])
        self.post(self.host, self.path + "cancel/", status=409)
        self.post(self.host, self.path + "start/", status=409)
        self.assertEqual(self.host.patch("/api/meetings/" + self.path, {"title": "No"}, format="json").status_code, 409)
        self.join()

    def test_cancelled_schedule_is_terminal(self):
        self.create(self.schedule)
        self.post(self.host, self.path + "cancel/")
        self.post(self.host, self.path + "start/", status=409)
        self.error(self.post(self.guest, self.path + "join/", {"display_name": "Sam"}, 410), "cancelled")
        self.assertIsNotNone(Meeting.objects.get().cancelled_at)
        self.assertFalse(ParticipantVisit.objects.exists())
        self.assertFalse(any(self.host.get("/api/meetings/").json().values()))

    def test_dashboard_filtering_visibility_and_order(self):
        later = self.create({**self.schedule, "local_start": (self.start + timedelta(days=1)).strftime("%Y-%m-%dT%H:%M")})
        early = self.create(self.schedule)
        self.assertFalse(any(self.guest.get("/api/meetings/").json().values()))
        first = self.create()
        self.join()
        self.post(self.guest, self.path + "leave/")
        self.join()
        self.post(self.host, self.path + "end/")
        second = self.create()
        self.post(self.host, self.path + "end/")
        self.create()
        data = self.host.get("/api/meetings/").json()
        self.assertEqual(data["upcoming"], [early["meeting"], later["meeting"]])
        self.assertEqual(len(data["active"]), 1)
        self.assertEqual([m["id"] for m in data["recent"]], [second["meeting"]["id"], first["meeting"]["id"]])
        guest_data = self.guest.get("/api/meetings/").json()
        self.assertEqual(len(guest_data["recent"]), 1)
        self.assertFalse(guest_data["active"])
        with patch("django.utils.timezone.now", return_value=self.start + timedelta(minutes=1)):
            self.assertEqual(self.host.get("/api/meetings/").json()["overdue"], [early["meeting"]])

    def test_calendar_half_open_range_and_cross_midnight(self):
        start = self.start.replace(hour=23, minute=45)
        self.create({**self.schedule, "local_start": start.strftime("%Y-%m-%dT%H:%M")})
        midnight = start + timedelta(minutes=15)
        url = "/api/meetings/calendar/"
        bounds = {"from": midnight.isoformat(), "to": (midnight + timedelta(days=1)).isoformat()}
        self.assertEqual(len(self.host.get(url, bounds).json()["events"]), 1)
        self.assertEqual(self.guest.get(url, bounds).json()["events"], [])
        bounds["from"] = (start + timedelta(minutes=45)).isoformat()
        self.assertEqual(self.host.get(url, bounds).json()["events"], [])
        self.assertEqual(self.host.get(url).status_code, 400)
        self.assertEqual(self.host.get(url, {"from": bounds["to"], "to": bounds["from"]}).status_code, 400)

    @override_settings(FRONTEND_ORIGIN="https://demo.example.org")
    def test_configured_public_invite(self):
        result = self.create(self.schedule)["meeting"]
        self.assertEqual(result["invite_url"], f"https://demo.example.org/join/?meeting={result['id']}")
        self.assertEqual(self.post(self.guest, "resolve/", {"meeting": result["invite_url"]})["status"], "scheduled")
