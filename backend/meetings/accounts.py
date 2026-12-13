"""Optional account sessions. Login never claims meetings made as a guest."""
from django.contrib.auth import authenticate, get_user_model, login, logout
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as PasswordError
from django.db import IntegrityError, transaction
from django.middleware.csrf import rotate_token
from django.utils import timezone
from rest_framework import serializers
from rest_framework.throttling import UserRateThrottle

from .errors import MeetingError
from .models import AccountIdentity, ParticipantVisit
from .serializers import StrictInput
from .services import GRACE
from .views import SessionAPI, session_info, validated, visitor_id

User = get_user_model()


class Credentials(StrictInput):
    username = serializers.RegexField(
        r"^[A-Za-z0-9_.-]{3,40}$",
        error_messages={"invalid": "Use 3–40 letters, numbers, dots, hyphens or underscores."},
    )
    password = serializers.CharField(max_length=128, trim_whitespace=False, write_only=True)


class AccountThrottle(UserRateThrottle):
    scope = "account"


def signup(username, password):
    user = User(username=username)
    try:
        validate_password(password, user)
    except PasswordError as exc:
        raise serializers.ValidationError({"password": exc.messages})
    user.set_password(password)
    try:
        with transaction.atomic():
            user.save()
            AccountIdentity.objects.create(user=user)
    except IntegrityError:
        raise MeetingError(409, "unavailable", "That username is unavailable.")
    return user


class Account(SessionAPI):
    throttle_classes = [AccountThrottle]
    action = None

    def post(self, request):
        visitor = visitor_id(request)
        if ParticipantVisit.objects.filter(
            visitor_uuid=visitor, left_at=None, last_seen_at__gt=timezone.now() - GRACE,
        ).exists():
            raise MeetingError(409, "in_meeting", "Leave your active meetings before changing accounts.")
        if self.action == "logout":
            validated(StrictInput, request.data)
            if request.user and request.user.is_authenticated:
                guest = request.session.get("guest_visitor")
                name = request.session.get("display_name")
                logout(request)
                rotate_token(request)
                if guest:
                    request.session["visitor"] = guest
                if name:
                    request.session["display_name"] = name
            return session_info(request)

        if request.user and request.user.is_authenticated:
            raise MeetingError(409, "signed_in", "Sign out before switching accounts.")
        fields = validated(Credentials, request.data)
        username = fields["username"].lower()
        if self.action == "signup":
            user = signup(username, fields["password"])
        else:
            user = authenticate(request, username=username, password=fields["password"])
            if user is None:
                raise MeetingError(403, "invalid_login", "Check your username and password.")
        identity, _ = AccountIdentity.objects.get_or_create(user=user)
        login(request, user)
        request.session["guest_visitor"] = str(visitor)
        request.session["visitor"] = str(identity.visitor_uuid)
        return session_info(request)
