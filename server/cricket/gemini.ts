import axios from "axios";

export type MatchAnalyticsSummary = {
  homeTeam: string;
  awayTeam: string;
  homeAbbr: string;
  awayAbbr: string;
  status: string;
  innings: number;
  cycle: number;
  runs: number;
  wickets: number;
  overs: string;
  oversLimit: number;
  runRate: number;
  targetRuns: number | null;
  requiredRuns: number | null;
  ballsRemaining: number;
  striker: string;
  nonStriker: string;
  bowler: string;
  topScorer: { batter: string; runs: number; balls?: number; sr?: number } | null;
  topWicketTaker: { bowler: string; wickets: number; runs?: number; econ?: number } | null;
  recentBalls: Array<{ over: number; ballNo: number; totalRuns: number; isWicket: boolean; batter: string; bowler: string; commentary: string }>;
  battingCount: number;
  boundaries: { fours: number; sixes: number };
};

export type AiChatResult = {
  headline: string;
  bullets: string[];
  answer: string;
  provider: "gemini" | "scorecard-facts";
  model?: string;
  timestamp: string;
  matchedMatches?: Array<{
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
  }>;
};

function getGeminiConfig() {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  const model = (process.env.GEMINI_MODEL || "gemini-3.5-flash-lite").trim();
  return { apiKey, model };
}

export function isGeminiConfigured() {
  return Boolean(getGeminiConfig().apiKey);
}

function estimateWinProbability(facts: MatchAnalyticsSummary) {
  const rrr = facts.requiredRuns !== null && facts.ballsRemaining > 0
    ? (facts.requiredRuns * 6) / facts.ballsRemaining
    : null;
  if (facts.status === "finished") {
    if (facts.targetRuns !== null) {
      return facts.runs >= facts.targetRuns ? { home: 95, away: 5, note: "Target reached." } : { home: 25, away: 75, note: "Innings completed." };
    }
    const par = facts.oversLimit * 8.5;
    const home = Math.max(35, Math.min(82, Math.round(50 + (facts.runs - par) * 0.45 - facts.wickets * 1.6)));
    return { home, away: 100 - home, note: `Heuristic based on ${facts.runs}/${facts.wickets} vs ~${Math.round(par)} par T20 total.` };
  }
  if (rrr !== null) {
    const raw = Math.round(58 - (rrr - facts.runRate) * 7 - facts.wickets * 4);
    const away = Math.max(10, Math.min(90, raw));
    return { home: 100 - away, away, note: `Heuristic based on CRR ${facts.runRate.toFixed(2)} vs RRR ${rrr.toFixed(2)} with ${facts.wickets} wickets down.` };
  }
  const home = Math.max(20, Math.min(85, Math.round(50 + (facts.runRate - 8) * 5 - facts.wickets * 3.2)));
  return { home, away: 100 - home, note: `Heuristic based on scoring rate ${facts.runRate.toFixed(2)} and ${facts.wickets} wickets lost.` };
}

