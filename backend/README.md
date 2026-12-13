# Workplace meeting API

Unofficial educational Zoom Workplace clone. For the browser interface see the [frontend guide](../frontend/README.md). All PowerShell examples start at the repository root on Windows with Python 3.13.2.

## Run locally

The existing checkout already has a virtual environment. On a fresh checkout first run `python -m venv .venv` with Python 3.13.2. Activation is optional.

```powershell
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
.\.venv\Scripts\python.exe -m pip check
.\.venv\Scripts\python.exe backend\manage.py migrate
.\.venv\Scripts\python.exe backend\manage.py seed_meetings
.\.venv\Scripts\python.exe -m uvicorn config.asgi:application --app-dir backend --host localhost --port 8000 --workers 1 --ws websockets-sansio --ws-max-size 65536 --no-access-log
```

Stop any old HTTP-only Django server on port 8000 first. This project uses Uvicorn for both HTTP and WebSockets. Restart it after changing Python files. Keep a single process because each process would have a separate directory of connected participants.

Open [health](http://localhost:8000/api/health/) or [dashboard JSON](http://localhost:8000/api/meetings/). A 404 at the site root is expected when running the API without FRONTEND_DIST. Stop the development server with Ctrl+C.

The seed command refreshes two future meetings and two ended meetings with six fictional attendance records. It preserves the generated IDs and all user meetings. Running it again moves the sample dates relative to now. A fresh checkout needs migrations before seeding. Commit migration files and keep the local database private.

## Try one meeting

In another PowerShell window use a single cookie jar for the host. Both cookies and the CSRF header are necessary. Repeat the session request with a different session variable for a guest.

```powershell
$api = 'http://localhost:8000/api'
$session = Invoke-RestMethod "$api/session/" -SessionVariable hostCookies
$headers = @{ 'X-CSRFToken' = $session.csrf_token }
$room = Invoke-RestMethod "$api/meetings/" -Method Post -WebSession $hostCookies -Headers $headers -ContentType 'application/json' -Body '{"kind":"instant"}'
$id = $room.meeting.id
$room.participants
Invoke-RestMethod "$api/meetings/$id/end/" -Method Post -WebSession $hostCookies -Headers $headers -ContentType 'application/json' -Body '{}'
Invoke-RestMethod "$api/meetings/" -WebSession $hostCookies
```

Finish within two minutes or renew the visit with the heartbeat endpoint. Invitations use `http://localhost:3000` by default. Open the invitation in an independent browser profile with the frontend running, or paste it into the JSON request for `POST /api/meetings/resolve/` or `POST /api/meetings/join/`. See the [API contract](../ARCHITECTURE.md#rest-contract).

## Verify changes

```powershell
.\.venv\Scripts\python.exe backend\manage.py check
.\.venv\Scripts\python.exe backend\manage.py showmigrations
.\.venv\Scripts\python.exe backend\manage.py makemigrations --check --dry-run
.\.venv\Scripts\python.exe backend\manage.py test -v 2
```

The ASGI tests use real session cookies and Django's ASGI application with an in-process socket transport. They cover origin, membership, identity, invalid data, peer targeting, chat, reaction validation and throttling, raised hands, moderation, revocation, replacement and end notifications. For actual network traffic run the [Playwright suites](../frontend/README.md#verification-and-static-export).

Django creates an isolated SQLite test database, applies migrations and discards it afterward. The API tests simulate different cookie jars. The CSRF test explicitly enables enforcement. For schema changes, generate migrations using `manage.py makemigrations meetings` and review them before applying.

## How to explain the code

| File | What it does |
| --- | --- |
| `meetings/accounts.py` | Validates credentials, uses Django auth, keeps the guest UUID separate and prevents identity changes during active attendance. |
| `meetings/consumers.py` | Checks the session and active visit before accepting a socket, routes offers and candidates to one peer, and sends chat and authorized controls to the room. |
| `meetings/tests/test_sockets.py` | Sends ASGI events using independent cookies and verifies what each connection receives. |
| `manage.py` and `config/asgi.py` | Start management commands and expose Django to an ASGI web server. |
| `config/settings.py` | Selects the database, origin, deployment mode, cookie policy and optional exported UI. Reads process environment variables. `.env.example` lists settings and is not loaded automatically. |
| `config/urls.py` and `meetings/urls.py` | Map an HTTP path to the view that handles it. |
| `meetings/models.py` and `migrations/` | Define tables and constraints, then reproduce them on a blank database. |
| `meetings/serializers.py` | Rejects unexpected fields, validates real local times and converts invitation input to a public ID. |
| `meetings/views.py` | Gets the visitor from the session, validates input, calls a service and returns JSON. |
| `meetings/services.py` | Checks ownership, serializes writes and opens or closes visits. Publishes roster changes only after SQLite commits. |
| `meetings/presentation.py` | Chooses response fields. It keeps owner and visitor identifiers private. |
| `meetings/errors.py` | Gives the frontend predictable error codes and safe messages. |
| `meetings/management/commands/seed_meetings.py` | Updates only labeled sample meetings and their fictional participants. |
| `meetings/tests/` | Tests lifecycle, scheduling, identity, error handling, data integrity and seeding. |

**Why two tables?** A meeting has one timeline. Each attendee may leave and come back several times. Separate visits preserve each interval and the dashboard can still show the meeting once.

**Why can two people have the same name?** Each browser has its own server-side session. The server compares a private visitor UUID to the owner when someone tries to start, cancel, edit or end. The displayed name never decides permissions. Sharing a browser profile shares authority. Guest ownership depends on retaining the session. The optional Django account has a separate stable visitor UUID. Signing out restores the guest UUID in this browser. Signing into the same account elsewhere restores account meeting access. Password recovery is unavailable.

**What happens if two actions arrive at once?** A short SQLite transaction takes the write reservation before checking the meeting state. A competing command waits, then sees the committed state. If Start succeeds first, Cancel sees an active meeting and returns 409. A unique index also prevents two open visits for one visitor in a room.

**Why keep timezone and UTC?** UTC identifies the instant for sorting and comparison. The IANA zone preserves the original scheduling context. If a daylight-saving change makes a wall time impossible or ambiguous, the API asks for a different time.

See [architecture and deployment](../ARCHITECTURE.md) for production configuration and the boundaries of this demo.
