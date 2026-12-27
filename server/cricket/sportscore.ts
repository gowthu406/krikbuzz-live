import axios from "axios";
import {
  inferOversLimit,
  legalBallsToOvers,
  oversToLegalBalls,
  type CricketDataErrorKind,
  type ExternalMatchSummary,
  type MappedTeamSummary,
  type MatchChaseInfo,
  type MatchesResult,
  type NormalizedBattingRow,
  type NormalizedBowlingRow,
  type NormalizedInning,
  type NormalizedMatchDetails,
  type ProviderAttribution,
} from "./cricketdata";

export const SPORTSCORE_BASE_URL = "https://sportscore.com";
export const SPORTSCORE_ATTRIBUTION: ProviderAttribution = {
  label: "Powered by SportScore",
  url: "https://sportscore.com/",
};
export const SPORTSCORE_ID_PREFIX = "ss-";

const DEFAULT_LIVE_CACHE_TTL_MS = 2 * 60_000; // 2 min (respects 60s edge cache & 10k/24h IP cap)
const DEFAULT_FIXTURES_CACHE_TTL_MS = 10 * 60_000; // 10 min when no live matches
const DEFAULT_DETAILS_CACHE_TTL_MS = 5 * 60_000;
const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 15 * 60_000;
const DEFAULT_SERVER_COOLDOWN_MS = 60_000;
const REQUEST_TIMEOUT_MS = 8_000;

type SportScoreInningRaw = {
  runs?: number | null;
  wickets?: number | null;
  overs?: string | number | null;
  super_over?: boolean;
};

type SportScoreMatchRaw = {
  id?: string;
  home?: string;
  away?: string;
  home_logo?: string;
  away_logo?: string;
  home_score?: string | null;
  away_score?: string | null;
  home_score_text?: string | null;
  away_score_text?: string | null;
  status?: string;
  status_text?: string;
  time?: string;
  competition?: string;
  competition_slug?: string;
  url?: string;
  home_slug?: string;
  away_slug?: string;
  country?: string;
  venue?: string;
  venue_city?: string;
  home_innings?: SportScoreInningRaw[];
  away_innings?: SportScoreInningRaw[];
  result_text?: string;
  winner?: string;
  scorecard?: {
    innings?: Array<{
      inning?: number;
      batting_runs?: number | null;
      batting_balls?: number | null;
      extras?: number | null;
      batting?: Array<{
        name?: string;
        runs?: number | null;
        balls?: number | null;
        fours?: number | null;
        sixes?: number | null;
        sr?: string | number | null;
        out?: boolean;
        dismissal?: string | null;
      }>;
      bowling?: Array<{
        name?: string;
        overs?: string | number | null;
        maidens?: number | null;
        runs?: number | null;
        wickets?: number | null;
        econ?: string | number | null;
      }>;
    }>;
  };
};

type CacheEntry<T> = { value: T; expiresAt: number };
type CircuitState = {
  openUntil: number;
  errorKind: CricketDataErrorKind;
  reason: string;
  lastHttpStatus: number | null;
  recordedAt: string;
};

