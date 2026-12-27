import {
  fetchCricketDataDetails,
  fetchCricketDataMatches,
  fetchCricketDataScorecard,
  fetchCricketDataSquad,
  getCricketDataDiagnostics,
  type MatchesResult,
  type NormalizedMatchDetails,
} from "./cricketdata";
import {
  SPORTSCORE_ATTRIBUTION,
  fetchSportScoreDetails,
  fetchSportScoreMatches,
  getSportScoreDiagnostics,
  isSportScoreEnabled,
  isSportScoreMatchId,
} from "./sportscore";

let lastActiveProvider: "cricketdata" | "sportscore" | "none" = "cricketdata";
let lastFailoverReason: string | null = null;
let lastFailoverAt: string | null = null;

function shouldFailOverToSportScore(primary: MatchesResult): boolean {
  if (!isSportScoreEnabled()) return false;
  if (primary.connectionStatus === "rate_limited") return true;
  if (primary.connectionStatus === "auth_error") return true;
  if (primary.connectionStatus === "degraded") return true;
  if (primary.connectionStatus === "unconfigured") return true;
  if (primary.error) return true;
  return false;
}

function decoratePrimary(primary: MatchesResult): MatchesResult {
  lastActiveProvider = "cricketdata";
  lastFailoverReason = null;
  lastFailoverAt = null;
  return {
    ...primary,
    activeProvider: "cricketdata",
    providerLabel: "CricketData",
    attribution: null,
    primaryStatus: {
      provider: "cricketdata",
      connectionStatus: primary.connectionStatus,
      lastSuccessAt: primary.lastSuccessAt,
      ...(primary.errorKind ? { errorKind: primary.errorKind } : {}),
      ...(primary.retryAfterSeconds ? { retryAfterSeconds: primary.retryAfterSeconds } : {}),
      ...(primary.error ? { error: primary.error } : {}),
    },
  };
}

/**
 * Primary-first cricket match fetcher:
 * 1. Always queries CricketData first (respecting its TTL cache & circuit breaker).
 * 2. Calls SportScore ONLY when CricketData fails, is rate-limited, times out, auth-fails, or is unconfigured.
 * 3. Automatically switches back to CricketData as soon as CricketData recovers.
 * 4. Never mixes records from both providers in the same response.
 */
