# Project instructions

Build an original, unofficial educational Zoom Workplace clone for the Scaler SDE assignment. The author must be able to explain every submitted line. Keep the design small, readable and testable.

## Scope and sources

- Respect the user's current phase. The initial phase ends with the four planning documents. Wait for explicit approval before scaffolding, installing dependencies, implementing or deploying.
- Read [PRD.md](PRD.md) for acceptance criteria, [ARCHITECTURE.md](ARCHITECTURE.md) for proposed contracts and [TASKS.md](TASKS.md) for priority and progress. Update them when a decision changes.
- When available locally, read the original brief in `references/assignment/` and inspect relevant PNGs under `references/ui/`. The brief sets the core requirements. The user adds lifecycle, screens, engineering and deployment requirements. Finish these before bonuses. The screenshots guide visual choices.
- Write original React components, HTML and styles. Never copy clone repositories, render screenshots as UI or reuse private identifiers, profile details or images. Use fictional sample data. Label unavailable controls honestly.

## Development

- Use Windows PowerShell, the existing root `.venv` and Python 3.13.2. Run `.\.venv\Scripts\python.exe -m pip` and `.\.venv\Scripts\python.exe backend\manage.py` from the root. Use Node 24.15.0 and `npm.cmd` 11.12.1 in `frontend/`. Leave the execution policy alone.
- Use Next.js with TypeScript, Tailwind CSS, focused custom CSS and Lucide React. Build a client-navigated SPA. Keep API calls, form validation, shared UI and room behavior separate. Provide keyboard access, pending, empty, error and recovery states.
- Use Django, Django REST Framework, Django ORM migrations and SQLite. Do not install PostgreSQL. Use Django Channels and browser WebRTC for optional real-time work. Keep core workflows usable without devices or sockets.
- Keep authority in Django. Generate unique public IDs on the server. Scope private reads and writes to the session, verify owner and membership on each action, enforce CSRF, and validate state transitions atomically. Never trust a role, participant identity or invite origin supplied by a client.
- Store aware times in UTC and display them in the viewer's zone. Use database-backed lists and an idempotent seed command. Keep configuration in environment variables. Use a persistent SQLite volume and HTTPS in production.

## Verification and delivery

- After approval, follow the order in TASKS.md. Test backend behavior before wiring the UI. Use independent browser sessions to check host and guest behavior. Compare the result against the private references at equivalent viewport sizes.
- Run applicable migration checks, tests, lint, type checks and a production build. Record the actual outcome and any checks skipped. Never describe proposed or untested work as working.
- Inspect Git status and staged changes. Preserve unrelated work. Make focused commits with descriptive messages. Exclude `references/`, `.venv/`, `node_modules/`, generated builds, local databases and journals, secrets, real invitations and `.env` files. Only sanitized example configuration belongs in Git. Apply the same exclusions to deployment build contexts.
- Keep the eventual README reproducible from a clean checkout. Cover setup, architecture, schema, assumptions, controls, limitations, verification and deployment. Before submission verify the public repository and live app from a signed-out browser.