class SportScoreApiError extends Error {
  constructor(
    message: string,
    public readonly kind: CricketDataErrorKind,
    public readonly httpStatus: number | null = null,
    public readonly cooldownMs: number = DEFAULT_SERVER_COOLDOWN_MS,
  ) {
    super(message);
    this.name = "SportScoreApiError";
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
  const baseUrl = (process.env.SPORTSCORE_API_URL || SPORTSCORE_BASE_URL).trim().replace(/\/$/, "");
  const userAgent = (process.env.SPORTSCORE_USER_AGENT || "KrikbuzzLive/1.0").trim();
  const enabled = String(process.env.ENABLE_SPORTSCORE_BACKUP ?? "true").trim().toLowerCase() !== "false";
  const liveCacheTtlMs = readEnvMs("SPORTSCORE_LIVE_CACHE_TTL_MS", DEFAULT_LIVE_CACHE_TTL_MS);
  const fixturesCacheTtlMs = readEnvMs("SPORTSCORE_CACHE_TTL_MS", DEFAULT_FIXTURES_CACHE_TTL_MS);
  const detailsCacheTtlMs = readEnvMs("SPORTSCORE_DETAILS_TTL_MS", DEFAULT_DETAILS_CACHE_TTL_MS);
  const rateLimitCooldownMs = readEnvMs("SPORTSCORE_COOLDOWN_MS", DEFAULT_RATE_LIMIT_COOLDOWN_MS);
  const serverCooldownMs = readEnvMs("SPORTSCORE_SERVER_COOLDOWN_MS", DEFAULT_SERVER_COOLDOWN_MS);
  return {
    baseUrl,
    userAgent,
    enabled,
    liveCacheTtlMs,
    fixturesCacheTtlMs,
    detailsCacheTtlMs,
    rateLimitCooldownMs,
    serverCooldownMs,
  };
}

export function isSportScoreEnabled(): boolean {
  return getConfig().enabled;
}

export function isSportScoreMatchId(id: string): boolean {
  return id.startsWith(SPORTSCORE_ID_PREFIX);
}

export function stripSportScorePrefix(id: string): string {
  return id.startsWith(SPORTSCORE_ID_PREFIX) ? id.slice(SPORTSCORE_ID_PREFIX.length) : id;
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
    reason,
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

function dedupe<T>(key: string, task: () => Promise<T>): Promise<T> {
  const existing = inFlight.get(key);
  if (existing) return existing as Promise<T>;
  const promise = task().finally(() => {
    inFlight.delete(key);
  });
  inFlight.set(key, promise);
  return promise;
}

function classifyError(message: string, httpStatus: number | null): { kind: CricketDataErrorKind; cooldownMs: number; friendly: string } {
  const cfg = getConfig();
  const text = message.toLowerCase();
  if (httpStatus === 429 || /rate\s*limit|too many requests/.test(text)) {
    return {
      kind: "rate_limit",
      cooldownMs: cfg.rateLimitCooldownMs,
      friendly: "SportScore backup API rate limit reached. Requests are paused temporarily.",
    };
  }
  if (httpStatus !== null && httpStatus >= 500) {
    return {
      kind: "server_error",
      cooldownMs: cfg.serverCooldownMs,
      friendly: `SportScore backup API returned HTTP ${httpStatus}. Will retry shortly.`,
    };
  }
  if (/timeout|econnreset|enotfound|etimedout|network/.test(text)) {
    return {
      kind: "network_error",
      cooldownMs: cfg.serverCooldownMs,
      friendly: "Could not reach SportScore backup API due to a network timeout.",
    };
  }
  return {
    kind: "unknown",
    cooldownMs: cfg.serverCooldownMs,
    friendly: message || "SportScore backup API request failed.",
  };
}

async function requestSportScore<T>(endpoint: string, params: Record<string, string | number>): Promise<T> {
  const active = getActiveCircuit();
  if (active) {
    const remainingMs = Math.max(1_000, active.openUntil - Date.now());
    throw new SportScoreApiError(active.reason, active.errorKind, active.lastHttpStatus, remainingMs);
  }

  const cfg = getConfig();
  totalUpstreamRequests += 1;
  try {
    const response = await axios.get<T>(`${cfg.baseUrl}${endpoint}`, {
      params,
      timeout: REQUEST_TIMEOUT_MS,
      headers: {
        "User-Agent": cfg.userAgent,
        Accept: "application/json",
      },
    });
    if (!response.data || typeof response.data !== "object") {
      throw new SportScoreApiError("SportScore returned an invalid response payload.", "unknown", response.status, cfg.serverCooldownMs);
    }
    clearCircuit();
    lastSuccessAt = new Date().toISOString();
    return response.data;
  } catch (err) {
    if (err instanceof SportScoreApiError) throw err;
    const status = axios.isAxiosError(err) ? (err.response?.status ?? null) : null;
    const rawMsg = axios.isAxiosError(err) ? err.message : (err instanceof Error ? err.message : "SportScore request failed");
    const classified = classifyError(rawMsg, status);
    // Do not open the global circuit for a single missing slug (HTTP 404)
    if (status !== 404) {
      recordCircuitOpen(classified.kind, classified.friendly, status, classified.cooldownMs);
    }
    throw new SportScoreApiError(classified.friendly, classified.kind, status, classified.cooldownMs);
  }
}

export function extractSportScoreSlug(raw: SportScoreMatchRaw): string | null {
  const fromUrl = typeof raw.url === "string"
    ? raw.url.split("/").map((p) => p.trim()).filter(Boolean).pop()
    : null;
  const candidate = fromUrl || (raw.home_slug && raw.away_slug ? `${raw.home_slug}-vs-${raw.away_slug}` : null) || raw.id || null;
  if (!candidate) return null;
  const sanitized = candidate.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  return sanitized.length >= 3 ? sanitized.slice(0, 120) : null;
}

function makeShortname(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9\s]/g, "").trim();
  if (!cleaned) return "TBD";
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words.map((w) => w[0]).join("").slice(0, 4).toUpperCase();
}

