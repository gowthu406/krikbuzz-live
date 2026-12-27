import type { ExternalMatchSummary } from "./cricketdata";

export type MatchCategory = "live" | "upcoming" | "completed" | "all";

export type AiMatchOption = {
  id: string;
  name: string;
  shortTitle: string;
  matchType: string;
  tournament: string;
  venue: string;
  date: string;
  dateTimeGMT: string;
  state: "live" | "upcoming" | "completed";
  statusText: string;
  scoreLine: string;
};

export type QueryIntent =
  | { kind: "current_match" }
  | {
      kind: "match_search";
      category: MatchCategory;
      teams: string[];
      wantsWomen: boolean;
      wantsLastResult: boolean;
      label: string;
    };

const STATIC_TEAM_ALIASES: Array<{ canonical: string; patterns: string[] }> = [
  { canonical: "sri lanka women", patterns: ["sri lanka women", "sl-w", "slw", "sl women"] },
  { canonical: "australia women", patterns: ["australia women", "aus-w", "ausw", "aus women"] },
  { canonical: "india women", patterns: ["india women", "ind-w", "indw", "ind women"] },
  { canonical: "england women", patterns: ["england women", "eng-w", "engw", "eng women"] },
  { canonical: "indonesia women", patterns: ["indonesia women", "ino-w"] },
  { canonical: "philippines women", patterns: ["philippines women", "phi-w"] },
  { canonical: "south africa", patterns: ["south africa", "proteas"] },
  { canonical: "new zealand", patterns: ["new zealand", "blackcaps"] },
  { canonical: "west indies", patterns: ["west indies", "windies"] },
  { canonical: "sri lanka", patterns: ["sri lanka", "sl"] },
  { canonical: "australia", patterns: ["australia", "aus", "aussies"] },
  { canonical: "india", patterns: ["india", "ind"] },
  { canonical: "england", patterns: ["england", "eng"] },
  { canonical: "pakistan", patterns: ["pakistan", "pak"] },
  { canonical: "bangladesh", patterns: ["bangladesh", "ban"] },
  { canonical: "afghanistan", patterns: ["afghanistan", "afg"] },
  { canonical: "zimbabwe", patterns: ["zimbabwe", "zim"] },
  { canonical: "ireland", patterns: ["ireland", "ire"] },
  { canonical: "netherlands", patterns: ["netherlands", "ned"] },
  { canonical: "scotland", patterns: ["scotland", "sco"] },
  { canonical: "thailand", patterns: ["thailand", "thai"] },
  { canonical: "uzbekistan", patterns: ["uzbekistan", "uzb"] },
  { canonical: "philippines", patterns: ["philippines", "phi"] },
  { canonical: "indonesia", patterns: ["indonesia", "ino"] },
  { canonical: "services", patterns: ["services"] },
  { canonical: "haryana", patterns: ["haryana"] },
];

function escapeRegex(str: string) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasWord(text: string, phrase: string) {
  return new RegExp(`(?:^|[^a-z0-9])${escapeRegex(phrase)}(?:$|[^a-z0-9])`, "i").test(text);
}

function extractTeams(question: string, allMatches: ExternalMatchSummary[]): string[] {
  const lower = question.toLowerCase();
  const matched: Array<{ canonical: string; index: number; len: number }> = [];
  const consumedRanges: Array<[number, number]> = [];

  const overlaps = (start: number, end: number) =>
    consumedRanges.some(([s, e]) => start < e && end > s);

  const tryMatch = (canonical: string, pattern: string) => {
    const p = pattern.toLowerCase();
    // Skip short 2-letter aliases like "sl" / "wi" unless explicitly uppercase or in vs-context to avoid false hits
    if (p.length <= 2 && !/\bvs\b|\bv\/s\b|\bversus\b/i.test(question)) {
      const upperToken = new RegExp(`(?:^|[^A-Za-z])${escapeRegex(pattern.toUpperCase())}(?:$|[^A-Za-z])`);
      if (!upperToken.test(question)) return;
    }
    const re = new RegExp(`(?:^|[^a-z0-9])(${escapeRegex(p)})(?:$|[^a-z0-9])`, "i");
    const m = re.exec(lower);
    if (!m) return;
    const idx = m.index + m[0].indexOf(m[1]);
    const end = idx + m[1].length;
    if (overlaps(idx, end)) return;
    consumedRanges.push([idx, end]);
    matched.push({ canonical, index: idx, len: m[1].length });
  };

  // First check longest static aliases (so "sri lanka women" wins over "sri lanka")
  for (const entry of STATIC_TEAM_ALIASES) {
    for (const pat of entry.patterns) {
      tryMatch(entry.canonical, pat);
    }
  }

  // Also check dynamic team names present in live/upcoming/completed CricketData responses
  const dynamicTeams = new Set<string>();
  for (const m of allMatches) {
    for (const t of m.teams) {
      const clean = t.trim().toLowerCase();
      if (clean && clean !== "tbc" && clean !== "tbd" && clean.length >= 4) dynamicTeams.add(clean);
    }
  }
  const sortedDynamic = Array.from(dynamicTeams).sort((a, b) => b.length - a.length);
  for (const team of sortedDynamic) {
    tryMatch(team, team);
  }

  // Deduplicate keeping order of appearance
  const seen = new Set<string>();
  return matched
    .sort((a, b) => a.index - b.index)
    .map((m) => m.canonical)
    .filter((c) => {
      if (seen.has(c)) return false;
      seen.add(c);
      return true;
    });
}