function buildFactBasedReply(question: string, facts: MatchAnalyticsSummary): AiChatResult {
  const q = question.toLowerCase();
  const rrr = facts.requiredRuns !== null && facts.ballsRemaining > 0
    ? (facts.requiredRuns * 6) / facts.ballsRemaining
    : null;
  const prob = estimateWinProbability(facts);
  const last = facts.recentBalls[facts.recentBalls.length - 1];
  const topBat = facts.topScorer
    ? `${facts.topScorer.batter} (${facts.topScorer.runs}${facts.topScorer.balls ? ` off ${facts.topScorer.balls}` : ""}${facts.topScorer.sr ? `, SR ${facts.topScorer.sr.toFixed(1)}` : ""})`
    : "No batter runs recorded yet";
  const topBowl = facts.topWicketTaker
    ? `${facts.topWicketTaker.bowler} (${facts.topWicketTaker.wickets} wkt${facts.topWicketTaker.wickets === 1 ? "" : "s"}${typeof facts.topWicketTaker.econ === "number" ? `, Econ ${facts.topWicketTaker.econ.toFixed(1)}` : ""})`
    : "No wickets recorded yet";

  if (/win|chances|probab|who.*winning|turning point/.test(q)) {
    const leader = prob.home >= prob.away ? facts.homeTeam : facts.awayTeam;
    const leaderPct = Math.max(prob.home, prob.away);
    return {
      headline: `${leader} currently hold the edge (~${leaderPct}% model estimate).`,
      bullets: [
        `${facts.homeTeam}: ${facts.runs}/${facts.wickets} after ${facts.overs} overs (CRR ${facts.runRate.toFixed(2)}).`,
        rrr !== null ? `Required run rate is ${rrr.toFixed(2)} with ${facts.requiredRuns} needed from ${facts.ballsRemaining} balls.` : `Estimated split: ${facts.homeTeam} ${prob.home}% vs ${facts.awayTeam} ${prob.away}%.`,
        `Key performer so far: ${topBat}.`,
        `Note: ${prob.note}`,
      ],
      answer: `${leader} currently hold the edge (~${leaderPct}% model estimate). ${facts.homeTeam} are ${facts.runs}/${facts.wickets} (${facts.overs} ov). ${prob.note}`,
      provider: "scorecard-facts",
      timestamp: new Date().toISOString(),
    };
  }

  if (/summary|overview|recap|brief/.test(q)) {
    return {
      headline: `${facts.homeTeam} vs ${facts.awayTeam} — Match Summary`,
      bullets: [
        `Score: ${facts.homeTeam} ${facts.runs}/${facts.wickets} in ${facts.overs} overs (${facts.status}).`,
        `Scoring tempo: CRR ${facts.runRate.toFixed(2)} with ${facts.boundaries.fours} fours and ${facts.boundaries.sixes} sixes.`,
        `Top scorer: ${topBat}. Leading wicket taker: ${topBowl}.`,
        `At the crease: ${facts.striker}* & ${facts.nonStriker}; bowling: ${facts.bowler}.`,
      ],
      answer: `${facts.homeTeam} are ${facts.runs}/${facts.wickets} in ${facts.overs} overs at ${facts.runRate.toFixed(2)} RPO. Top scorer: ${topBat}.`,
      provider: "scorecard-facts",
      timestamp: new Date().toISOString(),
    };
  }

  if (/run rate|crr|rrr|required/.test(q)) {
    return {
      headline: `The current run rate is ${facts.runRate.toFixed(2)} runs per over.`,
      bullets: [
        `${facts.homeTeam} have scored ${facts.runs} runs from ${facts.overs} overs.`,
        `${facts.ballsRemaining} legal deliveries remain in the ${facts.oversLimit}-over innings.`,
        rrr !== null ? `Required run rate is ${rrr.toFixed(2)} (${facts.requiredRuns} runs needed).` : `Projected score at current rate: ~${Math.round(facts.runRate * facts.oversLimit)} runs.`,
        `Boundary count so far: ${facts.boundaries.fours} fours, ${facts.boundaries.sixes} sixes.`,
      ],
      answer: `Current run rate is ${facts.runRate.toFixed(2)} after ${facts.overs} overs.`,
      provider: "scorecard-facts",
      timestamp: new Date().toISOString(),
    };
  }

  if (/better|upper hand|ahead|dominat/.test(q)) {
    const leader = prob.home >= prob.away ? facts.homeTeam : facts.awayTeam;
    return {
      headline: `Currently, ${leader} is performing better in this match.`,
      bullets: [
        `${facts.homeTeam} posted ${facts.runs}/${facts.wickets} in ${facts.overs} overs (CRR ${facts.runRate.toFixed(2)}).`,
        rrr !== null ? `Target chase requires ${facts.requiredRuns} runs from ${facts.ballsRemaining} balls (RRR ${rrr.toFixed(2)}).` : `${facts.awayTeam} have taken ${facts.wickets} wicket${facts.wickets === 1 ? "" : "s"} while conceding ${facts.boundaries.fours} fours and ${facts.boundaries.sixes} sixes.`,
        `${topBat} is the key batting performer from the scorecard.`,
        `At the crease: ${facts.striker}* with ${facts.nonStriker}; ${facts.bowler} has the ball.`,
      ],
      answer: `Currently, ${leader} is performing better. ${facts.homeTeam} are ${facts.runs}/${facts.wickets} in ${facts.overs} overs.`,
      provider: "scorecard-facts",
      timestamp: new Date().toISOString(),
    };
  }

  if (/player|analy[sz]e|jadeja|sharma|gill|kohli|jaiswal|iyer|pandya|cummins|perform/.test(q)) {
    return {
      headline: `Performance snapshot from the stored scorecard`,
      bullets: [
        `Top batter: ${topBat}.`,
        `Top bowler: ${topBowl}.`,
        `Currently batting: ${facts.striker}* and ${facts.nonStriker}.`,
        `Currently bowling: ${facts.bowler}${last ? ` (last ball: ${last.isWicket ? "Wicket" : `${last.totalRuns} run${last.totalRuns === 1 ? "" : "s"}`} in ${last.over}.${last.ballNo}).` : "."}`,
      ],
      answer: `Top batter is ${topBat}. Top bowler is ${topBowl}.`,
      provider: "scorecard-facts",
      timestamp: new Date().toISOString(),
    };
  }

  return {
    headline: `Here's what is confirmed on the stored scorecard:`,
    bullets: [
      `${facts.homeTeam} ${facts.runs}/${facts.wickets} (${facts.overs} ov, CRR ${facts.runRate.toFixed(2)}) vs ${facts.awayTeam}.`,
      `Top scorer: ${topBat}. Top bowler: ${topBowl}.`,
      last ? `Last delivery (${last.over}.${last.ballNo}): ${last.isWicket ? "WICKET" : `${last.totalRuns} run${last.totalRuns === 1 ? "" : "s"}`} — ${last.commentary}` : `No deliveries recorded yet.`,
      `Configure GEMINI_API_KEY in the server .env to enable open-ended Gemini tactical analysis.`,
    ],
    answer: `${facts.homeTeam} are ${facts.runs}/${facts.wickets} in ${facts.overs} overs (CRR ${facts.runRate.toFixed(2)}).`,
    provider: "scorecard-facts",
    timestamp: new Date().toISOString(),
  };
}