export function inferSportScoreFormat(raw: SportScoreMatchRaw): string {
  const text = `${raw.competition || ""} ${raw.competition_slug || ""} ${raw.status_text || ""}`.toLowerCase();
  if (/\bt20i?\b|twenty20|super\s*smash|bbl|ipl|psl|cpl|bpl|sa20|ilt20|mlc/.test(text)) return "T20";
  if (/\bodi\b|one\s*day|list\s*a|vijay\s*hazare|ford\s*trophy|marsh\s*cup|royal\s*london/.test(text)) return "ODI";
  if (/\btest\b|first[\s-]class|ranji|sheffield|county\s*championship|plunket/.test(text)) return "Test";
  if (/\bt10\b/.test(text)) return "T10";
  return "Cricket";
}

function hasInningStarted(inning: SportScoreInningRaw | null | undefined): boolean {
  if (!inning || typeof inning.runs !== "number") return false;
  const oversBalls = oversToLegalBalls(inning.overs ?? 0);
  return inning.runs > 0 || (inning.wickets ?? 0) > 0 || oversBalls > 0;
}

function pickPrimaryInning(innings: SportScoreInningRaw[] | undefined): SportScoreInningRaw | null {
  if (!Array.isArray(innings) || !innings.length) return null;
  const startedRegular = innings.filter((i) => !i?.super_over && hasInningStarted(i));
  if (startedRegular.length) return startedRegular[startedRegular.length - 1];
  const anyStarted = innings.find((i) => hasInningStarted(i));
  return anyStarted || null;
}

function formatScoreEntry(teamName: string, inning: SportScoreInningRaw | null, orderLabel: string) {
  if (!inning || typeof inning.runs !== "number") return null;
  const oversStr = inning.overs !== null && inning.overs !== undefined && String(inning.overs).trim() !== ""
    ? String(inning.overs).trim()
    : "0";
  const legalBalls = oversToLegalBalls(oversStr);
  const oversFormatted = legalBalls > 0 ? legalBallsToOvers(legalBalls) : oversStr;
  const oversNum = Number(oversFormatted);
  return {
    r: Number(inning.runs),
    w: typeof inning.wickets === "number" ? Number(inning.wickets) : 0,
    o: Number.isFinite(oversNum) ? oversNum : 0,
    oversFormatted,
    legalBalls,
    inning: `${teamName} ${orderLabel}`,
  };
}

function classifyState(status: string | undefined): "live" | "upcoming" | "completed" {
  const s = String(status || "").toLowerCase();
  if (s === "live" || s === "inprogress" || s === "in_progress") return "live";
  if (s === "finished" || s === "completed" || s === "result" || s === "ended" || s === "cancelled" || s === "abandoned") {
    return "completed";
  }
  return "upcoming";
}

/**
 * Determines batting order cleanly without blindly trusting SportScore's
 * sometimes-mislabelled `"1st innings (away)"` status text.
 */
