import { useMemo, useState } from "react";
import { Calendar, CloudOff, MapPin, RefreshCw, Star, Trophy } from "lucide-react";
import { TeamFlag } from "@/components/krikbuzz/TeamFlag";
import { ProviderBadge } from "@/components/krikbuzz/ProviderBadge";
import type { CricketDataPayload, CycleResult, ExternalMatch, Match } from "@/types/krikbuzz";

export function MatchesListView({
  mode,
  demoMode,
  demoMatch,
  cycleHistory,
  cricketData,
  loading,
  favourites,
  searchQuery,
  onToggleFavourite,
  onOpenDemo,
  onOpenExternal,
  onRefresh,
}: {
  mode: "live" | "upcoming" | "results" | "favourites";
  demoMode: boolean;
  demoMatch: Match | null;
  cycleHistory: CycleResult[];
  cricketData: CricketDataPayload | null;
  loading: boolean;
  favourites: string[];
  searchQuery: string;
  onToggleFavourite: (id: string) => void;
  onOpenDemo: () => void;
  onOpenExternal: (m: ExternalMatch) => void;
  onRefresh: () => void;
}) {
  const [formatFilter, setFormatFilter] = useState<string>("ALL");

  const title =
    mode === "live"
      ? "Live Matches"
      : mode === "upcoming"
        ? "Upcoming Matches"
        : mode === "results"
          ? "Completed Results"
          : "Favourite Matches";
  const subtitle =
    mode === "live"
      ? cricketData?.activeProvider === "sportscore"
        ? "All currently live matches via SportScore backup provider."
        : "All currently live matches from CricketData API."
      : mode === "upcoming"
        ? cricketData?.activeProvider === "sportscore"
          ? "Fixture schedule via SportScore backup provider."
          : "Live fixture schedule powered by CricketData API."
        : mode === "results"
          ? cricketData?.activeProvider === "sportscore"
            ? "Completed match results via SportScore backup provider."
            : "Completed official results from CricketData API."
          : "Your saved matches for quick one-click access.";

  const externalList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list: ExternalMatch[] = [];
    if (mode === "live") list = (cricketData?.live || []).filter((m) => m.state === "live");
    else if (mode === "upcoming") list = (cricketData?.upcoming || []).filter((m) => m.state === "upcoming");
    else if (mode === "results") list = (cricketData?.completed || []).filter((m) => m.state === "completed");
    else {
      list = [
        ...(cricketData?.live || []),
        ...(cricketData?.upcoming || []),
        ...(cricketData?.completed || []),
      ].filter((m) => favourites.includes(m.id));
    }
    return list.filter((m) => {
      if (formatFilter !== "ALL" && m.matchType.toUpperCase() !== formatFilter) return false;
      if (q && !`${m.name} ${m.venue} ${m.teams.join(" ")}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [cricketData, favourites, formatFilter, mode, searchQuery]);

  const totalUnfilteredCount = useMemo(() => {
    if (mode === "live") return (cricketData?.live || []).filter((m) => m.state === "live").length;
    if (mode === "upcoming") return (cricketData?.upcoming || []).filter((m) => m.state === "upcoming").length;
    if (mode === "results") return (cricketData?.completed || []).filter((m) => m.state === "completed").length;
    return externalList.length;
  }, [cricketData, externalList.length, mode]);

  const completedDemoCycles = useMemo(() => {
    if (!demoMode || mode !== "results") return [];
    if (formatFilter !== "ALL" && formatFilter !== "T20" && formatFilter !== "T20I") return [];
    return cycleHistory.filter((c) => c.status === "finished");
  }, [cycleHistory, demoMode, formatFilter, mode]);

  const showDemoCard =
    Boolean(demoMode && demoMatch) &&
    ((mode === "live" && demoMatch?.status === "live") ||
      (mode === "favourites" && favourites.includes("demo")));

  return (
    <div className="kb-page space-y-5">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold text-white tracking-tight">{title}</h1>
            {mode !== "favourites" && (
              <span className="text-xs font-bold tabular-nums px-2.5 py-0.5 rounded-full bg-white/10 text-[#e2e8f0] border border-white/10">
                {formatFilter !== "ALL" || searchQuery.trim()
                  ? `${externalList.length} of ${totalUnfilteredCount}`
                  : totalUnfilteredCount}
              </span>
            )}
          </div>
          <p className="text-xs text-[#8b9ab0] mt-0.5">{subtitle}</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {["ALL", "T20", "ODI", "TEST"].map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => setFormatFilter(fmt)}
              className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${formatFilter === fmt
                ? "bg-[#8df02a] text-[#091205] border-[#8df02a] font-bold"
                : "border-white/10 text-[#94a3b8] hover:text-white"
                }`}
            >
              {fmt}
            </button>
          ))}
          <button type="button" className="kb-btn-ghost" onClick={onRefresh}>
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Honest status banner when CricketData API key isn't set */}
      {!cricketData?.configured && mode !== "favourites" && (
        <div className="rounded-xl border border-sky-400/25 bg-sky-400/[0.06] p-4 flex items-start gap-3">
          <CloudOff size={18} className="text-sky-300 shrink-0 mt-0.5" />
          <div className="text-xs text-[#cbd5e1] leading-relaxed">
            <strong className="text-white block mb-0.5">CricketData API key not configured</strong>
            We never display sample fixtures as real live cricket. To load genuine {mode === "upcoming" ? "upcoming fixtures" : "international results"}, add{" "}
            <code className="text-[#8df02a]">CRICKETDATA_API_KEY</code> to your server <code className="text-[#8df02a]">.env</code> file and restart.
          </div>
        </div>
      )}

      {cricketData?.configured && mode !== "favourites" && (
        <div className="flex items-center justify-between gap-3 flex-wrap text-[11px] text-[#8b9ab0] px-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span
              className={`inline-flex items-center gap-1.5 font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${cricketData.connectionStatus === "rate_limited"
                ? "bg-amber-500/15 text-amber-300 border-amber-400/30"
                : cricketData.connectionStatus === "auth_error"
                  ? "bg-red-500/15 text-red-300 border-red-400/30"
                  : cricketData.connectionStatus === "degraded"
                    ? "bg-orange-500/15 text-orange-300 border-orange-400/30"
                    : "bg-[#8df02a]/10 text-[#8df02a] border-[#8df02a]/30"
                }`}
            >
              <i className={`w-1.5 h-1.5 rounded-full ${cricketData.connectionStatus === "rate_limited"
                ? "bg-amber-300"
                : cricketData.connectionStatus === "auth_error"
                  ? "bg-red-300"
                  : cricketData.connectionStatus === "degraded"
                    ? "bg-orange-300"
                    : "bg-[#8df02a]"
                }`} />
              {cricketData.connectionStatus === "rate_limited"
                ? "Rate Limited"
                : cricketData.connectionStatus === "auth_error"
                  ? "Auth Error"
                  : cricketData.connectionStatus === "degraded"
                    ? "Degraded"
                    : "API Connected"}
            </span>
            <ProviderBadge
              source={cricketData.activeProvider || "cricketdata"}
              attribution={cricketData.attribution}
              compact
            />
            {cricketData.lastSuccessAt && (
              <span>
                Last updated: {new Date(cricketData.lastSuccessAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                {cricketData.stale ? " (cached snapshot)" : ""}
              </span>
            )}
          </div>
          {loading && <span className="text-[#8df02a]">Checking cricket API…</span>}
        </div>
      )}

      {cricketData?.activeProvider === "sportscore" && !cricketData.error && cricketData.fallbackReason && (
        <div className="rounded-xl border border-emerald-400/25 bg-emerald-400/[0.06] px-4 py-2.5 text-xs text-emerald-100 flex items-center justify-between gap-3 flex-wrap">
          <span>
            Showing backup fixtures because CricketData API is temporarily unavailable ({cricketData.fallbackReason}).
          </span>
          <ProviderBadge source="sportscore" attribution={cricketData.attribution} compact />
        </div>
      )}

      {cricketData?.error && (
        <div
          className={`rounded-xl border p-4 text-xs flex items-start justify-between gap-4 flex-wrap ${cricketData.errorKind === "rate_limit"
            ? "border-amber-500/35 bg-amber-500/10 text-amber-100"
            : "border-red-500/30 bg-red-500/10 text-red-200"
            }`}
        >
          <div className="space-y-1 min-w-0 flex-1">
            <strong className="block font-bold">
              {cricketData.errorKind === "rate_limit"
                ? "CricketData API Rate Limit Active"
                : cricketData.errorKind === "auth_error"
                  ? "CricketData API Authentication Error"
                  : "CricketData API Unavailable"}
            </strong>
            <p className="leading-relaxed opacity-90">{cricketData.error}</p>
            {typeof cricketData.retryAfterSeconds === "number" && cricketData.retryAfterSeconds > 0 && (
              <p className="text-[11px] opacity-80">
                Retry available in approximately {Math.ceil(cricketData.retryAfterSeconds / 60)} min (automatic pause prevents extending the provider block).
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading || (cricketData.errorKind === "rate_limit" && (cricketData.retryAfterSeconds || 0) > 0)}
            className="kb-btn-ghost shrink-0 disabled:opacity-45"
          >
            <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
            <span>{cricketData.errorKind === "rate_limit" ? "Cooling Down" : "Retry"}</span>
          </button>
        </div>
      )}

      {/* Demo Match (clearly labeled, shown when USE_DEMO_DATA=true) */}
      {showDemoCard && demoMatch && (
        <div className="kb-card p-5 flex items-center justify-between gap-4 flex-wrap border border-amber-400/35">
          <button type="button" className="flex items-center gap-4 text-left flex-1 min-w-0" onClick={onOpenDemo}>
            <div className="flex items-center gap-1.5 shrink-0">
              <TeamFlag code={demoMatch.homeAbbr} name={demoMatch.homeTeam} size={38} />
              <TeamFlag code={demoMatch.awayAbbr} name={demoMatch.awayTeam} size={38} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/35 text-amber-200 text-[10px] font-extrabold uppercase tracking-wider">
                  DEMO · SIM
                </span>
                <span className="text-sm font-bold text-white truncate">
                  {demoMatch.homeTeam} vs {demoMatch.awayTeam}
                </span>
              </div>
              <div className="text-xs text-[#8b9ab0] mt-1">
                {demoMatch.homeAbbr} {demoMatch.runs}/{demoMatch.wickets} ({demoMatch.overs} ov) · Simulated MySQL T20 Match
              </div>
            </div>
          </button>
          <button
            type="button"
            className={`kb-icon-circle ${favourites.includes("demo") ? "text-[#facc15]" : ""}`}
            onClick={() => onToggleFavourite("demo")}
            aria-label="Toggle demo match favourite"
          >
            <Star size={16} fill={favourites.includes("demo") ? "#facc15" : "none"} />
          </button>
        </div>
      )}

      {/* Persisted completed demo match results */}
      {completedDemoCycles.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {completedDemoCycles.map((c) => (
            <button key={c.cycle} type="button" className="kb-card p-5 text-left hover:border-[#8df02a]/40 transition-colors" onClick={onOpenDemo}>
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-white/10 text-[#cbd5e1]">
                  Completed · Demo T20 #{c.cycle}
                </span>
                <Trophy size={14} className="text-[#facc15]" />
              </div>
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <TeamFlag code="IND" name="India" size={32} />
                  <div>
                    <div className="text-sm font-bold text-white">IND vs AUS</div>
                    <div className="text-xs text-[#8b9ab0]">{c.overs} overs · RR {c.runRate.toFixed(2)}</div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xl font-extrabold text-white tabular-nums">
                    {c.runs}/{c.wickets}
                  </div>
                  <div className="text-[11px] text-[#8df02a]">
                    {c.fours}×4 · {c.sixes}×6
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* External CricketData API Matches */}
      {externalList.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {externalList.map((m) => {
            const isFav = favourites.includes(m.id);
            return (
              <div key={m.id} className="kb-card p-5 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <button type="button" className="text-left flex-1 min-w-0" onClick={() => onOpenExternal(m)}>
                    <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                      <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${m.state === "live"
                        ? "bg-red-500/20 text-red-300"
                        : m.state === "upcoming"
                          ? "bg-purple-500/20 text-purple-300"
                          : "bg-white/10 text-[#cbd5e1]"
                        }`}>
                        {m.state}
                      </span>
                      <span className="text-[10px] font-bold text-[#8df02a]">{m.matchType}</span>
                      <ProviderBadge
                        source={m.source}
                        attribution={m.source === "sportscore" ? cricketData?.attribution : null}
                        compact
                      />
                      {m.teams.some((t) => /^tbc$/i.test(t.trim())) && (
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-200 border border-amber-400/25">
                          Teams TBD
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-white truncate">{m.name}</h3>
                    <div className="flex items-center gap-1.5 text-[11px] text-[#8b9ab0] mt-1">
                      <MapPin size={12} /> <span className="truncate">{m.venue}</span>
                    </div>
                    {m.date && (
                      <div className="flex items-center gap-1.5 text-[11px] text-[#64748b] mt-0.5">
                        <Calendar size={12} /> <span>{m.date}</span>
                      </div>
                    )}
                  </button>
                  <button
                    type="button"
                    className={`kb-icon-circle ${isFav ? "text-[#facc15]" : ""}`}
                    onClick={() => onToggleFavourite(m.id)}
                    aria-label="Toggle favourite"
                  >
                    <Star size={15} fill={isFav ? "#facc15" : "none"} />
                  </button>
                </div>
                {(m.teamSummaries?.some((t) => t.score) || m.score.length > 0) ? (
                  <div className="grid grid-cols-2 gap-2.5 pt-2.5 border-t border-white/[0.06]">
                    {m.teamSummaries?.length
                      ? m.teamSummaries.slice(0, 2).map((ts, idx) => (
                        <div key={idx} className="flex items-center gap-2.5 min-w-0">
                          <TeamFlag code={ts.shortname} name={ts.name} img={ts.img} size={32} />
                          <div className="text-xs min-w-0">
                            <span className="text-[#8b9ab0] block truncate">{ts.name}</span>
                            <strong className="text-white tabular-nums">
                              {ts.score ? `${ts.score.r}/${ts.score.w} (${ts.score.oversFormatted})` : "Yet to bat"}
                            </strong>
                          </div>
                        </div>
                      ))
                      : m.score.slice(0, 2).map((s, idx) => {
                        const teamLabel = s.inning.replace(/\s+Inning.*$/i, "").trim();
                        const info = m.teamInfo.find((t) => t.name.toLowerCase() === teamLabel.toLowerCase()) || m.teamInfo[idx];
                        return (
                          <div key={idx} className="flex items-center gap-2.5 min-w-0">
                            <TeamFlag code={info?.shortname || teamLabel} name={teamLabel} img={info?.img} size={32} />
                            <div className="text-xs min-w-0">
                              <span className="text-[#8b9ab0] block truncate">{teamLabel}</span>
                              <strong className="text-white tabular-nums">
                                {s.r}/{s.w} ({s.o})
                              </strong>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5 pt-2.5 border-t border-white/[0.06]">
                    {m.teams.slice(0, 2).map((teamName, idx) => {
                      const info = m.teamInfo.find((t) => t.name.toLowerCase() === teamName.toLowerCase()) || m.teamInfo[idx];
                      return (
                        <div key={`${teamName}-${idx}`} className="flex items-center gap-2.5 min-w-0">
                          <TeamFlag code={info?.shortname || teamName} name={teamName} img={info?.img} size={32} />
                          <span className="text-xs font-medium text-[#cbd5e1] truncate">{teamName}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
                {m.statusText && (
                  <div className="text-xs text-[#8df02a] font-medium">{m.statusText}</div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Empty State */}
      {!showDemoCard && completedDemoCycles.length === 0 && externalList.length === 0 && (
        <div className="kb-card p-10 text-center">
          <div className="w-12 h-12 rounded-2xl bg-white/5 mx-auto flex items-center justify-center mb-3 text-[#8df02a]">
            {mode === "favourites" ? <Star size={22} /> : mode === "upcoming" ? <Calendar size={22} /> : <Trophy size={22} />}
          </div>
          <h3 className="text-sm font-bold text-white">
            {mode === "favourites"
              ? "No favourite matches saved yet"
              : mode === "live"
                ? "No live matches right now"
                : mode === "upcoming"
                  ? "No upcoming matches to display"
                  : "No completed match results yet"}
          </h3>
          <p className="text-xs text-[#8b9ab0] mt-1 max-w-md mx-auto">
            {mode === "favourites"
              ? "Tap the star icon on any live or upcoming match to keep it pinned here."
              : !cricketData?.configured
                ? "Add CRICKETDATA_API_KEY to your server .env file to load genuine fixtures."
                : cricketData?.error
                  ? `Could not load fixtures: ${cricketData.error}`
                  : searchQuery.trim() || formatFilter !== "ALL"
                    ? "No fixtures match your current search or format filter. Try switching to ALL."
                    : mode === "live"
                      ? "No live matches were returned by the active cricket provider right now. Try refreshing."
                      : mode === "upcoming"
                        ? "No upcoming matches were returned by the active cricket provider right now. Try refreshing."
                        : "No completed matches were returned by the active cricket provider right now."}
          </p>
        </div>
      )}
    </div>
  );
}
