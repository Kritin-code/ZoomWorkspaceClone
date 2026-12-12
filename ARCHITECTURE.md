# Proposed architecture

This is a design for the [P0 requirements](PRD.md). No application code has been created in phase 1.

## System shape

Use one repository, one deployed origin and one persistent SQLite database. Next.js supplies the client experience. Django owns identity, validation, authorization, meetings and attendance. This keeps a complete meeting workflow available even when live media cannot connect.

```text
Browser
  |-- /, /calendar/, /join/, /room/  -> Next.js static export
  |-- /api/...                       -> Django REST Framework -> ORM -> SQLite
  |-- /ws/meetings/<id>/ (optional)  -> Django Channels -> room events and signaling
  +-- WebRTC (optional)              <-> another browser, directly or via TURN
```

| Proposed location | Responsibility |
| --- | --- |
| `frontend/src/app/` | App Router pages, shared Workplace shell and client navigation |
| `frontend/src/components/` | Shared dialogs and controls, home lists, calendar, schedule form, room toolbar and panels |
| `frontend/src/lib/` | Typed fetch wrapper, error mapping, invite parsing and time formatting |
| `frontend/src/hooks/` | Room polling and cleanup, later media and signaling if delivered |
| `backend/config/` | Settings, URLs, ASGI routing and deployment configuration |
| `backend/meetings/` | Models, migrations, DRF serializers, thin views, lifecycle functions, tests and seed command |

Keep form and panel state local. Refetch affected lists after mutations and on return to the dashboard. Avoid a second backend in Next.js. The existing empty `my-project/` directory can stay untouched.

## Routes and navigation

| Browser route | Behavior |
| --- | --- |
| `/` | Home, with Join and Schedule dialogs. New Meeting posts to Django, then navigates to the room. |
| `/calendar/` | Week selection, event details, Start, Cancel and the shared Schedule dialog. |
| `/join/?meeting=<id>` | Shareable entry point. Parse ID, check status, collect name and submit Join. Without an ID, show manual entry. |
| `/room/?meeting=<id>` | Fetch the caller's active visit. Resume it on reload or return to the join/status flow. Never create a participant just by opening this URL. |