function resolveSportScoreOrder(
  raw: SportScoreMatchRaw,
  homeName: string,
  awayName: string,
  homeInn: SportScoreInningRaw | null,
  awayInn: SportScoreInningRaw | null,
  state: "live" | "upcoming" | "completed",
  oversLimit: number,
): { battingFirst: "home" | "away" | null; currentlyBatting: "home" | "away" | null } {
  const hasHome = Boolean(homeInn && typeof homeInn.runs === "number");
  const hasAway = Boolean(awayInn && typeof awayInn.runs === "number");
  if (!hasHome && !hasAway) return { battingFirst: null, currentlyBatting: null };
  if (hasHome && !hasAway) return { battingFirst: "home", currentlyBatting: state === "live" ? "home" : null };
  if (!hasHome && hasAway) return { battingFirst: "away", currentlyBatting: state === "live" ? "away" : null };

  const statusLower = String(raw.status_text || "").toLowerCase();
  const resultLower = String(raw.result_text || "").toLowerCase();
  const winner = String(raw.winner || "").toLowerCase();

  if (state === "live") {
    // Prefer explicit "(home)" / "(away)" marker in status_text for who is batting now
    if (/\(away\)/.test(statusLower)) return { battingFirst: "home", currentlyBatting: "away" };
    if (/\(home\)/.test(statusLower)) return { battingFirst: "away", currentlyBatting: "home" };

    // Fallback: compare overs completed against overs limit (e.g. 20 vs 7 -> 20 batted first)
    const homeBalls = oversToLegalBalls(homeInn?.overs ?? 0);
    const awayBalls = oversToLegalBalls(awayInn?.overs ?? 0);
    const limitBalls = oversLimit > 0 ? oversLimit * 6 : 0;
    if (limitBalls > 0 && homeBalls >= limitBalls && awayBalls < limitBalls) {
      return { battingFirst: "home", currentlyBatting: "away" };
    }
    if (limitBalls > 0 && awayBalls >= limitBalls && homeBalls < limitBalls) {
      return { battingFirst: "away", currentlyBatting: "home" };
    }
    if ((homeInn?.wickets ?? 0) >= 10 && (awayInn?.wickets ?? 0) < 10) {
      return { battingFirst: "home", currentlyBatting: "away" };
    }
    if ((awayInn?.wickets ?? 0) >= 10 && (homeInn?.wickets ?? 0) < 10) {
      return { battingFirst: "away", currentlyBatting: "home" };
    }
    return { battingFirst: "home", currentlyBatting: "away" };
  }

  if (state === "completed") {
    if (winner === "home" || winner === "away") {
      if (/\bwon\s+by\s+\d+\s+run/i.test(resultLower)) {
        return { battingFirst: winner, currentlyBatting: null };
      }
      if (/\bwon\s+by\s+\d+\s+wicket/i.test(resultLower)) {
        return { battingFirst: winner === "home" ? "away" : "home", currentlyBatting: null };
      }
    }
    if (resultLower.includes(homeName.toLowerCase()) && /\bwon\s+by\s+\d+\s+run/i.test(resultLower)) {
      return { battingFirst: "home", currentlyBatting: null };
    }
    if (resultLower.includes(awayName.toLowerCase()) && /\bwon\s+by\s+\d+\s+run/i.test(resultLower)) {
      return { battingFirst: "away", currentlyBatting: null };
    }
  }

  return { battingFirst: "home", currentlyBatting: null };
}

