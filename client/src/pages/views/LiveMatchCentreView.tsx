import { useEffect, useMemo, useState } from "react";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Info,
  LoaderCircle,
  MapPin,
  RefreshCw,
  Share2,
  Star,
  Trophy,
  Users,
  Zap,
} from "lucide-react";
import {
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
} from "recharts";
import { TeamFlag } from "@/components/krikbuzz/TeamFlag";
import { ProviderBadge } from "@/components/krikbuzz/ProviderBadge";
import { LiveMatchStatsTab } from "@/components/krikbuzz/LiveMatchStatsTab";
import { deliveryLabel, deliveryTone } from "@/components/krikbuzz/BallChip";
import { krikbuzzApi } from "@/services/krikbuzzApi";
import type {
  Ball,
  ExternalMatch,
  Match,
  MatchAnalytics,
  NormalizedInning,
  NormalizedMatchDetails,
  NormalizedRecentOver,
  WinPrediction,
} from "@/types/krikbuzz";

type CenterTab = "overview" | "scorecard" | "commentary" | "statistics" | "squads" | "preview";
const TABS: Array<{ key: CenterTab; label: string }> = [
  { key: "overview", label: "Overview" },
  { key: "scorecard", label: "Scorecard" },
  { key: "commentary", label: "Commentary" },
  { key: "statistics", label: "Statistics" },
  { key: "squads", label: "Squads" },
  { key: "preview", label: "Match Preview" },
];

function computeDemoRecentOvers(balls: Ball[]): NormalizedRecentOver[] {
  const byOver = new Map<number, Ball[]>();
  for (const b of balls) {
    const arr = byOver.get(b.over) || [];
    arr.push(b);
    byOver.set(b.over, arr);
  }
  return Array.from(byOver.entries())
    .sort((a, b) => b[0] - a[0])
    .slice(0, 3)
    .map(([over, overBalls]) => ({
      over,
      teamLabel: "IND",
      balls: overBalls.map((b) => ({
        label: deliveryLabel(b),
        tone:
          deliveryTone(b) === "is-wicket"
            ? "wicket"
            : deliveryTone(b) === "is-boundary"
              ? "boundary"
              : deliveryTone(b) === "is-extra"
                ? "extra"
                : deliveryTone(b) === "is-dot"
                  ? "dot"
                  : "run",
      })),
    }));
}

function estimateDemoPrediction(match: Match | null): WinPrediction {
  const teamA = match?.homeTeam || "India";
  const teamB = match?.awayTeam || "Australia";
  if (!match) {
    return { teamA: { name: teamA, pct: 50 }, teamB: { name: teamB, pct: 50 }, note: "Waiting for match state.", provider: "estimate" };
  }
  const par = match.oversLimit * 8.5;
  const pct = Math.max(15, Math.min(90, Math.round(50 + (match.runs - par * (match.legalBalls / (match.oversLimit * 6 || 120))) * 0.65 - match.wickets * 2.1)));
  return {
    teamA: { name: teamA, pct },
    teamB: { name: teamB, pct: 100 - pct },
    note: "Estimate based on current demo match situation.",
    provider: "estimate",
  };
}

