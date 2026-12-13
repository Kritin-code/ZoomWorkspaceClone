"""Lifecycle writes. SQLite IMMEDIATE transactions serialize competing changes."""
import secrets
from datetime import timedelta

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone

from .errors import MeetingError
from .models import Meeting, ParticipantVisit

Status = Meeting.Status
GRACE = timedelta(minutes=2)
DEFAULT_NAME = "Alex Morgan"


def visible_meetings(visitor):
    attended = ParticipantVisit.objects.filter(visitor_uuid=visitor).values("meeting_id")
    return Meeting.objects.filter(Q(owner_uuid=visitor) | Q(pk__in=attended) | Q(seed_key__isnull=False))


def find_meeting(public_id):
    try:
        return Meeting.objects.get(public_id=public_id)
    except Meeting.DoesNotExist:
        raise MeetingError(404, "not_found", "Meeting not found.")


def create_with_id(**fields):
    for _ in range(5):
        public_id = f"{secrets.randbelow(10**11):011d}"
        try:
            # Roll back only this insert on collision, keeping the outer transaction usable.
            with transaction.atomic():
                return Meeting.objects.create(public_id=public_id, **fields)
        except IntegrityError:
            if not Meeting.objects.filter(public_id=public_id).exists():
                raise
    raise MeetingError(503, "id_unavailable", "Could not assign a meeting ID. Please retry.")


def notify_roster(meeting, removed=None):
    # Never announce a change that might roll back. REST remains usable without listeners.
    event = {"type": "room.roster", "removed": removed}
    transaction.on_commit(
        lambda: async_to_sync(get_channel_layer().group_send)(f"room.{meeting.public_id}", event),
        robust=True,
    )


def register(meeting, visitor, name, now):
    visit, created = meeting.visits.get_or_create(
        visitor_uuid=visitor, left_at=None,
        defaults={"display_name": name, "joined_at": now, "last_seen_at": now},
    )
    if created:
        notify_roster(meeting)
    else:
        visit.last_seen_at = now
        visit.save(update_fields=["last_seen_at"])


@transaction.atomic
def create_meeting(visitor, fields, display_name=DEFAULT_NAME):
    if "scheduled_at" in fields:
        return create_with_id(owner_uuid=visitor, status=Status.SCHEDULED, **fields)
    now = timezone.now()
    meeting = create_with_id(owner_uuid=visitor, status=Status.ACTIVE, started_at=now, **fields)
    register(meeting, visitor, display_name, now)
    return meeting


def finish_if_empty(meeting):
    if not meeting.visits.filter(left_at=None).exists():
        meeting.status = Status.ENDED
        meeting.ended_at = meeting.visits.latest("left_at").left_at
        meeting.save(update_fields=["status", "ended_at"])


def expire_visits(meeting, now):
    stale = list(meeting.visits.filter(left_at=None, last_seen_at__lte=now - GRACE))
    if stale:
        for visit in stale:
            visit.left_at = visit.last_seen_at + GRACE
        ParticipantVisit.objects.bulk_update(stale, ["left_at"])
        finish_if_empty(meeting)
        notify_roster(meeting)


@transaction.atomic
def reconcile(visitor):
    now = timezone.now()
    for meeting in list(visible_meetings(visitor).filter(status=Status.ACTIVE)):
        expire_visits(meeting, now)


def require_owner(meeting, visitor):
    if meeting.owner_uuid != visitor:
        raise MeetingError(403, "host_only", "Only the host can do that.")


def require_active(meeting):
    if meeting.status == Status.SCHEDULED:
        raise MeetingError(409, "not_started", "Waiting for the host.")
    if meeting.status in (Status.ENDED, Status.CANCELLED):
        raise MeetingError(410, meeting.status, f"Meeting {meeting.status}.")


@transaction.atomic
def change_schedule(public_id, visitor, action, fields, display_name=DEFAULT_NAME):
    meeting = find_meeting(public_id)
    require_owner(meeting, visitor)
    if meeting.status != Status.SCHEDULED:
        raise MeetingError(409, "not_scheduled", "Only scheduled meetings can be changed.")
    now = timezone.now()
    if action == "start":
        meeting.status = Status.ACTIVE
        meeting.started_at = now
        register(meeting, visitor, display_name, now)
    elif action == "cancel":
        meeting.status = Status.CANCELLED
        meeting.cancelled_at = now
    else:
        for key, value in fields.items():
            setattr(meeting, key, value)
    meeting.save()
    return meeting


def room_action(public_id, visitor, action, fields):
    with transaction.atomic():
        meeting = find_meeting(public_id)
        if meeting.seed_key:
            raise MeetingError(403, "demo", "Sample meetings are read-only.")
        if action == "end":
            require_owner(meeting, visitor)
        now = timezone.now()
        if meeting.status == Status.ACTIVE:
            expire_visits(meeting, now)

        own_visits = meeting.visits.filter(visitor_uuid=visitor)
        if action == "leave" and own_visits.exists():
            # A repeated leave after the last visitor exited is harmless.
            if meeting.status == Status.ACTIVE and own_visits.filter(left_at=None).update(left_at=now):
                finish_if_empty(meeting)
                notify_roster(meeting)
            return meeting
        if meeting.status == Status.ACTIVE:
            if action == "join":
                register(meeting, visitor, fields["display_name"], now)
                return meeting
            elif action == "end":
                meeting.visits.filter(left_at=None).update(left_at=now)
                finish_if_empty(meeting)
                notify_roster(meeting)
                return meeting
            elif action == "heartbeat" and own_visits.filter(left_at=None).update(last_seen_at=now):
                return meeting

    # Commit timeout cleanup even when a stale client must receive 403 or 410.
    require_active(meeting)
    raise MeetingError(403, "not_joined", "Join the meeting first.")


@transaction.atomic
def remove_participant(public_id, host_visit, target):
    meeting = find_meeting(public_id)
    now = timezone.now()
    current = meeting.visits.filter(left_at=None, last_seen_at__gt=now - GRACE)
    if meeting.status != Status.ACTIVE or not current.filter(
        id=host_visit, visitor_uuid=meeting.owner_uuid,
    ).exists():
        return False
    if not current.exclude(id=host_visit).filter(id=target).update(left_at=now):
        return False
    notify_roster(meeting, removed=str(target))
    return True