export function normalizeSportScoreMatch(raw: SportScoreMatchRaw): ExternalMatchSummary | null {
  const slug = extractSportScoreSlug(raw);
  const homeName = String(raw.home || "").trim();
  const awayName = String(raw.away || "").trim();
  if (!slug || !homeName || !awayName) return null;

  const state = classifyState(raw.status);
  const matchType = inferSportScoreFormat(raw);
  const oversLimit = matchType === "T10" ? 10 : inferOversLimit(matchType, raw.status_text || "");
  const homeInn = state === "upcoming" ? null : pickPrimaryInning(raw.home_innings);
  const awayInn = state === "upcoming" ? null : pickPrimaryInning(raw.away_innings);

  const { battingFirst, currentlyBatting } = resolveSportScoreOrder(raw, homeName, awayName, homeInn, awayInn, state, oversLimit);

  const homeOrder: 1 | 2 | null = !homeInn ? null : battingFirst === "home" ? 1 : 2;
  const awayOrder: 1 | 2 | null = !awayInn ? null : battingFirst === "away" ? 1 : 2;

  const homeFormatted = formatScoreEntry(homeName, homeInn, homeOrder === 2 ? "Inning 2" : "Inning 1");
  const awayFormatted = formatScoreEntry(awayName, awayInn, awayOrder === 2 ? "Inning 2" : "Inning 1");

  const scoreEntries: Array<{ r: number; w: number; o: number; inning: string }> = [];
  if (battingFirst === "away") {
    if (awayFormatted) scoreEntries.push({ r: awayFormatted.r, w: awayFormatted.w, o: awayFormatted.o, inning: awayFormatted.inning });
    if (homeFormatted) scoreEntries.push({ r: homeFormatted.r, w: homeFormatted.w, o: homeFormatted.o, inning: homeFormatted.inning });
  } else {
    if (homeFormatted) scoreEntries.push({ r: homeFormatted.r, w: homeFormatted.w, o: homeFormatted.o, inning: homeFormatted.inning });
    if (awayFormatted) scoreEntries.push({ r: awayFormatted.r, w: awayFormatted.w, o: awayFormatted.o, inning: awayFormatted.inning });
  }

  const teamSummaries: MappedTeamSummary[] = [
    {
      name: homeName,
      shortname: makeShortname(homeName),
      img: raw.home_logo || undefined,
      inningsOrder: homeOrder,
      score: homeFormatted
        ? { r: homeFormatted.r, w: homeFormatted.w, o: homeFormatted.o, oversFormatted: homeFormatted.oversFormatted }
        : null,
    },
    {
      name: awayName,
      shortname: makeShortname(awayName),
      img: raw.away_logo || undefined,
      inningsOrder: awayOrder,
      score: awayFormatted
        ? { r: awayFormatted.r, w: awayFormatted.w, o: awayFormatted.o, oversFormatted: awayFormatted.oversFormatted }
        : null,
    },
  ];

  const battingFirstTeam = battingFirst === "home" ? homeName : battingFirst === "away" ? awayName : null;
  const currentlyBattingTeam = currentlyBatting === "home" ? homeName : currentlyBatting === "away" ? awayName : null;

  let chase: MatchChaseInfo | null = null;
  if (state === "live" && homeFormatted && awayFormatted && battingFirst && currentlyBatting && battingFirst !== currentlyBatting && oversLimit > 0) {
    const first = battingFirst === "home" ? homeFormatted : awayFormatted;
    const second = currentlyBatting === "home" ? homeFormatted : awayFormatted;
    const targetRuns = first.r + 1;
    const runsRemaining = Math.max(0, targetRuns - second.r);
    const totalBalls = oversLimit * 6;
    const ballsRemaining = Math.max(0, totalBalls - second.legalBalls);
    const requiredRunRate = ballsRemaining > 0 && runsRemaining > 0
      ? Number(((runsRemaining * 6) / ballsRemaining).toFixed(2))
      : null;
    chase = {
      battingFirstTeam: battingFirst === "home" ? homeName : awayName,
      chasingTeam: currentlyBatting === "home" ? homeName : awayName,
      targetRuns,
      runsRemaining,
      ballsRemaining,
      oversRemaining: legalBallsToOvers(ballsRemaining),
      requiredRunRate,
      oversLimit,
    };
  }

  const timeIso = typeof raw.time === "string" ? raw.time : "";
  const dateOnly = timeIso ? timeIso.slice(0, 10) : "";
  const venueParts = [raw.venue, raw.venue_city].filter((p): p is string => Boolean(p && p.trim()));
  const venue = venueParts.length ? venueParts.join(", ") : (raw.country ? raw.country : "Data unavailable");

  const statusText = (raw.result_text && raw.result_text.trim())
    || (chase
      ? `${chase.chasingTeam} need ${chase.runsRemaining} runs in ${chase.oversRemaining} overs`
      : (raw.status_text && raw.status_text.trim()) || (state === "live" ? "Live" : state === "completed" ? "Finished" : "Not started"));

  const tournament = String(raw.competition || "Cricket Match").trim();

  return {
    id: `${SPORTSCORE_ID_PREFIX}${slug}`,
    source: "sportscore",
    name: `${homeName} vs ${awayName}`,
    tournament,
    group: null,
    matchType,
    statusText,
    venue,
    date: dateOnly,
    dateTimeGMT: timeIso,
    teams: [homeName, awayName],
    teamInfo: [
      { name: homeName, shortname: makeShortname(homeName), img: raw.home_logo || undefined },
      { name: awayName, shortname: makeShortname(awayName), img: raw.away_logo || undefined },
    ],
    score: scoreEntries,
    teamSummaries,
    battingFirstTeam,
    currentlyBattingTeam,
    chase,
    state,
    seriesId: raw.competition_slug || undefined,
    toss: null,
  };
}

function formatDateOffset(daysOffset: number): string {
  const dt = new Date(Date.now() + daysOffset * 86_400_000);
  return dt.toISOString().slice(0, 10);
}

