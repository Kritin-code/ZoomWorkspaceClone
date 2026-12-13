"""Explicit response fields keep session identities and internal keys private."""
from datetime import timedelta

from django.conf import settings
from django.db.models import Count
from django.utils import timezone

from .errors import MeetingError
from .models import Meeting
from .services import GRACE, require_active, visible_meetings


def preview(meeting):
    return {
        "id": meeting.public_id,
        "status": meeting.status,
        "scheduled_at": meeting.scheduled_at,
        "is_demo": meeting.seed_key is not None,
    }


def summary(meeting, visitor):
    return {
        **preview(meeting),
        "title": meeting.title,
        "description": meeting.description,
        "time_zone": meeting.time_zone or None,
        "duration_minutes": meeting.duration_minutes,
        "started_at": meeting.started_at,
        "ended_at": meeting.ended_at,
        "cancelled_at": meeting.cancelled_at,
        "actual_seconds": int((meeting.ended_at - meeting.started_at).total_seconds()) if meeting.ended_at else None,
        "is_host": meeting.owner_uuid == visitor,
        "invite_url": None if meeting.seed_key else f"{settings.FRONTEND_ORIGIN}/join/?meeting={meeting.public_id}",
    }


def room(meeting, visitor):
    require_active(meeting)
    visits = meeting.visits.filter(left_at=None, last_seen_at__gt=timezone.now() - GRACE).order_by("joined_at")
    participants = [
        {
            "id": visit.id, "display_name": visit.display_name, "joined_at": visit.joined_at,
            "is_self": visit.visitor_uuid == visitor, "is_host": visit.visitor_uuid == meeting.owner_uuid,
        }
        for visit in visits
    ]
    if not any(person["is_self"] for person in participants):
        raise MeetingError(403, "not_joined", "Join the meeting first.")
    return {"meeting": summary(meeting, visitor), "participants": participants}


def dashboard(visitor, *, owned=False):
    now = timezone.now()
    result = {"upcoming": [], "overdue": [], "active": [], "recent": []}
    meetings = visible_meetings(visitor).exclude(status=Meeting.Status.CANCELLED)
    if owned:
        meetings = meetings.filter(owner_uuid=visitor, seed_key=None)
    for meeting in meetings.order_by("scheduled_at", "pk"):
        if meeting.status == Meeting.Status.SCHEDULED:
            group = "upcoming" if meeting.scheduled_at >= now else "overdue"
        elif meeting.status == Meeting.Status.ACTIVE:
            group = "active"
        else:
            group = "recent"
        result[group].append(summary(meeting, visitor))
    result["recent"].sort(key=lambda item: item["ended_at"], reverse=True)
    result["active"].sort(key=lambda item: item["started_at"], reverse=True)
    return result


def calendar_events(visitor, start, end):
    # A schedule lasts at most one day. Include events crossing the left boundary.
    candidates = visible_meetings(visitor).filter(
        status=Meeting.Status.SCHEDULED, scheduled_at__lt=end,
        scheduled_at__gte=start - timedelta(days=1),
    )
    return [
        summary(meeting, visitor) for meeting in candidates.order_by("scheduled_at")
        if meeting.scheduled_at + timedelta(minutes=meeting.duration_minutes) > start
    ]


def summaries(visitor):
    meetings = visible_meetings(visitor).filter(status=Meeting.Status.ENDED).annotate(
        attendee_count=Count("visits__visitor_uuid", distinct=True),
        visit_count=Count("visits"),
    ).order_by("-ended_at", "-pk")
    return [
        {**summary(meeting, visitor), "attendee_count": meeting.attendee_count, "visit_count": meeting.visit_count}
        for meeting in meetings
    ]
