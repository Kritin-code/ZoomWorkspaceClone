# Workplace web client

An unofficial educational Zoom Workplace clone. The Next.js App Router renders a static shell. The browser obtains meeting data from the Django API. The backend and frontend can run separately during development.

## Development on Windows

In PowerShell at the repository root, follow the [backend setup](../backend/README.md) if this is a clean checkout. Start Django in the first terminal.

```powershell
.\.venv\Scripts\python.exe backend\manage.py runserver localhost:8000
```

In a second terminal at the repository root, use Node 24.15.0 and npm 11.12.1.

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd run dev
```

Open [Workplace Home](http://localhost:3000/). Both servers use `localhost` so the browser can send session cookies. If those ports change, keep the browser origin, Django `FRONTEND_ORIGIN` and the frontend `NEXT_PUBLIC_API_BASE` aligned. The defaults require no environment files.

Create a meeting, click Invite, copy the invitation and open it in a separate private browser profile. Two normal tabs in the same profile share the host session. Sample meetings are read-only. Create your own schedule to try editing, starting and cancelling.

## Verification and static export

From `frontend/` run the following commands.

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
npm.cmd run test:browser
```

The browser test needs the Python virtual environment, port 8015 available and installed Chrome. Set `$env:BROWSER_CHANNEL = "msedge"` to use installed Microsoft Edge instead. It starts Uvicorn with a temporary SQLite database, runs migrations and seeds, verifies exported assets and opens two isolated browser contexts through Playwright. It saves private captures under `artifacts/phase3/` at the repository root. Its temporary service and database are cleaned up on exit.

The production build uses `/api/` by default. Remove any development override from the production build environment. Set Django's `FRONTEND_DIST` to the absolute path of `frontend/out` and `FRONTEND_ORIGIN` to the public HTTPS origin. Django creates the invitation URLs. See [deployment preparation](../ARCHITECTURE.md#deployment-preparation) for the persistent volume and proxy requirements. No Next.js runtime is needed.

## Code walkthrough

- `src/app` contains the four route entries, global layout and styles. Suspense lets the client read meeting IDs from query parameters after static rendering.
- `src/lib/api.ts` shares a single in-flight session request, includes cookies and sends CSRF headers on writes. API types mirror [the contract](../ARCHITECTURE.md#rest-contract).
- `Workplace.tsx` coordinates dialogs and reloads backend lists after changes. `Schedule.tsx` and `Calendar.tsx` use Temporal to distinguish local wall time, timezone and UTC instants. The calendar groups overlapping events and splits events at midnight.
- `MeetingRoom.tsx` renders the roster, panels and confirmations. `useRoom.ts` polls every five seconds while visible, refreshes on focus and renews the visit every 30 seconds. Only explicit leave or end actions send departure requests.
- Media, screen sharing, chat delivery, advanced moderation, recording, paid plans, AI and external sync are unavailable. Room controls explain or disable these features. There is no WebRTC or WebSocket connection in Phase 3.
