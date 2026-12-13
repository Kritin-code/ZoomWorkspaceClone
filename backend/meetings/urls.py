from django.urls import path

from . import views

urlpatterns = [
    path("health/", views.Health.as_view()),
    path("session/", views.Session.as_view()),
    path("meetings/", views.Meetings.as_view()),
    path("meetings/calendar/", views.Calendar.as_view()),
    path("meetings/resolve/", views.Resolve.as_view()),
    path("meetings/join/", views.Action.as_view(action="join")),
    path("meetings/reconcile/", views.Reconcile.as_view()),
    path("meetings/<str:public_id>/", views.MeetingDetail.as_view()),
    path("meetings/<str:public_id>/room/", views.Room.as_view()),
]

for action in ("start", "cancel", "join", "heartbeat", "leave", "end"):
    urlpatterns.append(path(f"meetings/<str:public_id>/{action}/", views.Action.as_view(action=action)))