function teamMatchesFixture(term: string, match: ExternalMatchSummary, wantsWomen: boolean): boolean {
  const names = [...match.teams.map((t) => t.toLowerCase()), match.name.toLowerCase()];
  const isWomenMatch = names.some((n) => n.includes("women"));

  if (term.endsWith(" women")) {
    return names.some((n) => n.includes(term));
  }
  if (wantsWomen && !isWomenMatch) return false;

  // Match exact/contained team name (allowing "india" to match "india" or "india women" when user didn't restrict gender)
  return names.some((n) => hasWord(n, term));
}

export function detectQueryIntent(
  question: string,
  allMatches: ExternalMatchSummary[],
  selectedMatch?: ExternalMatchSummary | null,
): QueryIntent {
  const q = question.toLowerCase().trim();
  const explicitCurrentRef = /\b(this match|current match|this game|this fixture|this innings|currently batting|batting now|on strike|runs required|need to win|what is the current run rate)\b/i.test(q);
  const teams = extractTeams(question, allMatches);
  const wantsWomen = /\bwomen\b|\bwomen's\b|\bfemale\b/i.test(q);
  const wantsUpcoming = /\b(upcoming|next|schedule|scheduled|fixture|fixtures|future|coming up)\b/i.test(q);
  const wantsCompleted = /\b(completed|result|results|finished|ended|won|last match|previous match|recent result|history|past)\b/i.test(q);
  const wantsLastResult = /\b(last match|previous match|latest result)\b/i.test(q);
  const wantsLive = /\b(live match|live matches|all live|currently live|today's live|live now|playing now|ongoing)\b/i.test(q);
  const hasVs = /\b(vs\.?|v\/s|versus)\b/i.test(q);

  const category: MatchCategory = wantsUpcoming
    ? "upcoming"
    : wantsCompleted
      ? "completed"
      : wantsLive
        ? "live"
        : "all";

  // 1. Explicit pair of teams (e.g., "India vs Sri Lanka") ALWAYS overrides previously selected match
  if (teams.length >= 2) {
    return {
      kind: "match_search",
      category,
      teams: teams.slice(0, 2),
      wantsWomen,
      wantsLastResult,
      label: `${teams[0]} vs ${teams[1]}`,
    };
  }

  // 2. Explicit global category requests (e.g., "Show all current live matches", "upcoming matches")
  if (!explicitCurrentRef && (wantsLive || (wantsUpcoming && teams.length === 0) || (wantsCompleted && teams.length === 0 && /\b(all|show|list|latest|completed|matches|results)\b/i.test(q)))) {
    return {
      kind: "match_search",
      category,
      teams,
      wantsWomen,
      wantsLastResult,
      label: category === "live" ? "Live matches" : category === "upcoming" ? "Upcoming matches" : "Completed matches",
    };
  }

  // 3. Single team name mentioned
  if (teams.length === 1) {
    const selectedNames = selectedMatch ? selectedMatch.teams.map((t) => t.toLowerCase()) : [];
    const matchesSelected = selectedNames.some((n) => hasWord(n, teams[0]));
    if (wantsUpcoming || wantsCompleted || wantsLive || hasVs || !matchesSelected) {
      return {
        kind: "match_search",
        category,
        teams,
        wantsWomen,
        wantsLastResult,
        label: teams[0],
      };
    }
  }

  // 4. Question clearly refers to the currently selected match
  if (selectedMatch && (explicitCurrentRef || teams.length === 0)) {
    return { kind: "current_match" };
  }

  // 5. Fallback when no match is selected yet — search live/all matches honestly
  return {
    kind: "match_search",
    category: category === "all" ? "live" : category,
    teams,
    wantsWomen,
    wantsLastResult,
    label: "available matches",
  };
}

export function searchMatchesByIntent(
  allMatches: ExternalMatchSummary[],
  intent: Extract<QueryIntent, { kind: "match_search" }>,
): ExternalMatchSummary[] {
  let pool = allMatches;
  if (intent.category !== "all") {
    pool = pool.filter((m) => m.state === intent.category);
  }
  if (intent.wantsWomen) {
    pool = pool.filter((m) => m.name.toLowerCase().includes("women") || m.teams.some((t) => t.toLowerCase().includes("women")));
  }
  if (intent.teams.length > 0) {
    pool = pool.filter((m) => intent.teams.every((term) => teamMatchesFixture(term, m, intent.wantsWomen)));
  }

  // Sort: live first, upcoming earliest first, completed newest first
  const orderRank = { live: 0, upcoming: 1, completed: 2 };
  const sorted = [...pool].sort((a, b) => {
    if (a.state !== b.state) return orderRank[a.state] - orderRank[b.state];
    const da = a.dateTimeGMT || a.date || "";
    const db = b.dateTimeGMT || b.date || "";
    if (a.state === "upcoming") return da.localeCompare(db);
    return db.localeCompare(da);
  });

  if (intent.wantsLastResult) return sorted.slice(0, 1);
  return sorted.slice(0, 8);
}

export function formatMatchOption(m: ExternalMatchSummary): AiMatchOption {
  const scoreLine = m.teamSummaries?.length
    ? m.teamSummaries
        .map((ts) => (ts.score ? `${ts.name} ${ts.score.r}/${ts.score.w} (${ts.score.oversFormatted})` : `${ts.name} Yet to bat`))
        .join(" · ")
    : m.score.map((s) => `${s.inning}: ${s.r}/${s.w} (${s.o})`).join(" · ");

  return {
    id: m.id,
    name: m.name,
    shortTitle: m.name.split(",")[0].trim(),
    matchType: m.matchType,
    tournament: m.tournament,
    venue: m.venue,
    date: m.date,
    dateTimeGMT: m.dateTimeGMT,
    state: m.state,
    statusText: m.statusText,
    scoreLine,
  };
}
