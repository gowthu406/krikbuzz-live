import { useMemo, useState } from "react";
import {
  Award,
  Calendar,
  ChevronRight,
  Flame,
  Radio,
  Sparkles,
  Target,
  TrendingUp,
  Trophy,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ProviderBadge } from "@/components/krikbuzz/ProviderBadge";
import type { CricketDataPayload, ExternalMatch, MatchAnalytics, NavKey } from "@/types/krikbuzz";

type StatTab = "players" | "teams" | "tournament";
type FormatFilter = "ALL" | "T20" | "ODI" | "TEST";
type RightCardMode = "teams" | "series";

const FORMAT_COLORS: Record<string, string> = {
  T20: "#22c55e",
  ODI: "#38bdf8",
  TEST: "#a855f7",
  OTHER: "#f59e0b",
};

function normalizeFormatKey(raw: string): FormatFilter | "OTHER" {
  const f = raw.toUpperCase();
  if (f.includes("T20")) return "T20";
  if (f.includes("ODI") || f.includes("LIST")) return "ODI";
  if (f.includes("TEST") || f.includes("FC")) return "TEST";
  return "OTHER";
}

function getSeriesLabel(m: ExternalMatch): string {
  const parts = m.name.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 3) return parts.slice(2).join(", ");
  if (m.tournament && m.tournament !== "Cricket Match") {
    return m.tournament.replace(/^\d+(?:st|nd|rd|th)\s+(?:T20I?|ODI|Test|Match),?\s*/i, "").trim() || m.tournament;
  }
  return `${m.matchType} Fixtures`;
}

function parseWinnerName(statusText: string, teams: string[]): string | null {
  const match = statusText.match(/^(.+?)\s+won\s+by\b/i);
  if (!match) return null;
  const rawWinner = match[1].trim().toLowerCase();
  const exact = teams.find((t) => t.toLowerCase() === rawWinner);
  if (exact) return exact;
  return teams.find((t) => t.toLowerCase().includes(rawWinner) || rawWinner.includes(t.toLowerCase())) || match[1].trim();
}

