import { useMemo, useState } from "react";
import {
  ArrowRight,
  BarChart3,
  Calendar,
  ChevronRight,
  CloudRain,
  FileText,
  MapPin,
  MessageSquareText,
  Play,
  Radio,
  Trophy,
  Users,
} from "lucide-react";
import { TeamFlag } from "@/components/krikbuzz/TeamFlag";
import { ProviderBadge } from "@/components/krikbuzz/ProviderBadge";
import type { CricketDataPayload, ExternalMatch, Match, MatchAnalytics, NavKey } from "@/types/krikbuzz";

export type MatchDeepTab = "overview" | "scorecard" | "commentary" | "statistics" | "squads";

const HERO_SLIDES = [
  {
    titleTop: "Live Cricket.",
    titleHighlight: "AI Insights.",
    titleBottom: "Fan Community.",
    cta: "Watch Live",
    target: "live" as NavKey,
  },
  {
    titleTop: "Every Score.",
    titleHighlight: "Real-Time Data.",
    titleBottom: "Zero Guesswork.",
    cta: "Explore Results",
    target: "results" as NavKey,
  },
  {
    titleTop: "Top Players.",
    titleHighlight: "Career Stats.",
    titleBottom: "All Formats.",
    cta: "Browse Players",
    target: "players" as NavKey,
  },
];

