import uuid

from django.conf import settings
from django.db import models
from django.db.models import F, Q
from django.utils import timezone


class AccountIdentity(models.Model):
    """Signed-in visitors have a stable UUID. Guest records are never transferred."""
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    visitor_uuid = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)


class Meeting(models.Model):
    class Status(models.TextChoices):
        SCHEDULED = "scheduled"
        ACTIVE = "active"
        ENDED = "ended"
        CANCELLED = "cancelled"

    public_id = models.CharField(max_length=11, unique=True)
    owner_uuid = models.UUIDField()
    title = models.CharField(max_length=120)
    description = models.TextField(max_length=2000, blank=True)
    status = models.CharField(max_length=10, choices=Status)
    scheduled_at = models.DateTimeField(null=True)
    time_zone = models.CharField(max_length=100, blank=True)
    duration_minutes = models.PositiveSmallIntegerField(null=True)
    started_at = models.DateTimeField(null=True)
    ended_at = models.DateTimeField(null=True)
    cancelled_at = models.DateTimeField(null=True)
    created_at = models.DateTimeField(default=timezone.now)
    seed_key = models.CharField(max_length=40, null=True, unique=True)

    class Meta:
        indexes = [
            models.Index(fields=["owner_uuid", "status", "scheduled_at"]),
            models.Index(fields=["owner_uuid", "status", "ended_at"]),
        ]
        constraints = [
            # Native SQLite GLOB also works in integrity checks outside Django.
            models.CheckConstraint(
                condition=models.Func(
                    models.Value("[0-9]" * 11), "public_id", function="GLOB",
                    output_field=models.BooleanField(),
                ),
                name="public_id_digits",
            ),
            models.CheckConstraint(condition=~Q(title=""), name="title_nonempty"),
            models.CheckConstraint(
                condition=(
                    Q(scheduled_at__isnull=True, duration_minutes__isnull=True, time_zone="",
                      status__in=["active", "ended"])
                    | (Q(scheduled_at__isnull=False, duration_minutes__isnull=False,
                         duration_minutes__range=(1, 1440)) & ~Q(time_zone=""))
                ),
                name="complete_schedule",
            ),
            models.CheckConstraint(
                condition=(
                    Q(status="scheduled", started_at__isnull=True, ended_at__isnull=True, cancelled_at__isnull=True)
                    | Q(status="active", started_at__isnull=False, ended_at__isnull=True, cancelled_at__isnull=True)
                    | Q(status="ended", started_at__isnull=False, ended_at__isnull=False,
                        ended_at__gte=F("started_at"), cancelled_at__isnull=True)
                    | Q(status="cancelled", started_at__isnull=True, ended_at__isnull=True, cancelled_at__isnull=False)
                ),
                name="valid_meeting_state",
            ),
        ]


class ParticipantVisit(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4)
    meeting = models.ForeignKey(Meeting, related_name="visits", on_delete=models.PROTECT)
    visitor_uuid = models.UUIDField()
    display_name = models.CharField(max_length=80)
    joined_at = models.DateTimeField()
    last_seen_at = models.DateTimeField()
    left_at = models.DateTimeField(null=True)

    class Meta:
        indexes = [
            models.Index(fields=["visitor_uuid", "meeting"]),
            models.Index(fields=["meeting", "left_at"]),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["meeting", "visitor_uuid"], condition=Q(left_at__isnull=True),
                name="one_open_visit",
            ),
            models.CheckConstraint(
                condition=Q(last_seen_at__gte=F("joined_at"))
                & (Q(left_at__isnull=True) | Q(left_at__gte=F("last_seen_at"))),
                name="ordered_attendance",
            ),
            models.CheckConstraint(condition=~Q(display_name=""), name="display_name_nonempty"),
        ]
