# Workplace architecture

The exported Next.js frontend uses Django for HTTP and WebSocket signaling. WebRTC carries live media. Phase 5 prepares one Railway service. Public verification is pending. See the [frontend guide](frontend/README.md). See [local setup and code walkthrough](backend/README.md), [requirements](PRD.md) and [checklist](TASKS.md).

## System shape

Use one repository, one deployed origin and one persistent SQLite database. Next.js supplies the client experience. Django owns identity, validation, authorization, meetings and attendance. This keeps a complete meeting workflow available even when live media cannot connect.

```text
Browser
  |-- /, /calendar/, /join/, /meeting/  -> Next.js static export
  |-- /api/...                       -> Django REST Framework -> ORM -> SQLite
  |-- /ws/meetings/<id>/             -> Django Channels -> room events and signaling
  +-- WebRTC                         <-> another browser, directly or via TURN
```

| Location | Responsibility |
| --- | --- |
| `frontend/src/app/` | App Router pages, shared Workplace shell and client navigation |
| `frontend/src/components/` | Shared dialogs and controls, home lists, calendar, schedule form, room toolbar and panels |
| `frontend/src/lib/` | Typed fetch wrapper, error mapping, API types and time formatting |
| `frontend/src/hooks/` | Attendance, polling fallback, media, signaling and cleanup |
| `backend/config/` | Settings, URLs, ASGI routing and deployment configuration |
| `backend/meetings/` | Models, migrations, DRF serializers, thin views, lifecycle functions, tests and seed command |

Keep form and panel state local. Refetch affected lists after mutations and on return to the dashboard. Avoid a second backend in Next.js. The existing empty `my-project/` directory can stay untouched.

## Routes and navigation

| Browser route | Behavior |
| --- | --- |
| `/` | Home, with Join and Schedule dialogs. New Meeting posts to Django, then navigates to the room. |
| `/calendar/` | Week selection, event details, Start, Cancel and the shared Schedule dialog. |
| `/join/?meeting=<id>` | Shareable entry point. Parse ID, check status, collect name and submit Join. Without an ID, show manual entry. |
| `/meeting/?id=<id>` | Fetch the caller's active visit. Resume it on reload or return to the join/status flow. Never create a participant just by opening this URL. |