export function LiveMatchCentreView({
  demoMode,
  match,
  balls,
  analytics,
  connection,
  isFavourite,
  onToggleFavourite,
  onBack,
  onRefresh,
  refreshing,
  onToast,
  selectedExternal,
  onClearExternal,
  initialTab,
}: {
  demoMode: boolean;
  match: Match | null;
  balls: Ball[];
  analytics: MatchAnalytics | null;
  connection: "connecting" | "live" | "reconnecting" | "offline";
  isFavourite: boolean;
  onToggleFavourite: (id: string) => void;
  onBack: () => void;
  onRefresh: () => void;
  refreshing: boolean;
  onToast: (msg: string) => void;
  selectedExternal: ExternalMatch | null;
  onClearExternal: () => void;
  initialTab?: CenterTab;
}) {
  const [tab, setTab] = useState<CenterTab>(initialTab || "scorecard");
  const [inningIdx, setInningIdx] = useState(0);
  const [commFilter, setCommFilter] = useState<"all" | "wickets" | "boundaries">("all");
  const [extDetails, setExtDetails] = useState<NormalizedMatchDetails | null>(null);
  const [extLoading, setExtLoading] = useState(false);
  const [prediction, setPrediction] = useState<WinPrediction | null>(null);
  const [predLoading, setPredLoading] = useState(false);

  const isExternal = Boolean(selectedExternal);
  const isUpcomingExternal = Boolean(selectedExternal && selectedExternal.state === "upcoming");

  // Respect requested tab when deep-linking from Overview actions (Watch/Scorecard/Commentary/Stats)
  useEffect(() => {
    if (isUpcomingExternal) setTab("overview");
    else if (initialTab) setTab(initialTab);
    else setTab("scorecard");
  }, [initialTab, isUpcomingExternal, selectedExternal?.id]);

  // Fetch normalized CricketData match details only when match has started (skip scorecard call for upcoming)
  useEffect(() => {
    setInningIdx(0);
    if (!selectedExternal || selectedExternal.state === "upcoming") {
      setExtDetails(null);
      return;
    }
    let alive = true;
    setExtLoading(true);
    void krikbuzzApi
      .getExternalDetails(selectedExternal.id)
      .then((res) => {
        if (alive) setExtDetails(res);
      })
      .catch(() => {
        if (alive) setExtDetails(null);
      })
      .finally(() => {
        if (alive) setExtLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [selectedExternal]);

  // Fetch win probability estimate (uses Gemini backend when available, with accurate mapped scores)
  useEffect(() => {
    let alive = true;
    const extSummaries = isExternal ? (selectedExternal!.teamSummaries || []) : [];
    const teamA = isExternal
      ? extSummaries[0]?.name || selectedExternal!.teams[0] || selectedExternal!.teamInfo[0]?.name || "Team A"
      : match?.homeTeam || "India";
    const teamB = isExternal
      ? extSummaries[1]?.name || selectedExternal!.teams[1] || selectedExternal!.teamInfo[1]?.name || "Team B"
      : match?.awayTeam || "Australia";
    const scoreSummary = isExternal
      ? (extSummaries.length
        ? extSummaries
          .map((t) => `${t.name}: ${t.score ? `${t.score.r}/${t.score.w} (${t.score.oversFormatted} ov)` : "Yet to bat"}${t.inningsOrder ? ` [Inn ${t.inningsOrder}]` : ""}`)
          .join(" | ") +
        (selectedExternal!.chase
          ? ` | Target ${selectedExternal!.chase.targetRuns}, ${selectedExternal!.chase.chasingTeam} need ${selectedExternal!.chase.runsRemaining} in ${selectedExternal!.chase.oversRemaining} ov (RRR ${selectedExternal!.chase.requiredRunRate})`
          : "")
        : selectedExternal!.score.map((s) => `${s.inning}: ${s.r}/${s.w} (${s.o} ov)`).join(" | "))
      : match
        ? `${match.homeAbbr} ${match.runs}/${match.wickets} (${match.overs} ov, CRR ${match.runRate.toFixed(2)})`
        : "";
    const statusText = isExternal ? selectedExternal!.statusText : (match?.status || "");

    if (!scoreSummary && !statusText) {
      setPrediction(estimateDemoPrediction(match));
      return;
    }
    setPredLoading(true);
    void krikbuzzApi
      .predictMatch({ teamA, teamB, scoreSummary, statusText })
      .then((res) => {
        if (alive) setPrediction(res);
      })
      .catch(() => {
        if (alive) setPrediction(isExternal ? { teamA: { name: teamA, pct: 50 }, teamB: { name: teamB, pct: 50 }, note: "Estimate unavailable.", provider: "estimate" } : estimateDemoPrediction(match));
      })
      .finally(() => {
        if (alive) setPredLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [isExternal, match?.id, match?.status, Math.floor((match?.legalBalls || 0) / 18), selectedExternal?.id]);

  // Unified display variables mapped strictly from API inningsOrder (never assuming teams[0] === score[0])
  const extTeamA = isExternal ? selectedExternal!.teamSummaries?.[0] : undefined;
  const extTeamB = isExternal ? selectedExternal!.teamSummaries?.[1] : undefined;

  const teamAName = isExternal
    ? extTeamA?.name || selectedExternal!.teams[0] || selectedExternal!.teamInfo[0]?.name || "Team A"
    : match?.homeTeam || "India";
  const teamBName = isExternal
    ? extTeamB?.name || selectedExternal!.teams[1] || selectedExternal!.teamInfo[1]?.name || "Team B"
    : match?.awayTeam || "Australia";
  const teamAAbbr = isExternal
    ? extTeamA?.shortname || selectedExternal!.teamInfo[0]?.shortname || teamAName.slice(0, 3).toUpperCase()
    : match?.homeAbbr || "IND";
  const teamBAbbr = isExternal
    ? extTeamB?.shortname || selectedExternal!.teamInfo[1]?.shortname || teamBName.slice(0, 3).toUpperCase()
    : match?.awayAbbr || "AUS";
  const teamAImg = isExternal ? extTeamA?.img || selectedExternal!.teamInfo[0]?.img : undefined;
  const teamBImg = isExternal ? extTeamB?.img || selectedExternal!.teamInfo[1]?.img : undefined;

  const teamAScore = isExternal
    ? (extTeamA
      ? (extTeamA.score ? { r: extTeamA.score.r, w: extTeamA.score.w, o: extTeamA.score.oversFormatted, inning: `${extTeamA.name} Inning ${extTeamA.inningsOrder ?? 1}` } : null)
      : (selectedExternal!.score[0] || null))
    : match
      ? { r: match.runs, w: match.wickets, o: match.overs, inning: `${match.homeTeam} Innings` }
      : null;
  const teamBScore = isExternal
    ? (extTeamB
      ? (extTeamB.score ? { r: extTeamB.score.r, w: extTeamB.score.w, o: extTeamB.score.oversFormatted, inning: `${extTeamB.name} Inning ${extTeamB.inningsOrder ?? 2}` } : null)
      : (selectedExternal!.score[1] || null))
    : match?.targetRuns
      ? { r: match.targetRuns - 1, w: 0, o: `${match.oversLimit}.0`, inning: `${match.awayTeam} Innings` }
      : null;

  const headerTitle = isExternal ? selectedExternal!.name.split(",")[0].trim() : `${teamAName} vs ${teamBName}`;
  const tournamentText = isExternal
    ? extDetails?.info.tournament && extDetails.info.tournament !== "Data unavailable"
      ? extDetails.info.tournament
      : selectedExternal!.tournament || selectedExternal!.matchType
    : "Simulated Demo Match · Local MySQL Engine";
  const groupText = isExternal ? extDetails?.info.group || selectedExternal!.group || null : `Cycle #${match?.cycle ?? 1}`;
  const venueText = isExternal
    ? (extDetails?.info.venue && extDetails.info.venue !== "Data unavailable" ? extDetails.info.venue : selectedExternal!.venue)
    : "Krikbuzz Demo Arena (Not Official)";
  const dateText = isExternal
    ? (extDetails?.info.date && extDetails.info.date !== "Data unavailable" ? extDetails.info.date : selectedExternal!.date || "Data unavailable")
    : "Live Simulation";
  const tossText = isExternal
    ? extDetails?.info.toss || selectedExternal!.toss || "Data unavailable"
    : "Data unavailable (demo simulator)";

  const extChase = isExternal ? selectedExternal!.chase : null;
  const statusBanner = isExternal
    ? (extChase && extChase.runsRemaining > 0 && selectedExternal!.state === "live"
      ? `${extChase.chasingTeam} need ${extChase.runsRemaining} runs in ${extChase.oversRemaining} overs (Target: ${extChase.targetRuns}${extChase.requiredRunRate !== null ? ` · RRR: ${extChase.requiredRunRate.toFixed(2)}` : ""})`
      : selectedExternal!.statusText || extDetails?.info.statusText || "Match status unavailable")
    : match?.requiredRuns !== null && match?.requiredRuns !== undefined && match.targetRuns
      ? `${teamBName} need ${match.requiredRuns} runs from ${match.ballsRemaining} balls`
      : match?.status === "finished"
        ? `Innings complete — ${teamAName} finished at ${match.runs}/${match.wickets} (${match.overs} ov)`
        : `1st Innings in progress — CRR: ${match ? match.runRate.toFixed(2) : "—"} · Over ${match?.currentOver ?? 1}`;

  // Normalized innings list for Scorecard tab
  const inningsList: NormalizedInning[] = useMemo(() => {
    if (isExternal) {
      if (extDetails?.innings.length) return extDetails.innings;
      if (selectedExternal!.teamSummaries?.length) {
        return selectedExternal!.teamSummaries.map((ts, idx) => ({
          inning: `${ts.name} Innings`,
          teamName: ts.name,
          runs: ts.score ? ts.score.r : null,
          wickets: ts.score ? ts.score.w : null,
          overs: ts.score ? ts.score.oversFormatted : null,
          runRate: null,
          batting: [],
          bowling: [],
          extras: null,
          fallOfWickets: [],
          partnerships: [],
          key: idx,
        }));
      }
      return selectedExternal!.score.map((s) => ({
        inning: s.inning,
        teamName: s.inning.replace(/\s+Inning.*$/i, "").trim() || s.inning,
        runs: s.r,
        wickets: s.w,
        overs: String(s.o),
        runRate: null,
        batting: [],
        bowling: [],
        extras: null,
        fallOfWickets: [],
        partnerships: [],
      }));
    }
    const demoBats = (analytics?.batting || []).map((b) => ({
      batter: b.batter,
      dismissal: b.outs > 0 ? "out (demo sim)" : (b.batter === match?.striker ? "batting *" : "not out"),
      runs: b.runs,
      balls: b.balls,
      fours: b.fours,
      sixes: b.sixes,
      sr: b.sr,
    }));
    const demoBowls = (analytics?.bowling || []).map((b) => ({
      bowler: b.bowler,
      overs: b.overs,
      maidens: 0,
      runs: b.runs,
      wickets: b.wickets,
      economy: b.econ,
    }));
    const demoExtras = analytics
      ? {
        total: analytics.breakdown.extras,
        b: 0,
        lb: 0,
        w: analytics.breakdown.extras,
        nb: 0,
        p: 0,
      }
      : null;
    const demoFow = balls
      .filter((b) => b.isWicket)
      .map((b, idx) => `${idx + 1} (${b.batter}, ${b.over}.${b.ballNo} ov)`);

    return [
      {
        inning: `${teamAName} Innings`,
        teamName: teamAName,
        runs: match?.runs ?? 0,
        wickets: match?.wickets ?? 0,
        overs: match?.overs ?? "0.0",
        runRate: match?.runRate ?? 0,
        batting: demoBats,
        bowling: demoBowls,
        extras: demoExtras,
        fallOfWickets: demoFow,
        partnerships: [],
      },
      {
        inning: `${teamBName} Innings`,
        teamName: teamBName,
        runs: null,
        wickets: null,
        overs: null,
        runRate: null,
        batting: [],
        bowling: [],
        extras: null,
        fallOfWickets: [],
        partnerships: [],
      },
    ];
  }, [analytics, balls, extDetails, isExternal, match, selectedExternal, teamAName, teamBName]);

  const activeInning = inningsList[inningIdx] || inningsList[0] || null;
  const recentOvers: NormalizedRecentOver[] = useMemo(
    () => (isExternal ? extDetails?.recentOvers || [] : computeDemoRecentOvers(balls)),
    [balls, extDetails?.recentOvers, isExternal],
  );

  const filteredDemoBalls = useMemo(() => {
    const rev = [...balls].reverse();
    if (commFilter === "wickets") return rev.filter((b) => b.isWicket);
    if (commFilter === "boundaries") return rev.filter((b) => b.batterRuns === 4 || b.batterRuns === 6);
    return rev;
  }, [balls, commFilter]);

  const activePrediction = prediction || estimateDemoPrediction(isExternal ? null : match);
  const predDonut = [
    { name: activePrediction.teamA.name, value: activePrediction.teamA.pct, color: "#8df02a" },
    { name: activePrediction.teamB.name, value: activePrediction.teamB.pct, color: "#94a3b8" },
  ];

  const activeFavId = isExternal ? selectedExternal!.id : "demo";

  const shareMatch = async () => {
    const text = `${headerTitle} — ${statusBanner} on Krikbuzz Live`;
    try {
      if (navigator.share) await navigator.share({ title: "Krikbuzz Live", text, url: window.location.href });
      else {
        await navigator.clipboard.writeText(text);
        onToast("Match summary copied to clipboard.");
      }
    } catch {
      /* cancelled */
    }
  };

  // In real-data mode (USE_DEMO_DATA=false), never silently show demo IND vs AUS when no official match is selected
  if (!isExternal && !demoMode) {
    return (
      <div className="kb-page">
        <div className="kb-card p-10 text-center max-w-xl mx-auto mt-8">
          <Trophy size={28} className="text-[#8df02a] mx-auto mb-3" />
          <h2 className="text-lg font-bold text-white">No official match selected</h2>
          <p className="text-xs text-[#8b9ab0] mt-1.5 mb-5">
            Demo mode is disabled (<code>USE_DEMO_DATA=false</code>). Select an official match from Overview, Upcoming, or Results to inspect live details and scorecards.
          </p>
          <button type="button" className="kb-btn-lime" onClick={onBack}>
            Back to Overview
          </button>
        </div>
      </div>
    );
  }

  const isFullWidthTab = tab === "statistics";

  return (
    <div className={`kb-page ${isFullWidthTab ? "space-y-4" : "kb-details-grid"}`}>
      {/* LEFT / MAIN MATCH DETAILS COLUMN */}
      <div className="space-y-4 min-w-0">
        {/* Breadcrumb */}
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-1.5 text-xs text-[#8b9ab0]">
            <button
              type="button"
              className="hover:text-white inline-flex items-center gap-1"
              onClick={isExternal ? onClearExternal : onBack}
            >
              <ChevronLeft size={14} /> Live Matches
            </button>
            <ChevronRight size={13} />
            <span className="text-white font-medium truncate max-w-[260px]">{headerTitle}</span>
          </div>

          <div className="flex items-center gap-2">
            {isExternal && demoMode && (
              <button type="button" className="kb-btn-ghost" onClick={onClearExternal}>
                Demo Match
              </button>
            )}
            <button type="button" className="kb-btn-ghost" onClick={onRefresh}>
              <RefreshCw size={13} className={refreshing || extLoading ? "animate-spin" : ""} />
              <span>Refresh</span>
            </button>
            <button type="button" className="kb-icon-circle w-8 h-8" onClick={shareMatch} aria-label="Share match">
              <Share2 size={14} />
            </button>
            <button
              type="button"
              className={`kb-icon-circle w-8 h-8 ${isFavourite ? "text-[#facc15]" : ""}`}
              onClick={() => {
                onToggleFavourite(activeFavId);
                onToast(isFavourite ? "Removed from favourites." : "Added to favourites.");
              }}
              aria-label="Toggle favourite"
            >
              <Star size={14} fill={isFavourite ? "#facc15" : "none"} />
            </button>
          </div>
        </div>

        {/* Match Header */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h1 className="text-2xl sm:text-[28px] font-extrabold text-white tracking-tight leading-tight">
              {headerTitle}
            </h1>
            {isExternal ? (
              <div className="flex items-center gap-2 flex-wrap">
                <ProviderBadge
                  source={selectedExternal!.source}
                  attribution={selectedExternal!.source === "sportscore" ? (extDetails?.attribution || { label: "Powered by SportScore", url: "https://sportscore.com/" }) : null}
                />
                <span className="kb-live-pill-green">
                  <span className="kb-live-dot-green" />
                  {selectedExternal!.state.toUpperCase()}
                </span>
              </div>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/35 text-amber-200 text-[11px] font-extrabold tracking-wider">
                DEMO · {match?.status === "finished" ? "ENDED" : "SIM"}
              </span>
            )}
          </div>

          <div className="flex items-center gap-x-5 gap-y-1.5 flex-wrap text-xs text-[#94a3b8]">
            <span className="inline-flex items-center gap-1.5">
              <Trophy size={13} className="text-[#8df02a]" />
              <span>
                {tournamentText}
                {groupText ? `, ${groupText}` : ""}
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <MapPin size={13} className="text-[#94a3b8]" />
              <span>{venueText}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Calendar size={13} className="text-[#94a3b8]" />
              <span>{dateText}</span>
            </span>
          </div>
        </div>

        {/* API error / rate limit banner when present */}
        {isExternal && extDetails?.error && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
            {selectedExternal!.source === "sportscore" ? "SportScore backup notice" : "CricketData API notice"}: {extDetails.error}
          </div>
        )}

        {/* Large Scoreboard Card matching reference */}
        <section className="kb-ref-scoreboard">
          <div className="kb-ref-scoreboard-teams">
            <div className="flex items-center gap-4 min-w-0">
              <TeamFlag code={teamAAbbr} name={teamAName} img={teamAImg} size={58} />
              <div className="text-left">
                <div className="text-sm font-semibold text-[#e2e8f0] truncate flex items-center gap-2">
                  <span>{teamAName}</span>
                  {isExternal && extTeamA?.inningsOrder && (
                    <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-white/10 text-[#94a3b8]">
                      {extTeamA.inningsOrder === 1 ? "1st Inn" : "2nd Inn"}
                    </span>
                  )}
                </div>
                <div className="flex items-baseline gap-2 flex-wrap mt-0.5">
                  <span className="text-3xl sm:text-4xl font-extrabold text-white tabular-nums tracking-tight">
                    {teamAScore ? `${teamAScore.r}/${teamAScore.w}` : "—"}
                  </span>
                  <span className="text-xs sm:text-sm text-[#94a3b8]">
                    {teamAScore ? `(${teamAScore.o} ov)` : "(Yet to bat)"}
                  </span>
                </div>
              </div>
            </div>

            <div className="kb-ref-divider" aria-hidden="true" />

            <div className="flex items-center gap-4 min-w-0">
              <TeamFlag code={teamBAbbr} name={teamBName} img={teamBImg} size={58} />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#e2e8f0] truncate flex items-center gap-2">
                  <span>{teamBName}</span>
                  {isExternal && extTeamB?.inningsOrder && (
                    <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-white/10 text-[#94a3b8]">
                      {extTeamB.inningsOrder === 1 ? "1st Inn" : "2nd Inn"}
                    </span>
                  )}
                </div>
                <div className="flex items-baseline gap-2 flex-wrap mt-0.5">
                  <span className="text-3xl sm:text-4xl font-extrabold text-white tabular-nums tracking-tight">
                    {teamBScore ? `${teamBScore.r}/${teamBScore.w}` : "—"}
                  </span>
                  <span className="text-xs sm:text-sm text-[#94a3b8]">
                    {teamBScore ? `(${teamBScore.o} ov)` : "(Yet to bat)"}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="kb-ref-status-strip">
            {statusBanner}
          </div>
        </section>

        {/* Pill Tabs */}
        <div className="kb-pill-bar" role="tablist" aria-label="Match details tabs">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              className={`kb-pill-tab ${tab === t.key ? "is-active" : ""}`}
              onClick={() => setTab(t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* SCORECARD TAB */}
        {tab === "scorecard" && isUpcomingExternal && (
          <div className="kb-card p-10 text-center space-y-2">
            <Calendar size={26} className="text-[#a78bfa] mx-auto" />
            <h3 className="text-sm font-bold text-white">Match has not started yet</h3>
            <p className="text-xs text-[#8b9ab0] max-w-md mx-auto">
              Scorecards are only available once play begins. {teamAName === "TBC" || teamBName === "TBC" ? "Teams are still to be confirmed (TBC). " : ""}
              Scheduled: {dateText} · {venueText}
            </p>
          </div>
        )}

        {tab === "scorecard" && !isUpcomingExternal && (
          <div className="space-y-4">
            {/* Innings Selector Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {inningsList.map((inn, idx) => (
                <button
                  key={`${inn.inning}-${idx}`}
                  type="button"
                  onClick={() => setInningIdx(idx)}
                  className={`kb-inning-btn ${idx === inningIdx ? "is-active" : ""}`}
                >
                  <span>{inn.inning}</span>
                  <span className="tabular-nums opacity-90">
                    {inn.runs !== null && inn.wickets !== null
                      ? `(${inn.runs}/${inn.wickets}${inn.overs ? `, ${inn.overs} ov` : ""})`
                      : "(Yet to bat)"}
                  </span>
                </button>
              ))}
            </div>

            {extLoading && isExternal ? (
              <div className="kb-card p-10 flex items-center justify-center gap-2 text-sm text-[#8df02a]">
                <LoaderCircle size={18} className="animate-spin" />
                <span>Loading scorecard from {selectedExternal?.source === "sportscore" ? "SportScore" : "CricketData API"}…</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                {/* Batting Table */}
                <div className="kb-card overflow-hidden xl:col-span-7">
                  <div className="kb-card-header-bar">
                    <span>{activeInning?.teamName || teamAName} – Batting</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="kb-table">
                      <thead>
                        <tr>
                          <th>Batter</th>
                          <th>Dismissal</th>
                          <th className="text-right">R</th>
                          <th className="text-right">B</th>
                          <th className="text-right">4s</th>
                          <th className="text-right">6s</th>
                          <th className="text-right">SR</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeInning?.batting.length ? (
                          activeInning.batting.map((b, i) => (
                            <tr key={`${b.batter}-${i}`}>
                              <td className="font-semibold text-white whitespace-nowrap">{b.batter}</td>
                              <td className="text-xs text-[#94a3b8] whitespace-nowrap">{b.dismissal}</td>
                              <td className="text-right font-bold text-white tabular-nums">{b.runs}</td>
                              <td className="text-right tabular-nums">{b.balls}</td>
                              <td className="text-right tabular-nums">{b.fours}</td>
                              <td className="text-right tabular-nums">{b.sixes}</td>
                              <td className="text-right tabular-nums text-[#8df02a]">{b.sr.toFixed(2)}</td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan={7} className="py-8 text-center text-xs text-[#8b9ab0]">
                              Data unavailable for this innings.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Extras & Total Summary */}
                  <div className="px-4 py-3 border-t border-white/[0.06] space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2 text-[#cbd5e1]">
                      <span>
                        <strong className="text-white">Extras</strong>{" "}
                        {activeInning?.extras ? (
                          <span className="text-[#8b9ab0]">
                            (b {activeInning.extras.b}, lb {activeInning.extras.lb}, w {activeInning.extras.w}, nb {activeInning.extras.nb})
                          </span>
                        ) : (
                          <span className="text-[#64748b]">(Data unavailable)</span>
                        )}
                      </span>
                      <strong className="text-white tabular-nums">
                        {activeInning?.extras ? activeInning.extras.total : "—"}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                      <div className="flex items-baseline gap-2.5 flex-wrap">
                        <strong className="text-sm text-white">Total</strong>
                        <span className="text-sm font-extrabold text-white tabular-nums">
                          {activeInning && activeInning.runs !== null && activeInning.wickets !== null
                            ? `${activeInning.runs}/${activeInning.wickets}`
                            : "Data unavailable"}
                        </span>
                        {activeInning?.overs && (
                          <span className="text-[#94a3b8]">({activeInning.overs} Overs)</span>
                        )}
                      </div>
                      <span className="text-[#cbd5e1]">
                        Run Rate:{" "}
                        <strong className="text-[#8df02a] tabular-nums">
                          {activeInning?.runRate !== null && activeInning?.runRate !== undefined
                            ? activeInning.runRate.toFixed(2)
                            : "—"}
                        </strong>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Right stacked: Bowling Table + Fall of Wickets + Partnerships */}
                <div className="xl:col-span-5 space-y-4">
                  <div className="kb-card overflow-hidden">
                    <div className="kb-card-header-bar">
                      <span>{idxOtherTeam(activeInning?.teamName, teamAName, teamBName)} – Bowling</span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="kb-table">
                        <thead>
                          <tr>
                            <th>Bowler</th>
                            <th className="text-right">O</th>
                            <th className="text-right">M</th>
                            <th className="text-right">R</th>
                            <th className="text-right">W</th>
                            <th className="text-right">Econ</th>
                          </tr>
                        </thead>
                        <tbody>
                          {activeInning?.bowling.length ? (
                            activeInning.bowling.map((bw, i) => (
                              <tr key={`${bw.bowler}-${i}`}>
                                <td className="font-semibold text-white whitespace-nowrap">{bw.bowler}</td>
                                <td className="text-right tabular-nums">{bw.overs}</td>
                                <td className="text-right tabular-nums">{bw.maidens}</td>
                                <td className="text-right tabular-nums">{bw.runs}</td>
                                <td className="text-right font-bold text-white tabular-nums">{bw.wickets}</td>
                                <td className="text-right tabular-nums text-[#8df02a]">{bw.economy.toFixed(2)}</td>
                              </tr>
                            ))
                          ) : (
                            <tr>
                              <td colSpan={6} className="py-6 text-center text-xs text-[#8b9ab0]">
                                Data unavailable
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Fall of Wickets */}
                  <div className="kb-card overflow-hidden">
                    <div className="kb-card-header-bar">
                      <span>Fall of Wickets</span>
                    </div>
                    <div className="p-4 text-xs text-[#cbd5e1] leading-relaxed">
                      {activeInning?.fallOfWickets.length ? (
                        activeInning.fallOfWickets.join(", ")
                      ) : (
                        <span className="text-[#8b9ab0]">Data unavailable</span>
                      )}
                    </div>
                  </div>

                  {/* Partnerships */}
                  <div className="kb-card overflow-hidden">
                    <div className="kb-card-header-bar">
                      <span>Partnerships</span>
                    </div>
                    <div className="p-4 text-xs text-[#8b9ab0]">
                      {activeInning?.partnerships.length ? (
                        <ul className="space-y-1.5 text-[#cbd5e1]">
                          {activeInning.partnerships.map((p, i) => (
                            <li key={i} className="flex items-center justify-between">
                              <span>{p.batters}</span>
                              <strong className="text-white tabular-nums">
                                {p.runs} {p.balls !== null ? `(${p.balls})` : ""}
                              </strong>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span>Data unavailable</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* OVERVIEW TAB */}
        {tab === "overview" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="kb-card p-5 space-y-3">
              <h3 className="text-sm font-bold text-white">Match Summary</h3>
              <p className="text-xs text-[#cbd5e1] leading-relaxed">{statusBanner}</p>
              <div className="text-[11px] text-[#8b9ab0] pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2 flex-wrap">
                <span>
                  {isExternal
                    ? selectedExternal!.source === "sportscore"
                      ? `Backup fixture via SportScore · ${selectedExternal!.matchType}`
                      : `Official fixture via CricketData API · ${selectedExternal!.matchType}`
                    : `Local MySQL demo engine · WebSocket status: ${connection}`}
                </span>
                {isExternal && selectedExternal!.source === "sportscore" && (
                  <ProviderBadge source="sportscore" attribution={extDetails?.attribution} compact />
                )}
              </div>
            </div>
            <div className="kb-card p-5 space-y-2">
              <h3 className="text-sm font-bold text-white">Key Players</h3>
              {isExternal ? (
                <p className="text-xs text-[#8b9ab0]">
                  Open the <button type="button" className="text-[#8df02a] underline" onClick={() => setTab("scorecard")}>Scorecard</button> tab to view official batting and bowling figures.
                </p>
              ) : (
                <div className="space-y-2 text-xs text-[#cbd5e1]">
                  <div className="flex justify-between"><span>On Strike</span><strong className="text-white">{match?.striker || "Data unavailable"}*</strong></div>
                  <div className="flex justify-between"><span>Non-Striker</span><strong className="text-white">{match?.nonStriker || "Data unavailable"}</strong></div>
                  <div className="flex justify-between"><span>Current Bowler</span><strong className="text-[#8df02a]">{match?.bowler || "Data unavailable"}</strong></div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* COMMENTARY TAB */}
        {tab === "commentary" && (
          <div className="kb-card p-5">
            <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
              <h3 className="text-sm font-bold text-white">Live Commentary</h3>
              {!isExternal && (
                <div className="flex items-center gap-1.5">
                  {(["all", "boundaries", "wickets"] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setCommFilter(f)}
                      className={`text-xs px-3 py-1 rounded-full capitalize border ${commFilter === f
                        ? "bg-[#8df02a] text-[#091205] border-[#8df02a] font-bold"
                        : "border-white/10 text-[#94a3b8] hover:text-white"
                        }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {isExternal ? (
              extDetails?.commentary.length ? (
                <div className="divide-y divide-white/[0.06] max-h-96 overflow-y-auto">
                  {extDetails.commentary.map((c, idx) => (
                    <div key={idx} className="py-3 text-xs text-[#cbd5e1]">
                      <strong className="text-white mr-2">{c.over}</strong>
                      <span>{c.text}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-8 text-center text-xs text-[#8b9ab0]">
                  Data unavailable — {selectedExternal?.source === "sportscore" ? "SportScore" : "CricketData API"} did not supply ball-by-ball commentary for this match.
                </div>
              )
            ) : filteredDemoBalls.length ? (
              <div className="divide-y divide-white/[0.06] max-h-[420px] overflow-y-auto pr-1">
                {filteredDemoBalls.slice(0, 40).map((b) => (
                  <article key={b.seq} className="py-3 flex items-start gap-3">
                    <span className={`kb-ball-chip size-md ${deliveryTone(b)}`}>
                      {deliveryLabel(b)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs">
                        <strong className="text-white tabular-nums">{b.over}.{b.ballNo}</strong>
                        <span className="text-[#8b9ab0] ml-2">{b.bowler} to {b.batter}</span>
                      </div>
                      <p className="text-xs text-[#cbd5e1] mt-1">{b.commentary || `${b.totalRuns} run(s).`}</p>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-[#8b9ab0]">Data unavailable</div>
            )}
          </div>
        )}

        {/* STATISTICS TAB */}
        {tab === "statistics" && (
          <LiveMatchStatsTab
            isExternal={isExternal}
            selectedExternal={selectedExternal}
            match={match}
            analytics={analytics}
            inningsList={inningsList}
            activeInning={activeInning}
            inningIdx={inningIdx}
            onSelectInning={setInningIdx}
            extLoading={extLoading}
            attribution={extDetails?.attribution}
            teamA={{
              name: teamAName,
              abbr: teamAAbbr,
              img: teamAImg,
              score: teamAScore ? { r: teamAScore.r, w: teamAScore.w, o: String(teamAScore.o) } : null,
            }}
            teamB={{
              name: teamBName,
              abbr: teamBAbbr,
              img: teamBImg,
              score: teamBScore ? { r: teamBScore.r, w: teamBScore.w, o: String(teamBScore.o) } : null,
            }}
          />
        )}

        {/* MATCH PREVIEW TAB */}
        {tab === "preview" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="kb-card p-5 space-y-3">
              <h3 className="text-sm font-bold text-white">Fixture Overview</h3>
              <ul className="space-y-2.5 text-xs text-[#cbd5e1]">
                <li className="flex justify-between gap-3"><span className="text-[#8b9ab0]">Teams</span><strong className="text-white text-right">{teamAName} vs {teamBName}</strong></li>
                <li className="flex justify-between gap-3"><span className="text-[#8b9ab0]">Format</span><strong className="text-white">{isExternal ? selectedExternal!.matchType : "T20 (Demo)"}</strong></li>
                <li className="flex justify-between gap-3"><span className="text-[#8b9ab0]">Tournament</span><strong className="text-white text-right">{tournamentText}</strong></li>
                <li className="flex justify-between gap-3"><span className="text-[#8b9ab0]">Venue</span><strong className="text-white text-right">{venueText}</strong></li>
                <li className="flex justify-between gap-3"><span className="text-[#8b9ab0]">Date</span><strong className="text-white">{dateText}</strong></li>
                <li className="flex justify-between gap-3"><span className="text-[#8b9ab0]">Toss</span><strong className="text-white text-right">{tossText}</strong></li>
              </ul>
            </div>
            <div className="kb-card p-5 space-y-3">
              <h3 className="text-sm font-bold text-white">Pre-Match Notes</h3>
              <p className="text-xs text-[#cbd5e1] leading-relaxed">{statusBanner}</p>
              <div className="rounded-lg bg-[#0b121b] border border-white/5 p-3 text-xs text-[#8b9ab0]">
                Pitch reports, weather forecasts, and head-to-head histories are not included in the active match API feed. Data is shown only when supplied.
              </div>
            </div>
          </div>
        )}

        {/* SQUADS TAB */}
        {tab === "squads" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {isExternal ? (
              extDetails?.squads.length ? (
                extDetails.squads.map((sq, idx) => (
                  <div key={idx} className="kb-card p-5">
                    <div className="flex items-center gap-3 mb-4">
                      <TeamFlag code={sq.shortname} name={sq.teamName} img={sq.img} size={34} />
                      <h3 className="text-sm font-bold text-white">{sq.teamName}</h3>
                      <Users size={15} className="ml-auto text-[#8b9ab0]" />
                    </div>
                    <div className="space-y-2">
                      {sq.players.map((p) => (
                        <div key={p.id || p.name} className="rounded-lg bg-[#0b121b] border border-white/5 px-3 py-2 flex items-center justify-between text-xs">
                          <span className="text-white font-medium">{p.name}</span>
                          <span className="text-[#8b9ab0]">{p.role}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              ) : (
                <div className="kb-card p-8 text-center text-xs text-[#8b9ab0] md:col-span-2">
                  Data unavailable — Squad lists were not returned by {selectedExternal?.source === "sportscore" ? "SportScore" : "CricketData API"} for this match.
                </div>
              )
            ) : (
              [analytics?.squads.home, analytics?.squads.away].map((team, idx) => (
                <div key={idx} className="kb-card p-5">
                  <div className="flex items-center gap-3 mb-4">
                    <TeamFlag code={team?.abbr || (idx === 0 ? "IND" : "AUS")} name={team?.name} size={34} />
                    <div>
                      <h3 className="text-sm font-bold text-white">{team?.name || (idx === 0 ? "India" : "Australia")}</h3>
                      <p className="text-[11px] text-[#8b9ab0]">Simulated Demo Squad</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(team?.players || []).map((p) => (
                      <div key={p} className="rounded-lg bg-[#0b121b] border border-white/5 px-3 py-2 text-xs text-[#cbd5e1]">
                        {p}
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* RIGHT SIDEBAR: 3 Separate Cards matching reference (hidden on full-width Statistics tab) */}
      {!isFullWidthTab && (
        <aside className="space-y-4 min-w-0">
          {/* A. Match Info */}
          <section className="kb-card overflow-hidden">
            <div className="kb-card-header-bar">
              <span>Match Info</span>
            </div>
            <ul className="p-4 space-y-3 text-xs text-[#cbd5e1]">
              <li className="flex items-start gap-2.5">
                <Trophy size={14} className="text-[#8b9ab0] shrink-0 mt-0.5" />
                <span>{tournamentText}</span>
              </li>
              {groupText && (
                <li className="flex items-start gap-2.5">
                  <Users size={14} className="text-[#8b9ab0] shrink-0 mt-0.5" />
                  <span>{groupText}</span>
                </li>
              )}
              <li className="flex items-start gap-2.5">
                <MapPin size={14} className="text-[#8b9ab0] shrink-0 mt-0.5" />
                <span>{venueText}</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Calendar size={14} className="text-[#8b9ab0] shrink-0 mt-0.5" />
                <span>{dateText}</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Zap size={14} className="text-[#facc15] shrink-0 mt-0.5" />
                <span>Toss: {tossText}</span>
              </li>
            </ul>
          </section>

          {/* B. Recent Overs */}
          <section className="kb-card overflow-hidden">
            <div className="kb-card-header-bar">
              <span>Recent Overs ({isExternal ? (selectedExternal!.currentlyBattingTeam || teamBAbbr) : teamAAbbr})</span>
            </div>
            <div className="p-4 space-y-3">
              {recentOvers.length ? (
                recentOvers.map((ov) => (
                  <div key={ov.over} className="flex items-center gap-3 pb-3 border-b border-white/[0.06] last:pb-0 last:border-b-0">
                    <span className="text-xs font-semibold text-[#cbd5e1] w-14 shrink-0">
                      Over {ov.over}
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {ov.balls.map((ball, i) => (
                        <span key={i} className={`kb-ball-chip size-sm is-${ball.tone}`}>
                          {ball.label}
                        </span>
                      ))}
                    </div>
                  </div>
                ))
              ) : (
                <div className="text-xs text-[#8b9ab0] py-2">
                  Data unavailable — ball-by-ball overs are not provided for this fixture.
                </div>
              )}
            </div>
          </section>

          {/* C. Match Prediction */}
          <section className="kb-card overflow-hidden">
            <div className="kb-card-header-bar flex items-center justify-between">
              <span>Match Prediction</span>
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#8df02a]">
                {activePrediction.provider === "gemini" ? "Gemini Est." : "Estimate"}
              </span>
            </div>
            <div className="p-4">
              <div className="flex items-center gap-4">
                <div className="w-28 h-28 relative shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={predDonut}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={36}
                        outerRadius={48}
                        startAngle={90}
                        endAngle={-270}
                        stroke="none"
                      >
                        {predDonut.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    {predLoading ? (
                      <LoaderCircle size={18} className="animate-spin text-[#8df02a]" />
                    ) : (
                      <span className="text-xl font-extrabold text-white tabular-nums">
                        {activePrediction.teamA.pct}%
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-2.5 min-w-0 flex-1 text-xs">
                  <div className="flex items-center gap-2">
                    <i className="w-2.5 h-2.5 rounded-xs bg-[#8df02a] shrink-0" />
                    <span className="text-white font-semibold truncate">
                      {activePrediction.teamA.name} – {activePrediction.teamA.pct}%
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <i className="w-2.5 h-2.5 rounded-xs bg-[#94a3b8] shrink-0" />
                    <span className="text-[#cbd5e1] truncate">
                      {activePrediction.teamB.name} – {activePrediction.teamB.pct}%
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-3 pt-2.5 border-t border-white/[0.06] flex items-start gap-1.5 text-[11px] text-[#8b9ab0]">
                <Info size={13} className="shrink-0 mt-0.5 text-[#8df02a]" />
                <span>{activePrediction.note}</span>
              </div>
            </div>
          </section>
        </aside>
      )}
    </div>
  );
}

function idxOtherTeam(activeTeam: string | undefined, teamA: string, teamB: string) {
  if (!activeTeam) return teamB;
  return activeTeam.toLowerCase().includes(teamA.toLowerCase().slice(0, 4)) ? teamB : teamA;
}
