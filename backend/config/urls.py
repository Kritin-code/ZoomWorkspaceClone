from django.urls import include, path

urlpatterns = [path("api/", include("meetings.urls"))]

handler400 = "meetings.errors.bad_request"
handler404 = "meetings.errors.not_found"
handler500 = "meetings.errors.server_error"
