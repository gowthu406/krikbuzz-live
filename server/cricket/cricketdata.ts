import axios from "axios";
import fs from "node:fs";
import path from "node:path";

const DEFAULT_BASE_URL = "https://api.cricapi.com/v1";
const DEFAULT_CACHE_TTL_MS = 10 * 60_000; // 10 minutes to respect free-tier limits
const DEFAULT_DETAILS_TTL_MS = 5 * 60_000;
const DEFAULT_AUTH_COOLDOWN_MS = 60 * 60_000; // 1h on invalid key
const DEFAULT_SERVER_COOLDOWN_MS = 60_000; // 1m on 5xx / timeout
const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 15 * 60_000; // 15m default if provider blocks without duration
const SNAPSHOT_FILE = path.resolve(process.cwd(), "tmp", "cricketdata-snapshot.json");

export type CricketDataErrorKind = "rate_limit" | "auth_error" | "server_error" | "network_error" | "unknown";

export type MappedTeamSummary = {
  name: string;
  shortname: string;
  img?: string;
  inningsOrder: 1 | 2 | null;
  score: { r: number; w: number; o: number; oversFormatted: string } | null;
};

export type MatchChaseInfo = {
  battingFirstTeam: string;
  chasingTeam: string;
  targetRuns: number;
  runsRemaining: number;
  ballsRemaining: number;
  oversRemaining: string;
  requiredRunRate: number | null;
  oversLimit: number;
};

export type CricketProviderName = "cricketdata" | "sportscore" | "none";

export type ProviderAttribution = {
  label: string;
  url: string;
};

export type ExternalMatchSummary = {
  id: string;
  source: "cricketdata" | "sportscore";
  name: string;
  tournament: string;
  group: string | null;
  matchType: string;
  statusText: string;
  venue: string;
  date: string;
  dateTimeGMT: string;
  teams: string[];
  teamInfo: Array<{ name: string; shortname: string; img?: string }>;
  score: Array<{ r: number; w: number; o: number; inning: string }>;
  teamSummaries: MappedTeamSummary[];
  battingFirstTeam: string | null;
  currentlyBattingTeam: string | null;
  chase: MatchChaseInfo | null;
  state: "live" | "upcoming" | "completed";
  seriesId?: string;
  toss?: string | null;
};

export type NormalizedBattingRow = {
  batter: string;
  dismissal: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  sr: number;
};

export type NormalizedBowlingRow = {
  bowler: string;
  overs: string;
  maidens: number;
  runs: number;
  wickets: number;
  economy: number;
};

export type NormalizedInning = {
  inning: string;
  teamName: string;
  runs: number | null;
  wickets: number | null;
  overs: string | null;
  runRate: number | null;
  batting: NormalizedBattingRow[];
  bowling: NormalizedBowlingRow[];
  extras: {
    total: number;
    b: number;
    lb: number;
    w: number;
    nb: number;
    p: number;
  } | null;
  fallOfWickets: string[];
  partnerships: Array<{ batters: string; runs: number; balls: number | null }>;
};

export type NormalizedRecentOver = {
  over: number;
  teamLabel: string;
  balls: Array<{ label: string; tone: "boundary" | "wicket" | "extra" | "dot" | "run" }>;
};

export type NormalizedSquadTeam = {
  teamName: string;
  shortname: string;
  img?: string;
  players: Array<{ id: string; name: string; role: string; battingStyle?: string; bowlingStyle?: string }>;
};

export type NormalizedMatchDetails = {
  configured: boolean;
  stale: boolean;
  fetchedAt: string;
  lastSuccessAt: string | null;
  source?: "cricketdata" | "sportscore";
  providerLabel?: string;
  attribution?: ProviderAttribution | null;
  error?: string;
  errorKind?: CricketDataErrorKind;
  retryAfterSeconds?: number;
  info: {
    tournament: string;
    group: string | null;
    venue: string;
    date: string;
    toss: string | null;
    statusText: string;
  };
  innings: NormalizedInning[];
  recentOvers: NormalizedRecentOver[];
  commentary: Array<{ over: string; text: string; tone: "boundary" | "wicket" | "extra" | "dot" | "run" }>;
  squads: NormalizedSquadTeam[];
};

export type MatchesResult = {
  configured: boolean;
  fetchedAt: string;
  lastSuccessAt: string | null;
  connectionStatus: "connected" | "rate_limited" | "auth_error" | "degraded" | "unconfigured";
  activeProvider?: CricketProviderName;
  providerLabel?: string;
  attribution?: ProviderAttribution | null;
  fallbackReason?: string;
  primaryStatus?: {
    provider: "cricketdata";
    connectionStatus: "connected" | "rate_limited" | "auth_error" | "degraded" | "unconfigured";
    lastSuccessAt: string | null;
    errorKind?: CricketDataErrorKind;
    retryAfterSeconds?: number;
    error?: string;
  };
  stale?: boolean;
  retryAfterSeconds?: number;
  errorKind?: CricketDataErrorKind;
  error?: string;
  live: ExternalMatchSummary[];
  upcoming: ExternalMatchSummary[];
  completed: ExternalMatchSummary[];
};

type CacheEntry<T> = { value: T; expiresAt: number };
type CircuitState = {
  openUntil: number;
  errorKind: CricketDataErrorKind;
  reason: string;
  lastHttpStatus: number | null;
  recordedAt: string;
};

class ClassifiedApiError extends Error {
  constructor(
    message: string,
    public readonly kind: CricketDataErrorKind,
    public readonly httpStatus: number | null = null,
    public readonly cooldownMs: number = DEFAULT_SERVER_COOLDOWN_MS,
  ) {
    super(message);
    this.name = "ClassifiedApiError";
  }
}

const cache = new Map<string, CacheEntry<unknown>>();
const staleCache = new Map<string, unknown>();
const inFlight = new Map<string, Promise<unknown>>();
let circuit: CircuitState | null = null;
let lastSuccessAt: string | null = null;
let totalUpstreamRequests = 0;

function readEnvMs(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw >= 5_000 ? Math.floor(raw) : fallback;
}

function getConfig() {
  const apiKey = (process.env.CRICKETDATA_API_KEY || "").trim();
  const baseUrl = (process.env.CRICKETDATA_API_URL || DEFAULT_BASE_URL).trim().replace(/\/$/, "");
  const cacheTtlMs = readEnvMs("CRICKETDATA_CACHE_TTL_MS", DEFAULT_CACHE_TTL_MS);
  const detailsTtlMs = readEnvMs("CRICKETDATA_DETAILS_TTL_MS", DEFAULT_DETAILS_TTL_MS);
  const rateLimitCooldownMs = readEnvMs("CRICKETDATA_COOLDOWN_MS", DEFAULT_RATE_LIMIT_COOLDOWN_MS);
  const serverCooldownMs = readEnvMs("CRICKETDATA_SERVER_COOLDOWN_MS", DEFAULT_SERVER_COOLDOWN_MS);
  return { apiKey, baseUrl, cacheTtlMs, detailsTtlMs, rateLimitCooldownMs, serverCooldownMs };
}

