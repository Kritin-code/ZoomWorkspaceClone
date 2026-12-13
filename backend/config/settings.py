"""Settings shared by the local API and the single-origin production service."""
import os
from pathlib import Path
from urllib.parse import urlsplit

from django.core.exceptions import ImproperlyConfigured, ValidationError
from django.core.management.utils import get_random_secret_key
from django.core.validators import URLValidator

BASE_DIR = Path(__file__).resolve().parent.parent
ENV = os.getenv("DJANGO_ENV", "development")
if ENV not in ("development", "production"):
    raise ImproperlyConfigured("DJANGO_ENV must be development or production.")
PRODUCTION = ENV == "production"
DEBUG = not PRODUCTION and os.getenv("DJANGO_DEBUG") == "1"

SECRET_KEY = os.getenv("DJANGO_SECRET_KEY")
if not SECRET_KEY:
    if PRODUCTION:
        raise ImproperlyConfigured("Set DJANGO_SECRET_KEY in production.")
    # Local sessions should survive restarts, including the runserver reloader.
    key_file = BASE_DIR / ".django-secret"
    if not key_file.exists():
        key_file.write_text(get_random_secret_key(), encoding="utf-8")
    SECRET_KEY = key_file.read_text(encoding="utf-8").strip()

FRONTEND_ORIGIN = os.getenv("FRONTEND_ORIGIN", "" if PRODUCTION else "http://localhost:3000")
try:
    URLValidator(schemes=["https"] if PRODUCTION else ["http", "https"])(FRONTEND_ORIGIN)
    origin = urlsplit(FRONTEND_ORIGIN)
    if origin.port == 0:
        raise ValueError
except (ValidationError, ValueError) as exc:
    raise ImproperlyConfigured("Invalid FRONTEND_ORIGIN.") from exc
if (
    not origin.hostname or origin.username is not None
    or FRONTEND_ORIGIN != f"{origin.scheme}://{origin.netloc}"
    or any(c.isspace() for c in FRONTEND_ORIGIN)
):
    raise ImproperlyConfigured("Set FRONTEND_ORIGIN to an origin without a trailing slash.")
ALLOWED_HOSTS = [origin.hostname] if PRODUCTION else ["localhost", "127.0.0.1", "[::1]"]
RAILWAY_HEALTHCHECK_HOST = os.getenv("RAILWAY_HEALTHCHECK_HOST", "").lower()
if PRODUCTION and RAILWAY_HEALTHCHECK_HOST:
    if not RAILWAY_HEALTHCHECK_HOST.replace("-", "").replace(".", "").isalnum() or (
        RAILWAY_HEALTHCHECK_HOST.startswith(".") or RAILWAY_HEALTHCHECK_HOST == origin.hostname
    ):
        raise ImproperlyConfigured("Use a separate exact hostname for the Railway health probe.")
    ALLOWED_HOSTS.append(RAILWAY_HEALTHCHECK_HOST)
    SECURE_REDIRECT_EXEMPT = [r"^api/health/$"]
CORS_ALLOWED_ORIGINS = [] if PRODUCTION else [FRONTEND_ORIGIN]
CORS_ALLOW_CREDENTIALS = not PRODUCTION
CORS_URLS_REGEX = r"^/api/"
CSRF_TRUSTED_ORIGINS = [FRONTEND_ORIGIN]
CSRF_FAILURE_VIEW = "meetings.errors.csrf_failure"
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = PRODUCTION
SECURE_SSL_REDIRECT = PRODUCTION
SECURE_HSTS_SECONDS = 3600 if PRODUCTION else 0
SECURE_HSTS_INCLUDE_SUBDOMAINS = PRODUCTION and os.getenv("HSTS_INCLUDE_SUBDOMAINS") == "1"
SECURE_HSTS_PRELOAD = SECURE_HSTS_INCLUDE_SUBDOMAINS and os.getenv("HSTS_PRELOAD") == "1"
if SECURE_HSTS_PRELOAD:
    SECURE_HSTS_SECONDS = 31536000
SECURE_REFERRER_POLICY = "same-origin"

ROOT_URLCONF = "config.urls"
ASGI_APPLICATION = "config.asgi.application"
CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}
ICE_SERVERS = []
if stun := os.getenv("STUN_URL", "stun:stun.l.google.com:19302"):
    if not stun.startswith(("stun:", "stuns:")):
        raise ImproperlyConfigured("Invalid STUN_URL.")
    ICE_SERVERS.append({"urls": stun})
if turn := os.getenv("TURN_URL"):
    if not turn.startswith(("turn:", "turns:")) or not all(
        os.getenv(key) for key in ("TURN_USERNAME", "TURN_CREDENTIAL")
    ):
        raise ImproperlyConfigured("Set a TURN URL, username and credential together.")
    ICE_SERVERS.append({
        "urls": turn, "username": os.environ["TURN_USERNAME"],
        "credential": os.environ["TURN_CREDENTIAL"],
    })

INSTALLED_APPS = [
    "django.contrib.contenttypes", "django.contrib.auth", "django.contrib.sessions",
    "corsheaders", "rest_framework", "meetings",
]
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 10}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]
APPEND_SLASH = False
USE_TZ = True
TIME_ZONE = "UTC"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
DATA_UPLOAD_MAX_MEMORY_SIZE = 64 * 1024

db_path = Path(os.getenv("SQLITE_PATH", BASE_DIR / "db.sqlite3"))
if PRODUCTION and (
    not os.getenv("SQLITE_PATH") or not db_path.is_absolute()
    or not db_path.parent.is_dir() or not os.access(db_path.parent, os.W_OK)
):
    raise ImproperlyConfigured("Set SQLITE_PATH on an existing writable persistent volume.")
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": db_path.resolve(),
        "OPTIONS": {"transaction_mode": "IMMEDIATE", "timeout": 5},
    }
}

# Keep Django's static prefix separate from Next's exported /_next/ assets.
STATIC_URL = "/static/"
if os.getenv("FRONTEND_DIST"):
    dist = Path(os.environ["FRONTEND_DIST"]).resolve()
    if (
        not (dist / "index.html").is_file() or db_path.resolve().is_relative_to(dist)
        or BASE_DIR.is_relative_to(dist) or dist.is_relative_to(BASE_DIR)
    ):
        raise ImproperlyConfigured("FRONTEND_DIST must contain only the exported frontend.")
    WHITENOISE_ROOT = dist
    WHITENOISE_INDEX_FILE = True
    WHITENOISE_USE_FINDERS = False
    WHITENOISE_ALLOW_ALL_ORIGINS = False
    MIDDLEWARE.insert(1, "whitenoise.middleware.WhiteNoiseMiddleware")

REST_FRAMEWORK = {
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "DEFAULT_AUTHENTICATION_CLASSES": ["rest_framework.authentication.SessionAuthentication"],
    "UNAUTHENTICATED_USER": None,
    "EXCEPTION_HANDLER": "meetings.errors.api_exception",
    "DEFAULT_THROTTLE_CLASSES": ["rest_framework.throttling.UserRateThrottle"],
    "DEFAULT_THROTTLE_RATES": {"user": "180/min", "account": "10/min"},
    "NUM_PROXIES": 0,
    "URL_FORMAT_OVERRIDE": None,
}