export async function predictMatchWinProbability(input: {
  teamA: string;
  teamB: string;
  scoreSummary: string;
  statusText?: string;
}): Promise<{
  teamA: { name: string; pct: number };
  teamB: { name: string; pct: number };
  note: string;
  provider: "gemini" | "estimate";
}> {
  // Deterministic baseline when Gemini is unavailable or rate-limited
  const fallbackA = 50;
  const fallback = {
    teamA: { name: input.teamA, pct: fallbackA },
    teamB: { name: input.teamB, pct: 100 - fallbackA },
    note: "Estimate based on available match status (Gemini unavailable).",
    provider: "estimate" as const,
  };

  const { apiKey, model } = getGeminiConfig();
  if (!apiKey) return fallback;

  try {
    const response = await axios.post(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        systemInstruction: {
          parts: [
            {
              text: "Estimate cricket win probability strictly from the supplied match score and status. Return valid JSON only with integer teamAPct (0-100) and short note (max 70 chars). Do not fabricate stats.",
            },
          ],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: JSON.stringify(input) }],
          },
        ],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 120,
          responseMimeType: "application/json",
        },
      },
      { params: { key: apiKey }, timeout: 8_000 },
    );
    const text = response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof text !== "string" || !text.trim()) return fallback;
    const parsed = JSON.parse(text.trim().replace(/^```json\s*/i, "").replace(/```$/i, "").trim()) as {
      teamAPct?: unknown;
      note?: unknown;
    };
    const rawPct = Number(parsed.teamAPct);
    const pct = Number.isFinite(rawPct) ? Math.max(5, Math.min(95, Math.round(rawPct))) : fallbackA;
    return {
      teamA: { name: input.teamA, pct },
      teamB: { name: input.teamB, pct: 100 - pct },
      note: typeof parsed.note === "string" && parsed.note.trim() ? parsed.note.trim() : "Based on current match situation.",
      provider: "gemini",
    };
  } catch {
    return fallback;
  }
}

