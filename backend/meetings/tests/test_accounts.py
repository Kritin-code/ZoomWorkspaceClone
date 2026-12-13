import secrets

from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from meetings.models import AccountIdentity, Meeting
from .base import APITest


class AccountTests(APITest):
    def setUp(self):
        super().setUp()
        self.creds = {"username": "demo_host", "password": secrets.token_urlsafe(24)}

    def account(self, client, action, status=200, body=None):
        response = client.post(f"/api/account/{action}/", body if body is not None else self.creds, format="json")
        self.assertEqual(response.status_code, status, response.content)
        return response.json()

    def test_guest_and_account_authority_are_separate(self):
        guest_room = self.create(self.schedule)["meeting"]
        guest_owner = Meeting.objects.get().owner_uuid
        self.host.patch("/api/session/", {"display_name": "Guest profile"}, format="json")
        before = self.host.cookies["sessionid"].value
        self.assertEqual(self.account(self.host, "signup")["username"], "demo_host")
        self.assertNotEqual(self.host.cookies["sessionid"].value, before)
        user = get_user_model().objects.get()
        self.assertTrue(user.check_password(self.creds["password"]))
        self.assertNotEqual(user.password, self.creds["password"])
        self.assertNotEqual(AccountIdentity.objects.get().visitor_uuid, guest_owner)
        self.error(self.post(self.host, guest_room["id"] + "/start/", status=403), "host_only")
        self.host.patch("/api/session/", {"display_name": "Account profile"}, format="json")
        account_meeting = self.create(self.schedule)["meeting"]
        restored = self.account(self.host, "logout", body={})
        self.assertIsNone(restored["username"])
        self.assertEqual(restored["display_name"], "Guest profile")
        self.assertEqual(self.host.get("/api/meetings/owned/").json()["upcoming"], [guest_room])
        self.error(self.post(self.host, account_meeting["id"] + "/start/", status=403), "host_only")
        signed_in = self.account(self.guest, "login")
        self.assertEqual(signed_in["display_name"], "Account profile")
        room = self.post(self.guest, account_meeting["id"] + "/start/")
        self.assertTrue(room["meeting"]["is_host"])
        guest = self.post(self.host, account_meeting["id"] + "/join/", {"display_name": "Guest"})
        self.assertFalse(guest["meeting"]["is_host"])
        self.error(self.post(self.host, account_meeting["id"] + "/end/", status=403), "host_only")
        self.error(self.account(self.guest, "logout", 409, {}), "in_meeting")
        self.error(self.account(self.host, "login", 409), "in_meeting")
        self.post(self.guest, account_meeting["id"] + "/end/")

    def test_signup_validation_and_login_errors(self):
        for bad in ({"password": "password"}, {"username": "!"}, {"visitor": "spoof"}):
            self.account(self.host, "signup", 400, {**self.creds, **bad})
        self.assertFalse(get_user_model().objects.exists())
        self.account(self.host, "signup")
        self.account(self.guest, "signup", 409)
        self.account(self.guest, "login", 403, {**self.creds, "password": "incorrect"})
        self.assertFalse(self.guest.get("/api/session/").json()["username"])

    def test_csrf_rotation_and_session_expiry(self):
        client = APIClient(enforce_csrf_checks=True)
        old = client.get("/api/session/").json()["csrf_token"]
        self.account(client, "signup", 403)
        client.credentials(HTTP_X_CSRFTOKEN=old)
        signed = self.account(client, "signup")
        self.account(client, "logout", 403, {})
        client.credentials(HTTP_X_CSRFTOKEN=signed["csrf_token"])
        guest = self.account(client, "logout", body={})
        self.account(client, "login", 403)
        client.credentials(HTTP_X_CSRFTOKEN=guest["csrf_token"])
        signed = self.account(client, "login")
        client.credentials(HTTP_X_CSRFTOKEN=signed["csrf_token"])
        self.host = client
        self.create(self.schedule)
        get_user_model().objects.update(is_active=False)
        self.assertFalse(any(client.get("/api/meetings/owned/").json().values()))

    def test_account_rate_limit(self):
        for _ in range(10):
            self.account(self.host, "signup", 400, {})
        self.account(self.host, "signup", 429)