export function isCricketDataConfigured() {
  return Boolean(getConfig().apiKey);
}

export function redactApiKey(message: string) {
  const { apiKey } = getConfig();
  let safe = message.replace(/apikey=[^&\s]+/gi, "apikey=[REDACTED]");
  if (apiKey) safe = safe.replaceAll(apiKey, "[REDACTED]");
  return safe;
}

export function classifyProviderError(reason: string, httpStatus: number | null): { kind: CricketDataErrorKind; cooldownMs: number; friendly: string } {
  const { rateLimitCooldownMs, serverCooldownMs } = getConfig();
  const text = reason.toLowerCase();

  // Check for CricketData's explicit minute block message (e.g., "Blocked for 15 minutes")
  const blockedMinutes = text.match(/blocked\s+for\s+(\d+)\s*min/);
  if (blockedMinutes) {
    const mins = Math.max(1, Number(blockedMinutes[1]));
    const configuredMs = process.env.CRICKETDATA_COOLDOWN_MS ? rateLimitCooldownMs : mins * 60_000;
    return {
      kind: "rate_limit",
      cooldownMs: configuredMs,
      friendly: `CricketData temporarily blocked requests for ${mins} minute${mins === 1 ? "" : "s"} due to provider rate limits. Requests are paused automatically until the cooldown expires.`,
    };
  }

  if (httpStatus === 429 || /hits.*exceed|rate\s*limit|too many requests|quota|limit reached/.test(text)) {
    return {
      kind: "rate_limit",
      cooldownMs: rateLimitCooldownMs,
      friendly: "CricketData API daily hit limit or rate limit reached. Automatic requests are paused to avoid triggering a longer block.",
    };
  }

  if (httpStatus === 401 || httpStatus === 403 || /invalid\s*api\s*key|unauthoriz|missing\s*api\s*key|forbidden/.test(text)) {
    return {
      kind: "auth_error",
      cooldownMs: DEFAULT_AUTH_COOLDOWN_MS,
      friendly: "CricketData API authentication failed. Verify CRICKETDATA_API_KEY in the server .env file.",
    };
  }

  if (httpStatus !== null && httpStatus >= 500) {
    return {
      kind: "server_error",
      cooldownMs: serverCooldownMs,
      friendly: `CricketData API returned server error HTTP ${httpStatus}. Will retry after a short delay.`,
    };
  }

  if (/timeout|econnreset|enotfound|etimedout|network/.test(text)) {
    return {
      kind: "network_error",
      cooldownMs: serverCooldownMs,
      friendly: "Could not reach CricketData API due to a network timeout. Will retry after a short delay.",
    };
  }

  return {
    kind: "unknown",
    cooldownMs: serverCooldownMs,
    friendly: redactApiKey(reason || "CricketData API request failed."),
  };
}

function getActiveCircuit(): CircuitState | null {
  if (!circuit) return null;
  if (Date.now() >= circuit.openUntil) {
    circuit = null;
    return null;
  }
  return circuit;
}

function recordCircuitOpen(kind: CricketDataErrorKind, reason: string, httpStatus: number | null, cooldownMs: number) {
  circuit = {
    openUntil: Date.now() + cooldownMs,
    errorKind: kind,
    reason: redactApiKey(reason),
    lastHttpStatus: httpStatus,
    recordedAt: new Date().toISOString(),
  };
}

function clearCircuit() {
  circuit = null;
}