export type ExternalMatchAiContext = {
  matchId: string;
  name: string;
  state: "live" | "upcoming" | "completed";
  statusText: string;
  venue: string;
  date: string;
  toss: string | null;
  battingFirstTeam: string | null;
  currentlyBattingTeam: string | null;
  bowlingTeam: string | null;
  innings: Array<{
    teamName: string;
    inningsOrder: 1 | 2 | null;
    runs: number | null;
    wickets: number | null;
    overs: string | null;
    legalBalls: number;
    runRate: number | null;
  }>;
  chase: {
    battingFirstTeam: string;
    chasingTeam: string;
    targetRuns: number;
    runsRemaining: number;
    ballsRemaining: number;
    oversRemaining: string;
    requiredRunRate: number | null;
    oversLimit: number;
  } | null;
  topBatters: Array<{ batter: string; team: string; runs: number; balls: number; sr: number }>;
  topBowlers: Array<{ bowler: string; team: string; wickets: number; runs: number; overs: string; econ: number }>;
  dataAvailable: boolean;
};

function buildExternalFactReply(question: string, ctx: ExternalMatchAiContext): AiChatResult {
  const q = question.toLowerCase();
  const activeInn = ctx.currentlyBattingTeam
    ? ctx.innings.find((i) => i.teamName.toLowerCase() === ctx.currentlyBattingTeam!.toLowerCase()) || ctx.innings[ctx.innings.length - 1]
    : ctx.innings[ctx.innings.length - 1];
  const firstInn = ctx.innings.find((i) => i.inningsOrder === 1) || ctx.innings[0];
  const scoreLines = ctx.innings.map((i) =>
    i.runs !== null && i.wickets !== null
      ? `${i.teamName}: ${i.runs}/${i.wickets} (${i.overs || "0.0"} ov${i.runRate !== null ? `, RR ${i.runRate.toFixed(2)}` : ""})`
      : `${i.teamName}: Yet to bat`,
  );

  if (!ctx.dataAvailable || ctx.state === "upcoming" || ctx.innings.every((i) => i.runs === null)) {
    return {
      headline: ctx.state === "upcoming"
        ? `${ctx.name.split(",")[0].trim()} has not started yet.`
        : `Live score data is currently unavailable for ${ctx.name.split(",")[0].trim()}.`,
      bullets: [
        `Match status: ${ctx.statusText || ctx.state.toUpperCase()}.`,
        `Venue: ${ctx.venue}${ctx.date ? ` · Date: ${ctx.date}` : ""}.`,
        "No fabricated scores or statistics from other matches are used.",
      ],
      answer: `${ctx.name} — ${ctx.statusText || "live score data unavailable"}.`,
      provider: "scorecard-facts",
      timestamp: new Date().toISOString(),
    };
  }

  if (/run rate|crr|rpo/.test(q)) {
    if (!activeInn || activeInn.runs === null || activeInn.runRate === null) {
      return {
        headline: `Current run rate is unavailable for ${ctx.name.split(",")[0].trim()}.`,
        bullets: [...scoreLines, `Status: ${ctx.statusText}`],
        answer: `Current run rate is unavailable for ${ctx.name.split(",")[0].trim()}.`,
        provider: "scorecard-facts",
        timestamp: new Date().toISOString(),
      };
    }
    return {
      headline: `${activeInn.teamName}'s current run rate is ${activeInn.runRate.toFixed(2)} runs per over.`,
      bullets: [
        `${activeInn.teamName} are ${activeInn.runs}/${activeInn.wickets ?? 0} after ${activeInn.overs} overs (${activeInn.legalBalls} legal balls).`,
        ...(ctx.chase ? [`Required run rate to reach ${ctx.chase.targetRuns}: ${ctx.chase.requiredRunRate?.toFixed(2) ?? "—"} (${ctx.chase.runsRemaining} runs from ${ctx.chase.oversRemaining} overs).`] : []),
        ...(firstInn && firstInn.teamName !== activeInn.teamName && firstInn.runs !== null ? [`1st innings: ${firstInn.teamName} ${firstInn.runs}/${firstInn.wickets ?? 0} (${firstInn.overs} ov, RR ${firstInn.runRate?.toFixed(2) ?? "—"}).`] : []),
      ],
      answer: `${activeInn.teamName}'s current run rate is ${activeInn.runRate.toFixed(2)} (${activeInn.runs}/${activeInn.wickets ?? 0} in ${activeInn.overs} ov).`,
      provider: "scorecard-facts",
      timestamp: new Date().toISOString(),
    };
  }

  if (/who.*bat|batting now|on strike|crease/.test(q)) {
    return {
      headline: ctx.currentlyBattingTeam
        ? `${ctx.currentlyBattingTeam} are currently batting${ctx.bowlingTeam ? ` against ${ctx.bowlingTeam}` : ""}.`
        : `Match status: ${ctx.statusText}.`,
      bullets: [
        ...scoreLines,
        ctx.topBatters.length > 0
          ? `Recorded batters: ${ctx.topBatters.slice(0, 3).map((b) => `${b.batter} ${b.runs}(${b.balls})`).join(", ")}.`
          : "Individual striker names are not included in the current CricketData summary feed.",
      ],
      answer: ctx.currentlyBattingTeam
        ? `${ctx.currentlyBattingTeam} are batting now${activeInn?.runs !== null ? ` on ${activeInn?.runs}/${activeInn?.wickets} (${activeInn?.overs} ov)` : ""}.`
        : ctx.statusText,
      provider: "scorecard-facts",
      timestamp: new Date().toISOString(),
    };
  }

  if (/need|required|target|chase|to win/.test(q)) {
    return {
      headline: ctx.chase
        ? `${ctx.chase.chasingTeam} need ${ctx.chase.runsRemaining} runs to win.`
        : `Target information: ${ctx.statusText || "1st innings in progress"}.`,
      bullets: ctx.chase
        ? [
            `Target: ${ctx.chase.targetRuns} runs.`,
            `Remaining: ${ctx.chase.runsRemaining} runs in ${ctx.chase.oversRemaining} overs (${ctx.chase.ballsRemaining} balls).`,
            `Required run rate: ${ctx.chase.requiredRunRate?.toFixed(2) ?? "—"} | Current run rate: ${activeInn?.runRate?.toFixed(2) ?? "—"}.`,
          ]
        : [...scoreLines, `Status: ${ctx.statusText}`],
      answer: ctx.chase
        ? `${ctx.chase.chasingTeam} need ${ctx.chase.runsRemaining} runs in ${ctx.chase.oversRemaining} overs (target ${ctx.chase.targetRuns}, RRR ${ctx.chase.requiredRunRate?.toFixed(2)}).`
        : ctx.statusText,
      provider: "scorecard-facts",
      timestamp: new Date().toISOString(),
    };
  }

  if (/better|ahead|upper hand|win|chances|probab/.test(q)) {
    const chaseNote = ctx.chase
      ? `${ctx.chase.chasingTeam} need ${ctx.chase.runsRemaining} runs from ${ctx.chase.oversRemaining} overs (RRR ${ctx.chase.requiredRunRate?.toFixed(2) ?? "—"} vs CRR ${activeInn?.runRate?.toFixed(2) ?? "—"}).`
      : ctx.statusText;
    const leader =
      ctx.chase && activeInn && activeInn.runRate !== null && ctx.chase.requiredRunRate !== null
        ? (activeInn.runRate >= ctx.chase.requiredRunRate && (activeInn.wickets ?? 0) <= 3
            ? ctx.chase.chasingTeam
            : ctx.chase.battingFirstTeam)
        : ctx.battingFirstTeam || ctx.innings[0]?.teamName || "Either side";
    return {
      headline: ctx.state === "completed" ? ctx.statusText : `${leader} currently hold the edge (estimate).`,
      bullets: [...scoreLines, chaseNote, "Note: Win chance is an estimate based strictly on this match's current API data."],
      answer: `${ctx.state === "completed" ? ctx.statusText : `${leader} currently hold the edge.`} ${chaseNote}`,
      provider: "scorecard-facts",
      timestamp: new Date().toISOString(),
    };
  }

  return {
    headline: `${ctx.name.split(",")[0].trim()} — Match Summary`,
    bullets: [
      ...scoreLines,
      ctx.chase
        ? `${ctx.chase.chasingTeam} need ${ctx.chase.runsRemaining} runs from ${ctx.chase.oversRemaining} overs (Target ${ctx.chase.targetRuns}, RRR ${ctx.chase.requiredRunRate?.toFixed(2)}).`
        : `Status: ${ctx.statusText}`,
      ...(ctx.topBatters[0] ? [`Top batter: ${ctx.topBatters[0].batter} ${ctx.topBatters[0].runs} (${ctx.topBatters[0].balls}).`] : []),
      ...(ctx.topBowlers[0] ? [`Top bowler: ${ctx.topBowlers[0].bowler} ${ctx.topBowlers[0].wickets}/${ctx.topBowlers[0].runs} (${ctx.topBowlers[0].overs}).`] : []),
    ],
    answer: `${ctx.name.split(",")[0].trim()}: ${scoreLines.join(" | ")}. ${ctx.statusText}`,
    provider: "scorecard-facts",
    timestamp: new Date().toISOString(),
  };
}

