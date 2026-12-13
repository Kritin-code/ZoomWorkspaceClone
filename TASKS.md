# Implementation checklist

**Current status** — Phase 5 Railway deployment prepared locally on 13 December 2026. Submission target 4:30 PM IST, deadline 5 PM IST. See [frontend setup](frontend/README.md), [backend setup](backend/README.md), [PRD](PRD.md) and [architecture](ARCHITECTURE.md). Phase 4 is complete. The [Railway dashboard steps](README.md#railway-dashboard) and a public deployment check remain.

## Phase 1 inspection

- [x] Inspected the workspace before writing files. Git on `master` had no commits, no remote, an untracked `.gitignore`, an empty `my-project/`, an ignored virtual environment and private references. No app, manifests or existing agent instructions were found.
- [x] Read `Scaler_SDE_Fullstack_Assignment_-_Zoom_Clone.docx`, including the evaluation table, submission instructions and deadline. Inspected all 18 UI PNGs individually. The PRD lists them all. No unreadable reference files.
- [x] Verified Windows PowerShell 5.1, Git 2.56.1.windows.2, Node v24.15.0, `npm.cmd` 11.12.1, virtual environment Python 3.13.2, pip 26.3.1 and SQLite 3.45.3 via an in-memory query. `pip check` reported no broken dependencies. Only pip was installed in the virtual environment.
- [x] Reproduced two setup issues. Restricted PowerShell blocks `npm.ps1`, so use `npm.cmd`. Python could not load `Asia/Kolkata`. Include `tzdata` during setup and repeat that check.
- [x] Verified ignore rules for private references, virtual environment, dependencies, builds, environment files and local SQLite files. Git author settings exist. Review commit metadata for public exposure before publication. GitHub CLI was absent from PATH. Git over HTTPS remains an option.
- [x] Prepared AGENTS.md, PRD.md, ARCHITECTURE.md and TASKS.md. No dependency installation, scaffolding, application tests or publication in this phase.
- [x] Obtain Phase 2 approval for backend implementation and testing.

## Phase 2 verification

- [x] Installed and pinned Python dependencies in the existing virtual environment. Verified `pip check` and `Asia/Kolkata`. Extended Git exclusions for databases, local secrets and credentials.
- [x] Applied both meetings migrations and Django sessions. Ran `seed_meetings` twice. Confirmed four sample meetings, six visits, SQLite integrity and no foreign key violations.
- [x] Ran Django checks and migration drift detection. All 32 tests passed on a fresh test database. Test discovery works from the repository root with `python backend/manage.py test` using the virtual environment.
- [x] Started local Uvicorn against a temporary on-disk SQLite file, served a nested static probe, created a real schedule over HTTP with CSRF, restarted the process and verified the same meeting and host session. Concurrent start/cancel returned one success and one 409. The temporary service was stopped.
- [x] Simulated production HTTPS requests and checked secure cookies, redirects and CSRF. The default production profile has two deployment warnings for HSTS subdomains and preload. With both optional flags enabled for a test domain, `check --deploy --fail-level WARNING` passed. Decide the actual HSTS policy with the hosting domain.
- [x] Phase 3 approved after separate live HTTP acceptance with host and guest sessions.

## Phase 3 verification

- [x] Used all 18 reference images to guide layout. Captured desktop, laptop, tablet and phone views in the Git-ignored `artifacts/phase3/` directory. The dashboard uses the promotion area for meeting lists. Calendar defaults to seven days to include weekend events. Unsupported controls are labeled or disabled.
- [x] Exported all four routes, verified linked JS and CSS assets and checked that no exported script contains the development API URL. Fixed the missing Django `STATIC_URL` exposed by WhiteNoise processing the hashed export. No API or schema changes.
- [x] Ran `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd run build` and `npm.cmd run test:browser` successfully. Django system check and all 32 tests passed with the static prefix fix.
- [x] Verified the real Next dev server on localhost:3000 with Django on localhost:8000. Observed a single session bootstrap, authenticated-by-cookie dashboard requests and readable validation for malformed meeting input.
- [x] Verified the real exported UI on isolated local Django/Uvicorn with independent Chrome profiles. Covered dashboard search, real database creation, copy, join, leave and rejoin, roster, host end, guest waiting, closed links, scheduling, editing, timezone switching, navigation, refresh, cancellation and offline recovery. The test uses temporary SQLite data.
- [ ] Before deployment, verify production HTTPS, real domain invite links and persistent storage on the chosen host. Check the ASGI static response buffering warning on the hosting platform.
- [x] Received approval for Phase 4, then for Phase 5 deployment preparation.

## Phase 4 verification

- [x] Checkpoint `checkpoint/phase4-stable` at `b6f4c98`. The user confirmed all 15 manual checks. All 49 backend tests passed before deployment work.
- [x] Two- and three-context Chrome calls used fake cameras and microphones with actual peer connections, decoded frames and audio traffic. Verified live chat, screen sharing and camera restoration, guest denial, host mute and removal, reconnect, fallback and cleanup. Local HTTPS/WSS used an ephemeral test certificate.

## Phase 5 verification

- [x] Added a multi-stage Dockerfile, restricted build context, Railway configuration and one-worker startup after the volume mount. The deployment adapter accepts only the configured edge host and the dedicated health probe. No UI or database schema changes.
- [x] Verified all 54 backend tests, system and migration checks, pip consistency and Linux CPython 3.13 wheel availability. Production checks retain W005 and W021 pending domain-specific HSTS review.
- [x] Completed an isolated npm ci and production export on Windows. Verified four pages and scanned 25 exported scripts for local development URLs. TypeScript, ESLint and the required browser workflows passed.
- [x] Reran the fake-device media suites over HTTP/WS and HTTPS/WSS. Both passed after synchronizing the test with the first local display frame. Chrome had sometimes reported its initial viewport before the capture dimensions settled. Exact remote resolution checks remain in place. Windows logged connection resets during local TLS teardown.
- [x] Tested real Uvicorn HTTP and WebSocket traffic locally with simulated Railway edge headers. The four routes and health returned 200. An authorized upgrade returned 101, a wrong Origin returned 403, and a missing CSRF token returned 403. Startup refused a missing Railway mount and a weak key. Restart preserved all five temporary meetings, seven visits and hosting rights. Temporary data was removed.
- [x] Reviewed tracked paths and historical blobs for credentials, private material and unrelated files. One earlier commit has personal author metadata. Review privacy before public GitHub release. The repository has no configured remote.
- [x] Type-checked the optional Railway IaC file and evaluated it locally with SDK 3.22.0. No Railway login, plan, apply or public deployment was performed.
- [ ] Docker is unavailable on the Windows machine. Verify the actual Linux image, volume ownership, Railway networking, domain, WebSocket upgrades and restart persistence on the service. Monitor WhiteNoise's static buffering warning. Keep the same volume and secret across releases.

## One-day budget

The brief gives one day **from receipt**. The user confirmed the cutoff above. This estimate assumes 12 focused hours available after approval. It is a tight budget, with no guaranteed bonus time. Reserve the last 3 hours for verification, release and documentation. If the remaining time is shorter, remove bonuses first, reuse components and flag any P0 gaps explicitly.

| Elapsed work time | Priority and milestone | Exit check |
| --- | --- | --- |
| 0–0.75 h | P0 setup and deployment feasibility | Both local runtimes ready, persistent hosting path identified |
| 0.75–3 h | P0 schema, migrations and API | Create, schedule, join and end through Django |
| 3–4 h | P0 automated backend tests | Host isolation, state and time tests pass |
| 4–6.5 h | P0 Home, Calendar, Join and Schedule | All four actions reachable with referenced layouts |
| 6.5–7.5 h | P0 integration | Real invites, lists, calendar and errors verified against Django |
| 7.5–9 h | P0 room and lifecycle | Two independent sessions can join, leave and end |
| Extra time only | P1 optional work | Stop if it threatens the release window |
| 9–10 h | P0 end-to-end and visual review | Production build and critical walkthrough pass |
| 10–11.25 h | P0 deployment | Public HTTPS and persistence verified |
| 11.25–12 h | P0 README, interview preparation and submission | Both public links checked and ready |

## P0 work after approval

### 1. Foundation

- [ ] Establish the remaining time, GitHub publishing access, repository destination, hosting account, budget and persistent disk availability. Resolve any cost or access issue early. Keep the existing empty directory intact.
- [x] Create `backend/` with pinned dependencies, example configuration, Django settings, DRF, SQLite, sessions, CSRF, local CORS and health endpoint.
- [x] Create `frontend/`, lock frontend packages, define lint, type-check and build scripts and test static export paths.
- [x] Exclude private material from any deployment build context.

### 2. Database and backend

- [x] Implement Meeting and ParticipantVisit, constraints, indexes and migrations. Apply on an empty SQLite database. Seed labeled, fictional schedules and history twice without duplicates.
- [x] Build session bootstrap and consistent error handling. Implement ID generation, real-origin invites, create, list, calendar range, preview, join, edit, start, cancel, room, heartbeat, reconciliation, leave and end.
- [x] Enforce owner and membership checks, demo immutability, UTC conversion, field validation, terminal states and atomic writes. Keep a record of design tradeoffs for the README.

### 3. Automated backend tests

- [x] Test ID collision retry, absolute invite origins, field limits, timezone conversion, invalid and ambiguous times, cross-midnight events, ordering, cancellation and isolation of private lists.
- [x] Use separate clients and identical names. Test missing CSRF, guest attempts to start/cancel/end, unknown or closed meetings, early join, repeated join, host departure and return, last departure, stale visits, all-participant end and rejoin history.
- [x] Test seed idempotence, migrations on a fresh database and competing transitions. Run `manage.py check`, `manage.py makemigrations --check --dry-run` and `manage.py test` via the virtual environment. Record actual results.

### 4–5. Workplace UI and integration

- [x] Build the shared header, rail, clock, action tiles, meeting lists and calendar. Reuse a dialog and form controls for Join and Schedule. Match the screenshot inventory, including scroll, focus and disabled states.
- [x] Connect client requests with session cookies and CSRF. Handle stale responses, pending submissions, inline errors, empty lists and retries. Read all meeting data from Django.
- [x] Test invite copying, pasted links, direct invitation entry, ID validation, display names, scheduled start/cancel, history refresh, timezone changes and weekend events.

### 6. Room

- [x] Build the canvas, labels, meeting information, media availability dialog, toolbar, resizable content area, stacked Participants/Chat/Host tools panels, More menu and end confirmation. Disable unsupported operations with clear explanations.
- [x] Wire roster updates, disconnect handling, leave, end for all, cleanup and return navigation. Demonstrate the entire P0 flow without media permissions before starting any P1 work.

### 7. P1 only if P0 works and release time is protected

- [x] Refine tablet and mobile layouts.
- [x] Add local camera/mic with explicit consent, track toggles, denial handling and cleanup.
- [x] Add session-authorized Channels presence and group chat. Test invalid origins, cross-room isolation, membership revocation, reconnect and polling fallback.
- [x] Added WebRTC audio/video mesh, display capture, guest moderation checks, host mute and removal. Authentication, meeting locking and waiting-room admission remain deferred.
- [ ] Test calls across networks. Configure and verify TURN if necessary.

### 8. Release checks

- [x] Run frontend lint, TypeScript, production build and any implemented frontend tests. Repeat backend checks. Confirm exported routes and assets load directly. Compare every required state against local references at desktop size and check smaller viewports.
- [x] **Two-browser rehearsal** — A schedules and copies an invite. B sees waiting status. A starts. B joins via an invitation, leaves and rejoins by pasting the link. The API audit also covers ID entry. B cannot end the room. A ends for all. Both see the terminal state and one history entry. Refresh and reject the old link.
- [x] **Second rehearsal** — Create an instant meeting, verify direct host entry, join without devices, test invalid input, leave and end. Test an offline creation attempt and recovery. Create and cancel a separate schedule. Verify the calendar and dashboard after reload.
- [ ] Make focused commits as milestones pass. Inspect staged paths, history, author metadata and build contents for sensitive information before making anything public.

### 9–10. Deployment and handoff

- [ ] Publish the reviewed repository to public GitHub. Build and deploy one service with HTTPS, the actual frontend origin, debug off, secure session settings and persistent SQLite. Migrate after mounting storage. Run the seed command. Check Django deployment settings.
- [ ] Rehearse using the public invite from another browser. Verify protected actions and CSRF. If enabled, test WSS and media over HTTPS. Create a new schedule, restart and redeploy, and verify the same ID and start time survive.
- [x] Documented setup, dependencies, verification, architecture, limitations and Railway release steps. Add the final verified public links at handoff.
- [ ] Practice explaining how a meeting ID differs from host authority, why visits retain history, how local date input becomes UTC, why the disk matters and how signaling differs from media transport. Walk through the code behind one successful join and one denied action.
- [ ] Check both URLs signed out, confirm no login or private assets are required, and supply the public GitHub and application links for submission.

## Risk register

| Risk | Trigger and response |
| --- | --- |
| One-day cutoff | Submission is due at 5 PM IST. If P0 slips, stop bonuses, retain the release window and report unfinished requirements. |
| Public deployment | No remote configured. Account access, costs and persistent hosting remain unverified. Establish a viable host during setup. Ephemeral storage fails the requirement. |
| Host impersonation or loss | Never derive ownership from a default profile or submitted name. Test hostile role claims and separate sessions. Explain cookie loss and shared-tab behavior. |
| SQLite contention or loss | Keep one instance and short writes, test concurrent transitions and verify real records after redeploy. Back up before migrations. |
| Wrong time or stale roster | Timezone data installed. Verify suspended-tab behavior on release devices. Document the heartbeat grace period. |
| Media and network restrictions | Treat missing devices, denied permissions and blocked peer connections as expected outcomes. Preserve the core flow, test relay availability and disclose limitations. |
| Visual drift or private material | Use the PRD inventory, compare app-only viewports, keep samples fictional and review every published file. |