function readCache<T>(key: string): T | null {
  const entry = cache.get(key);
  if (!entry || Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.value as T;
}

function writeCache<T>(key: string, value: T, ttlMs: number) {
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
  staleCache.set(key, value);
}

function hydrateMatchSummary(m: ExternalMatchSummary): ExternalMatchSummary {
  const mapped = resolveMatchInningsMapping(m.teams, m.teamInfo, m.score, m.matchType, m.statusText, m.state);
  return {
    ...m,
    score: mapped.score,
    teamSummaries: mapped.teamSummaries,
    battingFirstTeam: mapped.battingFirstTeam,
    currentlyBattingTeam: mapped.currentlyBattingTeam,
    chase: mapped.chase,
  };
}

function loadDiskSnapshot() {
  try {
    if (!fs.existsSync(SNAPSHOT_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(SNAPSHOT_FILE, "utf8")) as {
      matches?: MatchesResult;
      lastSuccessAt?: string | null;
    };
    if (raw.matches && (raw.matches.live.length || raw.matches.upcoming.length || raw.matches.completed.length)) {
      const upgraded: MatchesResult = {
        ...raw.matches,
        live: raw.matches.live.map(hydrateMatchSummary),
        upcoming: raw.matches.upcoming.map(hydrateMatchSummary),
        completed: raw.matches.completed.map(hydrateMatchSummary),
      };
      staleCache.set("combinedMatches", upgraded);
      lastSuccessAt = raw.lastSuccessAt || raw.matches.lastSuccessAt || null;
    }
  } catch {
    /* Snapshot is optional */
  }
}

function saveDiskSnapshot(result: MatchesResult) {
  try {
    const dir = path.dirname(SNAPSHOT_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(SNAPSHOT_FILE, JSON.stringify({ matches: result, lastSuccessAt }), "utf8");
  } catch {
    /* Snapshot is optional */
  }
}

// Hydrate stale snapshot once on module load so server restarts keep last real matches
loadDiskSnapshot();

function parseTournamentAndGroup(name: string): { tournament: string; group: string | null } {
  const parts = name.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length <= 1) return { tournament: "Cricket Match", group: null };
  const rest = parts.slice(1);
  const groupPart = rest.find((p) => /group\s+[a-z0-9]+|pool\s+[a-z0-9]+/i.test(p)) || null;
  const tournament = rest.filter((p) => p !== groupPart).join(", ") || rest.join(", ");
  return { tournament, group: groupPart };
}

export function classifyMatchState(match: Record<string, unknown>): "live" | "upcoming" | "completed" {
  const status = String(match.status || "").toLowerCase();
  if (match.matchEnded === true) return "completed";
  if (/won|tied|no result|abandoned|drawn|complete|ended/.test(status)) return "completed";
  if (/match starts at|starts at|scheduled|not started/.test(status)) return "upcoming";
  if (/live|in progress|stumps|lunch|tea|innings break|opt to|elected to|need/.test(status)) return "live";
  if (match.matchStarted === true) return "live";
  return "upcoming";
}

function normalizeTeamLabel(name: string) {
  const clean = name.trim();
  if (/^tbc$/i.test(clean) || /^tbd$/i.test(clean)) return "TBC";
  return clean;
}

export function oversToLegalBalls(overs: number | string): number {
  const str = String(overs ?? "0").trim();
  const [wholeRaw, ballsRaw] = str.split(".");
  const whole = Math.max(0, Number.parseInt(wholeRaw || "0", 10) || 0);
  const rem = Math.max(0, Math.min(5, Number.parseInt((ballsRaw || "0").slice(0, 1), 10) || 0));
  return whole * 6 + rem;
}

export function legalBallsToOvers(legalBalls: number): string {
  const safe = Math.max(0, Math.floor(legalBalls));
  return `${Math.floor(safe / 6)}.${safe % 6}`;
}

export function inferOversLimit(matchType: string, statusText: string): number {
  const reduced = statusText.match(/reduced\s+to\s+(\d+)\s*overs?/i);
  if (reduced) return Math.max(1, Number(reduced[1]));
  const type = matchType.toUpperCase();
  if (type === "ODI" || type === "LISTA") return 50;
  if (type === "TEST" || type === "FC") return 90;
  return 20;
}

function stripInningSuffix(rawInning: string): string {
  return rawInning
    .replace(/\s+innings?\s*\d*\s*$/i, "")
    .trim();
}

export function matchInningToTeam(
  rawInning: string,
  teams: string[],
  alreadyAssigned: Set<string>,
): string | null {
  const cleaned = stripInningSuffix(rawInning).toLowerCase();
  if (!cleaned || teams.length === 0) return null;

  // 1. Exact case-insensitive match against team list (handles "uzbekistan Inning 1")
  const exact = teams.find((t) => t.toLowerCase() === cleaned);
  if (exact) return exact;

  // 2. Primary token before comma (handles messy CricketData "Thailand,Uzbekistan Inning 1")
  const primaryToken = cleaned.split(",")[0].trim();
  if (primaryToken) {
    const byPrimary = teams.find((t) => t.toLowerCase() === primaryToken);
    if (byPrimary && !alreadyAssigned.has(byPrimary.toLowerCase())) return byPrimary;
    const byPrimaryLoose = teams.find((t) => t.toLowerCase().includes(primaryToken) || primaryToken.includes(t.toLowerCase()));
    if (byPrimaryLoose && !alreadyAssigned.has(byPrimaryLoose.toLowerCase())) return byPrimaryLoose;
  }

  // 3. Match any unassigned team contained in the inning string
  const unassigned = teams.filter((t) => !alreadyAssigned.has(t.toLowerCase()));
  const byContains = unassigned.find((t) => cleaned.includes(t.toLowerCase()));
  if (byContains) return byContains;

  // 4. Fallback to first unassigned team (preserves deterministic order for malformed provider strings)
  return unassigned[0] || teams.find((t) => t.toLowerCase() === primaryToken) || null;
}

export function resolveMatchInningsMapping(
  teams: string[],
  teamInfo: Array<{ name: string; shortname: string; img?: string }>,
  rawScores: Array<{ r: number; w: number; o: number; inning: string }>,
  matchType: string,
  statusText: string,
  state: "live" | "upcoming" | "completed",
): {
  score: Array<{ r: number; w: number; o: number; inning: string }>;
  teamSummaries: MappedTeamSummary[];
  battingFirstTeam: string | null;
  currentlyBattingTeam: string | null;
  chase: MatchChaseInfo | null;
} {
  const assigned = new Set<string>();
  const scoreByTeam = new Map<string, { order: 1 | 2; r: number; w: number; o: number; oversFormatted: string; cleanInning: string }>();
  const cleanScores: Array<{ r: number; w: number; o: number; inning: string }> = [];
  let battingFirstTeam: string | null = null;
  let lastBattingTeam: string | null = null;

  rawScores.slice(0, 2).forEach((s, idx) => {
    const order: 1 | 2 = idx === 0 ? 1 : 2;
    const matchedTeam = matchInningToTeam(s.inning, teams, assigned);
    const label = matchedTeam || stripInningSuffix(s.inning) || `Team ${order}`;
    if (matchedTeam) assigned.add(matchedTeam.toLowerCase());
    if (order === 1) battingFirstTeam = label;
    lastBattingTeam = label;
    const oversFormatted = legalBallsToOvers(oversToLegalBalls(s.o));
    const cleanInning = `${label} Inning ${order}`;
    cleanScores.push({ r: s.r, w: s.w, o: s.o, inning: cleanInning });
    scoreByTeam.set(label.toLowerCase(), {
      order,
      r: s.r,
      w: s.w,
      o: s.o,
      oversFormatted,
      cleanInning,
    });
  });

  // Ensure teamInfo metadata matches by team name (case-insensitive) rather than array index
  const findInfo = (teamName: string, fallbackIdx: number) =>
    teamInfo.find((ti) => ti.name.toLowerCase() === teamName.toLowerCase()) ||
    teamInfo[fallbackIdx];

  const baseTeams = teams.length >= 2
    ? teams
    : Array.from(new Set([...teams, ...Array.from(scoreByTeam.keys()).map((k) => {
        const entry = cleanScores.find((c) => c.inning.toLowerCase().startsWith(k));
        return entry ? stripInningSuffix(entry.inning) : k;
      })]));

  const teamSummaries: MappedTeamSummary[] = baseTeams.slice(0, 2).map((teamName, idx) => {
    const info = findInfo(teamName, idx);
    const entry = scoreByTeam.get(teamName.toLowerCase());
    return {
      name: teamName,
      shortname: info?.shortname ? (info.shortname.length > 5 && info.shortname.toLowerCase() === teamName.toLowerCase().slice(0, info.shortname.length) ? teamName.slice(0, 3).toUpperCase() : info.shortname.toUpperCase()) : teamName.slice(0, 3).toUpperCase(),
      img: info?.img,
      inningsOrder: entry?.order ?? null,
      score: entry ? { r: entry.r, w: entry.w, o: entry.o, oversFormatted: entry.oversFormatted } : null,
    };
  });

  // Keep batting-first team ordered first when displaying scoreboard pairs (1st inn left, 2nd inn right)
  teamSummaries.sort((a, b) => {
    const oa = a.inningsOrder ?? 3;
    const ob = b.inningsOrder ?? 3;
    return oa - ob;
  });

  // Calculate chase metrics when 2nd innings is underway in a live limited-overs match
  let chase: MatchChaseInfo | null = null;
  const firstTeamName = battingFirstTeam as string | null;
  const secondTeamName = lastBattingTeam as string | null;
  if (rawScores.length >= 2 && firstTeamName && secondTeamName && firstTeamName !== secondTeamName) {
    const firstEntry = scoreByTeam.get(firstTeamName.toLowerCase());
    const secondEntry = scoreByTeam.get(secondTeamName.toLowerCase());
    const oversLimit = inferOversLimit(matchType, statusText);
    if (firstEntry && secondEntry && (state === "live" || /need\s+\d+/i.test(statusText))) {
      const targetRuns = firstEntry.r + 1;
      const runsRemaining = Math.max(0, targetRuns - secondEntry.r);
      const totalLegalBalls = oversLimit * 6;
      const ballsBowled = oversToLegalBalls(secondEntry.o);
      const ballsRemaining = Math.max(0, totalLegalBalls - ballsBowled);
      const oversRemaining = legalBallsToOvers(ballsRemaining);
      const requiredRunRate = ballsRemaining > 0 && runsRemaining > 0
        ? Number(((runsRemaining * 6) / ballsRemaining).toFixed(2))
        : 0;
      chase = {
        battingFirstTeam: firstTeamName,
        chasingTeam: secondTeamName,
        targetRuns,
        runsRemaining,
        ballsRemaining,
        oversRemaining,
        requiredRunRate,
        oversLimit,
      };
    }
  }

  return {
    score: cleanScores,
    teamSummaries,
    battingFirstTeam,
    currentlyBattingTeam: state === "live" ? lastBattingTeam : null,
    chase,
  };
}

function normalizeMatch(raw: Record<string, unknown>): ExternalMatchSummary {
  const rawName = String(raw.name || (Array.isArray(raw.teams) ? raw.teams.join(" vs ") : "") || "Cricket Match");
  const name = rawName.replace(/\bTbc\b/g, "TBC");
  const { tournament, group } = parseTournamentAndGroup(name);
  const teams = Array.isArray(raw.teams) ? raw.teams.map((t) => normalizeTeamLabel(String(t))) : [];
  const teamInfo = Array.isArray(raw.teamInfo)
    ? raw.teamInfo.map((t) => {
        const obj = (t || {}) as Record<string, unknown>;
        const label = normalizeTeamLabel(String(obj.name || ""));
        return {
          name: label,
          shortname: normalizeTeamLabel(String(obj.shortname || label)).slice(0, 8),
          img: typeof obj.img === "string" ? obj.img : undefined,
        };
      })
    : [];
  const rawScore = Array.isArray(raw.score)
    ? raw.score.map((s) => {
        const obj = (s || {}) as Record<string, unknown>;
        return {
          r: Number(obj.r || 0),
          w: Number(obj.w || 0),
          o: Number(obj.o || 0),
          inning: String(obj.inning || ""),
        };
      })
    : [];

  const matchType = String(raw.matchType || "t20").toUpperCase();
  const statusText = String(raw.status || "");
  const state = classifyMatchState(raw);
  const mapped = resolveMatchInningsMapping(teams, teamInfo, rawScore, matchType, statusText, state);

  const tossWinner = typeof raw.tossWinner === "string" ? raw.tossWinner.trim() : "";
  const tossChoice = typeof raw.tossChoice === "string" ? raw.tossChoice.trim() : "";
  const toss = tossWinner ? `${tossWinner} won and elected to ${tossChoice || "bat"}` : null;

  return {
    id: String(raw.id || ""),
    source: "cricketdata",
    name,
    tournament,
    group,
    matchType,
    statusText,
    venue: String(raw.venue || "Venue TBA"),
    date: String(raw.date || ""),
    dateTimeGMT: String(raw.dateTimeGMT || ""),
    teams,
    teamInfo,
    score: mapped.score,
    teamSummaries: mapped.teamSummaries,
    battingFirstTeam: mapped.battingFirstTeam,
    currentlyBattingTeam: mapped.currentlyBattingTeam,
    chase: mapped.chase,
    state,
    seriesId: typeof raw.series_id === "string" ? raw.series_id : undefined,
    toss,
  };
}

async function requestCricApi<T>(endpoint: string, params: Record<string, string | number> = {}): Promise<T> {
  const { apiKey, baseUrl } = getConfig();
  if (!apiKey) {
    throw new ClassifiedApiError("CRICKETDATA_API_KEY is not configured", "auth_error", null, 0);
  }

  // Respect active provider block / circuit breaker without hammering upstream
  const activeCircuit = getActiveCircuit();
  if (activeCircuit) {
    const remainingMs = Math.max(1_000, activeCircuit.openUntil - Date.now());
    throw new ClassifiedApiError(activeCircuit.reason, activeCircuit.errorKind, activeCircuit.lastHttpStatus, remainingMs);
  }

  totalUpstreamRequests += 1;
  try {
    const response = await axios.get(`${baseUrl}/${endpoint}`, {
      params: { apikey: apiKey, ...params },
      timeout: 8_000,
    });
    const payload = response.data as { status?: string; reason?: string; data?: T };
    if (payload?.status && payload.status !== "success") {
      const rawReason = String(payload.reason || "CricketData API returned an unsuccessful status.");
      const classified = classifyProviderError(rawReason, response.status);
      // Only open circuit breaker on rate limits, auth failures, or server errors
      if (classified.kind === "rate_limit" || classified.kind === "auth_error") {
        recordCircuitOpen(classified.kind, classified.friendly, response.status, classified.cooldownMs);
      }
      throw new ClassifiedApiError(classified.friendly, classified.kind, response.status, classified.cooldownMs);
    }
    clearCircuit();
    return payload.data as T;
  } catch (err) {
    if (err instanceof ClassifiedApiError) throw err;
    const status = axios.isAxiosError(err) ? (err.response?.status ?? null) : null;
    const rawMsg = err instanceof Error ? err.message : "Network error";
    const classified = classifyProviderError(rawMsg, status);
    recordCircuitOpen(classified.kind, classified.friendly, status, classified.cooldownMs);
    throw new ClassifiedApiError(classified.friendly, classified.kind, status, classified.cooldownMs);
  }
}

function dedupe<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inFlight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = fn().finally(() => {
    inFlight.delete(key);
  });
  inFlight.set(key, promise);
  return promise;
}

function buildErrorMatchesResult(
  fetchedAt: string,
  err: ClassifiedApiError | { kind: CricketDataErrorKind; message: string; cooldownMs: number },
): MatchesResult {
  const kind = err.kind;
  const retryAfterSeconds = Math.max(1, Math.ceil(err.cooldownMs / 1000));
  const status: MatchesResult["connectionStatus"] =
    kind === "rate_limit" ? "rate_limited" : kind === "auth_error" ? "auth_error" : "degraded";
  const prev = staleCache.get("combinedMatches") as MatchesResult | undefined;

  if (prev && (prev.live.length || prev.upcoming.length || prev.completed.length)) {
    return {
      ...prev,
      configured: true,
      fetchedAt,
      lastSuccessAt: prev.lastSuccessAt || lastSuccessAt,
      connectionStatus: status,
      stale: true,
      errorKind: kind,
      retryAfterSeconds,
      error: redactApiKey(err.message),
    };
  }

  return {
    configured: true,
    fetchedAt,
    lastSuccessAt,
    connectionStatus: status,
    errorKind: kind,
    retryAfterSeconds,
    error: redactApiKey(err.message),
    live: [],
    upcoming: [],
    completed: [],
  };
}

export async function fetchCricketDataMatches(options: { force?: boolean } = {}): Promise<MatchesResult> {
  const fetchedAt = new Date().toISOString();
  if (!isCricketDataConfigured()) {
    return {
      configured: false,
      fetchedAt,
      lastSuccessAt: null,
      connectionStatus: "unconfigured",
      live: [],
      upcoming: [],
      completed: [],
    };
  }

  const { cacheTtlMs } = getConfig();
  const cacheKey = "combinedMatches";

  // Serve cached data when fresh (even on force refresh if provider circuit is actively blocked!)
  const activeCircuit = getActiveCircuit();
  if (activeCircuit) {
    return buildErrorMatchesResult(fetchedAt, {
      kind: activeCircuit.errorKind,
      message: activeCircuit.reason,
      cooldownMs: Math.max(1_000, activeCircuit.openUntil - Date.now()),
    });
  }

  if (!options.force) {
    const cached = readCache<MatchesResult>(cacheKey);
    if (cached) return cached;
  }

  // Deduplicate simultaneous callers so multiple UI views share one upstream request cycle
  return dedupe(cacheKey, async () => {
    const merged = new Map<string, ExternalMatchSummary>();
    const warnings: string[] = [];

    // Step 1: Call /currentMatches first — abort immediately on rate_limit or auth_error
    // so we NEVER fire a second request that prolongs CricketData's 15-minute block.
    try {
      const currentRaw = await requestCricApi<Array<Record<string, unknown>>>("currentMatches", { offset: 0 });
      if (Array.isArray(currentRaw)) {
        for (const raw of currentRaw) {
          const m = normalizeMatch(raw);
          if (m.id) merged.set(m.id, m);
        }
      }
    } catch (err) {
      if (err instanceof ClassifiedApiError) {
        if (err.kind === "rate_limit" || err.kind === "auth_error") {
          return buildErrorMatchesResult(fetchedAt, err);
        }
        warnings.push(err.message);
      } else {
        return buildErrorMatchesResult(fetchedAt, {
          kind: "unknown",
          message: err instanceof Error ? err.message : "Request failed",
          cooldownMs: getConfig().serverCooldownMs,
        });
      }
    }

    // Step 2: Fetch /matches for scheduled upcoming fixtures only after Step 1 succeeded
    try {
      const scheduleRaw = await requestCricApi<Array<Record<string, unknown>>>("matches", { offset: 0 });
      if (Array.isArray(scheduleRaw)) {
        for (const raw of scheduleRaw) {
          const m = normalizeMatch(raw);
          if (m.id && !merged.has(m.id)) merged.set(m.id, m);
        }
      }
    } catch (err) {
      if (err instanceof ClassifiedApiError) {
        warnings.push(err.message);
        if (merged.size === 0) return buildErrorMatchesResult(fetchedAt, err);
      }
    }

    const all = Array.from(merged.values());
    const upcoming = all
      .filter((m) => m.state === "upcoming")
      .sort((a, b) => (a.dateTimeGMT || a.date).localeCompare(b.dateTimeGMT || b.date));

    const nowIso = new Date().toISOString();
    lastSuccessAt = nowIso;

    const result: MatchesResult = {
      configured: true,
      fetchedAt: nowIso,
      lastSuccessAt: nowIso,
      connectionStatus: warnings.length > 0 ? "degraded" : "connected",
      ...(warnings.length > 0 ? { error: warnings.join(" | ") } : {}),
      live: all.filter((m) => m.state === "live"),
      upcoming,
      completed: all.filter((m) => m.state === "completed"),
    };

    writeCache(cacheKey, result, cacheTtlMs);
    saveDiskSnapshot(result);
    return result;
  });
}

function normalizeInning(
  raw: Record<string, unknown>,
  scoreArr: Array<{ r: number; w: number; o: number; inning: string }>,
  idx: number,
  teams: string[] = [],
  assigned: Set<string> = new Set(),
): NormalizedInning {
  const rawInningName = String(raw.inning || scoreArr[idx]?.inning || `Innings ${idx + 1}`);
  const matchedTeam = teams.length ? matchInningToTeam(rawInningName, teams, assigned) : null;
  if (matchedTeam) assigned.add(matchedTeam.toLowerCase());
  const teamName = matchedTeam || stripInningSuffix(rawInningName).split(",")[0].trim() || rawInningName;
  const inningName = `${teamName} Inning ${idx + 1}`;
  const matchingScore = scoreArr[idx] || scoreArr.find((s) => s.inning === rawInningName);

  const battingRaw = Array.isArray(raw.batting) ? (raw.batting as Array<Record<string, unknown>>) : [];
  const batting: NormalizedBattingRow[] = battingRaw.map((b) => {
    const batsmanObj = (b.batsman || {}) as Record<string, unknown>;
    const runs = Number(b.r ?? 0);
    const balls = Number(b.b ?? 0);
    const srRaw = Number(b.sr);
    return {
      batter: String(batsmanObj.name || b.name || "Unknown"),
      dismissal: String(b["dismissal-text"] || b.dismissal || "not out"),
      runs: Number.isFinite(runs) ? runs : 0,
      balls: Number.isFinite(balls) ? balls : 0,
      fours: Number(b["4s"] ?? 0) || 0,
      sixes: Number(b["6s"] ?? 0) || 0,
      sr: Number.isFinite(srRaw) ? srRaw : (balls > 0 ? Number(((runs * 100) / balls).toFixed(2)) : 0),
    };
  });

  const bowlingRaw = Array.isArray(raw.bowling) ? (raw.bowling as Array<Record<string, unknown>>) : [];
  const bowling: NormalizedBowlingRow[] = bowlingRaw.map((bw) => {
    const bowlerObj = (bw.bowler || {}) as Record<string, unknown>;
    const ecoRaw = Number(bw.eco ?? bw.econ);
    return {
      bowler: String(bowlerObj.name || bw.name || "Unknown"),
      overs: String(bw.o ?? "0"),
      maidens: Number(bw.m ?? 0) || 0,
      runs: Number(bw.r ?? 0) || 0,
      wickets: Number(bw.w ?? 0) || 0,
      economy: Number.isFinite(ecoRaw) ? ecoRaw : 0,
    };
  });

  const extrasRaw = (raw.extras || null) as Record<string, unknown> | null;
  const extras = extrasRaw
    ? {
        total: Number(extrasRaw.r ?? 0) || 0,
        b: Number(extrasRaw.b ?? 0) || 0,
        lb: Number(extrasRaw.lb ?? 0) || 0,
        w: Number(extrasRaw.w ?? 0) || 0,
        nb: Number(extrasRaw.nb ?? 0) || 0,
        p: Number(extrasRaw.p ?? 0) || 0,
      }
    : null;

  const totalsRaw = (raw.totals || null) as Record<string, unknown> | null;
  const runs = totalsRaw?.R !== undefined ? Number(totalsRaw.R) : (matchingScore ? matchingScore.r : null);
  const wickets = totalsRaw?.W !== undefined ? Number(totalsRaw.W) : (matchingScore ? matchingScore.w : null);
  const oversVal = totalsRaw?.O !== undefined ? String(totalsRaw.O) : (matchingScore ? String(matchingScore.o) : null);

  let runRate: number | null = totalsRaw?.RR !== undefined && Number.isFinite(Number(totalsRaw.RR)) ? Number(totalsRaw.RR) : null;
  if (runRate === null && runs !== null && oversVal) {
    const parts = oversVal.split(".");
    const totalBalls = Number(parts[0] || 0) * 6 + Number(parts[1] || 0);
    if (totalBalls > 0) runRate = Number(((runs * 6) / totalBalls).toFixed(2));
  }

  const fowRaw = Array.isArray(raw.fow) ? raw.fow : (Array.isArray(raw.fallOfWickets) ? raw.fallOfWickets : []);
  const fallOfWickets = fowRaw.map((entry) => {
    if (typeof entry === "string") return entry;
    const obj = (entry || {}) as Record<string, unknown>;
    return `${obj.score ?? obj.runs ?? ""}-${obj.wicket ?? ""} (${obj.batter ?? obj.batsman ?? ""}, ${obj.over ?? ""} ov)`.trim();
  }).filter(Boolean);

  return {
    inning: inningName,
    teamName,
    runs,
    wickets,
    overs: oversVal,
    runRate,
    batting,
    bowling,
    extras,
    fallOfWickets,
    partnerships: [],
  };
}

export async function fetchCricketDataDetails(externalId: string): Promise<NormalizedMatchDetails> {
  const fetchedAt = new Date().toISOString();
  if (!isCricketDataConfigured()) {
    return {
      configured: false,
      stale: false,
      fetchedAt,
      lastSuccessAt: null,
      info: { tournament: "Data unavailable", group: null, venue: "Data unavailable", date: "Data unavailable", toss: null, statusText: "" },
      innings: [],
      recentOvers: [],
      commentary: [],
      squads: [],
    };
  }

  const cacheKey = `details:${externalId}`;
  const activeCircuit = getActiveCircuit();
  if (activeCircuit) {
    const prev = staleCache.get(cacheKey) as NormalizedMatchDetails | undefined;
    const retryAfterSeconds = Math.max(1, Math.ceil((activeCircuit.openUntil - Date.now()) / 1000));
    if (prev) {
      return { ...prev, stale: true, error: activeCircuit.reason, errorKind: activeCircuit.errorKind, retryAfterSeconds };
    }
    return {
      configured: true,
      stale: false,
      fetchedAt,
      lastSuccessAt,
      error: activeCircuit.reason,
      errorKind: activeCircuit.errorKind,
      retryAfterSeconds,
      info: { tournament: "Data unavailable", group: null, venue: "Data unavailable", date: "Data unavailable", toss: null, statusText: "" },
      innings: [],
      recentOvers: [],
      commentary: [],
      squads: [],
    };
  }

  const cached = readCache<NormalizedMatchDetails>(cacheKey);
  if (cached) return cached;

  return dedupe(cacheKey, async () => {
    const { detailsTtlMs } = getConfig();
    let scData: Record<string, unknown> | null = null;
    let squadData: Array<Record<string, unknown>> = [];
    const errors: string[] = [];
    let errorKind: CricketDataErrorKind | undefined;

    try {
      scData = await requestCricApi<Record<string, unknown>>("match_scorecard", { id: externalId });
    } catch (err) {
      if (err instanceof ClassifiedApiError) {
        errorKind = err.kind;
        errors.push(err.message);
        if (err.kind === "rate_limit" || err.kind === "auth_error") {
          const prev = staleCache.get(cacheKey) as NormalizedMatchDetails | undefined;
          const retryAfterSeconds = Math.max(1, Math.ceil(err.cooldownMs / 1000));
          if (prev) return { ...prev, stale: true, error: err.message, errorKind, retryAfterSeconds };
          return {
            configured: true,
            stale: false,
            fetchedAt,
            lastSuccessAt,
            error: err.message,
            errorKind,
            retryAfterSeconds,
            info: { tournament: "Data unavailable", group: null, venue: "Data unavailable", date: "Data unavailable", toss: null, statusText: "" },
            innings: [],
            recentOvers: [],
            commentary: [],
            squads: [],
          };
        }
      }
    }

    try {
      const sq = await requestCricApi<Array<Record<string, unknown>>>("match_squad", { id: externalId });
      if (Array.isArray(sq)) squadData = sq;
    } catch (err) {
      if (err instanceof ClassifiedApiError) errors.push(err.message);
    }

    const matchName = String(scData?.name || "");
    const { tournament, group } = parseTournamentAndGroup(matchName);
    const tossWinner = typeof scData?.tossWinner === "string" ? scData.tossWinner.trim() : "";
    const tossChoice = typeof scData?.tossChoice === "string" ? scData.tossChoice.trim() : "";
    const scoreArr = Array.isArray(scData?.score)
      ? (scData.score as Array<Record<string, unknown>>).map((s) => ({
          r: Number(s.r || 0),
          w: Number(s.w || 0),
          o: Number(s.o || 0),
          inning: String(s.inning || ""),
        }))
      : [];

    const rawTeams = Array.isArray(scData?.teams) ? (scData.teams as unknown[]).map((t) => normalizeTeamLabel(String(t))) : [];
    const rawInnings = Array.isArray(scData?.scorecard) ? (scData.scorecard as Array<Record<string, unknown>>) : [];
    const assignedTeams = new Set<string>();
    const innings = rawInnings.map((item, idx) => normalizeInning(item, scoreArr, idx, rawTeams, assignedTeams));

    const squads: NormalizedSquadTeam[] = squadData.map((t) => ({
      teamName: String(t.teamName || "Team"),
      shortname: String(t.shortname || t.teamName || "TM").slice(0, 6),
      img: typeof t.img === "string" ? t.img : undefined,
      players: Array.isArray(t.players)
        ? (t.players as Array<Record<string, unknown>>).map((p) => ({
            id: String(p.id || p.name || ""),
            name: String(p.name || "Unknown"),
            role: String(p.role || "Player"),
            battingStyle: typeof p.battingStyle === "string" ? p.battingStyle : undefined,
            bowlingStyle: typeof p.bowlingStyle === "string" ? p.bowlingStyle : undefined,
          }))
        : [],
    }));

    const details: NormalizedMatchDetails = {
      configured: true,
      stale: false,
      fetchedAt,
      lastSuccessAt: scData ? fetchedAt : lastSuccessAt,
      ...(errors.length > 0 ? { error: errors.join(" | "), errorKind } : {}),
      info: {
        tournament: tournament || "Data unavailable",
        group,
        venue: String(scData?.venue || "Data unavailable"),
        date: String(scData?.date || "Data unavailable"),
        toss: tossWinner ? `${tossWinner} won and elected to ${tossChoice || "bat"}` : null,
        statusText: String(scData?.status || ""),
      },
      innings,
      recentOvers: [],
      commentary: [],
      squads,
    };

    if (scData || squadData.length > 0) writeCache(cacheKey, details, detailsTtlMs);
    return details;
  });
}

export async function fetchCricketDataScorecard(externalId: string) {
  const details = await fetchCricketDataDetails(externalId);
  return { configured: details.configured, scorecard: details.innings, info: details.info, error: details.error };
}

export async function fetchCricketDataSquad(externalId: string) {
  const details = await fetchCricketDataDetails(externalId);
  return { configured: details.configured, squad: details.squads, error: details.error };
}

export type NormalizedPlayerSummary = {
  id: string;
  name: string;
  country: string;
};

export type NormalizedPlayerBattingFormat = {
  format: string;
  matches: string | null;
  innings: string | null;
  notOuts: string | null;
  runs: string | null;
  highestScore: string | null;
  average: string | null;
  ballsFaced: string | null;
  strikeRate: string | null;
  hundreds: string | null;
  doubleHundreds: string | null;
  fifties: string | null;
  fours: string | null;
  sixes: string | null;
};

export type NormalizedPlayerBowlingFormat = {
  format: string;
  matches: string | null;
  innings: string | null;
  balls: string | null;
  runs: string | null;
  wickets: string | null;
  bbi: string | null;
  bbm: string | null;
  economy: string | null;
  average: string | null;
  strikeRate: string | null;
  fiveWickets: string | null;
  tenWickets: string | null;
};

export type NormalizedPlayerProfile = {
  configured: boolean;
  id: string;
  name: string;
  country: string | null;
  role: string | null;
  battingStyle: string | null;
  bowlingStyle: string | null;
  placeOfBirth: string | null;
  dateOfBirth: string | null;
  playerImg: string | null;
  batting: NormalizedPlayerBattingFormat[];
  bowling: NormalizedPlayerBowlingFormat[];
  recentPerformancesSupported: boolean;
  note: string;
  error?: string;
  errorKind?: CricketDataErrorKind;
  retryAfterSeconds?: number;
};

const FORMAT_ORDER = ["test", "odi", "t20i", "ipl"];
const FORMAT_LABELS: Record<string, string> = {
  test: "Test",
  odi: "ODI",
  t20i: "T20I",
  ipl: "IPL",
};

function cleanStat(val: unknown): string | null {
  if (val === undefined || val === null) return null;
  const s = String(val).trim();
  return s && s !== "null" ? s : null;
}

export function normalizePlayerStats(rawStats: unknown): {
  batting: NormalizedPlayerBattingFormat[];
  bowling: NormalizedPlayerBowlingFormat[];
} {
  const rows = Array.isArray(rawStats) ? (rawStats as Array<Record<string, unknown>>) : [];
  const batMap = new Map<string, Record<string, string>>();
  const bowlMap = new Map<string, Record<string, string>>();

  for (const r of rows) {
    const fn = String(r.fn || "").trim().toLowerCase();
    const fmt = String(r.matchtype || "").trim().toLowerCase();
    const stat = String(r.stat || "").trim().toLowerCase();
    const val = cleanStat(r.value);
    if (!fmt || !stat || val === null) continue;
    if (fn === "batting") {
      const entry = batMap.get(fmt) || {};
      entry[stat] = val;
      batMap.set(fmt, entry);
    } else if (fn === "bowling") {
      const entry = bowlMap.get(fmt) || {};
      entry[stat] = val;
      bowlMap.set(fmt, entry);
    }
  }

  const sortFormats = (keys: string[]) =>
    keys.sort((a, b) => {
      const ia = FORMAT_ORDER.indexOf(a);
      const ib = FORMAT_ORDER.indexOf(b);
      if (ia === -1 && ib === -1) return a.localeCompare(b);
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });

  const batting: NormalizedPlayerBattingFormat[] = sortFormats(Array.from(batMap.keys())).map((fmt) => {
    const e = batMap.get(fmt)!;
    return {
      format: FORMAT_LABELS[fmt] || fmt.toUpperCase(),
      matches: e.m ?? null,
      innings: e.inn ?? null,
      notOuts: e.no ?? null,
      runs: e.runs ?? null,
      highestScore: e.hs ?? null,
      average: e.avg ?? null,
      ballsFaced: e.bf ?? null,
      strikeRate: e.sr ?? null,
      hundreds: e["100s"] ?? null,
      doubleHundreds: e["200s"] ?? null,
      fifties: e["50s"] ?? null,
      fours: e["4s"] ?? null,
      sixes: e["6s"] ?? null,
    };
  });

  const bowling: NormalizedPlayerBowlingFormat[] = sortFormats(Array.from(bowlMap.keys())).map((fmt) => {
    const e = bowlMap.get(fmt)!;
    return {
      format: FORMAT_LABELS[fmt] || fmt.toUpperCase(),
      matches: e.m ?? null,
      innings: e.inn ?? null,
      balls: e.b ?? null,
      runs: e.runs ?? null,
      wickets: e.wkts ?? null,
      bbi: e.bbi ?? null,
      bbm: e.bbm ?? null,
      economy: e.econ ?? null,
      average: e.avg ?? null,
      strikeRate: e.sr ?? null,
      fiveWickets: e["5w"] ?? null,
      tenWickets: e["10w"] ?? null,
    };
  });

  return { batting, bowling };
}

export async function fetchCricketDataPlayers(search: string): Promise<{
  configured: boolean;
  players: NormalizedPlayerSummary[];
  error?: string;
  errorKind?: CricketDataErrorKind;
  retryAfterSeconds?: number;
}> {
  if (!isCricketDataConfigured()) return { configured: false, players: [] };
  const cleanSearch = search.trim();
  const cacheKey = `players:${cleanSearch.toLowerCase()}`;
  const cached = readCache<NormalizedPlayerSummary[]>(cacheKey);
  if (cached) return { configured: true, players: cached };

  return dedupe(cacheKey, async () => {
    try {
      const data = await requestCricApi<Array<Record<string, unknown>>>("players", { search: cleanSearch, offset: 0 });
      const list: NormalizedPlayerSummary[] = Array.isArray(data)
        ? data
            .slice(0, 20)
            .map((p) => ({
              id: String(p.id || ""),
              name: String(p.name || "Unknown Player"),
              country: String(p.country || "Country unavailable"),
            }))
            .filter((p) => p.id)
        : [];
      writeCache(cacheKey, list, 15 * 60_000);
      return { configured: true, players: list };
    } catch (err) {
      if (err instanceof ClassifiedApiError) {
        return {
          configured: true,
          players: [],
          error: err.message,
          errorKind: err.kind,
          retryAfterSeconds: Math.max(1, Math.ceil(err.cooldownMs / 1000)),
        };
      }
      return {
        configured: true,
        players: [],
        error: "Could not search players right now.",
        errorKind: "unknown",
      };
    }
  });
}

export async function fetchCricketDataPlayerInfo(playerId: string): Promise<NormalizedPlayerProfile | null> {
  if (!isCricketDataConfigured()) {
    return {
      configured: false,
      id: playerId,
      name: "Data unavailable",
      country: null,
      role: null,
      battingStyle: null,
      bowlingStyle: null,
      placeOfBirth: null,
      dateOfBirth: null,
      playerImg: null,
      batting: [],
      bowling: [],
      recentPerformancesSupported: false,
      note: "CRICKETDATA_API_KEY is not configured on the server.",
    };
  }

  const cacheKey = `player_info:${playerId}`;
  const cached = readCache<NormalizedPlayerProfile>(cacheKey);
  if (cached) return cached;

  return dedupe(cacheKey, async () => {
    try {
      const data = await requestCricApi<Record<string, unknown>>("players_info", { id: playerId });
      if (!data || !data.id) return null;
      const { batting, bowling } = normalizePlayerStats(data.stats);
      const profile: NormalizedPlayerProfile = {
        configured: true,
        id: String(data.id),
        name: String(data.name || "Unknown Player"),
        country: cleanStat(data.country),
        role: cleanStat(data.role),
        battingStyle: cleanStat(data.battingStyle),
        bowlingStyle: cleanStat(data.bowlingStyle),
        placeOfBirth: cleanStat(data.placeOfBirth),
        dateOfBirth: cleanStat(data.dateOfBirth),
        playerImg: cleanStat(data.playerImg),
        batting,
        bowling,
        recentPerformancesSupported: false,
        note: "Career statistics from CricketData API (/players_info). Recent match-by-match performance logs are not included in this API endpoint.",
      };
      writeCache(cacheKey, profile, 30 * 60_000);
      return profile;
    } catch (err) {
      const prev = staleCache.get(cacheKey) as NormalizedPlayerProfile | undefined;
      if (prev) {
        return {
          ...prev,
          error: err instanceof Error ? redactApiKey(err.message) : "Player profile refresh unavailable.",
          errorKind: err instanceof ClassifiedApiError ? err.kind : "unknown",
        };
      }
      if (err instanceof ClassifiedApiError) {
        return {
          configured: true,
          id: playerId,
          name: "Profile unavailable",
          country: null,
          role: null,
          battingStyle: null,
          bowlingStyle: null,
          placeOfBirth: null,
          dateOfBirth: null,
          playerImg: null,
          batting: [],
          bowling: [],
          recentPerformancesSupported: false,
          note: err.message,
          error: err.message,
          errorKind: err.kind,
          retryAfterSeconds: Math.max(1, Math.ceil(err.cooldownMs / 1000)),
        };
      }
      return null;
    }
  });
}

export function getKnownPlayersCount(): number {
  const ids = new Set<string>();
  for (const [key, entry] of cache.entries()) {
    if (key.startsWith("players:") && Array.isArray(entry.value)) {
      for (const p of entry.value as Array<{ id?: string }>) {
        if (p?.id) ids.add(p.id);
      }
    } else if (key.startsWith("player_info:")) {
      ids.add(key.slice("player_info:".length));
    }
  }
  return ids.size;
}

export function getCricketDataDiagnostics() {
  const cfg = getConfig();
  const activeCircuit = getActiveCircuit();
  return {
    configured: Boolean(cfg.apiKey),
    baseUrl: cfg.baseUrl,
    cacheTtlSeconds: Math.round(cfg.cacheTtlMs / 1000),
    detailsCacheTtlSeconds: Math.round(cfg.detailsTtlMs / 1000),
    rateLimitCooldownSeconds: Math.round(cfg.rateLimitCooldownMs / 1000),
    totalUpstreamRequests,
    inFlightRequests: inFlight.size,
    hasCachedMatches: Boolean(staleCache.get("combinedMatches")),
    lastSuccessAt,
    circuitBreaker: activeCircuit
      ? {
          open: true,
          errorKind: activeCircuit.errorKind,
          reason: activeCircuit.reason,
          lastHttpStatus: activeCircuit.lastHttpStatus,
          recordedAt: activeCircuit.recordedAt,
          retryAfterSeconds: Math.max(1, Math.ceil((activeCircuit.openUntil - Date.now()) / 1000)),
        }
      : { open: false, retryAfterSeconds: 0 },
  };
}

// Test helper only — resets in-memory cache/circuit without affecting disk snapshots
export function __resetCricketDataStateForTests() {
  cache.clear();
  staleCache.clear();
  inFlight.clear();
  circuit = null;
  lastSuccessAt = null;
  totalUpstreamRequests = 0;
}