export async function askGeminiMatchSearchAssistant(
  question: string,
  matches: Array<{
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
  }>,
  searchLabel: string,
  category: "live" | "upcoming" | "completed" | "all",
): Promise<AiChatResult> {
  const timestamp = new Date().toISOString();
  if (matches.length === 0) {
    return {
      headline: `No matching ${category === "all" ? "" : `${category} `}fixture found for "${searchLabel}".`,
      bullets: [
        "I checked live, upcoming, and completed matches from the current CricketData API response.",
        "No unrelated match data is shown as a fallback.",
        "Try another team name or check later when CricketData publishes more fixtures.",
      ],
      answer: `No matching fixture found for ${searchLabel} in the available CricketData API response.`,
      provider: "scorecard-facts",
      timestamp,
      matchedMatches: [],
    };
  }

  const fallbackBullets = matches.slice(0, 4).map((m) => {
    const score = m.state === "upcoming" ? (m.date || m.statusText || "Scheduled") : (m.scoreLine || m.statusText);
    return `${m.shortTitle} (${m.matchType}, ${m.state.toUpperCase()}) — ${score}${m.venue ? ` · ${m.venue}` : ""}`;
  });
  const fallback: AiChatResult = {
    headline:
      matches.length === 1
        ? `${matches[0].shortTitle} (${matches[0].state.toUpperCase()})`
        : `Found ${matches.length} matching ${category === "all" ? "" : `${category} `}fixture${matches.length === 1 ? "" : "s"}`,
    bullets: fallbackBullets,
    answer: `${matches.length} matching fixture(s) found: ${fallbackBullets.join(" | ")}`,
    provider: "scorecard-facts",
    timestamp,
    matchedMatches: matches,
  };

  const { apiKey, model } = getGeminiConfig();
  if (!apiKey) return fallback;

  const systemPrompt = [
    "You are Krikbuzz Live AI Match Assistant.",
    "Answer the user's cricket query STRICTLY using the supplied matched CricketData API fixtures array.",
    "Never mention any match outside this array. Never invent scores, dates, venues, or results.",
    "If multiple matches are present, briefly highlight them and tell the user they can click a match card below to inspect or ask follow-up questions.",
    "Return valid JSON only with keys: headline (string, max 120 chars) and bullets (array of 2-4 concise strings, each max 160 chars).",
    "Do not wrap in markdown code fences.",
  ].join(" ");

  try {
    const response = await axios.post(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [
          {
            role: "user",
            parts: [{ text: `Question: ${question}\nSearch Category: ${category}\nMatched Fixtures:\n${JSON.stringify(matches)}` }],
          },
        ],
        generationConfig: {
          temperature: 0.15,
          maxOutputTokens: 320,
          responseMimeType: "application/json",
        },
      },
      { params: { key: apiKey }, timeout: 10_000 },
    );
    const text = response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof text !== "string" || !text.trim()) return fallback;
    const parsed = JSON.parse(text.trim().replace(/^```json\s*/i, "").replace(/```$/i, "").trim()) as {
      headline?: unknown;
      bullets?: unknown;
    };
    const headline = typeof parsed.headline === "string" && parsed.headline.trim() ? parsed.headline.trim() : fallback.headline;
    const bullets = Array.isArray(parsed.bullets)
      ? parsed.bullets.map((b) => String(b).trim()).filter(Boolean).slice(0, 4)
      : fallback.bullets;
    if (!bullets.length) return fallback;
    return {
      headline,
      bullets,
      answer: `${headline} ${bullets.join(" ")}`,
      provider: "gemini",
      model,
      timestamp: new Date().toISOString(),
      matchedMatches: matches,
    };
  } catch {
    return fallback;
  }
}