export async function fetchSportScoreMatches(options: { force?: boolean } = {}): Promise<MatchesResult> {
  const cfg = getConfig();
  if (!cfg.enabled) {
    return {
      configured: false,
      fetchedAt: new Date().toISOString(),
      lastSuccessAt,
      connectionStatus: "unconfigured",
      activeProvider: "none",
      providerLabel: "SportScore (Disabled)",
      attribution: null,
      error: "SportScore backup provider is disabled (ENABLE_SPORTSCORE_BACKUP=false).",
      live: [],
      upcoming: [],
      completed: [],
    };
  }

  const cacheKey = "sportscore:combinedMatches";
  if (!options.force) {
    const cached = readCache<MatchesResult>(cacheKey);
    if (cached) return cached;
  }

  return dedupe(cacheKey, async () => {
    try {
      const today = formatDateOffset(0);
      const yesterday = formatDateOffset(-1);
      const tomorrow = formatDateOffset(1);

      const collected: SportScoreMatchRaw[] = [];
      let firstErr: SportScoreApiError | null = null;

      // Fetch sequentially to stay polite to SportScore's free public API
      for (const date of [today, yesterday, tomorrow]) {
        try {
          const resp = await requestSportScore<{ matches?: SportScoreMatchRaw[] }>("/api/v1/fixtures/", {
            sport: "cricket",
            date,
          });
          if (Array.isArray(resp.matches)) collected.push(...resp.matches);
        } catch (err) {
          if (err instanceof SportScoreApiError) {
            firstErr = firstErr || err;
            if (err.kind === "rate_limit" || err.kind === "network_error" || err.kind === "server_error") {
              break;
            }
          }
        }
      }

      if (!collected.length && firstErr) throw firstErr;

      const byId = new Map<string, ExternalMatchSummary>();
      for (const raw of collected) {
        const normalized = normalizeSportScoreMatch(raw);
        if (normalized && !byId.has(normalized.id)) {
          byId.set(normalized.id, normalized);
        }
      }

      const live: ExternalMatchSummary[] = [];
      const upcoming: ExternalMatchSummary[] = [];
      const completed: ExternalMatchSummary[] = [];
      for (const m of byId.values()) {
        if (m.state === "live") live.push(m);
        else if (m.state === "upcoming") upcoming.push(m);
        else completed.push(m);
      }

      // Sort upcoming chronologically, completed most-recent first
      upcoming.sort((a, b) => a.dateTimeGMT.localeCompare(b.dateTimeGMT));
      completed.sort((a, b) => b.dateTimeGMT.localeCompare(a.dateTimeGMT));

      const result: MatchesResult = {
        configured: true,
        fetchedAt: new Date().toISOString(),
        lastSuccessAt,
        connectionStatus: firstErr ? "degraded" : "connected",
        activeProvider: "sportscore",
        providerLabel: "SportScore (Backup)",
        attribution: SPORTSCORE_ATTRIBUTION,
        ...(firstErr ? { error: firstErr.message, errorKind: firstErr.kind } : {}),
        live,
        upcoming,
        completed,
      };

      const ttl = live.length > 0 ? cfg.liveCacheTtlMs : cfg.fixturesCacheTtlMs;
      writeCache(cacheKey, result, ttl);
      return result;
    } catch (err) {
      const apiErr = err instanceof SportScoreApiError
        ? err
        : new SportScoreApiError("SportScore backup API is unavailable.", "unknown");
      const prev = staleCache.get(cacheKey) as MatchesResult | undefined;
      if (prev) {
        return {
          ...prev,
          stale: true,
          fetchedAt: new Date().toISOString(),
          connectionStatus: apiErr.kind === "rate_limit" ? "rate_limited" : "degraded",
          errorKind: apiErr.kind,
          retryAfterSeconds: Math.max(1, Math.ceil(apiErr.cooldownMs / 1000)),
          error: apiErr.message,
        };
      }
      return {
        configured: true,
        fetchedAt: new Date().toISOString(),
        lastSuccessAt,
        connectionStatus: apiErr.kind === "rate_limit" ? "rate_limited" : "degraded",
        activeProvider: "none",
        providerLabel: "Unavailable",
        attribution: null,
        errorKind: apiErr.kind,
        retryAfterSeconds: Math.max(1, Math.ceil(apiErr.cooldownMs / 1000)),
        error: apiErr.message,
        live: [],
        upcoming: [],
        completed: [],
      };
    }
  });
}

