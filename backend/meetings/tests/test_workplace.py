from django.core.management import call_command
from rest_framework.test import APIClient

from .base import APITest


class WorkplaceTests(APITest):
    def test_profile_is_csrf_protected_and_session_scoped(self):
        client = APIClient(enforce_csrf_checks=True)
        url = "/api/session/"
        token = client.get(url).json()["csrf_token"]
        body = {"display_name": "  Dana Lee  "}
        self.assertEqual(client.patch(url, body, format="json").status_code, 403)
        client.credentials(HTTP_X_CSRFTOKEN=token)
        for invalid in (" ", 123, "x"*81):
            self.assertEqual(client.patch(url, {"display_name": invalid}, format="json").status_code, 400)
        self.assertEqual(client.patch(url, body, format="json").status_code, 200)
        self.assertEqual(client.get(url).json()["display_name"], "Dana Lee")
        self.assertNotEqual(self.guest.get(url).json()["display_name"], "Dana Lee")
        self.host = client
        self.assertEqual(self.create()["participants"][0]["display_name"], "Dana Lee")
        self.create(self.schedule)
        started = self.post(self.host, self.path + "start/")
        self.assertEqual(started["participants"][0]["display_name"], "Dana Lee")

    def test_owned_list_excludes_attended_and_demo(self):
        call_command("seed_meetings", verbosity=0)
        self.create()
        self.join()
        url = "/api/meetings/owned/"
        self.assertEqual(len(self.host.get(url).json()["active"]), 1)
        self.assertFalse(any(self.guest.get(url).json().values()))
        self.assertFalse(any(self.guest.get(url + "?is_host=true").json().values()))
        self.error(self.post(self.guest, self.path + "end/", status=403), "host_only")

    def test_summary_counts_sessions_and_visits_without_exposing_identities(self):
        url = "/api/meetings/summaries/"
        self.create()
        self.join()
        self.post(self.guest, self.path + "leave/")
        self.join()
        self.assertEqual(self.host.get(url).json()["summaries"], [])
        self.post(self.host, self.path + "end/")
        for client in (self.guest, self.host):
            report, = client.get(url).json()["summaries"]
            self.assertEqual((report["attendee_count"], report["visit_count"]), (2, 3))
            self.assertEqual(report["status"], "ended")
            self.assertGreaterEqual(report["actual_seconds"], 0)
            self.assertNotIn("visitor_uuid", str(report))
        self.assertEqual(APIClient().get(url).json()["summaries"], [])
