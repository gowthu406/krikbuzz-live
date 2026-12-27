import { useMemo } from "react";
import {
  Activity,
  BarChart2,
  Compass,
  Handshake,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingUp,
  Trophy,
  Zap,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { TeamFlag } from "./TeamFlag";
import { ProviderBadge } from "./ProviderBadge";
import type {
  ExternalMatch,
  Match,
  MatchAnalytics,
  NormalizedInning,
  ProviderAttribution,
} from "@/types/krikbuzz";

function parseOversToBalls(overs: string | number | null | undefined): number {
  if (overs === null || overs === undefined) return 0;
  const s = String(overs).trim();
  if (!s) return 0;
  const [wRaw, bRaw = "0"] = s.split(".");
  const whole = Math.max(0, Number.parseInt(wRaw, 10) || 0);
  const rem = Math.max(0, Math.min(5, Number.parseInt(bRaw.slice(0, 1), 10) || 0));
  return whole * 6 + rem;
}

function inferOversLimit(matchType: string): number {
  const f = matchType.toLowerCase();
  if (f.includes("t10")) return 10;
  if (f.includes("t20")) return 20;
  if (f.includes("odi") || f.includes("list")) return 50;
  return 0;
}

export function LiveMatchStatsTab({
  isExternal,
  selectedExternal,
  match,
  analytics,
  inningsList,
  activeInning,
  inningIdx,
  onSelectInning,
  extLoading,
  attribution,
  teamA,
  teamB,
}: {
  isExternal: boolean;
  selectedExternal: ExternalMatch | null;
  match: Match | null;
  analytics: MatchAnalytics | null;
  inningsList: NormalizedInning[];
  activeInning: NormalizedInning | null;
  inningIdx: number;
  onSelectInning: (idx: number) => void;
  extLoading: boolean;
  attribution?: ProviderAttribution | null;
  teamA: { name: string; abbr: string; img?: string; score: { r: number; w: number; o: string } | null };
  teamB: { name: string; abbr: string; img?: string; score: { r: number; w: number; o: string } | null };
}) {
  // Derive active KPI figures strictly from selected match / active inning
  const kpi = useMemo(() => {
    const runs = isExternal
      ? (activeInning?.runs ?? (inningIdx === 0 ? teamA.score?.r ?? null : teamB.score?.r ?? null))
      : (match?.runs ?? null);
    const wickets = isExternal
      ? (activeInning?.wickets ?? (inningIdx === 0 ? teamA.score?.w ?? null : teamB.score?.w ?? null))
      : (match?.wickets ?? null);
    const overs = isExternal
      ? (activeInning?.overs ?? (inningIdx === 0 ? teamA.score?.o ?? null : teamB.score?.o ?? null))
      : (match?.overs ?? null);
    const legalBalls = overs ? parseOversToBalls(overs) : (isExternal ? 0 : (match?.legalBalls ?? 0));
    const runRate = isExternal
      ? (activeInning?.runRate ?? (runs !== null && legalBalls > 0 ? Number(((runs * 6) / legalBalls).toFixed(2)) : null))
      : (match ? Number(match.runRate.toFixed(2)) : null);
    return { runs, wickets, overs, legalBalls, runRate };
  }, [activeInning, inningIdx, isExternal, match, teamA.score, teamB.score]);

  // Boundary counts strictly from real batting rows (or demo breakdown)
  const boundaryData = useMemo(() => {
    if (isExternal) {
      const batters = activeInning?.batting || [];
      if (!batters.length || kpi.runs === null || kpi.runs <= 0) return null;
      const fours = batters.reduce((sum, b) => sum + (Number.isFinite(b.fours) ? b.fours : 0), 0);
      const sixes = batters.reduce((sum, b) => sum + (Number.isFinite(b.sixes) ? b.sixes : 0), 0);
      const fourRuns = fours * 4;
      const sixRuns = sixes * 6;
      const otherRuns = Math.max(0, kpi.runs - fourRuns - sixRuns);
      const totalForPct = Math.max(1, fourRuns + sixRuns + otherRuns);
      return {
        fours,
        sixes,
        fourRuns,
        sixRuns,
        otherRuns,
        segments: [
          { name: "Fours", value: fourRuns, count: fours, pct: ((fourRuns / totalForPct) * 100).toFixed(1), color: "#8df02a" },
          { name: "Sixes", value: sixRuns, count: sixes, pct: ((sixRuns / totalForPct) * 100).toFixed(1), color: "#8b5cf6" },
          { name: "Others", value: otherRuns, count: otherRuns, pct: ((otherRuns / totalForPct) * 100).toFixed(1), color: "#38bdf8" },
        ],
      };
    }

    if (!analytics || !match || match.runs <= 0) return null;
    const fours = analytics.breakdown.fours;
    const sixes = analytics.breakdown.sixes;
    const fourRuns = fours * 4;
    const sixRuns = sixes * 6;
    const otherRuns = Math.max(0, match.runs - fourRuns - sixRuns);
    const totalForPct = Math.max(1, fourRuns + sixRuns + otherRuns);
    return {
      fours,
      sixes,
      fourRuns,
      sixRuns,
      otherRuns,
      segments: [
        { name: "Fours", value: fourRuns, count: fours, pct: ((fourRuns / totalForPct) * 100).toFixed(1), color: "#8df02a" },
        { name: "Sixes", value: sixRuns, count: sixes, pct: ((sixRuns / totalForPct) * 100).toFixed(1), color: "#8b5cf6" },
        { name: "Others", value: otherRuns, count: otherRuns, pct: ((otherRuns / totalForPct) * 100).toFixed(1), color: "#38bdf8" },
      ],
    };
  }, [activeInning?.batting, analytics, isExternal, kpi.runs, match]);

  // Projected score strictly when meaningful (live, limited overs, >= 2 overs bowled, inning not all-out/completed)
  const projectedScore = useMemo(() => {
    const isLive = isExternal ? selectedExternal?.state === "live" : match?.status === "live";
    if (!isLive || kpi.runRate === null || kpi.legalBalls < 12) return null;
    if (kpi.wickets !== null && kpi.wickets >= 10) return null;
    const oversLimit = isExternal
      ? (selectedExternal?.chase?.oversLimit || inferOversLimit(selectedExternal?.matchType || ""))
      : (match?.oversLimit || 0);
    if (oversLimit <= 0) return null;
    const maxBalls = oversLimit * 6;
    if (kpi.legalBalls >= maxBalls) return null;
    return Math.round(kpi.runRate * oversLimit);
  }, [isExternal, kpi.legalBalls, kpi.runRate, kpi.wickets, match?.oversLimit, match?.status, selectedExternal]);

  // Run progression data — strictly real over-by-over records only (never fabricated)
  const progressionData = useMemo(() => {
    if (!isExternal && analytics?.overProgression.length) {
      return [
        { overLabel: "0", over: 0, runs: 0, cumulativeRuns: 0 },
        ...analytics.overProgression.map((p) => ({
          overLabel: `${p.over}`,
          over: p.over,
          runs: p.runs,
          cumulativeRuns: p.cumulativeRuns,
        })),
      ];
    }
    return [];
  }, [analytics?.overProgression, isExternal]);

  // Top Batters & Top Bowlers sorted strictly from active inning real rows
  const topBatters = useMemo(() => {
    const list = activeInning?.batting || [];
    return [...list].sort((a, b) => b.runs - a.runs || b.sr - a.sr).slice(0, 5);
  }, [activeInning?.batting]);

  const topBowlers = useMemo(() => {
    const list = activeInning?.bowling || [];
    return [...list].sort((a, b) => b.wickets - a.wickets || a.economy - b.economy).slice(0, 5);
  }, [activeInning?.bowling]);

  const partnerships = activeInning?.partnerships || [];
  const activeBattingLabel = activeInning?.teamName || teamA.name;
  const activeBowlingLabel =
    activeBattingLabel.toLowerCase() === teamA.name.toLowerCase() ? teamB.name : teamA.name;

  const hasMultipleStartedInnings = inningsList.filter((i) => i.runs !== null || i.batting.length > 0).length > 1;

  return (
    <div className="space-y-4">
      {/* Optional Innings Toggle + Provider indicator when multiple innings exist */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        {hasMultipleStartedInnings ? (
          <div className="inline-flex items-center gap-1.5 p-1 rounded-full bg-[#0d1520] border border-white/10">
            {inningsList.map((inn, idx) => (
              <button
                key={`${inn.teamName}-${idx}`}
                type="button"
                onClick={() => onSelectInning(idx)}
                className={`px-3.5 py-1 rounded-full text-xs font-semibold transition-all ${
                  idx === inningIdx
                    ? "bg-[#8df02a] text-[#091205] font-bold shadow-[0_0_12px_rgba(141,240,42,0.3)]"
                    : "text-[#94a3b8] hover:text-white"
                }`}
              >
                {inn.teamName}
                {inn.runs !== null && inn.wickets !== null ? ` (${inn.runs}/${inn.wickets})` : ""}
              </button>
            ))}
          </div>
        ) : (
          <div className="text-xs text-[#94a3b8]">
            Showing statistics for <strong className="text-white">{activeBattingLabel}</strong>
          </div>
        )}
        {isExternal && (
          <ProviderBadge
            source={selectedExternal!.source}
            attribution={attribution}
            compact
          />
        )}
      </div>

      {/* Main Analytics Layout matching reference: Left (KPIs + Charts) / Right (Comparison + Key Insights) */}
      <div className="kb-ms-main-grid">
        <div className="kb-ms-left-col">
          {/* Top 4 KPI Cards */}
          <div className="kb-ms-kpi-grid">
            {[
              {
                label: "Runs",
                value: kpi.runs !== null ? String(kpi.runs) : "—",
                icon: BarChart2,
              },
              {
                label: "Wickets",
                value: kpi.wickets !== null ? String(kpi.wickets) : "—",
                icon: Target,
              },
              {
                label: "Overs",
                value: kpi.overs ?? "—",
                icon: Compass,
              },
              {
                label: "Run Rate",
                value: kpi.runRate !== null ? kpi.runRate.toFixed(2) : "—",
                icon: TrendingUp,
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div key={card.label} className="kb-match-stat-kpi">
                  <span className="kb-match-stat-kpi-icon">
                    <Icon size={20} strokeWidth={2.1} />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-[#94a3b8] leading-tight">
                      {card.label}
                    </div>
                    <div className="text-2xl font-extrabold text-white tabular-nums tracking-tight mt-0.5 leading-none">
                      {card.value}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* 2-Column Charts Row: Run Progression + Runs by Type */}
          <div className="kb-ms-charts-grid">
            {/* Run Progression Smooth Area Chart */}
            <section className="kb-card p-4 kb-ms-chart-card">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Activity size={14} className="text-[#8df02a]" />
                  <span>Run Progression</span>
                </h3>
                {progressionData.length > 0 && (
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#8b9ab0]">
                    Cumulative
                  </span>
                )}
              </div>

              <div className="h-[220px] w-full">
                {progressionData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={progressionData} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                      <defs>
                        <linearGradient id="kbRunProgGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#8df02a" stopOpacity={0.34} />
                          <stop offset="95%" stopColor="#8df02a" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                      <XAxis
                        dataKey="overLabel"
                        stroke="#64748b"
                        tick={{ fill: "#94a3b8", fontSize: 11 }}
                        label={{ value: "Overs", position: "insideBottom", offset: -2, fill: "#64748b", fontSize: 10 }}
                      />
                      <YAxis
                        stroke="#64748b"
                        tick={{ fill: "#94a3b8", fontSize: 11 }}
                      />
                      <Tooltip
                        cursor={{ stroke: "#8df02a", strokeWidth: 1, strokeDasharray: "4 4" }}
                        contentStyle={{
                          backgroundColor: "#0e1622",
                          border: "1px solid rgba(141,240,42,0.45)",
                          borderRadius: 10,
                          fontSize: 12,
                          color: "#f8fafc",
                        }}
                        formatter={(val: unknown, _name: unknown, item: { payload?: { runs?: number } }) => [
                          `${val} runs (${item.payload?.runs ?? 0} in over)`,
                          "Total",
                        ]}
                        labelFormatter={(label) => `Over ${label}`}
                      />
                      <Area
                        type="monotone"
                        dataKey="cumulativeRuns"
                        stroke="#8df02a"
                        strokeWidth={2.5}
                        fill="url(#kbRunProgGrad)"
                        dot={{ r: 3, fill: "#8df02a", stroke: "#091205", strokeWidth: 1 }}
                        activeDot={{ r: 5, fill: "#b4ff69", stroke: "#8df02a", strokeWidth: 2 }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full rounded-xl border border-dashed border-white/10 bg-white/[0.02] flex flex-col items-center justify-center text-center px-4 gap-1.5">
                    <Activity size={20} className="text-[#64748b]" />
                    <strong className="text-xs text-[#cbd5e1]">Data unavailable</strong>
                    <span className="text-[11px] text-[#64748b] max-w-[260px]">
                      Over-by-over run progression is not supplied by {selectedExternal?.source === "sportscore" ? "SportScore" : "CricketData API"} for this match.
                    </span>
                  </div>
                )}
              </div>
            </section>

            {/* Runs by Type Donut Chart */}
            <section className="kb-card p-4 kb-ms-chart-card">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Sparkles size={14} className="text-[#8df02a]" />
                  <span>Runs by Type</span>
                </h3>
              </div>

              {extLoading && isExternal ? (
                <div className="h-[220px] flex items-center justify-center text-xs text-[#8b9ab0]">
                  Loading scoring breakdown…
                </div>
              ) : boundaryData ? (
                <div className="kb-ms-donut-wrap">
                  <div className="w-[140px] h-[140px] relative shrink-0 mx-auto">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={boundaryData.segments}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={44}
                          outerRadius={62}
                          paddingAngle={2}
                          startAngle={90}
                          endAngle={-270}
                          stroke="none"
                        >
                          {boundaryData.segments.map((seg) => (
                            <Cell key={seg.name} fill={seg.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "#0e1622",
                            border: "1px solid #243344",
                            borderRadius: 10,
                            fontSize: 11,
                          }}
                          formatter={(val: unknown, name: unknown) => [`${val} runs`, String(name)]}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                      <span className="text-xl font-extrabold text-white tabular-nums leading-none">
                        {kpi.runs ?? 0}
                      </span>
                      <span className="text-[10px] text-[#8b9ab0] mt-0.5">Runs</span>
                    </div>
                  </div>

                  <div className="space-y-2.5 flex-1 min-w-0 text-xs">
                    {boundaryData.segments.map((seg) => (
                      <div key={seg.name} className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-[#cbd5e1] min-w-0">
                          <i className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: seg.color }} />
                          <span className="truncate">{seg.name}</span>
                        </span>
                        <span className="text-white font-semibold tabular-nums whitespace-nowrap text-[11px]">
                          {seg.name === "Others" ? seg.value : seg.count}{" "}
                          <span className="text-[#8b9ab0] font-normal">({seg.pct}%)</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="h-[220px] rounded-xl border border-dashed border-white/10 bg-white/[0.02] flex flex-col items-center justify-center text-center px-4 gap-1.5">
                  <Sparkles size={18} className="text-[#64748b]" />
                  <strong className="text-xs text-[#cbd5e1]">Data unavailable</strong>
                  <span className="text-[11px] text-[#64748b]">
                    Batting boundary figures are not available for this innings yet.
                  </span>
                </div>
              )}
            </section>
          </div>
        </div>

        {/* Right Side Column: Innings Comparison + Key Insights */}
        <div className="kb-ms-right-col">
          {/* Innings Comparison */}
          <section className="kb-card overflow-hidden">
            <div className="kb-card-header-bar flex items-center justify-between">
              <span>Innings Comparison</span>
              <Trophy size={13} className="text-[#8df02a]" />
            </div>
            <div className="p-3.5 space-y-2.5">
              {[teamA, teamB].map((team, idx) => {
                const isHighlighted = idx === 0 && Boolean(team.score);
                return (
                  <div
                    key={`${team.name}-${idx}`}
                    className={`rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3 border ${
                      isHighlighted
                        ? "bg-[#8df02a]/[0.08] border-[#8df02a]/30"
                        : "bg-[#0b121b] border-white/[0.06]"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <TeamFlag code={team.abbr} name={team.name} img={team.img} size={28} />
                      <span className="text-xs font-semibold text-white truncate">{team.name}</span>
                    </div>
                    <span className={`text-xs font-bold tabular-nums whitespace-nowrap ${team.score ? "text-[#8df02a]" : "text-[#64748b]"}`}>
                      {team.score ? `${team.score.r}/${team.score.w} (${team.score.o} ov)` : "Yet to bat"}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Key Insights */}
          <section className="kb-card overflow-hidden">
            <div className="kb-card-header-bar flex items-center gap-2">
              <Zap size={13} className="text-[#8df02a]" />
              <span>Key Insights</span>
            </div>
            <div className="p-3.5 divide-y divide-white/[0.06] text-xs">
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[#94a3b8]">Current Run Rate</span>
                <strong className="text-white tabular-nums">
                  {kpi.runRate !== null ? kpi.runRate.toFixed(2) : "Data unavailable"}
                </strong>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[#94a3b8]">Projected Score</span>
                <strong className="text-[#8df02a] tabular-nums">
                  {projectedScore !== null ? projectedScore : "—"}
                </strong>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[#94a3b8]">Fours / Sixes</span>
                <strong className="text-white tabular-nums">
                  {boundaryData ? `${boundaryData.fours} / ${boundaryData.sixes}` : "Data unavailable"}
                </strong>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[#94a3b8]">Wickets Lost</span>
                <strong className="text-white tabular-nums">
                  {kpi.wickets !== null ? kpi.wickets : "Data unavailable"}
                </strong>
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* Bottom 3-Column Row: Top Batters | Top Bowlers | Partnerships */}
      <div className="kb-ms-bottom-grid">
        {/* Top Batters */}
        <section className="kb-card overflow-hidden min-w-0">
          <div className="kb-card-header-bar flex items-center gap-2">
            <Trophy size={13} className="text-[#8df02a]" />
            <span className="truncate">Top Batters – {activeBattingLabel}</span>
          </div>
          {topBatters.length ? (
            <div className="overflow-x-auto">
              <table className="kb-table kb-stats-compact-table">
                <thead>
                  <tr>
                    <th>Player</th>
                    <th>R</th>
                    <th>B</th>
                    <th>4s</th>
                    <th>6s</th>
                    <th>SR</th>
                  </tr>
                </thead>
                <tbody>
                  {topBatters.map((b, i) => (
                    <tr key={`${b.batter}-${i}`}>
                      <td className="font-semibold text-white whitespace-nowrap max-w-[130px] truncate">
                        {b.batter}{b.dismissal.toLowerCase() === "not out" ? " *" : ""}
                      </td>
                      <td className="font-bold text-white tabular-nums">{b.runs}</td>
                      <td className="text-[#94a3b8] tabular-nums">{b.balls}</td>
                      <td className="text-[#94a3b8] tabular-nums">{b.fours}</td>
                      <td className="text-[#94a3b8] tabular-nums">{b.sixes}</td>
                      <td className="text-[#8df02a] tabular-nums">{b.sr.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-5 text-xs text-[#8b9ab0] flex items-center gap-2">
              <ShieldAlert size={14} className="shrink-0 text-[#64748b]" />
              <span>Data unavailable</span>
            </div>
          )}
        </section>

        {/* Top Bowlers */}
        <section className="kb-card overflow-hidden min-w-0">
          <div className="kb-card-header-bar flex items-center gap-2">
            <Target size={13} className="text-[#8df02a]" />
            <span className="truncate">Top Bowlers – {activeBowlingLabel}</span>
          </div>
          {topBowlers.length ? (
            <div className="overflow-x-auto">
              <table className="kb-table kb-stats-compact-table">
                <thead>
                  <tr>
                    <th>Player</th>
                    <th>O</th>
                    <th>R</th>
                    <th>W</th>
                    <th>Econ</th>
                  </tr>
                </thead>
                <tbody>
                  {topBowlers.map((bw, i) => (
                    <tr key={`${bw.bowler}-${i}`}>
                      <td className="font-semibold text-white whitespace-nowrap max-w-[130px] truncate">
                        {bw.bowler}
                      </td>
                      <td className="text-[#94a3b8] tabular-nums">{bw.overs}</td>
                      <td className="text-[#94a3b8] tabular-nums">{bw.runs}</td>
                      <td className="font-bold text-[#8df02a] tabular-nums">{bw.wickets}</td>
                      <td className="text-white tabular-nums">{bw.economy.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-5 text-xs text-[#8b9ab0] flex items-center gap-2">
              <ShieldAlert size={14} className="shrink-0 text-[#64748b]" />
              <span>Data unavailable</span>
            </div>
          )}
        </section>

        {/* Partnerships */}
        <section className="kb-card overflow-hidden min-w-0">
          <div className="kb-card-header-bar flex items-center gap-2">
            <Handshake size={13} className="text-[#8df02a]" />
            <span>Partnerships</span>
          </div>
          {partnerships.length ? (
            <div className="overflow-x-auto">
              <table className="kb-table kb-stats-compact-table">
                <thead>
                  <tr>
                    <th>Batters</th>
                    <th>Runs</th>
                    <th>Balls</th>
                  </tr>
                </thead>
                <tbody>
                  {partnerships.slice(0, 6).map((p, i) => (
                    <tr key={`${p.batters}-${i}`}>
                      <td className="font-semibold text-white whitespace-nowrap max-w-[160px] truncate">
                        {p.batters}
                      </td>
                      <td className="font-bold text-white tabular-nums">{p.runs}</td>
                      <td className="text-[#94a3b8] tabular-nums">{p.balls ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-5 text-xs text-[#8b9ab0] flex items-center gap-2">
              <ShieldAlert size={14} className="shrink-0 text-[#64748b]" />
              <span>Data unavailable — Partnerships are not supplied by the active provider for this match.</span>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