export async function askGeminiExternalMatchAssistant(question: string, ctx: ExternalMatchAiContext): Promise<AiChatResult> {
  const fallback = buildExternalFactReply(question, ctx);
  const { apiKey, model } = getGeminiConfig();
  if (!apiKey || !ctx.dataAvailable) return fallback;

  const systemPrompt = [
    "You are Krikbuzz Live AI Match Assistant.",
    `You are answering STRICTLY about the selected match: "${ctx.name}" (matchId: ${ctx.matchId}).`,
    "Use ONLY the provided JSON facts for THIS match. Never mention India, Australia, or any other match not in the JSON.",
    "Always verify current run rate = runs / (legalBalls / 6), and chase target/remaining runs/RRR directly from the JSON.",
    "If a requested detail (e.g., exact batter on strike or bowler figure) is missing from the JSON, say it is unavailable right now — never invent names or stats.",
    "Return valid JSON only with keys: headline (string, max 120 chars) and bullets (array of 3-4 concise strings, each max 150 chars).",
    "Do not wrap in markdown code fences.",
  ].join(" ");

  try {
    const response = await axios.post(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [
          {
            role: "user",
            parts: [{ text: `Question: ${question}\n\nSelected Official Match Context:\n${JSON.stringify(ctx)}` }],
          },
        ],
        generationConfig: {
          temperature: 0.15,
          maxOutputTokens: 320,
          responseMimeType: "application/json",
        },
      },
      { params: { key: apiKey }, timeout: 10_000 },
    );

    const text = response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof text !== "string" || !text.trim()) return fallback;
    const parsed = JSON.parse(text.trim().replace(/^```json\s*/i, "").replace(/```$/i, "").trim()) as {
      headline?: unknown;
      bullets?: unknown;
    };
    const headline = typeof parsed.headline === "string" && parsed.headline.trim() ? parsed.headline.trim() : fallback.headline;
    const bullets = Array.isArray(parsed.bullets)
      ? parsed.bullets.map((b) => String(b).trim()).filter(Boolean).slice(0, 4)
      : fallback.bullets;
    if (!bullets.length) return fallback;
    return {
      headline,
      bullets,
      answer: `${headline} ${bullets.join(" ")}`,
      provider: "gemini",
      model,
      timestamp: new Date().toISOString(),
    };
  } catch {
    return fallback;
  }
}

