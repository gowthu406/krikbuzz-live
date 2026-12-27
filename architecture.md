# Krikbuzz Live — Architecture & Design

## Style selection
- Broadcast scorebug control room (0.08): luminous lime, dark modular panels, dense live telemetry.
- Editorial cricket journal (0.06): warm-paper typography, restrained green field accents, score-led hierarchy.
- Neon stadium arcade (0.04): electric cyan/magenta, energetic motion, bold fan badges.

Chosen direction: **Broadcast scorebug control room**. It makes fast-changing match data legible and gives the product a recognizably live sports identity.

## Brand and interaction system
- **Design movement:** Contemporary sports broadcast graphics crossed with an editorial data dashboard.
- **Core principles:** Live state first; high-contrast score hierarchy; every primary control has immediate feedback; keep data density calm and scannable.
- **Color philosophy:** Ink navy/charcoal supplies quiet focus, warm white supports reading, pitch-lime is the ownable action/live color, and amber/coral signal boundaries, wickets, and cautions.
- **Layout paradigm:** Asymmetric match desk: a dominant score stage at left/top, a narrow contextual rail for match/AI insight, and a tabbed fan interaction surface that becomes a bottom-sheet-like flow on mobile.
- **Signature elements:** Lime live-pulse/status marker; numbered delivery chips; over-progress strip inspired by a broadcast timeline.
- **Interaction philosophy:** Short interactions stay in place, actions visibly commit, and live data updates never steal keyboard focus. Prediction choices show the active bucket and lock state before and after submission. Chat and Q&A preserve drafts on failures.
- **Animation:** 150–240 ms ease-out state transitions; score digits briefly glow on update; live dot pulses gently; avoid continuous motion outside the live indicator and respect `prefers-reduced-motion`.
- **Typography:** System sans-serif for interface; tabular numerals for score and time; condensed system headings where supported. Keep scores large and labels quiet.
- **Brand essence:** The live cricket desk where fans can follow, call the next over, and ask the match itself; **sharp, social, responsive**.
- **Brand voice:** Direct, informed, and a little punchy. Example lines: “India need 42 from 18.” “Lock your call before the first ball.”
- **Wordmark & logo:** Compact ball-seam glyph nested in a rounded square, followed by the lowercase `krikbuzz` wordmark; lime seam suggests a pulse/ball path.
- **Signature brand color:** Pitch lime `#D5F65B`.

## Technical architecture
- **Frontend:** Existing React 19 + Vite + Tailwind setup; single primary dashboard route with accessible tabs and a sign-in modal. `client/src/pages/Home.tsx` composes live score, ball feed, prediction/leaderboard, chat, and grounded Q&A panels. Shared client API utilities use relative `/api` URLs; no host-derived absolute URLs.
- **Backend:** Existing Express server (`server/_core/index.ts`) retains health, Manus OAuth, platform config, and tRPC routes. Add REST handlers under `/api`, application auth backed by Better Auth, and a `ws` `WebSocketServer` attached to the same HTTP server at `/ws`.
- **Data:** Managed MySQL through the existing Drizzle/MySQL2 pool. Add auth tables and domain tables for matches, balls, predictions, and chat. The simulator is the single writer for `demo`; route handlers derive live presentation fields from persisted match/ball rows.
- **Domain logic:** `server/cricket/scoring.ts` owns overs/run-rate/prediction scoring; `repository.ts` owns persisted reads/writes; `simulator.ts` ticks the demo; `ai.ts` performs bounded asynchronous commentary/moderation/Q&A assistance with deterministic fallback.
- **Realtime:** Insert each ball and update match state, then broadcast its event. On reconnect register the socket in replay mode, buffer concurrent live events, query persisted `seq > since` in ascending order, send replay, then flush buffered unique events before entering live mode.
- **Security:** Better Auth validates passwords; APIs return a short-lived JWT signed by `APP_AUTH_SECRET`. Protected handlers verify signature/issuer/audience/expiry, resolve the current user role from the database, and enforce admin/fan authorization server-side. Admin credentials are environment-configurable; only a non-production demo fallback is seeded.
- **AI:** Use server-side platform chat completions when the runtime credentials are present. Commentary never blocks/fails the score update. Chat is held for moderation, with a bounded timeout and local conservative fallback. Q&A answers are composed from DB-derived facts and never use model-generated unsupported numbers.
- **PWA:** Application-owned manifest and service worker; cache shell assets and the last known scorecard without caching authentication responses.
- **Testing:** Pure scoring tests plus route/WS contract tests. Database-writing integration tests use `manus-webdev-test` isolated DB. Do not use the resident shared managed DB for destructive tests.

## Major components
1. `server/cricket/auth.ts` — Better Auth setup and JWT identity verification.
2. `server/cricket/repository.ts` — MySQL persistence, seed, scoreboard and leaderboard queries.
3. `server/cricket/scoring.ts` — pure cricket arithmetic and bucket scoring.
4. `server/cricket/ai.ts` — bounded LLM calls and safe fallbacks.
5. `server/cricket/simulator.ts` — 2.5-second delivery loop and prediction scoring.
6. `server/cricket/routes.ts` — REST contracts and auth/moderation gates.
7. `server/cricket/websocket.ts` — ordered replay, race-free live buffer, broadcast.
8. `client/src/pages/Home.tsx` — interactive cricket-centre application.

## Operational notes
- Database migrations are additive and tested against an isolated MySQL-compatible environment before being applied to the project's managed database.
- The dev process starts only after the UI, API, and routes manifest have meaningful content.
- At 100,000 concurrent fans the first bottlenecks are per-process in-memory fan-out, DB write/query pressure, and sticky WebSocket connections; scale with Redis Pub/Sub/NATS, separate ingest/publish workers, read replicas/cache for snapshots, and horizontally scaled stateless API nodes.
