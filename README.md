# Krikbuzz Live

A mobile-first cricket match centre built for the India AI Open hackathon. Follow the live demo scorecard and ball feed, call the next over, climb the fan leaderboard, join moderated chat, and ask questions answered from stored match facts.

## Stack

- **Frontend:** React 19, Vite, Tailwind CSS 4, Lucide icons; responsive accessible tabs and a compact sign-in flow.
- **Backend:** Node.js, Express, native WebSockets through `ws`.
- **Persistence:** Drizzle ORM on the project's managed MySQL database (the initial SQLite/PostgreSQL options were reconciled to the initialized managed database). Better Auth stores and verifies email/password credentials; Krikbuzz API tokens are signed and verified with `jose`.
- **Live engine:** a persistent `demo` match simulator, append-only ball sequence, match-state transaction, and replay-safe WebSocket hub.
- **AI:** bounded optional server-side chat completions for one-line delivery commentary and chat moderation, with deterministic local fallbacks. Scorecard Q&A is deliberately a closed set of fact lookups so free-form generation cannot invent match stats.

## Quick start

Use Node.js 20+ and pnpm 10. From the project root:

```bash
pnpm install
cp .env.example .env
# Set DATABASE_URL and a unique APP_AUTH_SECRET (32+ random characters).
pnpm db:migrate
pnpm dev
```

The development server serves the React app and Express API on port `3000` by default (`PORT` can override it). It also applies pending Drizzle migrations and ensures the demo match exists during startup. For a local-only development environment with no configured admin credentials, the seeded login is `admin@krikbuzz.local` / `KrikbuzzAdmin!2026`. Never use that fallback in production.

Production must set `DATABASE_URL`, `APP_AUTH_SECRET`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`. The optional `MANUS_API_URL` and `MANUS_API_KEY` enable richer commentary and model-assisted moderation; missing or rate-limited AI services do not block score delivery. Do not commit `.env` or paste database credentials into chat.

## Commands

```bash
pnpm check        # TypeScript
pnpm test         # Unit and non-database tests
pnpm db:migrate   # Apply checked-in migrations
pnpm build        # Build the browser bundle and Node server
pnpm start        # Serve the production build
```

Database-writing integration tests must use an isolated database, not the project's shared managed MySQL. Run the HTTP/WebSocket contracts in Cloud Sandbox with:

```bash
manus-webdev-test run --empty-db \
  --setup "pnpm db:migrate" \
  --server "pnpm dev" \
  --strip-env MANUS_API_URL,MANUS_API_KEY \
  -- pnpm exec vitest run server/cricket/contracts.test.ts
```

The test runner starts an ephemeral MySQL-compatible database, applies migrations, launches an isolated server, and runs the contract suite against its `MANUS_WEBDEV_TEST_BASE_URL`. The suite pauses the demo simulator while it asserts behavior and resumes it on cleanup.

## Architecture

```mermaid
flowchart LR
  Fan[Fan browser / installed PWA] -->|REST + Bearer JWT| API[Express REST API]
  Fan <-->|/ws replay + live events| Hub[WebSocket hub]
  API --> Auth[Better Auth credential checks]
  API --> Repo[Drizzle repositories]
  Sim[2.5-second demo simulator] --> Repo
  Repo --> DB[(Managed MySQL)]
  Sim -->|persist then broadcast ball| Hub
  Sim -.->|async commentary| AI[AI adapter + deterministic fallback]
  AI --> Repo
  Repo -->|whitelisted facts| QA[Ask the Match templates]
  Hub --> Fan