Use a [Next.js static export](https://nextjs.org/docs/app/guides/static-exports) with trailing slashes, client navigation and runtime browser fetches. Query parameters allow new IDs without generating a page per meeting at build time. Read them in a client component behind Suspense. Keep private data out of build artifacts.

Django builds `invite_url` from validated `FRONTEND_ORIGIN` and the public ID at response time. Set the origin to the real frontend in each environment. This avoids stale links in the database. The Join form submits pasted references to the resolve endpoint. Django validates the origin, path and single meeting parameter. Only the returned public ID is used to join and navigate to the room.

## Identity and authorization

1. Initialize a Django database session on first use. Store a server-generated random visitor UUID in the session. A fictional default name is presentation only. Return a masked CSRF token for subsequent writes. Use an HttpOnly session cookie, SameSite=Lax and Secure in production.
2. On creation, copy the visitor UUID from the session into the meeting's owner field. For each request derive `is_host` by comparing that field to the session. Keep visitor UUIDs, cookies and host authority out of invitations, public responses and logs.
3. Require ownership for start, cancel and end. Require a current visit for room details, heartbeat, leave and socket access. Require both membership and ownership for in-room moderation. Derive the acting visit server-side. Never authorize by display name, submitted role, public ID or visibility of a button.
4. Filter private lists to owned or attended meetings, plus explicitly labeled demo data. Public ID lookup returns only entry state and schedule timing. Limit requests to create, look up and join. An ID and name are enough for guest access to an active user-created meeting. Seeded samples cannot be joined. Do not use this app for confidential calls.

Tabs sharing a session represent one visitor. A second profile or private browser provides a separate guest identity. Session expiry or clearing cookies loses ownership. Account recovery and host transfer are outside the baseline.

Enforce CSRF on **all** unsafe API methods, including anonymous session writes. Apply explicit CSRF protection to DRF dispatch and test it with CSRF checks enabled. Default [DRF session authentication](https://www.django-rest-framework.org/api-guide/authentication/#sessionauthentication) can skip anonymous requests. Send the token in [Django's CSRF header](https://docs.djangoproject.com/en/5.2/howto/csrf/) and return the same JSON error shape on CSRF failure.

## Relational model

One meeting has zero or more participant visits. One visitor may own many meetings and join many meetings. A visit represents one continuous attendance interval, so leaving and rejoining preserves both intervals. Visitor UUIDs are opaque session values. Avoid a foreign key to an expiring session row so history survives session cleanup.

| Entity | Columns and relationships | Integrity and access paths |
| --- | --- | --- |
| Meeting | Internal integer PK, unique `public_id` string of 11 random digits, `owner_uuid`, `title`, `description`, `status`, optional `scheduled_at`, `time_zone`, `duration_minutes`, `started_at`, `ended_at`, `cancelled_at`, `created_at`, nullable unique `seed_key` | Unique public lookup. Index `(owner_uuid, status, scheduled_at)` for Upcoming and calendar, `(owner_uuid, status, ended_at)` for host history. |
| ParticipantVisit | UUID PK, `meeting_id` FK to Meeting with protected deletion, `visitor_uuid`, `display_name`, `joined_at`, `last_seen_at`, nullable `left_at` | Conditional uniqueness on `(meeting_id, visitor_uuid)` for open visits. Index `(visitor_uuid, meeting_id)` for attended meetings and `(meeting_id, left_at)` for roster and end operations. |

- Use a cryptographic random generator and a database uniqueness constraint. Retry only public ID collisions, with a small bound and a clean failure response. Keep IDs as strings to preserve leading zeros.
- Add check constraints for valid statuses, positive bounded scheduled durations, coherent timestamp sets and nonnegative meeting/visit intervals. Instant meetings omit scheduling fields. Scheduled meetings retain them after starting. Derive calendar end from scheduled start plus duration. Derive actual duration from start and end.
- Validate trimmed fields, lengths, ranges and timezones in serializers. The browser submits local wall time, an IANA zone and duration. Django resolves using `zoneinfo` and UTC round trips for both folds. Reject missing or ambiguous instants and past starts. Use `USE_TZ=True`, UTC storage and ISO 8601 responses. Use `Intl.DateTimeFormat` for viewer-local display. Include [tzdata for Windows](https://docs.python.org/3/library/zoneinfo.html#data-sources).
- Use `seed_meetings` with stable unique seed keys, synthetic owner/visitor UUIDs and realistic relative dates. Refresh only those demo rows and their related visits in a transaction. Run twice to verify stable counts and IDs. Mark samples read-only throughout the API. Never reset real sessions or meetings.

The tables are `meetings_meeting`, `meetings_participantvisit` and Django's `django_session` (session key, encoded session data, expiration). Django tracks schema versions in `django_migrations`. There is no login or separate account table. The `0001_initial` migration creates the two domain tables. `0002_native_sqlite_id_check` uses SQLite GLOB for the 11-digit check so standalone SQLite tools can run integrity checks without Django's REGEXP function. No invitation URL or redundant host flag is stored.

### State transitions

| Current | Action and authority | Result |
| --- | --- | --- |
| None | New Meeting by creator | Active, start timestamp and host visit in one transaction |
| None | Schedule by creator | Scheduled, no visits yet |
| Scheduled | Owner edits | Scheduled with the original ID and current invite origin |
| Scheduled | Owner starts | Active, same invite and a host visit |
| Scheduled | Owner cancels | Cancelled with cancellation time |
| Active | Join or rejoin | Open a visit or reuse the existing open visit |
| Active | Leave or expire visit | Close only that visit. End at last departure if no open visits remain. |
| Active | Owner ends for everyone | Ended, close all open visits at the same server time |
| Ended or cancelled | Any attempt to reopen | Reject. Preserve records. |

Use short atomic writes. Django's [SQLite IMMEDIATE mode](https://docs.djangoproject.com/en/5.2/ref/databases/#transactions-behavior) acquires the write reservation before the service reads the current state. This serializes competing join/end and start/cancel operations. The lock timeout is five seconds. Keep reads outside long transactions. Handle lock timeouts with a retryable response. Recheck eligibility inside each write. Publish events only after commit.

**Room synchronization.** Fetch a room snapshot on entry. While a live socket roster is available, skip REST refreshes. Otherwise refresh every 5 seconds while visible and on focus. Send a heartbeat about every 30 seconds. Explicit Leave posts immediately. A failed request shows reconnecting. Treat visits without a heartbeat for 2 minutes as stale. The dashboard calls reconcile before loading lists. Heartbeats and joins also reconcile stale visits. Record expiry at last heartbeat plus grace, even if cleanup runs later. Keep GET read-only. This avoids a job service for the demo. A suspended tab may time out. Test with a controlled clock. Ended responses stop polling, media and any sockets.

## REST contract

All paths below use the `/api/` prefix and trailing slashes. Use JSON objects, `Content-Type: application/json`, `credentials: "include"` and the same hostname for both local ports. Call `GET session/` first, retain the cookies and send its `csrf_token` as `X-CSRFToken` on POST and PATCH. Do this once before parallel requests to avoid creating competing anonymous sessions. Do not send role, owner, visitor or participant IDs as input. The API rejects unexpected fields.

### Inputs and outputs

- **Instant** uses `{"kind":"instant"}` with optional `title` and `description`. Default title is "Instant meeting". The initial host display name is fictional.
- **Schedule** uses `{"kind":"scheduled","title":"Design review","description":"Walk through changes","local_start":"2031-04-08T14:30","time_zone":"Asia/Kolkata","duration_minutes":45}`. Supply a future date. Description is optional. Duration defaults to 30 whole minutes and accepts 1–1440. Title, description and display name limits are 120, 2000 and 80 characters. PATCH accepts a nonempty subset excluding `kind`. Supply `local_start` and `time_zone` together.
- **Reference** uses `{"meeting":"<id or invite URL>"}`. Accept grouped digits or the configured origin plus `/join/?meeting=<id>`. Use a string to preserve leading zeros. **Name** uses `{"display_name":"Pat"}`.
- **Preview** has `id` (public string), `status`, `scheduled_at` and `is_demo`. **Summary** adds `title`, `description`, `time_zone`, `duration_minutes`, `started_at`, `ended_at`, `cancelled_at`, `actual_seconds`, `is_host` and `invite_url`. Timestamps are ISO 8601 UTC strings. Inapplicable times and durations are null. Sample links are null.
- **Detail** is `{"meeting": <summary>}`. **Room** adds `participants`, an array of `{id, display_name, joined_at, is_self, is_host}`. The participant ID identifies this attendance interval. Closed visits do not appear in the room.
- A successful creation returns 201. Other successful operations return 200. The two list sections share one dashboard request. Participant retrieval uses the room snapshot.

| Method and path | Body or query | Result and authorization |
| --- | --- | --- |
| `GET health/` | None | Database readiness, `{"status":"ok"}` |
| `GET session/` | None | `{display_name, csrf_token}` and cookies |
| `GET meetings/` | None | `{upcoming, overdue, active, recent}` arrays of summaries visible to the visitor, including samples. Future first by scheduled start, recent newest by end. |
| `POST meetings/` | Instant or Schedule | Room for instant, Detail for scheduled. Creator owns it. |
| `GET meetings/calendar/` | `from` and `to` as UTC timestamps ending in Z, up to 93 days apart | `{events: [summary]}` for overlapping visible schedules. Exclusive upper bound. |
| `GET meetings/<id>/` | None | Public Preview, including terminal status. |
| `POST meetings/resolve/` | Reference | Public Preview by pasted ID or link. |
| `PATCH meetings/<id>/` | Schedule changes | Owner edits a schedule. Returns Detail. |
| `POST meetings/<id>/start/` | `{}` | Owner starts scheduled meeting. Returns Room. |
| `POST meetings/<id>/cancel/` | `{}` | Owner cancels schedule. Returns Detail. |
| `POST meetings/<id>/join/` | Name | Join or resume active room by ID. Returns Room. |
| `POST meetings/join/` | Reference and Name in one object | Same operation by ID or link. Returns Room. |
| `GET meetings/<id>/room/` | None | Current member gets Room. Inactive meetings return a state error. |
| `POST meetings/<id>/heartbeat/` | `{}` | Current member renews a live visit. Returns Preview. |
| `POST meetings/reconcile/` | `{}` | Expires stale visits in owned or attended active meetings. Returns `{"status":"ok"}`. |
| `POST meetings/<id>/leave/` | `{}` | Close the caller's visit. Duplicate leave is harmless. Returns Preview. |
| `POST meetings/<id>/end/` | `{}` | Owner ends for all. Returns Preview. |

An error looks like `{"error":{"code":"not_started","message":"Waiting for the host.","fields":{}}}`. Validation returns 400 with field details, forbidden or missing CSRF 403, unknown ID 404, wrong method 405, conflicting state 409, ended/cancelled entry 410, unsupported content type 415, throttling 429 and temporary write contention or exhausted ID retries 503. DRF limits anonymous API traffic to 180 requests per minute per client IP in process memory, excluding health. This is a demo limit. Verify forwarded client addresses and shared network usage during deployment.

## Frontend behavior

The App Router exports `/`, `/calendar/`, `/join/` and `/meeting/`. Route components place query readers behind Suspense. The dashboard uses `?q=` for title or ID search. The join route pre-fills the public ID and requires a display name. Room authorization comes from Django's roster response. Ending the room stops participant polling and shows a terminal message with a route home.

The shared request module caches the session promise in memory and retries bootstrap on the next request after a failure. It never persists credentials in browser storage. Form validation reads both flat and nested field errors. A failed mutation is not replayed automatically. The browser supplies wall time, IANA zone and duration to Django. Temporal computes the end time, handles midnight and produces UTC calendar query bounds. The calendar defaults to a seven-day week to include weekends. Day and workweek views are also available.

## Real-time layer

1. HTTP creation, start or join registers a ParticipantVisit. `useRoom.ts` checks membership and keeps the 30-second heartbeat running. A lost socket alone leaves the two-minute grace period intact.
2. `config/asgi.py` routes HTTP to Django and `/ws/meetings/<id>/` to Channels. It requires a single exact Origin, WSS in production and a session cookie. The consumer looks up the unexpired session and current visit on connection and again on sends, deliveries and periodic checks. Each open visit has one socket. A second tab replaces the first.
3. `hello` includes a fresh connection ID and ICE configuration. `roster` includes the active attendance list with per-recipient self/host flags, connected IDs and media state. Joins, leaves, removal and end publish updates after the database transaction commits. An offline participant stays in attendance until leave or expiry.
4. `mesh.ts` creates a peer connection per pair. The smaller connection ID sends the offer. The other answers. Only the intended connection in the same meeting receives SDP and ICE. Each peer serializes operations and buffers candidates until the remote description is ready. Two senders allow later device activation without competing offers.
5. `useConference.ts` requests devices after consent. A muted preview prevents local feedback. Screen sharing replaces outgoing camera video and restores its previous state on stop. Termination releases tracks and connections. Reconnecting creates new connection IDs and renegotiates. Django stores no media.
6. Chat messages are plain text limited to 1,000 UTF-16 units. The server supplies name, sender and time. Clients retain up to 200 messages in memory. There is no replay after reload. Malformed frames, impersonation and guest moderation attempts are rejected.
7. Only the owner with a current visit can issue `mute_all` or `remove`. Mute disables guest microphone tracks in cooperating clients. A guest can unmute, and a modified peer client could ignore the command. Hosts cannot turn on a guest microphone. Removal closes a visit and revokes its socket. An invited visitor can rejoin under a fresh visit ID. End-for-all closes every visit permanently for that meeting.

Each browser sends to every other peer. A room of N connected browsers has N(N−1)/2 peer connections. The tested size is three local browser contexts. Direct connectivity can fail across firewalls or restrictive NAT. A [TURN relay](https://webrtc.org/getting-started/turn-server) can provide an alternate route. No hosted TURN relay was tested. Only supply limited, short-lived client credentials because authorized participants receive them over the socket. Keep relay master keys out of this app.

## Deployment preparation

Follow the [Railway runbook](README.md#railway-dashboard) for the release sequence. The Docker build uses Node 24 with `npm ci`, then copies only the exported frontend into Python 3.13 with pinned packages. `.dockerignore` admits only required source and build inputs. WhiteNoise serves the export, including directory indexes. Its synchronous static response buffering warning under ASGI remains a memory consideration on the host.

The `backend/start.py` entrypoint checks the port and mounted SQLite directory, drops Linux root privileges for the dedicated volume, runs migrations, optionally creates missing demo rows and starts Uvicorn with one worker. Failure before startup stops the release. [Railway volumes](https://docs.railway.com/volumes) attach at runtime. Leave pre-deploy blank. The single volume, Channels in-memory layer and in-process peer registry require one replica in one region. Plan brief downtime during releases. Back up the disk before migrations. Meetings, sessions and visits persist. Socket state and chat history do not.

The public path is Railway HTTPS → `config/railway.py` → `config/asgi.py`. The [Railway edge](https://docs.railway.com/networking/public-networking/specs-and-limits) supplies HTTPS metadata and handles WebSocket upgrades. Use the Railway public domain only, with no TCP proxy or untrusted private callers. The adapter checks Host and a single HTTPS scheme header, translates it to HTTPS/WSS, and uses a valid X-Real-IP for client throttling. Uvicorn proxy processing is off. Forwarded host and forwarded-for chains cannot choose the host or caller IP. The separate [probe host](https://docs.railway.com/deployments/healthchecks) may only GET or HEAD `/api/health/`. The view queries SQLite. Health checks gate deployment and do not replace uptime monitoring.

The ordinary `config.asgi:application` remains available for development and direct TLS tests. Only the Railway container uses the edge adapter. The static build derives WebSocket URLs from the API origin, switches to WSS over HTTPS and defaults to same-origin `/api/`. Production uses Secure cookies, CSRF validation, no cross-origin API access, HTTPS and one-hour HSTS. Django's deployment check reports W005 and W021. Keep HSTS subdomains and preload off until the domain policy is verified. No public host or paid service has been provisioned.
