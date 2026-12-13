# Workplace meeting demo

An unofficial educational Zoom Workplace clone. Create an instant meeting, join by ID or invitation, or schedule one from the dashboard and calendar. Small groups can use live audio, video, chat and screen sharing. Hosts can mute guests, remove participants or end a meeting.

**Release status.** The project owner verified the Phase 5 Railway release, including cross-network conferencing and persistent SQLite. Phase 9 is local to `feature/final-polish`. Keep the production checkpoint in place until the new features have been reviewed. For an existing local checkout, run `migrate` before starting Django. The new tables support optional accounts. No new packages or environment variables are required.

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

Django owns identity and writes attendance to SQLite. Next.js renders the UI. Django Channels passes the connection details between browsers over a WebSocket. The browsers exchange media using WebRTC. A participant can decline device access and continue using the room. Chat is temporary. Accounts are optional. Keep the guest host cookie and share invitations only with intended guests.

- [Backend commands, tests and code walkthrough](backend/README.md)
- [Frontend controls, Playwright tests and code walkthrough](frontend/README.md)
- [Database schema, API and live protocol](ARCHITECTURE.md)
- [HTTPS service settings, persistent storage and TURN](ARCHITECTURE.md#deployment-preparation)
- [Verification record and release checklist](TASKS.md)

The current implementation requires one ASGI worker on one instance. Production needs HTTPS, WebSocket upgrades, persistent SQLite storage and a configured public origin. Local Phase 9 tests use synthetic capture devices in Chrome. Real-device cross-network calls on this branch and a hosted TURN relay still need verification. A STUN server helps peers find a route. Some networks require a [TURN relay](https://webrtc.org/getting-started/turn-server). Chat has no durable history. Host mute relies on cooperating clients. A removed guest can join again with the link. Losing the session cookie loses access to meetings hosted as a guest.

## Phase 9 local walkthrough

1. Use **Profile → Save profile** to change your display name, then start a meeting. Join the invitation in a separate browser profile. Allow microphone and camera access on both sides.
2. Choose **Share** and select a window with moving content. From the second profile, verify that the window and the presenter's live camera move independently and the microphone remains audible. Toggle the camera. Add a third browser mid-share. Test **Stop Share**, share again and use the browser's stop control.
3. In **View** try Gallery, Speaker, Pin, Unpin and Presentation. Auto switches to Presentation while sharing. In **More → Settings** choose another camera or microphone if available. Try **React** and **Raise Hand**. Check the guest tile and Participants panel on the other browser, then lower the hand. Reactions expire after four seconds.
4. Exchange chat, leave and rejoin, then have the host remove a guest during that guest's share. Verify that the guest's capture stops. End for everyone and try the invitation again.
5. Schedule a meeting. Search by title, description, displayed date or ID using **Ctrl+K** or the search icon and Enter. Open **Admin Center** from the header or Profile to edit, start or cancel your schedules and manage active calls. A guest's Admin Center excludes meetings they only attended.
6. In **Summaries** compare elapsed time, distinct attendees and visits after a rejoin. Samples are labeled. There are no generated minutes or transcripts. Under **My Notes**, create, save, reload, edit and delete a note. Notes stay in local browser storage, grouped by guest or account. They are unencrypted, survive sign-out and do not sync to other devices.
7. Optionally leave any active rooms, then use **Profile → Sign up**. Use a new username and a unique test password of at least ten characters. Account meetings and guest meetings remain separate. Schedule as the account, sign out and confirm the guest dashboard returns. Sign in on another browser and start the account meeting. Guests can still join without registering. There is no password recovery.

Speaker selection depends on browser audio-level support. You can pin a tile manually. Screen capture and device choices depend on browser permissions and hardware. On a phone, scroll the middle toolbar horizontally. Unsupported services such as billing and recordings display an explanation or remain disabled.

## Railway dashboard

Use the repository root and a **single Docker service**. The domain is public even if the GitHub repository is private. A previous commit includes a personal Git email. Check the history before making the repository public.

1. For a separately approved release, put the reviewed commit on a GitHub branch accessible to Railway. In Railway choose **New Project → Empty Project → Create → Empty Service**. Name the service `workplace`. If the dashboard offers **Deploy from GitHub repo** instead, choose the repository and **Add Variables** or stage configuration before the first usable release.
2. On the project canvas, right-click → **Volume**, attach it to `workplace`, and enter `/var/data`. Confirm one volume, one region, one replica. Use a new dedicated disk. Railway [mounts it at startup](https://docs.railway.com/volumes). The container initially needs root to assign the directory to UID/GID 10001. Django and Uvicorn then run as that unprivileged user. Back up the volume before future migrations.
3. In **Settings → Networking → Public Networking → Generate Domain**, copy the hostname. Use automatic port detection. If the UI requires a target port, set `PORT=8080` in Variables and select the same target. Railway handles [TLS and WebSocket upgrades](https://docs.railway.com/networking/public-networking/specs-and-limits). Keep the service behind Railway's public HTTPS edge. Do not add a TCP proxy, other untrusted services on the private network or a second frontend.
4. In **Variables** enter the values below. Use [the example](deploy/railway.env.example) as a guide. Generate the secret once in your own PowerShell window and seal it in Railway. Keep it stable on redeploy.

```powershell
.\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_urlsafe(64))"
```

| Variable | Value |
| --- | --- |
| `DJANGO_SECRET_KEY` | The generated random secret, at least 50 characters |
| `FRONTEND_ORIGIN` | `https://` followed by the actual public hostname with no path or trailing slash |
| `RAILWAY_HEALTHCHECK_HOST` | `healthcheck.railway.app` for the [Railway deployment probe](https://docs.railway.com/deployments/healthchecks) |
| `SEED_DEMO_DATA` | `1` to initialize the four samples and six demo visits. Set `0` to skip initial seeding. |
| `DJANGO_ENV`, `DJANGO_DEBUG` | Docker defaults to `production` and `0` |
| `SQLITE_PATH`, `FRONTEND_DIST` | Docker defaults to `/var/data/db.sqlite3` and `/app/frontend/out` |
| `PORT`, `RAILWAY_VOLUME_MOUNT_PATH` | Supplied by Railway. The mount path must be `/var/data`. |
| `STUN_URL` | Optional. Defaults to a public STUN server. An empty value disables it. |
| `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` | Optional. Set all three together. Use a relay's limited client credentials, which connected participants can inspect. |

5. Under **Settings → Source**, connect the GitHub repository, select the reviewed branch (local default `master`), and leave the root directory at the repository root. Under **Build**, verify [Dockerfile detection](https://docs.railway.com/builds/dockerfiles). Leave build, start and pre-deploy command overrides blank. Leave `NEXT_PUBLIC_API_BASE` unset. The image runs `python backend/start.py` and the static export uses the same origin for HTTP and WSS.
6. Under **Settings → Deploy**, set the health check path to `/api/health/` with a 300-second timeout. Set restart policy to **On Failure** with 3 retries. Disable sleeping/serverless and verify one replica. Review staged changes, including the mount, then **Deploy**. If domain generation required an initial deployment, set the real origin and deploy the staged changes again.
7. Watch the build and deployment logs. Confirm `npm ci`, the static export, Python dependency installation, migrations, optional sample initialization and Uvicorn startup on the assigned port. Wait for health success. A volume-backed redeploy can interrupt calls. Never delete the volume to troubleshoot startup.

### Optional CLI configuration

The dashboard procedure above is sufficient. [Railway IaC](https://docs.railway.com/infrastructure-as-code) uses [`.railway/railway.ts`](.railway/railway.ts). New services cannot use legacy `railway.toml` or `railway.json`. The dashboard does not automatically apply the TypeScript file. For a fresh dedicated CLI-managed environment, install the SDK with `npm.cmd install --prefix .railway --no-save --package-lock=false --ignore-scripts railway@3.22.0`. Set `DEPLOY_REPOSITORY` locally to the GitHub owner/repository and optionally `DEPLOY_BRANCH`. Supply Railway shared variables `FRONTEND_ORIGIN` and `RAILWAY_HEALTHCHECK_HOST`. The file generates a sealed secret and declares a service and volume. Railway-generated domains still require the dashboard. With the Railway CLI logged in and linked to the intended environment, review `railway config plan` before any apply. Avoid applying this to an existing dashboard-managed service or volume.

## Post-deployment verification

In PowerShell use the exact public origin. Do not include a trailing slash. These probes are read-only.

```powershell
$origin = (Read-Host 'Public HTTPS origin').TrimEnd('/')
if (([uri]$origin).Scheme -ne 'https') { throw 'HTTPS required' }
if ((Invoke-RestMethod "$origin/api/health/").status -ne 'ok') { throw 'Health check failed' }
foreach ($path in '/', '/calendar/', '/join/', '/meeting/', '/api/session/') {
    $r = Invoke-WebRequest -UseBasicParsing -Uri ($origin + $path) -MaximumRedirection 0
    "$path $($r.StatusCode)"
    if ($r.StatusCode -ne 200) { throw "Failed $path" }
}
curl.exe -sS -o NUL -w "%{http_code}" ($origin.Replace('https://','http://') + '/')
```

Expect healthy JSON, five 200 responses and an HTTP-to-HTTPS redirect. Then use two independent browser profiles.

1. Schedule a meeting for tomorrow. Record its ID, time and invitation. Confirm the invite begins with the exact public origin. Reload Home and Calendar.
2. Create an instant meeting and join from the second profile. In browser developer tools check **Network → WS** for `wss://<host>/ws/meetings/<id>/` with status 101. Confirm Secure session and CSRF cookies, HttpOnly on `sessionid`, real audio and video, chat, screen share, host mute, removal, rejoin and end-for-all. A closed invite must reject Join.
3. After the call, restart the service and then redeploy the same commit with the same disk and secret. Check health after each. Keep the original host profile. Confirm the scheduled ID, time, host controls and history survive with no duplicate samples. Test another network separately. Verify the live URL in a signed-out window before submission.