```

The main components are `server/cricket/scoring.ts` (pure cricket arithmetic), `repository.ts` (persisted projections and queries), `simulator.ts` (demo deliveries and over settlement), `ai.ts` (commentary, moderation, and fact-only answers), `routes.ts` (REST contracts), and `websocket.ts` (replay and fan-out). The interface lives in `client/src/pages/Home.tsx`; the PWA manifest, icons, service worker, and route manifest are under `client/public/`.

## HTTP and WebSocket contracts

| Request | Contract |
| --- | --- |
| `GET /api/health` | `{ "status": "ok" }` |
| `POST /api/auth/signup` | `{ email, password, name }` → `{ token, user: { id, email, name, role } }` |
| `POST /api/auth/login` | `{ email, password }` → the same token and public user shape |
| `GET /api/matches` | Includes the always-present `demo` match and derived overs, run rate, innings, and chase fields. |
| `GET /api/matches/:id/balls?since=<seq>` | `{ balls: [...] }`, with `seq > since` strictly and ascending. |
| `POST /api/matches/:id/predictions` | Bearer auth; `{ innings, over, bucket }`, with bucket `0-5`, `6-10`, or `11+`. One fan/over; locks at first delivery. |
| `GET /api/matches/:id/leaderboard` | Public ranking with points and exact-call counts. |
| `POST /api/matches/:id/chat` | Bearer auth; `{ text }`. Toxic content is `422`; more than five attempts in 10 seconds is `429`; accepted messages are broadcast. |
| `POST /api/matches/:id/ask` | `{ question }` → `{ answer }`, sourced only from stored scorecard facts; unknown facts are explicitly unavailable. |
| `POST /api/matches/:id/simulate` | Admin-only pause/resume/step controls; fans receive `403`. |
| `GET /ws?matchId=<id>&since=<seq>` | Replays missed `type: "ball"` events in increasing integer `seq` order, then sends live events. Chat and commentary use distinct event types. |

Predictions are scored at over completion: 10 for the exact runs bucket, 3 for an adjacent bucket, and 0 otherwise. Wides and no-balls add runs but do not count as legal deliveries.

## Reconnects without gaps or duplicates

A client saves its latest seen ball `seq` and reconnects with that cursor. The server first places the peer into replay mode, then reads persisted balls with `seq > since` in ascending order. While that query runs, newly broadcast balls are buffered for that peer. The server sends the database replay, sorts and flushes the buffer, suppresses any `seq` already sent, and only then marks the peer live. Because each ball is persisted before broadcast and the simulator allocates an increasing database sequence, balls arriving on either side of the replay snapshot are covered. The client also deduplicates by `seq` and polls the replay endpoint if its socket is unavailable.

## Anti-hallucination and AI fallbacks

Commentary receives only the current delivery's batter, bowler, runs, extras, legality, wicket, and extra type. It runs after the ball is persisted and broadcast; a timeout, missing API key, or rate limit falls back to a local one-line description, so live score delivery is independent of the model.

Chat moderation checks every accepted attempt. A bounded model call is used when configured; otherwise a local conservative abuse/threat filter keeps the chat path available. The API rejects blocked messages before persistence and broadcast.

Ask the Match intentionally does **not** let an open-ended model invent a response. It maps supported questions (score, wickets, run rate, overs, top scorer, chase requirement, last delivery, and current batters/bowler) to fields retrieved from MySQL, then formats those values directly. If a request does not map to a stored fact, the service explicitly says the detail is unavailable. The optional commentary/moderation provider is not an input to the facts API.

## Offline PWA

The manifest and service worker are owned by the app. The worker caches the application shell, icons, manifest, and public match/ball reads without caching authentication or chat responses. The UI additionally stores the latest `demo` match projection and a bounded set of recent ball events in browser storage; those facts let an already-visited scorecard render after a refresh while offline. Live controls remain unavailable until the connection returns. Voice input uses the browser's Web Speech API when supported; answers can also be read aloud with speech synthesis.

## Scaling toward 100,000 concurrent fans

The first break is the single-process WebSocket hub: each ball currently scans an in-memory peer map, so CPU, memory, and outbound bandwidth grow with connected clients, while a single process cannot share fan-out across replicas. The next pressure points are the serialized demo-match row update, DB connection/query load, and chat/prediction traffic. At that scale, move WebSockets to horizontally scaled gateway nodes, publish persisted sequenced events through Redis Pub/Sub or NATS, partition fan-out by match, and use a dedicated match-ingest/scoring worker. Add read replicas or cached snapshots for match lists/leaderboards, backpressure and reconnect jitter, rate limits shared across nodes, and load tests on the full broadcast path. The current 50-client isolated fan-out test is a functional contract check, not a 100k performance claim.

## Security and operational notes

- Bearer API tokens are signed with the secret `APP_AUTH_SECRET`, include issuer/audience/expiry, and resolve the current role from the database for protected requests.
- Better Auth handles account creation/password verification through its Drizzle adapter; the app's role is server-owned.
- The browser uses relative `/api` and `/ws` paths and never receives service credentials.
- The provided `client/public/manus-routes.json` registers `/` before Webdev starts the Preview service. No publication is configured or implied.

### Better Auth sources

- [Email and password authentication](https://www.better-auth.com/docs/authentication/email-password)
- [Drizzle adapter](https://www.better-auth.com/docs/adapters/drizzle)
- [Bearer plugin](https://www.better-auth.com/docs/plugins/bearer)

The app uses Better Auth for password verification and persistence, then issues the exact bearer JWT shape required by the Krikbuzz API contract; this is separate from Better Auth's optional JWT/bearer plugins.
