# Zoom Workplace educational clone

**Original proposal · 12 December 2026**

**Phase 9 scope update · 13 December 2026.** Keep guest access and add optional Django accounts with separate meeting ownership. Support concurrent screen and camera video, reactions, hands, view selection and device switching. Include local personal notes, dashboard search, profile editing, an owner-only Admin Center and factual meeting summaries. Keep unsupported services disabled or explained. The [checklist](TASKS.md) records implementation and verification separately from the original plan.

The evaluator should be able to open a public URL, create a meeting, invite a second browser, schedule another meeting and verify both records after a refresh. The app should feel like the supplied Workplace web client throughout. Identify it visibly as an unofficial educational clone with no affiliation to Zoom.

## Scope and priorities

The original Scaler SDE Fullstack Assignment requires a Next.js SPA, Python backend, original SQLite schema, seeded data, four core workflows, a README, a public GitHub repository and a working deployment. It allows Django or FastAPI. The project uses Django and REST Framework. Evaluation covers functionality, visual fidelity, database design, code quality, modularity and the author's understanding. AI assistance is permitted. Copying another repository disqualifies the submission.

**P0** includes the assignment core, the user's additional mandatory requirements and delivery. **P1** includes live media and other enhancements only after P0 works. The deadline is one day from receipt. The actual receipt time is unknown. See [TASKS.md](TASKS.md) for the proposed time budget and [ARCHITECTURE.md](ARCHITECTURE.md) for implementation details.

## P0 acceptance criteria

### A. Home and navigation

- Open directly into Workplace Home with a fictional default profile, header, sidebar, profile and settings placeholders. Home and Calendar navigate without losing session identity. Show a live local clock and date that roll over at midnight.
- Center New Meeting, Join and Schedule in the reference order. Keep Upcoming and Recent visible and easy to reach below the actions. Fetch both from Django, including labeled sample records for a first visit. Show useful empty states when there are no results, and retry on failed loads.
- Sort future schedules soonest first. Show active meetings separately with a way back in. Keep overdue, unstarted schedules actionable and clearly marked. List ended meetings newest first with actual times and duration. Show a meeting once even after rejoining. Exclude cancelled meetings from Upcoming and Recent.

### B. New Meeting

- One click creates an active meeting through Django. The response includes a unique numeric meeting ID, an absolute invitation URL on the configured frontend and the creator's participation. Enter the room as host immediately.
- Show the ID and a copyable guest link in meeting details. Provide selectable text if copying fails. Repeated clicks while saving must not create more meetings. On failure, show a recoverable error without navigating to a fictitious room.

### C. Join

- Accept a meeting ID or a complete app invitation URL. A direct invitation opens the same flow with the ID filled in. Allow grouping spaces in numeric IDs. Reject malformed input and foreign links. Validate meeting existence and state with Django.
- Prompt for a trimmed, nonempty display name before joining. Persist the participation before opening the room. A guest can share a display name with a host and still has guest permissions. A refresh resumes the same open visit.
- Explain invalid ID, unknown meeting, waiting for the host, cancelled, ended and network failure separately. Offer a retry for a meeting awaiting its host. No failed attempt adds a participant. A stale invitation can never reopen an ended meeting.

### D. Schedule and calendar

- Open one scrollable scheduling dialog from Home or Calendar. Collect title, optional description, date, start time and duration. Default to 30 minutes. Show the local timezone and calculated end date and time. Allow an end time edit to update duration. Handle midnight and daylight-saving changes.
- Reject blank titles, invalid dates, past starts, ambiguous or nonexistent local times and nonpositive durations with clear field errors. Proposed limits are 120 characters for the title, 2,000 for description, 80 for display name and 1–1,440 whole minutes for duration.
- Saving generates an ID and copyable link automatically. Store the meeting in SQLite. Refresh Upcoming and Calendar without a reload. Retain form input after errors. Cancelling the dialog creates nothing.
- Provide Today, previous and next week, mini-month date selection and a time grid with event details. Show weekend events via a full-week option. Render each event at the viewer's local time, including events crossing a day boundary. The same instant must survive changing the browser timezone.
- Only the creator may start or cancel a schedule. Starting early is allowed. Starting preserves the ID and invite, registers the host and opens the room. Confirm cancellation and retain its record.

### E. Room and lifecycle

- Show a dark video area, participant name tags, fallback initials, meeting info, a black toolbar and a microphone/camera choice. Anyone can continue without devices. Show off or unavailable states accurately. Permission denial must leave meeting controls usable.
- Participants opens a database-backed list with count, self and host markers and an Invite action. Chat and Host tools open distinct panels. Support stacked panels, closing them individually and resizing the canvas. Only hosts see Host tools. More opens a dismissible menu. Clearly label inactive actions, including chat sending until implemented.
- Leave closes only the caller's visit. The host may leave and return without promoting a guest. An active meeting stays open while participants remain. Proposed rule for the last departure is to end the meeting when no live visits remain, including after a disconnect grace period.
- End opens a confirmation with End Meeting for All, Leave Meeting and Cancel for the host. Guests have Leave and Cancel only. End for All closes every visit and returns all clients to an ended state on the next successful update. After a disconnection, recheck the server before resuming.
- Preserve scheduled, active, ended and cancelled states and the actual start, exit and end timestamps. Planned duration is calendar information. It does not disconnect participants. History reflects attendance and meeting outcomes.

