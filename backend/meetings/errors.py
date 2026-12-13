from django.db import OperationalError
from django.http import JsonResponse
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.response import Response
from rest_framework.views import exception_handler


class MeetingError(APIException):
    def __init__(self, status, code, message):
        self.status_code = status
        super().__init__(message, code)


def error_data(code, message, fields=None):
    return {"error": {"code": code, "message": message, "fields": fields or {}}}


def api_exception(exc, context):
    if isinstance(exc, OperationalError) and "locked" in str(exc).lower():
        return Response(error_data("busy", "Database busy. Please retry."), status=503)
    response = exception_handler(exc, context)
    if response is None:
        return None
    if isinstance(exc, ValidationError):
        response.data = error_data("invalid", "Check the supplied fields.", response.data)
    else:
        detail = response.data["detail"]
        response.data = error_data(getattr(detail, "code", "error"), str(detail))
    return response


def csrf_failure(request, reason=""):
    return JsonResponse(error_data("csrf_failed", "Refresh your session and try again."), status=403)


def bad_request(request, exception):
    return JsonResponse(error_data("bad_request", "Bad request."), status=400)


def not_found(request, exception):
    return JsonResponse(error_data("not_found", "Unknown endpoint."), status=404)


def server_error(request):
    return JsonResponse(error_data("server_error", "Unexpected server error."), status=500)
