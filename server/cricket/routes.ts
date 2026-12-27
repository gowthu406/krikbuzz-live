import type { Express, Request, Response } from "express";
import { getDb } from "../db";
import { authUsers } from "../../drizzle/schema";
import { eq } from "drizzle-orm";
import { authenticateBearer, ensureDevelopmentAdmin, getAppAuth, issueAppToken, type AppIdentity } from "./auth";
import { answerFromFacts, moderateChat } from "./ai";
import {
  askGeminiExternalMatchAssistant,
  askGeminiMatchAssistant,
  askGeminiMatchSearchAssistant,
  isGeminiConfigured,
  predictMatchWinProbability,
  type ExternalMatchAiContext,
} from "./gemini";
import { detectQueryIntent, formatMatchOption, searchMatchesByIntent } from "./aiRouter";
import {
  fetchCricketDataPlayerInfo,
  fetchCricketDataPlayers,
  getKnownPlayersCount,
  isCricketDataConfigured,
  oversToLegalBalls,
} from "./cricketdata";
import {
  fetchCricketMatchDetails,
  fetchCricketMatchScorecard,
  fetchCricketMatchSquad,
  fetchCricketMatches,
  getCombinedProviderDiagnostics,
} from "./cricketProvider";
import { getSportScoreDiagnostics, isSportScoreEnabled } from "./sportscore";
import {
  addFavouritePlayer,
  getLeaderboard,
  getMatch,
  getMatchAnalytics,
  getMatchFacts,
  getPublicMatch,
  getRecentChat,
  getUserPrediction,
  listFavouritePlayers,
  listPublicMatches,
  placePrediction,
  removeFavouritePlayer,
  saveChat,
} from "./repository";
import { isDemoDataEnabled, setSimulatorPaused, stepSimulator } from "./simulator";
import type { CricketWebSocketHub } from "./websocket";
import type { RunsBucket } from "./scoring";

const BUCKETS = new Set<RunsBucket>(["0-5", "6-10", "11+"]);
const chatAttempts = new Map<string, number[]>();
const CHAT_WINDOW_MS = 10_000;
const CHAT_LIMIT = 5;

type Next = (error?: unknown) => void;

function asyncRoute(handler: (req: Request, res: Response, next: Next) => Promise<void>) {
  return (req: Request, res: Response, next: Next) => { void handler(req, res, next).catch(next); };
}

function error(res: Response, status: number, code: string, message: string) {
  res.status(status).json({ error: code, message });
}

async function requireUser(req: Request, res: Response): Promise<AppIdentity | null> {
  const user = await authenticateBearer(req.header("authorization"));
  if (!user) error(res, 401, "unauthorized", "Sign in to continue.");
  return user;
}

function parseId(value: unknown) {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{1,32}$/.test(value) ? value : null;
}

function takeChatToken(userId: string) {
  const now = Date.now();
  const recent = (chatAttempts.get(userId) || []).filter((time) => now - time < CHAT_WINDOW_MS);
  if (recent.length >= CHAT_LIMIT) {
    chatAttempts.set(userId, recent);
    return false;
  }
  recent.push(now);
  chatAttempts.set(userId, recent);
  if (chatAttempts.size > 10_000) {
    for (const [id, times] of chatAttempts) {
      if (times.every((time) => now - time >= CHAT_WINDOW_MS)) chatAttempts.delete(id);
    }
  }
  return true;
}

