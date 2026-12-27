# Krikbuzz Live — Requirements

## Product intent
Build a mobile-first, real-time cricket match centre for fans during the India AI Open hackathon. The experience should feel live, responsive, and interactive rather than like a static scoreboard. Users can follow the live match, predict the next over, compare leaderboard scores, join moderated chat, and ask data-grounded questions.

## Platform and architecture constraints
- React/Vite/Tailwind frontend with an accessible responsive layout.
- Node.js/Express REST API and native WebSockets (`ws`).
- Managed MySQL is used instead of the SQLite option in the initial brief. Keep the required public API and payload shapes unchanged.
- Better Auth owns email/password account creation and credential verification; app APIs issue short-lived JWT bearer tokens.
- Persist users, matches, ball events, predictions, and chat messages. A permanent `demo` match is always returned.
- AI uses the platform's server-side chat-completions service when available. AI must not block ball delivery; deterministic fallbacks keep the feed and chat usable.

## HTTP contract
- `GET /api/health` returns `{ "status": "ok" }`.
- `POST /api/auth/signup` accepts `{ email, password, name }` and returns `{ token, user: { id, email, name, role } }`.
- `POST /api/auth/login` accepts `{ email, password }` and returns the same shape. Fan/admin authorization is enforced server-side. Seed a development admin; production uses configured credentials.
- `GET /api/matches` includes the live `demo` match and current score, overs, run rate, and innings state.
- `GET /api/matches/:id/balls?since=<seq>` returns `{ balls: [...] }`, strictly `seq > since`, ascending.
- WebSocket `/ws?matchId=<id>&since=<seq>` replays all missed balls in order before live delivery. Each ball event has `type: "ball"` and a strictly increasing integer `seq`; chat and commentary events use distinct message types. Live balls are fanned out immediately after persistence.
- `POST /api/matches/:id/predictions` requires a Bearer token and `{ innings, over, bucket }`, where bucket is `0-5`, `6-10`, or `11+`. One prediction per user/over; reject once that over begins. Score exact/adjacent/other as 10/3/0.
- `GET /api/matches/:id/leaderboard` returns ranked fans and scores.
- `POST /api/matches/:id/chat` requires a Bearer token and `{ text }`; rate-limit each user to five messages per ten seconds, block toxic content with 422, and broadcast accepted chat.
- `POST /api/matches/:id/ask` accepts `{ question }` and returns `{ answer }`. Answers must be supported by persisted match statistics; unsupported data is explicitly unavailable.
- `POST /api/matches/:id/simulate` is admin-only; fans receive 403.

## Live match behavior
- The background simulator produces at least one ball every three seconds and continues after a match ends by starting a new cycle.
- Every delivery has a durable, increasing sequence. Illegal wides/no-balls contribute runs but do not increment legal balls or overs.
- Score, wickets, over, and current run rate are derived from delivery state and updated atomically enough for ball-by-ball display.
- Commentary generation is asynchronous and has a deterministic fallback.

## Interactive UI and accessibility
- Dark modern cricket centre with tabs for Live, Predictions/Leaderboard, Fan Chat, and Ask AI.
- Live scoreboard, live connection state, ball-by-ball feed, prediction bucket selection/lock/score feedback, live rankings, chat composer, Q&A prompts, and voice input via Web Speech API.
- PWA manifest and service worker cache the application shell; the last viewed scorecard remains available offline.
- Include loading, empty, and error states, keyboard navigation, semantic controls, visible focus, and ARIA labels.

## Verification and handoff
- Unit-test legal-ball handling, overs formatting, run rate, and prediction scoring.
- Contract-test REST auth, matches, ball replay, predictions/locking/scoring, leaderboard, chat moderation/rate-limiting, Q&A, admin authorization, WebSocket replay ordering, and concurrent fan-out.
- README documents setup, architecture, reconnect without gaps/duplicates, grounded Q&A, and 100,000-fan scaling limits.
- Verify dev server and live demo update; do not publish without a separate user request.