export function normalizeSportScoreDetails(raw: SportScoreMatchRaw): NormalizedMatchDetails {
  const homeName = String(raw.home || "Home").trim();
  const awayName = String(raw.away || "Away").trim();
  const state = classifyState(raw.status);
  const matchType = inferSportScoreFormat(raw);
  const oversLimit = matchType === "T10" ? 10 : inferOversLimit(matchType, raw.status_text || "");
  const homeInn = pickPrimaryInning(raw.home_innings);
  const awayInn = pickPrimaryInning(raw.away_innings);
  const { battingFirst } = resolveSportScoreOrder(raw, homeName, awayName, homeInn, awayInn, state, oversLimit);

  const rawInnings = Array.isArray(raw.scorecard?.innings) ? raw.scorecard!.innings! : [];
  const innings: NormalizedInning[] = rawInnings.map((inn, idx) => {
    const runsVal = typeof inn.batting_runs === "number" ? inn.batting_runs : null;
    // Match inning strictly by runs total when possible so team names never swap
    let teamSide: "home" | "away" = idx === 0 ? (battingFirst || "home") : (battingFirst === "away" ? "home" : "away");
    if (runsVal !== null) {
      const matchesHome = typeof homeInn?.runs === "number" && homeInn.runs === runsVal;
      const matchesAway = typeof awayInn?.runs === "number" && awayInn.runs === runsVal;
      if (matchesHome && !matchesAway) teamSide = "home";
      else if (matchesAway && !matchesHome) teamSide = "away";
    }

    const teamName = teamSide === "home" ? homeName : awayName;
    const summaryInn = teamSide === "home" ? homeInn : awayInn;
    const oversStr = summaryInn?.overs !== undefined && summaryInn?.overs !== null && String(summaryInn.overs).trim() !== ""
      ? legalBallsToOvers(oversToLegalBalls(summaryInn.overs))
      : (typeof inn.batting_balls === "number" && inn.batting_balls > 0 ? legalBallsToOvers(inn.batting_balls) : null);

    const legalBalls = oversStr ? oversToLegalBalls(oversStr) : 0;
    const runRate = runsVal !== null && legalBalls > 0 ? Number(((runsVal * 6) / legalBalls).toFixed(2)) : null;

    const batting: NormalizedBattingRow[] = Array.isArray(inn.batting)
      ? inn.batting.map((b) => ({
          batter: String(b.name || "Unknown"),
          dismissal: b.out ? (b.dismissal ? String(b.dismissal) : "out") : "not out",
          runs: Number(b.runs ?? 0),
          balls: Number(b.balls ?? 0),
          fours: Number(b.fours ?? 0),
          sixes: Number(b.sixes ?? 0),
          sr: Number(b.sr ?? 0),
        }))
      : [];

    const bowling: NormalizedBowlingRow[] = Array.isArray(inn.bowling)
      ? inn.bowling.map((bw) => ({
          bowler: String(bw.name || "Unknown"),
          overs: String(bw.overs ?? "0"),
          maidens: Number(bw.maidens ?? 0),
          runs: Number(bw.runs ?? 0),
          wickets: Number(bw.wickets ?? 0),
          economy: Number(bw.econ ?? 0),
        }))
      : [];

    return {
      inning: `${teamName} Inning ${inn.inning ?? idx + 1}`,
      teamName,
      runs: runsVal,
      wickets: typeof summaryInn?.wickets === "number" ? summaryInn.wickets : null,
      overs: oversStr,
      runRate,
      batting,
      bowling,
      extras: typeof inn.extras === "number"
        ? { total: inn.extras, b: 0, lb: 0, w: 0, nb: 0, p: 0 }
        : null,
      fallOfWickets: [],
      partnerships: [],
    };
  });

  const venueParts = [raw.venue, raw.venue_city].filter((p): p is string => Boolean(p && p.trim()));
  const venue = venueParts.length ? venueParts.join(", ") : "Data unavailable";
  const date = typeof raw.time === "string" && raw.time ? raw.time.slice(0, 10) : "Data unavailable";
  const statusText = (raw.result_text && raw.result_text.trim()) || raw.status_text || "Data unavailable";

  return {
    configured: true,
    stale: false,
    fetchedAt: new Date().toISOString(),
    lastSuccessAt,
    source: "sportscore",
    providerLabel: "SportScore (Backup)",
    attribution: SPORTSCORE_ATTRIBUTION,
    info: {
      tournament: String(raw.competition || "Data unavailable"),
      group: null,
      venue,
      date,
      toss: null,
      statusText,
    },
    innings,
    recentOvers: [],
    commentary: [],
    squads: [],
  };
}

