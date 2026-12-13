# Workplace meeting demo

An unofficial educational Zoom Workplace clone. Create an instant meeting, join by ID or invitation, or schedule one from the dashboard and calendar. Small groups can use live audio, video, chat and screen sharing. Hosts can mute guests, remove participants or end a meeting.

## Start locally

Use Python 3.13.2, Node 24.15.0 and npm 11.12.1. In Windows PowerShell from the repository root, run `python -m venv .venv` once on a clean checkout. Skip that step if the virtual environment already exists.

```powershell
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
.\.venv\Scripts\python.exe backend\manage.py migrate
.\.venv\Scripts\python.exe backend\manage.py seed_meetings
npm.cmd --prefix frontend ci
```

Use two terminals from the repository root. Stop any previous server using these ports first.

```powershell
.\.venv\Scripts\python.exe -m uvicorn config.asgi:application --app-dir backend --host localhost --port 8000 --workers 1 --ws websockets-sansio --ws-max-size 65536 --no-access-log
```

```powershell
npm.cmd --prefix frontend run dev
```

Open [Home](http://localhost:3000/), select **New meeting** and copy the link from **Invite**. Use a different browser profile for the guest. Two tabs in one profile share a session and the latest room connection replaces the earlier one. Use headphones for a local two-device demo.

## How it works

Django owns identity and writes attendance to SQLite. Next.js renders the UI. Django Channels passes the connection details between browsers over a WebSocket. The browsers exchange media using WebRTC. A participant can decline device access and continue using the room. Chat is temporary. There are no accounts. Keep the host cookie and share invitations only with intended guests.

- [Backend commands, tests and code walkthrough](backend/README.md)
- [Frontend controls, Playwright tests and code walkthrough](frontend/README.md)
- [Database schema, API and live protocol](ARCHITECTURE.md)
- [HTTPS service settings, persistent storage and TURN](ARCHITECTURE.md#deployment-preparation)
- [Verification record and release checklist](TASKS.md)

The current implementation requires one ASGI worker on one instance. Production needs HTTPS, WebSocket upgrades, persistent SQLite storage and a configured public origin. Browser testing used fake devices on one computer. Cross-network calls and a hosted TURN relay remain unverified. No public service has been deployed.
