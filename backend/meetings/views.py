from uuid import UUID, uuid4

from django.middleware.csrf import get_token
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from . import presentation, services
from .models import Meeting
from .serializers import (
    InstantInput, InvitationInput, InvitationJoinInput, JoinInput, ScheduleInput,
    StrictInput, calendar_bounds, meeting_id,
)


def visitor_id(request):
    if "guest_visitor" in request.session and not (request.user and request.user.is_authenticated):
        # Never reuse a signed-in visitor if Django no longer recognizes the account.
        request.session.flush()
    if "visitor" not in request.session:
        request.session["visitor"] = str(uuid4())
    return UUID(request.session["visitor"])


def validated(serializer, data, **options):
    form = serializer(data=data, **options)
    form.is_valid(raise_exception=True)
    return form.validated_data


def meeting_response(meeting, visitor, status=200):
    if meeting.status == Meeting.Status.ACTIVE:
        data = presentation.room(meeting, visitor)
    else:
        data = {"meeting": presentation.summary(meeting, visitor)}
    return Response(data, status=status)


@method_decorator([never_cache, csrf_protect], name="dispatch")
class SessionAPI(APIView):
    """Enforce CSRF for guests as well as signed-in visitors."""


def profile_name(request):
    if request.user and request.user.is_authenticated:
        return request.user.first_name or request.user.username
    return request.session.get("display_name", services.DEFAULT_NAME)


def session_info(request):
    visitor_id(request)
    return Response({
        "display_name": profile_name(request), "csrf_token": get_token(request),
        "username": request.user.username if request.user and request.user.is_authenticated else None,
    })


class Session(SessionAPI):
    def get(self, request):
        return session_info(request)

    def patch(self, request):
        name = validated(JoinInput, request.data)["display_name"]
        if request.user and request.user.is_authenticated:
            request.user.first_name = name
            request.user.save(update_fields=["first_name"])
        else:
            request.session["display_name"] = name
        return self.get(request)


class OwnedMeetings(SessionAPI):
    def get(self, request):
        return Response(presentation.dashboard(visitor_id(request), owned=True))


class Summaries(SessionAPI):
    def get(self, request):
        return Response({"summaries": presentation.summaries(visitor_id(request))})


class Health(APIView):
    throttle_classes = []

    def get(self, request):
        Meeting.objects.exists()
        return Response({"status": "ok"})


class Meetings(SessionAPI):
    def get(self, request):
        return Response(presentation.dashboard(visitor_id(request)))

    def post(self, request):
        body = request.data
        if not isinstance(body, dict) or body.get("kind") not in ("instant", "scheduled"):
            raise ValidationError({"kind": ["Choose instant or scheduled."]})
        form = InstantInput if body["kind"] == "instant" else ScheduleInput
        fields = validated(form, {k: v for k, v in body.items() if k != "kind"})
        visitor = visitor_id(request)
        return meeting_response(services.create_meeting(visitor, fields, profile_name(request)), visitor, status=201)


class MeetingDetail(SessionAPI):
    def get(self, request, public_id):
        return Response(presentation.preview(services.find_meeting(meeting_id(public_id))))

    def patch(self, request, public_id):
        visitor = visitor_id(request)
        fields = validated(ScheduleInput, request.data, partial=True)
        meeting = services.change_schedule(meeting_id(public_id), visitor, "edit", fields)
        return meeting_response(meeting, visitor)


class Calendar(SessionAPI):
    def get(self, request):
        start, end = calendar_bounds(request.query_params)
        return Response({"events": presentation.calendar_events(visitor_id(request), start, end)})


class Resolve(SessionAPI):
    def post(self, request):
        fields = validated(InvitationInput, request.data)
        return Response(presentation.preview(services.find_meeting(fields["meeting"])))


class Room(SessionAPI):
    def get(self, request, public_id):
        meeting = services.find_meeting(meeting_id(public_id))
        return Response(presentation.room(meeting, visitor_id(request)))


class Action(SessionAPI):
    # Set by the URL configuration. Clients cannot select an action in the JSON body.
    action = None

    def post(self, request, public_id=None):
        visitor = visitor_id(request)
        if public_id is None:
            fields = validated(InvitationJoinInput, request.data)
            public_id = fields.pop("meeting")
        else:
            public_id = meeting_id(public_id)
            fields = validated(JoinInput if self.action == "join" else StrictInput, request.data)

        if self.action in ("start", "cancel"):
            meeting = services.change_schedule(public_id, visitor, self.action, fields, profile_name(request))
        else:
            meeting = services.room_action(public_id, visitor, self.action, fields)
        if self.action in ("leave", "heartbeat", "end"):
            return Response(presentation.preview(meeting))
        return meeting_response(meeting, visitor)


class Reconcile(SessionAPI):
    def post(self, request):
        validated(StrictInput, request.data)
        services.reconcile(visitor_id(request))
        return Response({"status": "ok"})