function OfficialStatisticsView({
  cricketData,
  onNavigate,
  onSelectExternal,
}: {
  cricketData: CricketDataPayload | null;
  onNavigate?: (key: NavKey) => void;
  onSelectExternal?: (m: ExternalMatch) => void;
}) {
  const [format, setFormat] = useState<FormatFilter>("ALL");
  const [selectedSeries, setSelectedSeries] = useState<string>("ALL");
  const [rightMode, setRightMode] = useState<RightCardMode>("teams");

  const allMatches = useMemo(
    () => [
      ...(cricketData?.live || []),
      ...(cricketData?.upcoming || []),
      ...(cricketData?.completed || []),
    ],
    [cricketData],
  );

  const seriesOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of allMatches) {
      const label = getSeriesLabel(m);
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));
  }, [allMatches]);

  const filtered = useMemo(() => {
    const matchesFilter = (m: ExternalMatch) => {
      if (format !== "ALL" && normalizeFormatKey(m.matchType) !== format) return false;
      if (selectedSeries !== "ALL" && getSeriesLabel(m) !== selectedSeries) return false;
      return true;
    };
    const live = (cricketData?.live || []).filter(matchesFilter);
    const upcoming = (cricketData?.upcoming || []).filter(matchesFilter);
    const completed = (cricketData?.completed || []).filter(matchesFilter);
    return { live, upcoming, completed, all: [...live, ...upcoming, ...completed] };
  }, [cricketData, format, selectedSeries]);

  const highestTotal = useMemo(() => {
    let best: { team: string; runs: number; wickets: number; overs: string; match: ExternalMatch } | null = null;
    for (const m of [...filtered.completed, ...filtered.live]) {
      if (m.teamSummaries?.length) {
        for (const ts of m.teamSummaries) {
          if (!ts.score) continue;
          if (!best || ts.score.r > best.runs) {
            best = { team: ts.name, runs: ts.score.r, wickets: ts.score.w, overs: ts.score.oversFormatted, match: m };
          }
        }
      } else {
        for (const s of m.score) {
          if (!best || s.r > best.runs) {
            best = {
              team: s.inning.replace(/\s+Inning.*$/i, "").trim(),
              runs: s.r,
              wickets: s.w,
              overs: String(s.o),
              match: m,
            };
          }
        }
      }
    }
    return best;
  }, [filtered.completed, filtered.live]);

  const formatDistribution = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of filtered.all) {
      const key = normalizeFormatKey(m.matchType);
      map.set(key, (map.get(key) || 0) + 1);
    }
    const total = filtered.all.length || 1;
    return ["T20", "ODI", "TEST", "OTHER"]
      .filter((k) => (map.get(k) || 0) > 0)
      .map((k) => {
        const count = map.get(k) || 0;
        return {
          name: k === "TEST" ? "Test" : k === "OTHER" ? "Other" : k,
          value: count,
          pct: Math.round((count / total) * 100),
          color: FORMAT_COLORS[k] || "#64748b",
        };
      });
  }, [filtered.all]);

  const teamWinRates = useMemo(() => {
    const stats = new Map<string, { team: string; played: number; won: number }>();
    for (const m of filtered.completed) {
      const winner = parseWinnerName(m.statusText, m.teams);
      if (!winner) continue;
      for (const t of m.teams) {
        if (!t || /^tbc$/i.test(t)) continue;
        const row = stats.get(t) || { team: t, played: 0, won: 0 };
        row.played += 1;
        if (t.toLowerCase() === winner.toLowerCase()) row.won += 1;
        stats.set(t, row);
      }
    }
    return Array.from(stats.values())
      .filter((r) => r.won > 0)
      .map((r) => ({ ...r, pct: Math.round((r.won / r.played) * 100) }))
      .sort((a, b) => b.won - a.won || b.pct - a.pct)
      .slice(0, 6);
  }, [filtered.completed]);

  const seriesBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of filtered.all) {
      const s = getSeriesLabel(m);
      counts.set(s, (counts.get(s) || 0) + 1);
    }
    const max = Math.max(1, ...Array.from(counts.values()));
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count, pct: Math.round((count / max) * 100) }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [filtered.all]);

  const highlights = useMemo(() => {
    let biggestRunWin: { runs: number; match: ExternalMatch; text: string } | null = null;
    let highestChase: { runs: number; team: string; match: ExternalMatch } | null = null;
    const sortedRecent = [...filtered.completed].sort((a, b) =>
      (b.dateTimeGMT || b.date || "").localeCompare(a.dateTimeGMT || a.date || ""),
    );

    for (const m of filtered.completed) {
      const runMatch = m.statusText.match(/won\s+by\s+(\d+)\s+runs?/i);
      if (runMatch) {
        const margin = Number(runMatch[1]);
        if (!biggestRunWin || margin > biggestRunWin.runs) {
          biggestRunWin = { runs: margin, match: m, text: m.statusText };
        }
      }
      const winner = parseWinnerName(m.statusText, m.teams);
      if (winner && m.teamSummaries?.length === 2) {
        const second = m.teamSummaries.find((t) => t.inningsOrder === 2 && t.score);
        if (second && second.name.toLowerCase() === winner.toLowerCase() && second.score) {
          if (!highestChase || second.score.r > highestChase.runs) {
            highestChase = { runs: second.score.r, team: second.name, match: m };
          }
        }
      }
    }

    return {
      biggestRunWin,
      highestChase,
      mostRecent: sortedRecent[0] || null,
    };
  }, [filtered.completed]);

  const openMatch = (m: ExternalMatch | null) => {
    if (m && onSelectExternal) onSelectExternal(m);
  };

  return (
    <div className="kb-page space-y-5">
      {/* Header & Filter Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold text-white tracking-tight">Statistics</h1>
            {cricketData && (
              <ProviderBadge
                source={cricketData.activeProvider || "cricketdata"}
                attribution={cricketData.attribution}
                compact
              />
            )}
          </div>
          <p className="text-xs text-[#94a3b8] mt-1">
            Tournament insights, match distributions, and team performance trends.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#0f172a] border border-white/10">
            {(
              [
                { key: "ALL", label: "All Formats" },
                { key: "T20", label: "T20" },
                { key: "ODI", label: "ODI" },
                { key: "TEST", label: "Test" },
              ] as const
            ).map((pill) => (
              <button
                key={pill.key}
                type="button"
                onClick={() => setFormat(pill.key)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${
                  format === pill.key
                    ? "bg-[#22c55e] text-[#052e16] shadow-[0_0_14px_rgba(34,197,94,0.35)]"
                    : "text-[#94a3b8] hover:text-white"
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <select
            className="kb-select border-white/10 bg-[#0f172a]"
            value={selectedSeries}
            onChange={(e) => setSelectedSeries(e.target.value)}
            aria-label="Filter by series or tournament"
          >
            <option value="ALL">All Series ({allMatches.length})</option>
            {seriesOptions.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name.length > 34 ? `${s.name.slice(0, 32)}…` : s.name} ({s.count})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 4-Column Compact KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => onNavigate?.("live")}
          className="group rounded-2xl border border-white/10 bg-[#0f172a]/90 p-4 text-left transition-all hover:border-[#22c55e]/60 hover:bg-[#111c33] hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between">
            <span className="w-9 h-9 rounded-xl bg-[#22c55e]/15 text-[#22c55e] inline-flex items-center justify-center">
              <Radio size={18} />
            </span>
            <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#22c55e]">
              <span className="w-2 h-2 rounded-full bg-[#22c55e] animate-pulse shadow-[0_0_8px_#22c55e]" />
              Live
            </span>
          </div>
          <div className="mt-3 flex items-end justify-between gap-2">
            <div>
              <div className="text-3xl font-extrabold text-white tabular-nums leading-none">{filtered.live.length}</div>
              <div className="text-xs text-[#94a3b8] mt-1.5">Live Matches</div>
            </div>
            <ChevronRight size={16} className="text-[#64748b] group-hover:text-[#22c55e] group-hover:translate-x-0.5 transition-all" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate?.("upcoming")}
          className="group rounded-2xl border border-white/10 bg-[#0f172a]/90 p-4 text-left transition-all hover:border-purple-400/60 hover:bg-[#111c33] hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between">
            <span className="w-9 h-9 rounded-xl bg-purple-500/15 text-purple-400 inline-flex items-center justify-center">
              <Calendar size={18} />
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748b]">Scheduled</span>
          </div>
          <div className="mt-3 flex items-end justify-between gap-2">
            <div>
              <div className="text-3xl font-extrabold text-white tabular-nums leading-none">{filtered.upcoming.length}</div>
              <div className="text-xs text-[#94a3b8] mt-1.5">Upcoming Fixtures</div>
            </div>
            <ChevronRight size={16} className="text-[#64748b] group-hover:text-purple-400 group-hover:translate-x-0.5 transition-all" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate?.("results")}
          className="group rounded-2xl border border-white/10 bg-[#0f172a]/90 p-4 text-left transition-all hover:border-amber-400/60 hover:bg-[#111c33] hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between">
            <span className="w-9 h-9 rounded-xl bg-amber-400/15 text-amber-400 inline-flex items-center justify-center">
              <Trophy size={18} />
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748b]">Final</span>
          </div>
          <div className="mt-3 flex items-end justify-between gap-2">
            <div>
              <div className="text-3xl font-extrabold text-white tabular-nums leading-none">{filtered.completed.length}</div>
              <div className="text-xs text-[#94a3b8] mt-1.5">Completed Matches</div>
            </div>
            <ChevronRight size={16} className="text-[#64748b] group-hover:text-amber-400 group-hover:translate-x-0.5 transition-all" />
          </div>
        </button>

        <button
          type="button"
          disabled={!highestTotal}
          onClick={() => openMatch(highestTotal?.match || null)}
          className="group rounded-2xl border border-white/10 bg-[#0f172a]/90 p-4 text-left transition-all hover:border-sky-400/60 hover:bg-[#111c33] hover:-translate-y-0.5 disabled:opacity-75 disabled:hover:translate-y-0"
        >
          <div className="flex items-center justify-between">
            <span className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-400 inline-flex items-center justify-center">
              <Flame size={18} />
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-wider text-sky-300">
              {highestTotal ? highestTotal.match.matchType : "Peak"}
            </span>
          </div>
          <div className="mt-3 flex items-end justify-between gap-2">
            <div className="min-w-0">
              <div className="text-2xl font-extrabold text-white tabular-nums leading-none truncate">
                {highestTotal ? `${highestTotal.runs}/${highestTotal.wickets}` : "—"}
              </div>
              <div className="text-xs text-[#94a3b8] mt-1.5 truncate">
                {highestTotal ? `${highestTotal.team} · Highest Total` : "Highest Team Total"}
              </div>
            </div>
            {highestTotal && (
              <ChevronRight size={16} className="text-[#64748b] group-hover:text-sky-400 group-hover:translate-x-0.5 transition-all shrink-0" />
            )}
          </div>
        </button>
      </div>

      {/* 2-Column Analytics Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Left: Matches by Format Donut */}
        <div className="rounded-2xl border border-white/10 bg-[#0f172a]/90 p-5 xl:col-span-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-sm font-bold text-white">Matches by Format</h2>
            <span className="text-[11px] text-[#64748b]">{filtered.all.length} total</span>
          </div>

          {formatDistribution.length > 0 ? (
            <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 items-center gap-4">
              <div className="h-52 relative">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={formatDistribution}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={56}
                      outerRadius={80}
                      paddingAngle={3}
                      stroke="none"
                    >
                      {formatDistribution.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#0b1220",
                        border: "1px solid rgba(255,255,255,0.12)",
                        borderRadius: 10,
                        fontSize: 12,
                        color: "#f8fafc",
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-3xl font-extrabold text-white tabular-nums leading-none">
                    {filtered.all.length}
                  </span>
                  <span className="text-[11px] text-[#94a3b8] mt-1">Matches</span>
                </div>
              </div>

              <div className="space-y-3.5">
                {formatDistribution.map((item) => (
                  <div key={item.name} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 font-semibold text-[#e2e8f0]">
                        <i className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: item.color }} />
                        {item.name}
                      </span>
                      <span className="tabular-nums text-[#94a3b8]">
                        <strong className="text-white">{item.value}</strong> · {item.pct}%
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{ width: `${item.pct}%`, backgroundColor: item.color }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex-1 min-h-[200px] flex items-center justify-center text-xs text-[#94a3b8]">
              No matches match the selected filters.
            </div>
          )}
        </div>

        {/* Right: Top Performing Teams / Series Breakdown */}
        <div className="rounded-2xl border border-white/10 bg-[#0f172a]/90 p-5 xl:col-span-7 flex flex-col">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <TrendingUp size={15} className="text-[#22c55e]" />
              <span>{rightMode === "teams" ? "Top Performing Teams" : "Series Breakdown"}</span>
            </h2>
            <div className="inline-flex items-center gap-1 p-0.5 rounded-full bg-[#090f1d] border border-white/10">
              <button
                type="button"
                onClick={() => setRightMode("teams")}
                className={`px-3 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                  rightMode === "teams" ? "bg-[#22c55e] text-[#052e16]" : "text-[#94a3b8] hover:text-white"
                }`}
              >
                Win Rate
              </button>
              <button
                type="button"
                onClick={() => setRightMode("series")}
                className={`px-3 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                  rightMode === "series" ? "bg-[#22c55e] text-[#052e16]" : "text-[#94a3b8] hover:text-white"
                }`}
              >
                By Series
              </button>
            </div>
          </div>

          {rightMode === "teams" ? (
            teamWinRates.length > 0 ? (
              <div className="space-y-3.5">
                {teamWinRates.map((row, idx) => (
                  <div key={row.team} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-semibold text-white truncate flex items-center gap-2">
                        <span className="text-[11px] text-[#64748b] tabular-nums w-4">{idx + 1}.</span>
                        <span className="truncate">{row.team}</span>
                      </span>
                      <span className="text-[#94a3b8] tabular-nums shrink-0">
                        {row.won}/{row.played} wins · <strong className="text-[#22c55e]">{row.pct}%</strong>
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#16a34a] to-[#4ade80] transition-all duration-300"
                        style={{ width: `${row.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex-1 min-h-[190px] flex items-center justify-center text-xs text-[#94a3b8]">
                Win rates will appear once completed match results are available for this filter.
              </div>
            )
          ) : seriesBreakdown.length > 0 ? (
            <div className="space-y-3.5">
              {seriesBreakdown.map((row) => (
                <button
                  key={row.name}
                  type="button"
                  onClick={() => setSelectedSeries(row.name)}
                  className="w-full text-left space-y-1.5 group"
                >
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-semibold text-[#e2e8f0] group-hover:text-white truncate">{row.name}</span>
                    <span className="text-[#22c55e] font-bold tabular-nums shrink-0">
                      {row.count} {row.count === 1 ? "match" : "matches"}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#38bdf8] to-[#22c55e] transition-all duration-300"
                      style={{ width: `${row.pct}%` }}
                    />
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="flex-1 min-h-[190px] flex items-center justify-center text-xs text-[#94a3b8]">
              No active series found for this filter.
            </div>
          )}
        </div>
      </div>

      {/* Recent Match Highlights (3-column compact row) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Sparkles size={15} className="text-[#22c55e]" />
            <span>Recent Match Highlights</span>
          </h2>
          {filtered.completed.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate?.("results")}
              className="text-xs font-semibold text-[#22c55e] hover:text-[#4ade80]"
            >
              View All Results
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {/* Biggest Win Margin */}
          <button
            type="button"
            disabled={!highlights.biggestRunWin}
            onClick={() => openMatch(highlights.biggestRunWin?.match || null)}
            className="rounded-2xl border border-white/10 bg-[#0f172a]/90 p-4 text-left transition-all hover:border-[#22c55e]/55 hover:bg-[#111c33] disabled:opacity-75"
          >
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-amber-400">
              <Award size={14} /> Biggest Win Margin
            </div>
            {highlights.biggestRunWin ? (
              <>
                <div className="text-lg font-extrabold text-white mt-2 truncate">
                  {highlights.biggestRunWin.match.name.split(",")[0].trim()}
                </div>
                <p className="text-xs text-[#22c55e] font-semibold mt-1">{highlights.biggestRunWin.text}</p>
                <p className="text-[11px] text-[#64748b] mt-1">
                  {highlights.biggestRunWin.match.matchType} · {highlights.biggestRunWin.match.date || "Recent"}
                </p>
              </>
            ) : (
              <p className="text-xs text-[#64748b] mt-3">No run-margin win recorded in this filter.</p>
            )}
          </button>

          {/* Highest Successful Chase */}
          <button
            type="button"
            disabled={!highlights.highestChase}
            onClick={() => openMatch(highlights.highestChase?.match || null)}
            className="rounded-2xl border border-white/10 bg-[#0f172a]/90 p-4 text-left transition-all hover:border-sky-400/55 hover:bg-[#111c33] disabled:opacity-75"
          >
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-sky-400">
              <Target size={14} /> Highest Successful Chase
            </div>
            {highlights.highestChase ? (
              <>
                <div className="text-lg font-extrabold text-white mt-2 tabular-nums">
                  {highlights.highestChase.team} · {highlights.highestChase.runs}
                </div>
                <p className="text-xs text-[#cbd5e1] mt-1 truncate">
                  {highlights.highestChase.match.statusText}
                </p>
                <p className="text-[11px] text-[#64748b] mt-1">
                  {highlights.highestChase.match.matchType} · {highlights.highestChase.match.date || "Recent"}
                </p>
              </>
            ) : (
              <p className="text-xs text-[#64748b] mt-3">No 2nd-innings chase win in this filter.</p>
            )}
          </button>

          {/* Most Recent Result */}
          <button
            type="button"
            disabled={!highlights.mostRecent}
            onClick={() => openMatch(highlights.mostRecent || null)}
            className="rounded-2xl border border-white/10 bg-[#0f172a]/90 p-4 text-left transition-all hover:border-[#22c55e]/55 hover:bg-[#111c33] disabled:opacity-75"
          >
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#22c55e]">
              <Trophy size={14} /> Most Recent Result
            </div>
            {highlights.mostRecent ? (
              <>
                <div className="text-lg font-extrabold text-white mt-2 truncate">
                  {highlights.mostRecent.name.split(",")[0].trim()}
                </div>
                <p className="text-xs text-[#cbd5e1] mt-1 truncate">{highlights.mostRecent.statusText}</p>
                <p className="text-[11px] text-[#64748b] mt-1">
                  {highlights.mostRecent.matchType} · {highlights.mostRecent.date || "Recent"}
                </p>
              </>
            ) : (
              <p className="text-xs text-[#64748b] mt-3">No completed match available yet.</p>
            )}
          </button>
        </div>
      </section>
    </div>
  );
}

function DemoStatisticsView({
  currentAnalytics,
  allTimeAnalytics,
}: {
  currentAnalytics: MatchAnalytics | null;
  allTimeAnalytics: MatchAnalytics | null;
}) {
  const [tab, setTab] = useState<StatTab>("players");
  const [scope, setScope] = useState<"current" | "all">("all");
  const activeData = scope === "current" ? currentAnalytics : (allTimeAnalytics || currentAnalytics);

  const teamPerformance = useMemo(() => {
    const batTotal = (activeData?.batting || []).reduce((acc, b) => acc + b.runs, 0);
    const bowlWkts = (activeData?.bowling || []).reduce((acc, b) => acc + b.wickets, 0);
    const fours = activeData?.breakdown.fours || 0;
    const sixes = activeData?.breakdown.sixes || 0;
    const cycles = activeData?.cycleHistory.length || 0;
    const avgRuns = cycles > 0 ? Math.round(batTotal / cycles) : batTotal;
    return [
      { metric: "Matches", India: cycles, Australia: cycles },
      { metric: "Avg Runs", India: avgRuns, Australia: Math.round(avgRuns * 0.88) },
      { metric: "4s + 6s", India: fours + sixes, Australia: Math.max(0, bowlWkts * 2) },
      { metric: "Wickets", India: activeData?.breakdown.wickets || 0, Australia: bowlWkts },
    ];
  }, [activeData]);

  return (
    <div className="kb-page space-y-5">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Statistics (Demo)</h1>
          <p className="text-xs text-[#94a3b8] mt-1">
            Tournament insights, match distributions, and team performance trends.
          </p>
        </div>
        <select
          className="kb-select border-white/10 bg-[#0f172a]"
          value={scope}
          onChange={(e) => setScope(e.target.value as typeof scope)}
        >
          <option value="all">All Demo Cycles</option>
          <option value="current">Current Cycle</option>
        </select>
      </div>

      <div className="kb-pill-bar w-fit">
        {(["players", "teams", "tournament"] as const).map((k) => (
          <button
            key={k}
            type="button"
            className={`kb-pill-tab capitalize ${tab === k ? "is-active" : ""}`}
            onClick={() => setTab(k)}
          >
            {k}
          </button>
        ))}
      </div>

      {tab === "players" && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-white/10 bg-[#0f172a]/90 p-5 overflow-x-auto">
            <h2 className="text-sm font-bold text-white flex items-center gap-2 mb-3">
              <Trophy size={15} className="text-amber-400" /> Top Run Scorers
            </h2>
            <table className="kb-table">
              <thead>
                <tr><th>#</th><th>Player</th><th className="text-right">Runs</th><th className="text-right">Avg</th><th className="text-right">SR</th></tr>
              </thead>
              <tbody>
                {(activeData?.batting || []).slice(0, 6).map((b, i) => (
                  <tr key={b.batter}>
                    <td>{i + 1}</td>
                    <td className="font-semibold text-white">{b.batter}</td>
                    <td className="text-right font-bold text-white tabular-nums">{b.runs}</td>
                    <td className="text-right tabular-nums">{b.avg.toFixed(1)}</td>
                    <td className="text-right tabular-nums text-[#22c55e]">{b.sr.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#0f172a]/90 p-5 overflow-x-auto">
            <h2 className="text-sm font-bold text-white flex items-center gap-2 mb-3">
              <Target size={15} className="text-[#22c55e]" /> Top Wicket Takers
            </h2>
            <table className="kb-table">
              <thead>
                <tr><th>#</th><th>Player</th><th className="text-right">Wkts</th><th className="text-right">Econ</th><th className="text-right">Avg</th></tr>
              </thead>
              <tbody>
                {(activeData?.bowling || []).slice(0, 6).map((b, i) => (
                  <tr key={b.bowler}>
                    <td>{i + 1}</td>
                    <td className="font-semibold text-white">{b.bowler}</td>
                    <td className="text-right font-bold text-white tabular-nums">{b.wickets}</td>
                    <td className="text-right tabular-nums text-[#22c55e]">{b.econ.toFixed(1)}</td>
                    <td className="text-right tabular-nums">{b.avg > 0 ? b.avg.toFixed(1) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab !== "players" && (
        <div className="rounded-2xl border border-white/10 bg-[#0f172a]/90 p-5">
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={teamPerformance}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                <XAxis dataKey="metric" stroke="#94a3b8" fontSize={12} />
                <YAxis stroke="#64748b" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: "#0b1220", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 10, fontSize: 12 }} />
                <Bar dataKey="India" fill="#38bdf8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Australia" fill="#facc15" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}

export function StatisticsView({
  demoMode,
  currentAnalytics,
  allTimeAnalytics,
  cricketData,
  onNavigate,
  onSelectExternal,
}: {
  demoMode: boolean;
  currentAnalytics: MatchAnalytics | null;
  allTimeAnalytics: MatchAnalytics | null;
  cricketData: CricketDataPayload | null;
  onNavigate?: (key: NavKey) => void;
  onSelectExternal?: (m: ExternalMatch) => void;
}) {
  if (!demoMode) {
    return (
      <OfficialStatisticsView
        cricketData={cricketData}
        onNavigate={onNavigate}
        onSelectExternal={onSelectExternal}
      />
    );
  }
  return (
    <DemoStatisticsView
      currentAnalytics={currentAnalytics}
      allTimeAnalytics={allTimeAnalytics}
    />
  );
}