Use a [Next.js static export](https://nextjs.org/docs/app/guides/static-exports) with trailing slashes, client navigation and runtime browser fetches. Query parameters allow new IDs without generating a page per meeting at build time. Read them in a client component behind Suspense. Keep private data out of build artifacts.

Django builds `invite_url` from validated `FRONTEND_ORIGIN` and the public ID at response time. Set the origin to the real frontend in each environment. This avoids stale links in the database. Parse pasted URLs with the URL API, require the expected origin, path and a single meeting parameter, then validate the normalized digits. Never navigate to the pasted URL.

## Identity and authorization

1. Initialize a Django database session on first use. Store a server-generated random visitor UUID in the session. A fictional default name is presentation only. Return a masked CSRF token for subsequent writes. Use an HttpOnly session cookie, SameSite=Lax and Secure in production.
2. On creation, copy the visitor UUID from the session into the meeting's owner field. For each request derive `is_host` by comparing that field to the session. Keep visitor UUIDs, cookies and host authority out of invitations, public responses and logs.
3. Require ownership for start, cancel and end. Require a current visit for room details, heartbeat, leave and socket access. Require both membership and ownership for in-room moderation. Derive the acting visit server-side. Never authorize by display name, submitted role, public ID or visibility of a button.
4. Filter private lists to owned or attended meetings, plus explicitly labeled demo data. Public ID lookup returns only entry state and schedule timing. Limit requests to create, look up and join. An ID is enough for guest access to an active demo room. Do not use this app for confidential calls.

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

### State transitions

| Current | Action and authority | Result |
| --- | --- | --- |
| None | New Meeting by creator | Active, start timestamp and host visit in one transaction |
| None | Schedule by creator | Scheduled, no visits yet |
| Scheduled | Owner starts | Active, same invite and a host visit |
| Scheduled | Owner cancels | Cancelled with cancellation time |
| Active | Join or rejoin | Open a visit or reuse the existing open visit |
| Active | Leave or expire visit | Close only that visit. End at last departure if no open visits remain. |
| Active | Owner ends for everyone | Ended, close all open visits at the same server time |
| Ended or cancelled | Any attempt to reopen | Reject. Preserve records. |

Use short atomic writes, conditional updates with expected state and affected-row checks. With SQLite, start lifecycle write transactions in immediate mode to serialize competing join/end and start/cancel operations. Keep reads outside long transactions. Handle lock timeouts with a retryable response. Recheck eligibility inside each write. Publish events only after commit.

**Baseline synchronization.** Poll the room snapshot every 5 seconds while visible and immediately on focus. Send a heartbeat about every 30 seconds. Explicit Leave posts immediately. A failed request shows reconnecting. Treat visits without a heartbeat for 2 minutes as stale. Reconcile stale visits on the next room or dashboard refresh via a CSRF-protected POST and before join. Record expiry at last heartbeat plus grace, even if cleanup runs later. Keep GET read-only. This avoids a job service for the demo. A suspended tab may time out. Test with a controlled clock. Ended responses stop polling, media and any sockets.

## REST contract

All paths below use the `/api/` prefix. `<id>` always means the public meeting ID. Use JSON, private responses with no shared caching, 201 for creation and 200 for successful reads and actions.

| Method and path | Input and result |
| --- | --- |
| `GET session/` | Initialize session and return display default and masked CSRF token. |
| `GET meetings/` | Return Upcoming, overdue, active and Recent for this visitor plus labeled samples. Deduplicate attended meetings by ID. |
| `GET meetings/calendar/?from=…&to=…` | Validate UTC bounds and return visible scheduled events overlapping the half-open interval, including events starting before the range and ending inside it. |
| `POST meetings/` | Accept instant or scheduled kind. Scheduled input includes title, description, local start, timezone and duration. Return ID, invite, status, times and host visit for instant creation. |
| `GET meetings/<id>/` | Minimal join preview or unknown meeting. Return status for ended or cancelled invites. |
| `POST meetings/<id>/start/` | Owner starts a schedule and receives room details. |
| `POST meetings/<id>/cancel/` | Owner cancels a schedule. |
| `POST meetings/<id>/join/` | Accept display name. Recheck active state, return caller visit, role and room details. |
| `GET meetings/<id>/room/` | Return title, invite, current visit, permissions and open roster. Report terminal state to former participants without exposing a closed roster. |
| `POST meetings/<id>/heartbeat/` | Renew an eligible visit, reconcile stale visits and return current state. |
| `POST meetings/reconcile/` | On dashboard refresh, expire stale visits in the caller's owned or attended meetings only. |
| `POST meetings/<id>/leave/` | Close caller's visit. Duplicate leave is harmless. |
| `POST meetings/<id>/end/` | Owner ends an active meeting for all. Return terminal status. |
| `GET health/` | Minimal readiness check for service and database, no configuration details. |

Use one error envelope such as `{"error":{"code":"not_started","message":"Waiting for the host.","fields":{}}}`. Map validation to 400, forbidden or CSRF to 403, unknown ID to 404, conflicting state to 409, ended/cancelled entry to 410, throttling to 429 and temporary database contention to 503. Keep machine codes stable and show actionable messages. Never echo tracebacks.

## Optional real-time layer

- Start with a single ASGI process and Django Channels. If added, use `/ws/meetings/<id>/` with session middleware and an explicit [WebSocket origin allowlist](https://channels.readthedocs.io/en/stable/topics/security.html). Authorize the open visit before subscribing. Recheck membership and room state on messages. Close connections on leave, removal or end. Reconnect via REST snapshot. Use in-memory fan-out only on one process.
- Broadcast presence changes and bounded plain-text group chat within a meeting. Derive the sender from the socket. Treat chat as ephemeral and label it accordingly. Keep lifecycle writes in the existing REST service. Optional moderation must have server checks and cross-session tests.
- Ask for devices only after user action in a [secure browser context](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia#privacy_and_security). Stop tracks on exit. For a small room use one peer connection per remote visit. Relay targeted offers, answers and ICE candidates only to current peers in that room. Media flows outside Django. Screen sharing replaces the outgoing video track until stopped.
- Test on different networks. STUN alone may fail behind restrictive networks. A [TURN relay](https://webrtc.org/getting-started/turn-server) may be required. Use short-lived credentials if provided. Never commit relay secrets. If connectivity fails, show the failure and retain roster, leave and end controls. Document tested limits.

## Deployment proposal

Build the frontend with Node, copy only the exported output into the Python runtime image and serve it with [WhiteNoise index files](https://whitenoise.readthedocs.io/en/stable/django.html#index-files) alongside Django on one ASGI service. Verify nested routes, static assets and direct invite refresh early. Keep SQLite outside public directories.

| Setting | Development | Production |
| --- | --- | --- |
| `FRONTEND_ORIGIN` | `http://localhost:3000` | Actual public HTTPS origin |
| `NEXT_PUBLIC_API_BASE` | `http://localhost:8000/api/` | Relative `/api/` |
| `NEXT_PUBLIC_WS_BASE` if enabled | `ws://localhost:8000/ws/` | Same host with `wss` |
| `SQLITE_PATH` | `backend/db.sqlite3` resolved from repository root | Mounted directory, e.g. `/var/data/db.sqlite3` |
| Django settings | Local secret, localhost hosts, exact frontend origin for CORS and CSRF, credentialed fetch | Stable secret from host, debug off, exact allowed hosts and trusted origins, secure cookies, no cross-origin API access required |

Use one instance with an attached writable volume. A candidate is [Render with a persistent disk](https://render.com/docs/disks). Confirm account access, cost, runtime versions and mount availability before committing to a platform. Alternative is a single HTTPS VM with durable local storage. Run migrations and initial seed at runtime after the mount is available. Fail startup if the production mount is missing. Back up SQLite before schema changes. Verify a newly created non-demo meeting survives restart and redeploy. Test proxy scheme handling, WebSocket upgrades if enabled and guest access using the actual public URL.