### F. Data, privacy and quality

- A default profile avoids login. Each independent browser session has its own private meetings and attendance. Tabs sharing the same cookies share identity. A public invite grants no host privileges. Losing the session loses control of its meetings. Demo records are read-only and labeled.
- Use Django ORM relationships, constraints, indexes, migrations and a repeatable management command with fictional upcoming and historical meetings. No static frontend meeting lists. Never expose private references, real account data, credentials or passcodes.
- Validate on client and server. Preserve focus visibility, label icon controls, support keyboard dialog navigation and return focus on close. Loading, empty, disabled and error states must remain legible. Avoid clipped Save, Join and Leave controls.
- Keep business rules testable independently of views. Verify with automated backend tests, frontend checks, a production build and a two-session walkthrough. Document limitations honestly.

## Visual specification and reference inventory

All 18 PNGs under the private UI directory were inspected, along with the complete assignment DOCX. No file was unreadable. Filenames below preserve the original spelling. Measurements are approximate desktop targets from the captures. Exclude browser and operating-system chrome.

| Local reference | Design target |
| --- | --- |
| `3workplacehome.png` | White header around 80 px, pale gray rail around 100 px, rounded white workspace. Center a roughly 750 px column, prominent 50 px clock, lighter date and 70 px rounded orange/blue/blue action tiles. Use the lower card area for meeting lists. |
| `01-web-portal.png` | Secondary guidance for action grouping, thin borders, meeting summaries and empty states. The account portal is outside scope. |
| `04-public-landing.png` | Marketing context only. The app starts on Workplace Home. |
| `11joinmeeting.png` | Dim backdrop, white rounded dialog around 560 px wide, bold heading, large outlined field and right-aligned Cancel and disabled-until-valid Join. Add the required name step. |
| `05-calendar.png` | Retain shell, selected rail item, subtle notice, left mini-month with circular selection and blue plus, workweek toolbar, fine gray hourly grid. |
| `6schedulegeneral.png` | Roughly 735 px white modal, close control, bounded body scroll, prominent title, paired date/time fields, timezone and pinned footer. Include description and duration. |
| `07-schedule-security.png` | Automatic ID selected, group labels and radio rows, security options and blue Save. Omit private values. |
| `8sceduleai.png` | Section dividers, indented option rows and persistent footer. Mark AI, workflows and notes unavailable. |
| `9scedulevideo.png` | Aligned switch rows for host and participant, audio/calendar groups and advanced disclosure. |
| `10sceduleadvanced.png` | Expanded checkbox list with scrollable lower sections. Preserve the visible footer at short heights. |
| `02-meeting-room.png` | Keep surrounding shell. Black frame, title strip, charcoal canvas, centered avatar, lower-left name tag. Group Audio/Video left, room actions center and red End right in a roughly 65 px toolbar. |
| `12mediapermissions.png` | Dim canvas, centered dark card around 640 px wide, original device illustration or icons, blue opt-in and text alternative to proceed without devices. |
| `13participationpanel.png` | Dark right column around 480–500 px on a wide desktop, centered count, avatar rows, device indicators and bottom actions. |
| `14participationchat.png` | Stack Participants above Chat. Give each a close control, scrollable content and a stable footer. Show group recipient and composer. |
| `15hosttools.png` | Chat above Host tools, meeting controls then participant permissions, grouped switches and chevrons. |
| `16hostpermissons.png` | Scroll within the permissions list under a fixed panel heading. |
| `17moremenu.png` | Small black popover anchored above More, compact icon grid, divider and footer. Highlight the open trigger. |
| `18endmeeting.png` | Bottom-right dark confirmation, red full-width End for All above neutral Leave, separate Cancel. |

Use original HTML, React, Tailwind, CSS and Lucide icons. Match the screenshots' clean sans-serif type, blue focus outlines, light borders, restrained shadows and spacing. Avoid decorative gradients and glass effects. Compare equivalent app viewports. On narrower windows reduce gutters, allow form rows to wrap and keep essential actions reachable.

## P1 and exclusions

Prioritize responsive tablet/mobile refinements and actual browser microphone and camera after P0. Then consider Channels presence and chat, small-room WebRTC, screen sharing, host mute-all and removal, locking and waiting-room admission. Verify each feature with independent clients before enabling it. The original plan deferred optional authentication until the higher-priority work passed.

No paid plans, Zoom AI, cloud recording, external calendar synchronization, personal meeting IDs, email invitations, recurring events or advanced encryption claims. Hide unsupported features or mark them unavailable wherever shown. Do not simulate delivered messages, live video or security controls.

## Submission standard

Deliver the public GitHub and working HTTPS application links. SQLite data must survive a restart and redeploy. The README must explain setup, stack, schema, architecture, assumptions, supported and unavailable behavior, checks run, production settings and WebRTC/TURN limitations. A reviewer must be able to reproduce the demo from a clean checkout without private files.
