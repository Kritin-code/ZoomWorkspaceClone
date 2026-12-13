from datetime import timedelta
from uuid import NAMESPACE_URL, uuid5

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from meetings.models import Meeting, ParticipantVisit
from meetings.services import DEFAULT_NAME, create_with_id


def demo_identity(label):
    return uuid5(NAMESPACE_URL, f"urn:workplace-demo:{label}")


class Command(BaseCommand):
    help = "Refresh fictional sample meetings without changing user data."

    def add_arguments(self, parser):
        parser.add_argument("--initial", action="store_true", help="Create only missing samples.")

    @transaction.atomic
    def handle(self, **options):
        now = timezone.now().replace(second=0, microsecond=0)
        samples = [
            ("planning", "Sprint planning", "Prioritize the next sprint backlog.", 1, 45),
            ("design", "Design review", "Review the checkout prototype.", 3, 30),
            ("retro", "Team retrospective", "Capture lessons from the last release.", -1, 40),
            ("sync", "Engineering sync", "Review milestones and blockers.", -3, 25),
        ]
        changed = 0
        for key, title, description, days, minutes in samples:
            start = now + timedelta(days=days)
            end = start + timedelta(minutes=minutes) if days < 0 else None
            fields = {
                "title": title, "description": description, "owner_uuid": demo_identity("owner"),
                "scheduled_at": start, "time_zone": "Asia/Kolkata", "duration_minutes": minutes,
                "created_at": start - timedelta(days=2),
                "started_at": start if end else None, "ended_at": end,
                "status": Meeting.Status.ENDED if end else Meeting.Status.SCHEDULED,
            }
            meeting = Meeting.objects.filter(seed_key=key).first()
            if meeting and options["initial"]:
                continue
            changed += 1
            if meeting:
                Meeting.objects.filter(pk=meeting.pk).update(**fields)
            else:
                meeting = create_with_id(seed_key=key, **fields)

            if end:
                for delay, name in enumerate([DEFAULT_NAME, "Riley Chen", "Sam Rivera"]):
                    ParticipantVisit.objects.update_or_create(
                        meeting=meeting, visitor_uuid=demo_identity(name if delay else "owner"),
                        defaults={
                            "display_name": name, "joined_at": start + timedelta(minutes=delay),
                            "last_seen_at": end, "left_at": end,
                        },
                    )
        self.stdout.write(self.style.SUCCESS(f"Updated {changed} demo meetings."))
