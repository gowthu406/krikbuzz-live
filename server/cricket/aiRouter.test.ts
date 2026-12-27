import { describe, expect, it } from "vitest";
import { detectQueryIntent, searchMatchesByIntent } from "./aiRouter";
import type { ExternalMatchSummary } from "./cricketdata";

const makeMatch = (overrides: Partial<ExternalMatchSummary>): ExternalMatchSummary => ({
  id: "m-1",
  source: "cricketdata",
  name: "Team A vs Team B",
  tournament: "Series",
  group: null,
  matchType: "T20",
  statusText: "",
  venue: "Stadium",
  date: "2026-12-26",
  dateTimeGMT: "2026-12-26T05:00:00",
  teams: ["Team A", "Team B"],
  teamInfo: [],
  score: [],
  teamSummaries: [],
  battingFirstTeam: null,
  currentlyBattingTeam: null,
  chase: null,
  state: "live",
  ...overrides,
});

const selectedSlwAusw = makeMatch({
  id: "slw-ausw",
  name: "Sri Lanka Women vs Australia Women, 1st ODI",
  matchType: "ODI",
  teams: ["Sri Lanka Women", "Australia Women"],
  statusText: "Match reduced to 45 overs - Australia Women opt to bowl",
  state: "live",
});

const allMatches: ExternalMatchSummary[] = [
  selectedSlwAusw,
  makeMatch({
    id: "thai-uzb",
    name: "Thailand vs Uzbekistan, 4th T20I",
    teams: ["Thailand", "Uzbekistan"],
    state: "live",
  }),
  makeMatch({
    id: "ind-sl-up",
    name: "India vs Sri Lanka, 1st T20I",
    teams: ["India", "Sri Lanka"],
    date: "2026-12-28",
    dateTimeGMT: "2026-12-28T13:30:00",
    state: "upcoming",
    statusText: "Match starts at Dec 28, 13:30 GMT",
  }),
  makeMatch({
    id: "ind-sl-done",
    name: "India vs Sri Lanka, 3rd ODI",
    matchType: "ODI",
    teams: ["India", "Sri Lanka"],
    date: "2026-12-20",
    dateTimeGMT: "2026-12-20T09:00:00",
    state: "completed",
    statusText: "India won by 45 runs",
  }),
  makeMatch({
    id: "ind-aus-done",
    name: "India vs Australia, 2nd ODI",
    matchType: "ODI",
    teams: ["India", "Australia"],
    date: "2026-12-22",
    dateTimeGMT: "2026-12-22T09:00:00",
    state: "completed",
    statusText: "India won by 6 wickets",
  }),
];

describe("AI Match Assistant query intent router", () => {
  it("1. Who is performing better in this match? -> uses selected match", () => {
    const intent = detectQueryIntent("Who is performing better in this match?", allMatches, selectedSlwAusw);
    expect(intent.kind).toBe("current_match");
  });

  it("2. India vs Sri Lanka -> overrides selected match and searches all categories", () => {
    const intent = detectQueryIntent("India vs Sri Lanka", allMatches, selectedSlwAusw);
    expect(intent.kind).toBe("match_search");
    if (intent.kind === "match_search") {
      const results = searchMatchesByIntent(allMatches, intent);
      expect(results.map((m) => m.id)).toEqual(["ind-sl-up", "ind-sl-done"]);
      expect(results.some((m) => m.id === "slw-ausw")).toBe(false);
    }
  });

  it("3. What are India's upcoming matches? -> retrieves upcoming India matches", () => {
    const intent = detectQueryIntent("What are India's upcoming matches?", allMatches, selectedSlwAusw);
    expect(intent.kind).toBe("match_search");
    if (intent.kind === "match_search") {
      expect(intent.category).toBe("upcoming");
      const results = searchMatchesByIntent(allMatches, intent);
      expect(results.map((m) => m.id)).toEqual(["ind-sl-up"]);
    }
  });

  it("4. Show completed India vs Sri Lanka matches -> retrieves completed India vs SL only", () => {
    const intent = detectQueryIntent("Show completed India vs Sri Lanka matches.", allMatches, selectedSlwAusw);
    expect(intent.kind).toBe("match_search");
    if (intent.kind === "match_search") {
      expect(intent.category).toBe("completed");
      const results = searchMatchesByIntent(allMatches, intent);
      expect(results.map((m) => m.id)).toEqual(["ind-sl-done"]);
    }
  });

  it("5. What was India's last match result? -> returns newest completed India match", () => {
    const intent = detectQueryIntent("What was India's last match result?", allMatches, selectedSlwAusw);
    expect(intent.kind).toBe("match_search");
    if (intent.kind === "match_search") {
      expect(intent.wantsLastResult).toBe(true);
      const results = searchMatchesByIntent(allMatches, intent);
      expect(results.map((m) => m.id)).toEqual(["ind-aus-done"]);
    }
  });

  it("6. Show all current live matches -> retrieves every live match", () => {
    const intent = detectQueryIntent("Show all current live matches.", allMatches, selectedSlwAusw);
    expect(intent.kind).toBe("match_search");
    if (intent.kind === "match_search") {
      expect(intent.category).toBe("live");
      const results = searchMatchesByIntent(allMatches, intent);
      expect(results.map((m) => m.id)).toEqual(["slw-ausw", "thai-uzb"]);
    }
  });

  it("7. Give me the summary of this match -> uses currently selected match", () => {
    const intent = detectQueryIntent("Give me the summary of this match.", allMatches, selectedSlwAusw);
    expect(intent.kind).toBe("current_match");
  });

  it("never returns unrelated selected match when searching non-existent pairing", () => {
    const intent = detectQueryIntent("Pakistan vs Zimbabwe", allMatches, selectedSlwAusw);
    expect(intent.kind).toBe("match_search");
    if (intent.kind === "match_search") {
      expect(searchMatchesByIntent(allMatches, intent)).toEqual([]);
    }
  });
});
