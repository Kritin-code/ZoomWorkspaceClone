# Workplace web client

An unofficial educational Zoom Workplace clone. The Next.js App Router renders a static shell. The browser obtains meeting data from the Django API. The backend and frontend can run separately during development.

## Development on Windows

In PowerShell at the repository root, follow the [backend setup](../backend/README.md) if this is a clean checkout. Start Django in the first terminal.

```powershell
.\.venv\Scripts\python.exe -m uvicorn config.asgi:application --app-dir backend --host localhost --port 8000 --workers 1 --ws websockets-sansio --ws-max-size 65536 --no-access-log
```

In a second terminal at the repository root, use Node 24.15.0 and npm 11.12.1.

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd run dev
```

Open [Workplace Home](http://localhost:3000/). Both servers use `localhost` so the browser can send session cookies. If those ports change, keep the browser origin, Django `FRONTEND_ORIGIN` and the frontend `NEXT_PUBLIC_API_BASE` aligned. The defaults require no environment files.

Create a meeting, click Invite, copy the invitation and open it in a separate private browser profile. Two normal tabs in the same profile share the host session. Sample meetings are read-only. Create your own schedule to try editing, starting and cancelling.

## In a call

Click **Use microphone and camera** or continue without devices. Audio and Video also work independently. After denial, change the browser's site permissions and retry. Your own preview is silent. Click Play audio and video if autoplay is blocked. On narrow screens, swipe across the middle toolbar for more controls.

Select **Share** in a supported desktop browser and choose a source. The shared screen and camera are separate. **Stop Share** or the browser stop control ends only the display capture. Audio stays on the microphone. **View** offers Auto, Gallery, Speaker and Presentation. **React** displays a temporary emoji. **Raise Hand** stays visible until lowered or the visit ends. **More → Settings** switches available input devices. In Chat, Enter sends and Shift+Enter inserts a line break. Closing the panel preserves the current message list until leaving or reloading.

The host can use **Mute All** or confirm **Remove** beside a guest in Participants. Removed guests may use the invitation again. **Leave Meeting** closes your attendance. **End Meeting for All** closes every visit and prevents further joins.

## Verification and static export

From `frontend/` run the following commands.

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
npm.cmd run test:browser
npm.cmd run test:media
npm.cmd run test:tls
```

The browser test needs the Python virtual environment, port 8015 available and installed Chrome. Set `$env:BROWSER_CHANNEL = "msedge"` to use installed Microsoft Edge instead. It starts Uvicorn with a temporary SQLite database, runs migrations and seeds, verifies exported assets and opens two isolated browser contexts through Playwright. It saves private captures under `artifacts/phase9/` at the repository root. Its temporary service and database are cleaned up on exit.

`test:browser` covers room entry, scheduling, calendar, notes, search, profile, Admin Center, summaries, informational controls, account and guest ownership and mobile layouts.

`test:media` uses independent Chromium contexts and fake capture devices. It checks real RTCPeerConnection statistics, remote elements, toggles, chat, guest denial, mute, removal, leave/rejoin, reconnect, track cleanup and screen capture. It checks increasing remote camera and display frame counts alongside microphone bytes on a single peer connection, including after late join and reconnect. It also checks device switching, view selection, reaction expiry and raised hands. It exercises the browser-stop listener with a synthetic ended event. `test:tls` repeats the media suite with production settings, Secure cookies, HTTPS and WSS. It needs OpenSSL on PATH or bundled with Git for Windows. The test generates a temporary localhost certificate and limits Chrome's test exception to that key. No trust settings are installed on the computer. All suites disable STUN and TURN for local testing.

The production build uses `/api/` by default. Remove any development override from the production build environment. Set Django's `FRONTEND_DIST` to the absolute path of `frontend/out` and `FRONTEND_ORIGIN` to the public HTTPS origin. Django creates the invitation URLs. See [deployment preparation](../ARCHITECTURE.md#deployment-preparation) for the persistent volume and proxy requirements. No Next.js runtime is needed.

## Code walkthrough

- `src/app` contains the four route entries, global layout and styles. Suspense lets the client read meeting IDs from query parameters after static rendering.
- `src/lib/api.ts` shares a single in-flight session request, includes cookies and sends CSRF headers on writes. API types mirror [the contract](../ARCHITECTURE.md#rest-contract).
- `Workplace.tsx` coordinates dialogs and reloads backend lists after changes. `Schedule.tsx` and `Calendar.tsx` use Temporal to distinguish local wall time, timezone and UTC instants. The calendar groups overlapping events and splits events at midnight.
- `PersonalTools.tsx` renders local notes, summaries and profile settings. `AccountPanel.tsx` handles optional accounts. `RoomCanvas.tsx` handles stage layout and speaker selection. `DeviceSettings.tsx` enumerates available inputs.
- `MeetingRoom.tsx` connects the toolbar to the live call. `RoomPanels.tsx` attaches a MediaStream to each tile, keeps the preview muted, and renders escaped chat text.
- `useRoom.ts` fetches the room and renews attendance every 30 seconds. The visible five-second REST fallback stops fetching while the socket roster is live.
- `useConference.ts` handles permission requests, device state, sharing, socket messages, reconnection and cleanup. `mesh.ts` manages one peer connection for each other live browser. Read [the signaling flow](../ARCHITECTURE.md#real-time-layer) to follow a call.
- Recording, advanced moderation, paid plans, AI and external sync remain unavailable.