export function OverviewView({
  demoMode,
  match,
  externalLive,
  cricketData,
  counts,
  playersCount,
  onNavigate,
  onSelectExternal,
}: {
  demoMode: boolean;
  match: Match | null;
  analytics: MatchAnalytics | null;
  allTimeAnalytics: MatchAnalytics | null;
  externalLive: ExternalMatch[];
  cricketData: CricketDataPayload | null;
  counts: { live: number; upcoming: number; completed: number; total: number };
  playersCount: number;
  onNavigate: (key: NavKey) => void;
  onSelectExternal: (m: ExternalMatch, initialTab?: MatchDeepTab) => void;
}) {
  const [heroIndex, setHeroIndex] = useState(0);
  const [slideIndex, setSlideIndex] = useState(0);

  const liveMatches = useMemo(
    () => externalLive.filter((m) => m.state === "live"),
    [externalLive],
  );

  const featuredCards = useMemo(() => {
    const items: Array<{ kind: "demo"; match: Match } | { kind: "external"; match: ExternalMatch }> = [];
    if (demoMode && match) items.push({ kind: "demo", match });
    for (const em of liveMatches) {
      items.push({ kind: "external", match: em });
    }
    return items;
  }, [demoMode, liveMatches, match]);

  const safeSlide = featuredCards.length ? slideIndex % featuredCards.length : 0;
  const activeCard = featuredCards[safeSlide];
  const hero = HERO_SLIDES[heroIndex];

  const statCards: Array<{
    label: string;
    value: number;
    icon: typeof Radio;
    variant: "green" | "purple" | "gold" | "blue";
    target: NavKey;
    hint: string;
  }> = [
    { label: "Live Matches", value: counts.live, icon: Radio, variant: "green", target: "live", hint: "Open live match centre" },
    { label: "Upcoming", value: counts.upcoming, icon: Calendar, variant: "purple", target: "upcoming", hint: "View scheduled fixtures" },
    { label: "Completed", value: counts.completed, icon: Trophy, variant: "gold", target: "results", hint: "Browse match results" },
    { label: "Players", value: playersCount, icon: Users, variant: "blue", target: "players", hint: "Search player profiles" },
  ];

  return (
    <div className="kb-page space-y-5">
      {/* Hero Banner matching reference */}
      <section className="kb-hero-banner" aria-label="Krikbuzz Live hero">
        <img
          src="/assets/hero-stadium.jpg"
          alt="Floodlit cricket stadium at night with red cricket ball and wooden stumps"
          className="kb-hero-img"
        />
        <div className="kb-hero-scrim" aria-hidden="true" />
        <div className="kb-hero-content">
          <h1>
            {hero.titleTop}
            <br />
            <span className="text-[#8df02a]">{hero.titleHighlight}</span>
            <br />
            {hero.titleBottom}
          </h1>
          <button
            type="button"
            className="kb-hero-cta mt-5"
            onClick={() => onNavigate(hero.target)}
          >
            <Play size={14} fill="currentColor" />
            <span>{hero.cta}</span>
            <ArrowRight size={15} />
          </button>
        </div>

        {/* Bottom-center hero dots */}
        <div className="kb-hero-dots" role="tablist" aria-label="Hero highlights">
          {HERO_SLIDES.map((s, idx) => (
            <button
              key={s.titleTop}
              type="button"
              role="tab"
              aria-selected={idx === heroIndex}
              aria-label={`Slide ${idx + 1}: ${s.titleTop}`}
              onClick={() => setHeroIndex(idx)}
              className={`kb-hero-dot ${idx === heroIndex ? "is-active" : ""}`}
            />
          ))}
        </div>
      </section>

      {/* 4 Interactive Glowing Stat Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5" aria-label="Dashboard statistics">
        {statCards.map((tile) => {
          const Icon = tile.icon;
          return (
            <button
              key={tile.label}
              type="button"
              className={`kb-glow-stat is-${tile.variant}`}
              onClick={() => onNavigate(tile.target)}
              title={tile.hint}
            >
              <span className="kb-glow-stat-icon">
                <Icon size={21} />
              </span>
              <span className="kb-glow-stat-copy">
                <strong>{tile.value}</strong>
                <small>{tile.label}</small>
              </span>
              <ChevronRight size={18} className="kb-glow-stat-arrow" />
            </button>
          );
        })}
      </section>

      {/* Full-Width Live Now Match Section */}
      <section className="space-y-3" aria-label="Live matches spotlight">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-white tracking-tight flex items-center gap-2">
            <span className="kb-red-dot" aria-hidden="true" />
            <span>Live Now</span>
          </h2>
          <button
            type="button"
            className="text-xs font-semibold text-[#8df02a] hover:text-[#b4ff69] inline-flex items-center gap-1 transition-colors"
            onClick={() => onNavigate("live")}
          >
            <span>View All</span>
            <ArrowRight size={13} />
          </button>
        </div>

        {activeCard?.kind === "external" && (
          <div className="kb-live-spotlight-card">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="kb-live-pill">
                    <span className="kb-live-dot" />
                    LIVE
                  </span>
                  <ProviderBadge
                    source={activeCard.match.source}
                    attribution={activeCard.match.source === "sportscore" ? cricketData?.attribution : null}
                    compact
                  />
                </div>
                <h3 className="text-lg sm:text-xl font-extrabold text-white tracking-tight leading-snug">
                  {activeCard.match.name.split(",")[0].trim()}
                  {activeCard.match.name.includes(",") ? `, ${activeCard.match.name.split(",")[1].trim()}` : ""}
                </h3>
                {activeCard.match.tournament && (
                  <p className="text-xs text-[#94a3b8]">{activeCard.match.tournament}</p>
                )}
                <p className="text-xs text-[#8b9ab0] inline-flex items-center gap-1.5">
                  <MapPin size={12} className="text-[#94a3b8] shrink-0" />
                  <span>{activeCard.match.venue}</span>
                </p>
              </div>
              <span className="kb-format-chip">{activeCard.match.matchType}</span>
            </div>

            {/* Scores + 4 Action Buttons Row */}
            <div className="kb-spotlight-body">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 min-w-0">
                {(activeCard.match.teamSummaries?.length
                  ? activeCard.match.teamSummaries
                  : activeCard.match.teams.slice(0, 2).map((name, idx) => ({
                      name,
                      shortname: name.slice(0, 3).toUpperCase(),
                      img: activeCard.match.teamInfo[idx]?.img,
                      inningsOrder: activeCard.match.score[idx] ? ((idx + 1) as 1 | 2) : null,
                      score: activeCard.match.score[idx]
                        ? {
                            r: activeCard.match.score[idx].r,
                            w: activeCard.match.score[idx].w,
                            o: activeCard.match.score[idx].o,
                            oversFormatted: String(activeCard.match.score[idx].o),
                          }
                        : null,
                    }))
                ).map((ts, idx) => (
                  <div key={`${ts.name}-${idx}`} className="kb-spotlight-team-box">
                    <TeamFlag code={ts.shortname} name={ts.name} img={ts.img} size={42} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#cbd5e1] truncate">{ts.name}</span>
                        {ts.inningsOrder && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#8df02a]/15 text-[#8df02a] border border-[#8df02a]/30 shrink-0">
                            {ts.inningsOrder === 1 ? "1st Inn" : "2nd Inn"}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex items-baseline gap-2 flex-wrap">
                        {ts.score ? (
                          <>
                            <strong className="text-2xl font-extrabold text-white tabular-nums leading-none">
                              {ts.score.r}/{ts.score.w}
                            </strong>
                            <span className="text-xs text-[#94a3b8]">({ts.score.oversFormatted} ov)</span>
                          </>
                        ) : (
                          <span className="text-sm font-semibold text-[#64748b]">Yet to bat</span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* 4 Functional Match Actions */}
              <div className="kb-spotlight-actions">
                <button
                  type="button"
                  className="kb-action-watch"
                  onClick={() => onSelectExternal(activeCard.match, "overview")}
                >
                  <Play size={13} fill="currentColor" />
                  <span>Watch</span>
                </button>
                <button
                  type="button"
                  className="kb-action-pill"
                  onClick={() => onSelectExternal(activeCard.match, "scorecard")}
                >
                  <FileText size={13} />
                  <span>Scorecard</span>
                </button>
                <button
                  type="button"
                  className="kb-action-pill"
                  onClick={() => onSelectExternal(activeCard.match, "commentary")}
                >
                  <MessageSquareText size={13} />
                  <span>Commentary</span>
                </button>
                <button
                  type="button"
                  className="kb-action-pill"
                  onClick={() => onSelectExternal(activeCard.match, "statistics")}
                >
                  <BarChart3 size={13} />
                  <span>Stats</span>
                </button>
              </div>
            </div>

            {/* Bottom Match Status Banner */}
            <div className="kb-spotlight-status">
              <CloudRain size={14} className="text-sky-300 shrink-0" />
              <span>
                {activeCard.match.chase && activeCard.match.chase.runsRemaining > 0
                  ? `${activeCard.match.chase.chasingTeam} need ${activeCard.match.chase.runsRemaining} runs in ${activeCard.match.chase.oversRemaining} overs (Target: ${activeCard.match.chase.targetRuns}${activeCard.match.chase.requiredRunRate !== null ? ` · RRR: ${activeCard.match.chase.requiredRunRate.toFixed(2)}` : ""})`
                  : activeCard.match.statusText || "Match in progress"}
              </span>
            </div>
          </div>
        )}

        {activeCard?.kind === "demo" && (
          <div className="kb-live-spotlight-card is-demo">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-400/35 text-amber-200 text-[10px] font-extrabold tracking-wider">
                  DEMO SIMULATION · NOT OFFICIAL
                </span>
                <h3 className="text-lg sm:text-xl font-extrabold text-white">
                  {activeCard.match.homeTeam} vs {activeCard.match.awayTeam}
                </h3>
                <p className="text-xs text-[#8b9ab0]">
                  Local MySQL Simulator · Cycle #{activeCard.match.cycle}
                </p>
              </div>
              <span className="kb-format-chip">T20 DEMO</span>
            </div>

            <div className="kb-spotlight-body">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 min-w-0">
                <div className="kb-spotlight-team-box">
                  <TeamFlag code={activeCard.match.homeAbbr} name={activeCard.match.homeTeam} size={42} />
                  <div>
                    <div className="text-xs text-[#cbd5e1] font-semibold">{activeCard.match.homeTeam}</div>
                    <strong className="text-2xl font-extrabold text-white tabular-nums">
                      {activeCard.match.runs}/{activeCard.match.wickets}
                    </strong>{" "}
                    <span className="text-xs text-[#94a3b8]">({activeCard.match.overs} ov)</span>
                  </div>
                </div>
                <div className="kb-spotlight-team-box">
                  <TeamFlag code={activeCard.match.awayAbbr} name={activeCard.match.awayTeam} size={42} />
                  <div>
                    <div className="text-xs text-[#cbd5e1] font-semibold">{activeCard.match.awayTeam}</div>
                    <span className="text-sm font-semibold text-[#64748b]">Yet to bat</span>
                  </div>
                </div>
              </div>
              <div className="kb-spotlight-actions">
                <button type="button" className="kb-action-watch" onClick={() => onNavigate("live")}>
                  <Play size={13} fill="currentColor" />
                  <span>Watch</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {cricketData?.activeProvider === "sportscore" && (
          <div className="rounded-xl border border-emerald-400/25 bg-emerald-400/[0.06] px-3.5 py-2 flex items-center justify-between gap-3 flex-wrap text-xs text-emerald-100">
            <span>
              Primary CricketData API is temporarily unavailable — showing live backup data.
            </span>
            <ProviderBadge source="sportscore" attribution={cricketData.attribution} compact />
          </div>
        )}

        {!activeCard && (
          <div className="kb-card p-8 text-center text-[#8b9ab0] flex flex-col items-center justify-center gap-1.5">
            <strong className="text-white text-sm">
              {cricketData?.error ? "Live cricket data temporarily unavailable" : "No official live matches right now"}
            </strong>
            <span className="text-xs max-w-md">
              {cricketData?.error
                ? cricketData.error
                : "Check Upcoming for scheduled official fixtures or Results for completed matches."}
            </span>
            {cricketData?.lastSuccessAt && (
              <span className="text-[11px] text-[#64748b]">
                Last updated: {new Date(cricketData.lastSuccessAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </span>
            )}
          </div>
        )}

        {featuredCards.length > 1 && (
          featuredCards.length <= 8 ? (
            <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
              {featuredCards.map((fc, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`Show live match ${idx + 1}: ${fc.kind === "external" ? fc.match.name : "Demo"}`}
                  onClick={() => setSlideIndex(idx)}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === safeSlide ? "w-6 bg-[#8df02a]" : "w-1.5 bg-[#334155] hover:bg-[#475569]"
                  }`}
                />
              ))}
            </div>
          ) : (
            <div className="flex items-center justify-center gap-3 pt-1 text-xs text-[#94a3b8]">
              <button
                type="button"
                className="kb-btn-ghost py-1 px-3 text-xs"
                onClick={() => setSlideIndex((i) => (i - 1 + featuredCards.length) % featuredCards.length)}
              >
                Prev
              </button>
              <span className="tabular-nums font-semibold text-white">
                {safeSlide + 1} / {featuredCards.length} Live
              </span>
              <button
                type="button"
                className="kb-btn-ghost py-1 px-3 text-xs"
                onClick={() => setSlideIndex((i) => (i + 1) % featuredCards.length)}
              >
                Next
              </button>
              <button
                type="button"
                className="text-xs font-semibold text-[#8df02a] hover:text-[#b4ff69]"
                onClick={() => onNavigate("live")}
              >
                View all {featuredCards.length} →
              </button>
            </div>
          )
        )}
      </section>
    </div>
  );
}
