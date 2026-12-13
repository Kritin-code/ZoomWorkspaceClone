from django.urls import path

from . import views
from .accounts import Account

urlpatterns = [
    path("health/", views.Health.as_view()),
    path("session/", views.Session.as_view()),
    path("account/signup/", Account.as_view(action="signup")),
    path("account/login/", Account.as_view(action="login")),
    path("account/logout/", Account.as_view(action="logout")),
    path("meetings/", views.Meetings.as_view()),
    path("meetings/owned/", views.OwnedMeetings.as_view()),
    path("meetings/summaries/", views.Summaries.as_view()),
    path("meetings/calendar/", views.Calendar.as_view()),
    path("meetings/resolve/", views.Resolve.as_view()),
    path("meetings/join/", views.Action.as_view(action="join")),
    path("meetings/reconcile/", views.Reconcile.as_view()),
    path("meetings/<str:public_id>/", views.MeetingDetail.as_view()),
    path("meetings/<str:public_id>/room/", views.Room.as_view()),
]

for action in ("start", "cancel", "join", "heartbeat", "leave", "end"):
    urlpatterns.append(path(f"meetings/<str:public_id>/{action}/", views.Action.as_view(action=action)))
