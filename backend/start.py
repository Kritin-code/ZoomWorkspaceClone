"""Container entrypoint. Run only after Railway has attached the SQLite disk."""
import os
from pathlib import Path


def prepare_storage():
    folder = Path(os.environ["SQLITE_PATH"]).parent
    if not folder.is_absolute() or not folder.is_dir():
        raise SystemExit("Mount a persistent volume at the configured database directory.")
    if os.getenv("RAILWAY_PROJECT_ID") and (
        folder != Path("/var/data") or os.getenv("RAILWAY_VOLUME_MOUNT_PATH") != str(folder)
    ):
        raise SystemExit("Railway requires the attached /var/data volume.")

    if hasattr(os, "geteuid") and os.geteuid() == 0:
        # Only change ownership of the dedicated volume root. Never recurse into its files.
        if folder.resolve() != Path("/var/data") or folder.is_symlink():
            raise SystemExit("Refusing to change ownership outside /var/data.")
        os.chown(folder, 10001, 10001)
        os.setgroups([])
        os.setgid(10001)
        os.setuid(10001)
    if not os.access(folder, os.W_OK):
        raise SystemExit("The application cannot write to the SQLite volume.")


def main():
    port = os.environ["PORT"]
    if not port.isdecimal() or not 1 <= int(port) <= 65535:
        raise SystemExit("Invalid PORT.")
    if os.getenv("DJANGO_ENV") != "production" or not os.getenv("FRONTEND_DIST"):
        raise SystemExit("Set DJANGO_ENV=production and FRONTEND_DIST for this container.")
    secret = os.getenv("DJANGO_SECRET_KEY", "")
    if len(secret) < 50 or len(set(secret)) < 5 or secret.startswith("django-insecure-"):
        raise SystemExit("Set a stable randomly generated production DJANGO_SECRET_KEY.")
    if not os.getenv("RAILWAY_HEALTHCHECK_HOST"):
        raise SystemExit("Set RAILWAY_HEALTHCHECK_HOST to the Railway probe hostname.")
    os.umask(0o077)
    prepare_storage()
    os.environ["DJANGO_SETTINGS_MODULE"] = "config.settings"
    from django.core.management import call_command
    from django.db import connections
    import django
    import uvicorn

    django.setup()
    call_command("migrate", interactive=False)
    if os.getenv("SEED_DEMO_DATA") == "1":
        call_command("seed_meetings", initial=True)

    connections.close_all()
    uvicorn.run(
        "config.railway:application", host="0.0.0.0", port=int(port), workers=1,
        ws="websockets-sansio", ws_max_size=65536, access_log=False, proxy_headers=False,
    )


if __name__ == "__main__":
    main()
