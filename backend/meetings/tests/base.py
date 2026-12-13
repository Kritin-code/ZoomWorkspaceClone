from datetime import timedelta

from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient


class APITest(TestCase):
    def setUp(self):
        cache.clear()
        self.host = APIClient()
        self.guest = APIClient()
        self.start = (timezone.now() + timedelta(days=4)).replace(second=0, microsecond=0)
        self.schedule = {
            "kind": "scheduled", "title": "Planning", "description": "Review mockups",
            "local_start": self.start.strftime("%Y-%m-%dT%H:%M"), "time_zone": "UTC",
            "duration_minutes": 45,
        }

    def post(self, client, path, body=None, status=200):
        response = client.post("/api/meetings/" + path, body if body is not None else {}, format="json")
        self.assertEqual(response.status_code, status, response.content)
        return response.json()

    def create(self, body=None):
        result = self.post(self.host, "", body or {"kind": "instant"}, 201)
        self.path = result["meeting"]["id"] + "/"
        return result

    def join(self):
        return self.post(self.guest, self.path + "join/", {"display_name": "Alex Morgan"})

    def error(self, result, code):
        self.assertEqual(result["error"]["code"], code)
        self.assertIn("fields", result["error"])