export async function askGeminiMatchAssistant(question: string, facts: MatchAnalyticsSummary): Promise<AiChatResult> {
  const fallback = buildFactBasedReply(question, facts);
  const { apiKey, model } = getGeminiConfig();
  if (!apiKey) return fallback;

  const systemPrompt = [
    "You are Krikbuzz Live AI Match Assistant.",
    "Answer concisely using ONLY the provided match JSON facts.",
    "Never invent scores, player names, venues, or historical stats not present in the JSON.",
    "Return valid JSON only with keys: headline (string, max 110 chars) and bullets (array of 3-4 concise strings, each max 140 chars).",
    "Do not wrap in markdown code fences.",
  ].join(" ");

  try {
    const response = await axios.post(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [
          {
            role: "user",
            parts: [{ text: `Question: ${question}\n\nStored Match Facts:\n${JSON.stringify(facts)}` }],
          },
        ],
        generationConfig: {
          temperature: 0.25,
          maxOutputTokens: 320,
          responseMimeType: "application/json",
        },
      },
      {
        params: { key: apiKey },
        timeout: 10_000,
      },
    );

    const text = response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof text !== "string" || !text.trim()) return fallback;
    const cleaned = text.trim().replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    const parsed = JSON.parse(cleaned) as { headline?: unknown; bullets?: unknown };
    const headline = typeof parsed.headline === "string" && parsed.headline.trim() ? parsed.headline.trim() : fallback.headline;
    const bullets = Array.isArray(parsed.bullets)
      ? parsed.bullets.map((b) => String(b).trim()).filter(Boolean).slice(0, 4)
      : fallback.bullets;
    if (!bullets.length) return fallback;
    return {
      headline,
      bullets,
      answer: `${headline} ${bullets.join(" ")}`,
      provider: "gemini",
      model,
      timestamp: new Date().toISOString(),
    };
  } catch {
    return fallback;
  }
}