export function registerCricketRoutes(app: Express, hub: CricketWebSocketHub, simulatorCallbacks: Parameters<typeof stepSimulator>[0]) {
  app.post("/api/auth/signup", asyncRoute(async (req, res) => {
    const { email, password, name } = req.body || {};
    if (typeof email !== "string" || typeof password !== "string" || typeof name !== "string") {
      error(res, 400, "invalid_request", "Email, password, and name are required.");
      return;
    }
    const normalizedEmail = email.trim().toLowerCase();
    const cleanName = name.trim().replace(/\s+/g, " ");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 255 || cleanName.length < 2 || cleanName.length > 80) {
      error(res, 400, "invalid_request", "Enter a valid email and a name between 2 and 80 characters.");
      return;
    }
    if (password.length < 8 || password.length > 128) {
      error(res, 400, "invalid_request", "Password must contain 8–128 characters.");
      return;
    }
    try {
      const auth = await getAppAuth();
      const result = await auth.api.signUpEmail({ body: { email: normalizedEmail, password, name: cleanName } });
      const user = result.user;
      if (!user?.id) throw new Error("user_create_failed");
      const db = await getDb();
      const [stored] = await db!.select().from(authUsers).where(eq(authUsers.id, user.id)).limit(1);
      const identity: AppIdentity = { id: user.id, email: normalizedEmail, name: cleanName, role: stored?.role === "admin" ? "admin" : "fan" };
      res.status(201).json({ token: await issueAppToken(identity), user: identity });
    } catch (err) {
      const message = err instanceof Error ? err.message : "signup_failed";
      const duplicate = /already|exist|unique|duplicate/i.test(message);
      error(res, duplicate ? 409 : 400, duplicate ? "email_in_use" : "signup_failed", duplicate ? "An account with this email already exists." : "Could not create this account. Check the details and try again.");
    }
  }));

  app.post("/api/auth/login", asyncRoute(async (req, res) => {
    const { email, password } = req.body || {};
    if (typeof email !== "string" || typeof password !== "string") {
      error(res, 400, "invalid_request", "Email and password are required.");
      return;
    }
    try {
      const auth = await getAppAuth();
      const result = await auth.api.signInEmail({ body: { email: email.trim().toLowerCase(), password } });
      const user = result.user;
      if (!user?.id) throw new Error("invalid_credentials");
      const db = await getDb();
      const [stored] = await db!.select().from(authUsers).where(eq(authUsers.id, user.id)).limit(1);
      if (!stored) throw new Error("invalid_credentials");
      const identity: AppIdentity = { id: stored.id, email: stored.email, name: stored.name, role: stored.role === "admin" ? "admin" : "fan" };
      res.json({ token: await issueAppToken(identity), user: identity });
    } catch {
      error(res, 401, "invalid_credentials", "Email or password is incorrect.");
    }
  }));

  app.get("/api/matches", asyncRoute(async (_req, res) => {
    if (!isDemoDataEnabled()) {
      res.json([]);
      return;
    }
    const matches = await listPublicMatches();
    if (!matches.some((match) => match.id === "demo")) {
      error(res, 503, "demo_unavailable", "The live demo match is initializing.");
      return;
    }
    res.json(matches);
  }));

  app.get("/api/matches/:id/balls", asyncRoute(async (req, res) => {
    const id = parseId(req.params.id);
    const rawSince = req.query.since === undefined ? "0" : String(req.query.since);
    const since = Number(rawSince);
    if (!id || !Number.isSafeInteger(since) || since < 0) {
      error(res, 400, "invalid_request", "Match id and a non-negative integer since cursor are required.");
      return;
    }
    if (!await getMatch(id)) {
      error(res, 404, "match_not_found", "Match not found.");
      return;
    }
    const { getBallsSince } = await import("./repository");
    res.json({ balls: await getBallsSince(id, since) });
  }));

  app.post("/api/matches/:id/predictions", asyncRoute(async (req, res) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const id = parseId(req.params.id);
    const { innings, over, bucket } = req.body || {};
    if (!id || !Number.isInteger(innings) || !Number.isInteger(over) || !BUCKETS.has(bucket)) {
      error(res, 400, "invalid_request", "Provide innings, over, and a valid runs bucket.");
      return;
    }
    const match = await getMatch(id);
    if (!match) { error(res, 404, "match_not_found", "Match not found."); return; }
    const result = await placePrediction({ matchId: id, innings, over, bucket, userId: user.id, userName: user.name });
    if ("error" in result) {
      if (result.error === "already_predicted") error(res, 409, result.error, "You have already called this over.");
      else if (result.error === "prediction_locked") error(res, 409, result.error, "This over has started. Calls lock at the first delivery.");
      else if (result.error === "match_not_found") error(res, 404, result.error, "Match not found.");
      else error(res, 409, result.error || "prediction_unavailable", "Predictions are not open for this innings.");
      return;
    }
    res.status(201).json({ success: true, matchId: id, innings, over, bucket, message: `Call locked for over ${over}.` });
  }));

  app.get("/api/matches/:id/predictions/me", asyncRoute(async (req, res) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const id = parseId(req.params.id);
    const innings = Number(req.query.innings);
    const over = Number(req.query.over);
    if (!id || !Number.isSafeInteger(innings) || innings < 1 || !Number.isSafeInteger(over) || over < 1) {
      error(res, 400, "invalid_request", "Provide a valid innings and over.");
      return;
    }
    const match = await getMatch(id);
    if (!match) { error(res, 404, "match_not_found", "Match not found."); return; }
    const row = await getUserPrediction(id, match.cycle, innings, over, user.id);
    res.json({ prediction: row ? { bucket: row.bucket, innings: row.innings, over: row.over, points: row.points, scored: row.scored } : null });
  }));

  app.get("/api/matches/:id/leaderboard", asyncRoute(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id || !await getMatch(id)) { error(res, 404, "match_not_found", "Match not found."); return; }
    res.json(await getLeaderboard(id));
  }));

  app.get("/api/matches/:id/chat", asyncRoute(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id || !await getMatch(id)) { error(res, 404, "match_not_found", "Match not found."); return; }
    res.json({ messages: await getRecentChat(id) });
  }));

  app.post("/api/matches/:id/chat", asyncRoute(async (req, res) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const id = parseId(req.params.id);
    const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (!id || text.length < 1 || text.length > 280) {
      error(res, 400, "invalid_request", "Message must contain 1–280 characters.");
      return;
    }
    if (!await getMatch(id)) { error(res, 404, "match_not_found", "Match not found."); return; }
    if (!takeChatToken(user.id)) {
      error(res, 429, "rate_limited", "Please wait a few seconds before sending another message.");
      return;
    }
    const moderation = await moderateChat(text);
    if (moderation.blocked) { error(res, 422, "moderation_blocked", moderation.reason || "Message blocked by moderation."); return; }
    const message = await saveChat({ matchId: id, userId: user.id, userName: user.name, text });
    hub.broadcastChat(message);
    res.status(201).json({ message });
  }));

  app.post("/api/matches/:id/ask", asyncRoute(async (req, res) => {
    const id = parseId(req.params.id);
    const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
    if (!id || question.length < 3 || question.length > 500) {
      error(res, 400, "invalid_request", "Question must contain 3–500 characters.");
      return;
    }
    const facts = await getMatchFacts(id);
    if (!facts) { error(res, 404, "match_not_found", "Match not found."); return; }
    res.json({ answer: await answerFromFacts(question, facts as unknown as Record<string, unknown>) });
  }));

  app.get("/api/integrations/status", asyncRoute(async (_req, res) => {
    const demoMode = isDemoDataEnabled();
    const { getDb } = await import("../db");
    const { favouritePlayers } = await import("../../drizzle/schema");
    const { sql } = await import("drizzle-orm");
    let savedPlayersCount = 0;
    try {
      const db = await getDb();
      if (db) {
        const [row] = await db.select({ count: sql<number>`count(distinct ${favouritePlayers.playerId})` }).from(favouritePlayers);
        savedPlayersCount = Number(row?.count || 0);
      }
    } catch {
      savedPlayersCount = 0;
    }
    const providerDiag = getCombinedProviderDiagnostics();
    const sportScoreDiag = getSportScoreDiagnostics();
    res.json({
      database: true,
      demoMode,
      demoSimulator: demoMode,
      cricketData: isCricketDataConfigured(),
      sportScore: isSportScoreEnabled(),
      activeProvider: providerDiag.activeProvider,
      sportScoreAttribution: sportScoreDiag.attribution,
      gemini: isGeminiConfigured(),
      geminiModel: isGeminiConfigured() ? (process.env.GEMINI_MODEL || "gemini-3.5-flash-lite") : null,
      manusAi: Boolean(process.env.MANUS_API_URL && process.env.MANUS_API_KEY),
      playersCount: Math.max(savedPlayersCount, getKnownPlayersCount()),
    });
  }));

  app.get("/api/matches/:id/analytics", asyncRoute(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) { error(res, 400, "invalid_request", "Invalid match id."); return; }
    if (id === "demo" && !isDemoDataEnabled()) {
      error(res, 404, "demo_disabled", "Demo data mode is disabled (USE_DEMO_DATA=false).");
      return;
    }
    const rawCycle = req.query.cycle;
    const cycleFilter = rawCycle === "all"
      ? "all"
      : (typeof rawCycle === "string" && /^\d+$/.test(rawCycle) ? Number(rawCycle) : undefined);
    const analytics = await getMatchAnalytics(id, cycleFilter);
    if (!analytics) { error(res, 404, "match_not_found", "Match not found."); return; }
    res.json(analytics);
  }));

  app.post("/api/matches/:id/ai-chat", asyncRoute(async (req, res) => {
    const id = parseId(req.params.id);
    const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
    if (!id || question.length < 2 || question.length > 500) {
      error(res, 400, "invalid_request", "Question must contain 2–500 characters.");
      return;
    }
    const analytics = await getMatchAnalytics(id);
    if (!analytics) { error(res, 404, "match_not_found", "Match not found."); return; }
    const topBat = analytics.batting[0]
      ? { batter: analytics.batting[0].batter, runs: analytics.batting[0].runs, balls: analytics.batting[0].balls, sr: analytics.batting[0].sr }
      : null;
    const topBowl = analytics.bowling[0]
      ? { bowler: analytics.bowling[0].bowler, wickets: analytics.bowling[0].wickets, runs: analytics.bowling[0].runs, econ: analytics.bowling[0].econ }
      : null;
    const reply = await askGeminiMatchAssistant(question, {
      homeTeam: analytics.match.homeTeam,
      awayTeam: analytics.match.awayTeam,
      homeAbbr: analytics.match.homeAbbr,
      awayAbbr: analytics.match.awayAbbr,
      status: analytics.match.status,
      innings: analytics.match.innings,
      cycle: analytics.match.cycle,
      runs: analytics.match.runs,
      wickets: analytics.match.wickets,
      overs: analytics.match.overs,
      oversLimit: analytics.match.oversLimit,
      runRate: analytics.match.runRate,
      targetRuns: analytics.match.targetRuns,
      requiredRuns: analytics.match.requiredRuns,
      ballsRemaining: analytics.match.ballsRemaining,
      striker: analytics.match.striker,
      nonStriker: analytics.match.nonStriker,
      bowler: analytics.match.bowler,
      topScorer: topBat,
      topWicketTaker: topBowl,
      recentBalls: analytics.recentBalls,
      battingCount: analytics.batting.length,
      boundaries: { fours: analytics.breakdown.fours, sixes: analytics.breakdown.sixes },
    });
    res.json(reply);
  }));

  app.get("/api/cricketdata/diagnostics", asyncRoute(async (_req, res) => {
    res.json(getCombinedProviderDiagnostics());
  }));

  app.get("/api/cricketdata/matches", asyncRoute(async (req, res) => {
    const force = req.query.refresh === "1";
    res.json(await fetchCricketMatches({ force }));
  }));

  app.get("/api/cricketdata/live", asyncRoute(async (_req, res) => {
    const data = await fetchCricketMatches();
    res.json({
      configured: data.configured,
      fetchedAt: data.fetchedAt,
      lastSuccessAt: data.lastSuccessAt,
      connectionStatus: data.connectionStatus,
      activeProvider: data.activeProvider,
      providerLabel: data.providerLabel,
      attribution: data.attribution ?? null,
      ...(data.fallbackReason ? { fallbackReason: data.fallbackReason } : {}),
      stale: Boolean(data.stale),
      matches: data.live,
      ...(data.retryAfterSeconds ? { retryAfterSeconds: data.retryAfterSeconds } : {}),
      ...(data.errorKind ? { errorKind: data.errorKind } : {}),
      ...(data.error ? { error: data.error } : {}),
    });
  }));

  app.get("/api/cricketdata/upcoming", asyncRoute(async (_req, res) => {
    const data = await fetchCricketMatches();
    res.json({
      configured: data.configured,
      fetchedAt: data.fetchedAt,
      lastSuccessAt: data.lastSuccessAt,
      connectionStatus: data.connectionStatus,
      activeProvider: data.activeProvider,
      providerLabel: data.providerLabel,
      attribution: data.attribution ?? null,
      ...(data.fallbackReason ? { fallbackReason: data.fallbackReason } : {}),
      stale: Boolean(data.stale),
      matches: data.upcoming,
      ...(data.retryAfterSeconds ? { retryAfterSeconds: data.retryAfterSeconds } : {}),
      ...(data.errorKind ? { errorKind: data.errorKind } : {}),
      ...(data.error ? { error: data.error } : {}),
    });
  }));

  app.get("/api/cricketdata/results", asyncRoute(async (_req, res) => {
    const data = await fetchCricketMatches();
    res.json({
      configured: data.configured,
      fetchedAt: data.fetchedAt,
      lastSuccessAt: data.lastSuccessAt,
      connectionStatus: data.connectionStatus,
      activeProvider: data.activeProvider,
      providerLabel: data.providerLabel,
      attribution: data.attribution ?? null,
      ...(data.fallbackReason ? { fallbackReason: data.fallbackReason } : {}),
      stale: Boolean(data.stale),
      matches: data.completed,
      ...(data.retryAfterSeconds ? { retryAfterSeconds: data.retryAfterSeconds } : {}),
      ...(data.errorKind ? { errorKind: data.errorKind } : {}),
      ...(data.error ? { error: data.error } : {}),
    });
  }));

  async function handleCricketDataAiChat(req: Request, res: Response, externalId: string | null) {
    const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
    if (externalId && !/^[a-zA-Z0-9-]{4,140}$/.test(externalId)) {
      error(res, 400, "invalid_request", "Invalid match id.");
      return;
    }
    if (question.length < 2 || question.length > 500) {
      error(res, 400, "invalid_request", "Question must contain 2–500 characters.");
      return;
    }

    const matchesPayload = await fetchCricketMatches();
    const allMatches = [...matchesPayload.live, ...matchesPayload.upcoming, ...matchesPayload.completed];
    const selected = externalId ? (allMatches.find((m) => m.id === externalId) || null) : null;

    // 1. Identify user intent BEFORE choosing match context
    const intent = detectQueryIntent(question, allMatches, selected);

    // 2. If asking about another match, specific team(s), upcoming/completed/live category → search all CricketData matches
    if (intent.kind === "match_search") {
      if (!matchesPayload.configured) {
        res.json({
          headline: "CricketData API is not configured.",
          bullets: ["Add CRICKETDATA_API_KEY in server .env to search official live, upcoming, and completed matches."],
          answer: "CricketData API is not configured.",
          provider: "scorecard-facts",
          timestamp: new Date().toISOString(),
          matchedMatches: [],
        });
        return;
      }
      const found = searchMatchesByIntent(allMatches, intent);
      const options = found.map(formatMatchOption);
      res.json(await askGeminiMatchSearchAssistant(question, options, intent.label, intent.category));
      return;
    }

    // 3. Otherwise answer strictly using the currently selected match context
    if (!selected) {
      res.status(404).json({
        headline: "Live data is unavailable for this match.",
        bullets: [
          "The requested match could not be found in the current CricketData API response.",
          "No unrelated match data is used as a fallback.",
        ],
        answer: "Live data is unavailable for the selected match.",
        provider: "scorecard-facts",
        timestamp: new Date().toISOString(),
        matchedMatches: [],
      });
      return;
    }

    // Load cached/live scorecard player stats only when match has started (never spam upcoming matches)
    const details = selected.state !== "upcoming"
      ? await fetchCricketMatchDetails(selected.id).catch(() => null)
      : null;

    const innings = (selected.teamSummaries?.length
      ? selected.teamSummaries
      : selected.score.map((s, idx) => ({
          name: s.inning.replace(/\s+Inning.*$/i, "").trim(),
          inningsOrder: (idx === 0 ? 1 : 2) as 1 | 2,
          score: { r: s.r, w: s.w, o: s.o, oversFormatted: String(s.o) },
        }))
    ).map((ts) => {
      const legalBalls = ts.score ? oversToLegalBalls(ts.score.oversFormatted || ts.score.o) : 0;
      const runRate = ts.score && legalBalls > 0 ? Number(((ts.score.r * 6) / legalBalls).toFixed(2)) : null;
      return {
        teamName: ts.name,
        inningsOrder: ts.inningsOrder,
        runs: ts.score ? ts.score.r : null,
        wickets: ts.score ? ts.score.w : null,
        overs: ts.score ? ts.score.oversFormatted : null,
        legalBalls,
        runRate,
      };
    });

    const topBatters = (details?.innings || [])
      .flatMap((inn) => inn.batting.map((b) => ({ batter: b.batter, team: inn.teamName, runs: b.runs, balls: b.balls, sr: b.sr })))
      .sort((a, b) => b.runs - a.runs)
      .slice(0, 5);
    const topBowlers = (details?.innings || [])
      .flatMap((inn) => inn.bowling.map((bw) => ({ bowler: bw.bowler, team: inn.teamName, wickets: bw.wickets, runs: bw.runs, overs: bw.overs, econ: bw.economy })))
      .sort((a, b) => b.wickets - a.wickets || a.econ - b.econ)
      .slice(0, 5);

    const bowlingTeam = selected.currentlyBattingTeam
      ? selected.teams.find((t) => t.toLowerCase() !== selected.currentlyBattingTeam!.toLowerCase()) || null
      : null;

    const ctx: ExternalMatchAiContext = {
      matchId: selected.id,
      name: selected.name,
      state: selected.state,
      statusText: selected.statusText,
      venue: details?.info.venue && details.info.venue !== "Data unavailable" ? details.info.venue : selected.venue,
      date: details?.info.date && details.info.date !== "Data unavailable" ? details.info.date : selected.date,
      toss: details?.info.toss || selected.toss || null,
      battingFirstTeam: selected.battingFirstTeam,
      currentlyBattingTeam: selected.currentlyBattingTeam,
      bowlingTeam,
      innings,
      chase: selected.chase,
      topBatters,
      topBowlers,
      dataAvailable: matchesPayload.configured && innings.some((i) => i.runs !== null),
    };

    res.json(await askGeminiExternalMatchAssistant(question, ctx));
  }

  app.post("/api/cricketdata/ai-chat", asyncRoute(async (req, res) => {
    const extId = typeof req.body?.selectedMatchId === "string" && req.body.selectedMatchId.trim() ? req.body.selectedMatchId.trim() : null;
    await handleCricketDataAiChat(req, res, extId);
  }));

  app.post("/api/cricketdata/matches/:externalId/ai-chat", asyncRoute(async (req, res) => {
    await handleCricketDataAiChat(req, res, String(req.params.externalId || "").trim());
  }));

  app.get("/api/cricketdata/matches/:externalId/details", asyncRoute(async (req, res) => {
    const externalId = String(req.params.externalId || "").trim();
    if (!/^[a-zA-Z0-9-]{4,140}$/.test(externalId)) {
      error(res, 400, "invalid_request", "Invalid external match id.");
      return;
    }
    try {
      res.json(await fetchCricketMatchDetails(externalId));
    } catch (err) {
      error(res, 502, "cricketdata_error", err instanceof Error ? err.message : "Could not load match details.");
    }
  }));

  app.post("/api/matches/predict", asyncRoute(async (req, res) => {
    const { teamA, teamB, scoreSummary, statusText } = req.body || {};
    if (typeof teamA !== "string" || typeof teamB !== "string" || !teamA.trim() || !teamB.trim()) {
      error(res, 400, "invalid_request", "Both team names are required.");
      return;
    }
    res.json(await predictMatchWinProbability({
      teamA: teamA.trim().slice(0, 80),
      teamB: teamB.trim().slice(0, 80),
      scoreSummary: typeof scoreSummary === "string" ? scoreSummary.slice(0, 300) : "",
      statusText: typeof statusText === "string" ? statusText.slice(0, 200) : "",
    }));
  }));

  app.get("/api/cricketdata/matches/:externalId/scorecard", asyncRoute(async (req, res) => {
    const externalId = String(req.params.externalId || "").trim();
    if (!/^[a-zA-Z0-9-]{4,140}$/.test(externalId)) {
      error(res, 400, "invalid_request", "Invalid external match id.");
      return;
    }
    try {
      res.json(await fetchCricketMatchScorecard(externalId));
    } catch (err) {
      error(res, 502, "cricketdata_error", err instanceof Error ? err.message : "Could not load external scorecard.");
    }
  }));

  app.get("/api/cricketdata/matches/:externalId/squad", asyncRoute(async (req, res) => {
    const externalId = String(req.params.externalId || "").trim();
    if (!/^[a-zA-Z0-9-]{4,140}$/.test(externalId)) {
      error(res, 400, "invalid_request", "Invalid external match id.");
      return;
    }
    try {
      res.json(await fetchCricketMatchSquad(externalId));
    } catch (err) {
      error(res, 502, "cricketdata_error", err instanceof Error ? err.message : "Could not load external squad.");
    }
  }));

  app.get("/api/cricketdata/players", asyncRoute(async (req, res) => {
    const q = String(req.query.q || "").trim();
    if (q.length < 2 || q.length > 80) {
      error(res, 400, "invalid_request", "Search query must be 2–80 characters.");
      return;
    }
    res.json(await fetchCricketDataPlayers(q));
  }));

  app.get("/api/cricketdata/players/:playerId", asyncRoute(async (req, res) => {
    const playerId = String(req.params.playerId || "").trim();
    if (!/^[a-zA-Z0-9-]{4,64}$/.test(playerId)) {
      error(res, 400, "invalid_request", "Invalid player id.");
      return;
    }
    const profile = await fetchCricketDataPlayerInfo(playerId);
    if (!profile) {
      error(res, 404, "player_not_found", "Player profile not found.");
      return;
    }
    res.json(profile);
  }));

  app.get("/api/players/favourites", asyncRoute(async (req, res) => {
    const user = await requireUser(req, res);
    if (!user) return;
    res.json({ players: await listFavouritePlayers(user.id) });
  }));

  app.post("/api/players/favourites", asyncRoute(async (req, res) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const { playerId, playerName, country, role, playerImg } = req.body || {};
    if (typeof playerId !== "string" || !/^[a-zA-Z0-9-]{4,64}$/.test(playerId) || typeof playerName !== "string" || !playerName.trim()) {
      error(res, 400, "invalid_request", "Valid playerId and playerName are required.");
      return;
    }
    const players = await addFavouritePlayer({
      userId: user.id,
      playerId,
      playerName: playerName.trim().slice(0, 120),
      country: typeof country === "string" ? country.trim().slice(0, 80) : null,
      role: typeof role === "string" ? role.trim().slice(0, 80) : null,
      playerImg: typeof playerImg === "string" ? playerImg.trim().slice(0, 500) : null,
    });
    res.status(201).json({ players });
  }));

  app.delete("/api/players/favourites/:playerId", asyncRoute(async (req, res) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const playerId = String(req.params.playerId || "").trim();
    if (!/^[a-zA-Z0-9-]{4,64}$/.test(playerId)) {
      error(res, 400, "invalid_request", "Invalid player id.");
      return;
    }
    res.json({ players: await removeFavouritePlayer(user.id, playerId) });
  }));

  app.post("/api/matches/:id/simulate", asyncRoute(async (req, res) => {
    const user = await requireUser(req, res);
    if (!user) return;
    if (user.role !== "admin") { error(res, 403, "forbidden", "Admin access is required."); return; }
    if (!isDemoDataEnabled()) { error(res, 404, "demo_disabled", "Demo simulator is disabled (USE_DEMO_DATA=false)."); return; }
    const id = parseId(req.params.id);
    if (id !== "demo") { error(res, 404, "match_not_found", "Only the demo match can be controlled."); return; }
    const action = req.body?.action;
    if (action === "pause") {
      res.json({ success: true, ...setSimulatorPaused(true) });
      return;
    }
    if (action === "step") {
      await stepSimulator(simulatorCallbacks);
      res.json({ success: true, stepped: true });
      return;
    }
    setSimulatorPaused(false);
    res.json({ success: true, paused: false });
  }));

  app.use("/api", (err: unknown, _req: Request, res: Response, _next: Next) => {
    console.error("[Krikbuzz] API handler error", err instanceof Error ? err.message : "unknown");
    if (!res.headersSent) error(res, 500, "internal_error", "The request could not be completed. Please retry.");
  });
}

export async function bootstrapKrikbuzz() {
  await ensureDevelopmentAdmin();
}