export async function fetchCricketMatches(options: { force?: boolean } = {}): Promise<MatchesResult> {
  const primary = await fetchCricketDataMatches(options);

  if (!shouldFailOverToSportScore(primary)) {
    return decoratePrimary(primary);
  }

  const reason = primary.error
    || (primary.connectionStatus === "unconfigured"
      ? "CricketData API key is not configured."
      : `CricketData status: ${primary.connectionStatus}.`);

  const backup = await fetchSportScoreMatches(options);
  const backupHasMatches = (backup.live.length + backup.upcoming.length + backup.completed.length) > 0;

  if (backupHasMatches && !backup.stale) {
    lastActiveProvider = "sportscore";
    lastFailoverReason = reason;
    lastFailoverAt = new Date().toISOString();
    return {
      ...backup,
      activeProvider: "sportscore",
      providerLabel: "SportScore (Backup)",
      attribution: SPORTSCORE_ATTRIBUTION,
      fallbackReason: reason,
      primaryStatus: {
        provider: "cricketdata",
        connectionStatus: primary.connectionStatus,
        lastSuccessAt: primary.lastSuccessAt,
        ...(primary.errorKind ? { errorKind: primary.errorKind } : {}),
        ...(primary.retryAfterSeconds ? { retryAfterSeconds: primary.retryAfterSeconds } : {}),
        ...(primary.error ? { error: primary.error } : {}),
      },
    };
  }

  // Both providers failed or SportScore returned empty/stale.
  const primaryHasStaleMatches = (primary.live.length + primary.upcoming.length + primary.completed.length) > 0;
  const combinedError = backup.error
    ? `CricketData: ${reason} | SportScore backup: ${backup.error}`
    : reason;

  if (primaryHasStaleMatches) {
    lastActiveProvider = "cricketdata";
    return {
      ...primary,
      stale: true,
      activeProvider: "cricketdata",
      providerLabel: "CricketData (Cached)",
      attribution: null,
      error: combinedError,
      primaryStatus: {
        provider: "cricketdata",
        connectionStatus: primary.connectionStatus,
        lastSuccessAt: primary.lastSuccessAt,
        ...(primary.errorKind ? { errorKind: primary.errorKind } : {}),
        ...(primary.retryAfterSeconds ? { retryAfterSeconds: primary.retryAfterSeconds } : {}),
        ...(primary.error ? { error: primary.error } : {}),
      },
    };
  }

  if (backupHasMatches) {
    lastActiveProvider = "sportscore";
    lastFailoverReason = reason;
    lastFailoverAt = new Date().toISOString();
    return {
      ...backup,
      stale: true,
      activeProvider: "sportscore",
      providerLabel: "SportScore (Cached Backup)",
      attribution: SPORTSCORE_ATTRIBUTION,
      fallbackReason: reason,
      error: combinedError,
      primaryStatus: {
        provider: "cricketdata",
        connectionStatus: primary.connectionStatus,
        lastSuccessAt: primary.lastSuccessAt,
        ...(primary.errorKind ? { errorKind: primary.errorKind } : {}),
        ...(primary.retryAfterSeconds ? { retryAfterSeconds: primary.retryAfterSeconds } : {}),
        ...(primary.error ? { error: primary.error } : {}),
      },
    };
  }

  lastActiveProvider = "none";
  return {
    configured: primary.configured || isSportScoreEnabled(),
    fetchedAt: new Date().toISOString(),
    lastSuccessAt: primary.lastSuccessAt || backup.lastSuccessAt,
    connectionStatus: primary.connectionStatus,
    activeProvider: "none",
    providerLabel: "Unavailable",
    attribution: null,
    errorKind: primary.errorKind || backup.errorKind,
    retryAfterSeconds: primary.retryAfterSeconds || backup.retryAfterSeconds,
    error: combinedError,
    primaryStatus: {
      provider: "cricketdata",
      connectionStatus: primary.connectionStatus,
      lastSuccessAt: primary.lastSuccessAt,
      ...(primary.errorKind ? { errorKind: primary.errorKind } : {}),
      ...(primary.retryAfterSeconds ? { retryAfterSeconds: primary.retryAfterSeconds } : {}),
      ...(primary.error ? { error: primary.error } : {}),
    },
    live: [],
    upcoming: [],
    completed: [],
  };
}

/**
 * Strictly routes match details by ID origin so data from CricketData
 * and SportScore are never combined for the same match.
 */
export async function fetchCricketMatchDetails(externalId: string): Promise<NormalizedMatchDetails> {
  if (isSportScoreMatchId(externalId)) {
    return fetchSportScoreDetails(externalId);
  }
  const details = await fetchCricketDataDetails(externalId);
  return {
    ...details,
    source: "cricketdata",
    providerLabel: "CricketData",
    attribution: null,
  };
}

export async function fetchCricketMatchScorecard(externalId: string) {
  if (isSportScoreMatchId(externalId)) {
    const details = await fetchSportScoreDetails(externalId);
    return {
      configured: details.configured,
      source: "sportscore" as const,
      providerLabel: "SportScore (Backup)",
      attribution: SPORTSCORE_ATTRIBUTION,
      data: details.innings.length ? details.innings : null,
      error: details.error,
    };
  }
  return fetchCricketDataScorecard(externalId);
}

export async function fetchCricketMatchSquad(externalId: string) {
  if (isSportScoreMatchId(externalId)) {
    const details = await fetchSportScoreDetails(externalId);
    return {
      configured: details.configured,
      source: "sportscore" as const,
      providerLabel: "SportScore (Backup)",
      attribution: SPORTSCORE_ATTRIBUTION,
      data: details.squads.length ? details.squads : null,
      error: details.error || (details.squads.length ? undefined : "Squad lists are not provided by SportScore for this match."),
    };
  }
  return fetchCricketDataSquad(externalId);
}

export function getCombinedProviderDiagnostics() {
  const primary = getCricketDataDiagnostics();
  const backup = getSportScoreDiagnostics();
  return {
    ...primary,
    activeProvider: lastActiveProvider,
    failover: {
      active: lastActiveProvider === "sportscore",
      reason: lastFailoverReason,
      since: lastFailoverAt,
    },
    providers: {
      cricketdata: primary,
      sportscore: backup,
    },
  };
}
