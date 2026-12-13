"""Validate untrusted input before entering a database transaction."""
import re
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qsl, urlsplit
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.conf import settings
from django.utils import timezone
from rest_framework import serializers


class StrictInput(serializers.Serializer):
    def to_internal_value(self, data):
        if isinstance(data, dict):
            errors = {}
            for key, value in data.items():
                field = self.fields.get(key)
                if field is None:
                    errors[key] = ["Unexpected field."]
                elif isinstance(field, serializers.CharField) and not isinstance(value, str):
                    errors[key] = ["Expected text."]
                elif isinstance(field, serializers.IntegerField) and type(value) is not int:
                    errors[key] = ["Expected a whole number."]
            if errors:
                raise serializers.ValidationError(errors)
        return super().to_internal_value(data)


class InstantInput(StrictInput):
    title = serializers.CharField(max_length=120, default="Instant meeting")
    description = serializers.CharField(max_length=2000, allow_blank=True, default="")


def resolve_start(wall_time, zone_name):
    try:
        zone = ZoneInfo(zone_name)
    except (ZoneInfoNotFoundError, ValueError, OSError):
        raise serializers.ValidationError({"time_zone": ["Unknown IANA time zone."]})

    # A skipped clock time has no valid round trip. A repeated one has two.
    try:
        local = datetime.fromisoformat(wall_time)
        candidates = set()
        for fold in (0, 1):
            instant = local.replace(tzinfo=zone, fold=fold).astimezone(UTC)
            if instant.astimezone(zone).replace(tzinfo=None) == local:
                candidates.add(instant)
    except (ValueError, OverflowError):
        raise serializers.ValidationError({"local_start": ["Invalid date or time."]})
    if len(candidates) != 1:
        raise serializers.ValidationError({"local_start": ["This time is skipped or repeated. Choose another time."]})
    start = candidates.pop()
    if start <= timezone.now() or start.year == 9999:
        raise serializers.ValidationError({"local_start": ["Choose a future start before year 9999."]})
    return start


class ScheduleInput(StrictInput):
    title = serializers.CharField(max_length=120)
    description = serializers.CharField(max_length=2000, allow_blank=True, default="")
    local_start = serializers.RegexField(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$")
    time_zone = serializers.CharField(max_length=100)
    duration_minutes = serializers.IntegerField(min_value=1, max_value=1440, default=30)

    def validate(self, attrs):
        if not attrs:
            raise serializers.ValidationError("Provide at least one field.")
        if ("local_start" in attrs) != ("time_zone" in attrs):
            raise serializers.ValidationError("Supply local_start and time_zone together.")
        if "local_start" in attrs:
            attrs["scheduled_at"] = resolve_start(attrs.pop("local_start"), attrs["time_zone"])
        return attrs


class JoinInput(StrictInput):
    display_name = serializers.CharField(max_length=80)


def meeting_id(value):
    if not isinstance(value, str) or len(value) > 512:
        raise serializers.ValidationError({"meeting": ["Expected a meeting ID or invitation."]})
    value = value.strip()
    if "://" in value:
        try:
            url = urlsplit(value)
            params = parse_qsl(url.query, keep_blank_values=True, strict_parsing=True)
            if (f"{url.scheme}://{url.netloc}" != settings.FRONTEND_ORIGIN
                    or url.path != "/join/" or url.fragment
                    or len(params) != 1 or params[0][0] != "meeting"):
                raise ValueError
            value = params[0][1]
        except ValueError:
            raise serializers.ValidationError({"meeting": ["Invalid invitation URL."]})
    digits = value.replace(" ", "")
    if not re.fullmatch("[0-9]{11}", digits):
        raise serializers.ValidationError({"meeting": ["Expected 11 digits."]})
    return digits


class InvitationInput(StrictInput):
    meeting = serializers.CharField(max_length=512)

    def validate_meeting(self, value):
        return meeting_id(value)


class InvitationJoinInput(InvitationInput, JoinInput):
    pass


def calendar_bounds(query):
    try:
        if set(query) != {"from", "to"} or any(len(query.getlist(k)) != 1 for k in query):
            raise ValueError
        start, end = (datetime.fromisoformat(query[k]) for k in ("from", "to"))
        if (start.year < 2 or start.utcoffset() != timedelta(0) or end.utcoffset() != timedelta(0)
                or not timedelta(0) < end - start <= timedelta(days=93)):
            raise ValueError
    except (ValueError, OverflowError):
        raise serializers.ValidationError({"range": ["Supply increasing UTC from/to bounds up to 93 days apart."]})
    return start, end