export async function fetchSportScoreDetails(rawIdOrSlug: string): Promise<NormalizedMatchDetails> {
  const slug = stripSportScorePrefix(rawIdOrSlug);
  const cfg = getConfig();
  if (!cfg.enabled) {
    return {
      configured: false,
      stale: false,
      fetchedAt: new Date().toISOString(),
      lastSuccessAt,
      source: "sportscore",
      providerLabel: "SportScore (Disabled)",
      attribution: null,
      error: "SportScore backup provider is disabled.",
      info: {
        tournament: "Data unavailable",
        group: null,
        venue: "Data unavailable",
        date: "Data unavailable",
        toss: null,
        statusText: "SportScore backup provider is disabled.",
      },
      innings: [],
      recentOvers: [],
      commentary: [],
      squads: [],
    };
  }

  const cacheKey = `sportscore:detail:${slug}`;
  const cached = readCache<NormalizedMatchDetails>(cacheKey);
  if (cached) return cached;

  return dedupe(cacheKey, async () => {
    try {
      const resp = await requestSportScore<{ match?: SportScoreMatchRaw }>("/api/widget/match/", {
        sport: "cricket",
        slug,
      });
      if (!resp.match) {
        return {
          configured: true,
          stale: false,
          fetchedAt: new Date().toISOString(),
          lastSuccessAt,
          source: "sportscore",
          providerLabel: "SportScore (Backup)",
          attribution: SPORTSCORE_ATTRIBUTION,
          error: "Detailed match scorecard was not returned by SportScore for this fixture.",
          info: {
            tournament: "Data unavailable",
            group: null,
            venue: "Data unavailable",
            date: "Data unavailable",
            toss: null,
            statusText: "Data unavailable",
          },
          innings: [],
          recentOvers: [],
          commentary: [],
          squads: [],
        };
      }
      const normalized = normalizeSportScoreDetails(resp.match);
      writeCache(cacheKey, normalized, cfg.detailsCacheTtlMs);
      return normalized;
    } catch (err) {
      const apiErr = err instanceof SportScoreApiError
        ? err
        : new SportScoreApiError("Could not load match details from SportScore.", "unknown");
      const prev = staleCache.get(cacheKey) as NormalizedMatchDetails | undefined;
      if (prev) {
        return {
          ...prev,
          stale: true,
          error: apiErr.message,
          errorKind: apiErr.kind,
          retryAfterSeconds: Math.max(1, Math.ceil(apiErr.cooldownMs / 1000)),
        };
      }
      return {
        configured: true,
        stale: false,
        fetchedAt: new Date().toISOString(),
        lastSuccessAt,
        source: "sportscore",
        providerLabel: "SportScore (Backup)",
        attribution: SPORTSCORE_ATTRIBUTION,
        error: apiErr.message,
        errorKind: apiErr.kind,
        retryAfterSeconds: Math.max(1, Math.ceil(apiErr.cooldownMs / 1000)),
        info: {
          tournament: "Data unavailable",
          group: null,
          venue: "Data unavailable",
          date: "Data unavailable",
          toss: null,
          statusText: apiErr.message,
        },
        innings: [],
        recentOvers: [],
        commentary: [],
        squads: [],
      };
    }
  });
}

export function getSportScoreDiagnostics() {
  const cfg = getConfig();
  const activeCircuit = getActiveCircuit();
  return {
    enabled: cfg.enabled,
    baseUrl: cfg.baseUrl,
    liveCacheTtlSeconds: Math.round(cfg.liveCacheTtlMs / 1000),
    fixturesCacheTtlSeconds: Math.round(cfg.fixturesCacheTtlMs / 1000),
    detailsCacheTtlSeconds: Math.round(cfg.detailsCacheTtlMs / 1000),
    totalUpstreamRequests,
    inFlightRequests: inFlight.size,
    hasCachedMatches: Boolean(staleCache.get("sportscore:combinedMatches")),
    lastSuccessAt,
    attribution: SPORTSCORE_ATTRIBUTION,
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

export function __resetSportScoreStateForTests() {
  cache.clear();
  staleCache.clear();
  inFlight.clear();
  circuit = null;
  lastSuccessAt = null;
  totalUpstreamRequests = 0;
}
