import axios from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetCricketDataStateForTests,
  classifyMatchState,
  classifyProviderError,
  fetchCricketDataMatches,
  getCricketDataDiagnostics,
  normalizePlayerStats,
  redactApiKey,
  resolveMatchInningsMapping,
} from "./cricketdata";
import { askGeminiExternalMatchAssistant, type ExternalMatchAiContext } from "./gemini";

vi.mock("axios", async () => {
  const actual = await vi.importActual<typeof import("axios")>("axios");
  return {
    ...actual,
    default: {
      ...actual.default,
      get: vi.fn(),
      isAxiosError: actual.default.isAxiosError,
    },
  };
});

const mockedGet = vi.mocked(axios.get);

describe("CricketData API request manager", () => {
  beforeEach(() => {
    __resetCricketDataStateForTests();
    process.env.CRICKETDATA_API_KEY = "test-secret-key-12345";
    process.env.CRICKETDATA_CACHE_TTL_MS = "60000";
    mockedGet.mockReset();
  });

  afterEach(() => {
    delete process.env.CRICKETDATA_API_KEY;
    delete process.env.CRICKETDATA_CACHE_TTL_MS;
    delete process.env.CRICKETDATA_COOLDOWN_MS;
  });

  it("classifies CricketData 15-minute block, hit limits, auth errors, and server errors separately", () => {
    const blocked = classifyProviderError("Blocked for 15 minutes", 200);
    expect(blocked.kind).toBe("rate_limit");
    expect(blocked.cooldownMs).toBe(15 * 60_000);

    const auth = classifyProviderError("Invalid API key", 401);
    expect(auth.kind).toBe("auth_error");
    expect(auth.cooldownMs).toBe(60 * 60_000);

    const server = classifyProviderError("Bad Gateway", 502);
    expect(server.kind).toBe("server_error");
    expect(server.cooldownMs).toBe(60_000);
  });

  it("redacts API keys from error messages", () => {
    expect(redactApiKey("GET https://api.cricapi.com/v1/matches?apikey=test-secret-key-12345 failed")).not.toContain(
      "test-secret-key-12345",
    );
  });

  it("deduplicates simultaneous callers and merges currentMatches + upcoming matches", async () => {
    mockedGet.mockImplementation(async (url: string) => {
      await new Promise((r) => setTimeout(r, 15));
      if (url.endsWith("/currentMatches")) {
        return {
          status: 200,
          data: {
            status: "success",
            data: [
              { id: "m-live", name: "IND vs AUS, 1st ODI", matchType: "odi", status: "IND opt to bat", matchStarted: true, matchEnded: false, venue: "Perth", date: "2026-12-24", teams: ["India", "Australia"] },
              { id: "m-done", name: "ENG vs SA, 2nd T20I", matchType: "t20", status: "ENG won by 10 runs", matchStarted: true, matchEnded: true, venue: "Oval", date: "2026-12-23", teams: ["England", "South Africa"] },
            ],
          },
        };
      }
      return {
        status: 200,
        data: {
          status: "success",
          data: [
            { id: "m-live", name: "IND vs AUS, 1st ODI", matchType: "odi", status: "IND opt to bat", matchStarted: true, matchEnded: false, venue: "Perth", date: "2026-12-24", teams: ["India", "Australia"] },
            { id: "m-up", name: "THA vs UZB, 4th T20I", matchType: "t20", status: "Match starts at Dec 25, 06:30 GMT", matchStarted: true, matchEnded: false, venue: "Bangkok", date: "2026-12-25", teams: ["Thailand", "Uzbekistan"] },
          ],
        },
      };
    });

    const [a, b, c] = await Promise.all([
      fetchCricketDataMatches(),
      fetchCricketDataMatches(),
      fetchCricketDataMatches(),
    ]);

    expect(mockedGet).toHaveBeenCalledTimes(2); // 1 currentMatches + 1 matches across 3 concurrent callers
    expect(a.live).toHaveLength(1);
    expect(a.completed).toHaveLength(1);
    expect(a.upcoming).toHaveLength(1);
    expect(a.upcoming[0].id).toBe("m-up");
    expect(b.connectionStatus).toBe("connected");
    expect(c.live[0].id).toBe("m-live");
  });

  it("stops immediately on provider 15-minute block without firing /matches and blocks retries during cooldown", async () => {
    mockedGet.mockResolvedValue({
      status: 200,
      data: { status: "failure", reason: "Blocked for 15 minutes" },
    });

    const first = await fetchCricketDataMatches();
    expect(first.connectionStatus).toBe("rate_limited");
    expect(first.errorKind).toBe("rate_limit");
    expect(mockedGet).toHaveBeenCalledTimes(1); // Did NOT fire /matches after /currentMatches hit rate limit

    const second = await fetchCricketDataMatches({ force: true });
    expect(second.connectionStatus).toBe("rate_limited");
    expect(mockedGet).toHaveBeenCalledTimes(1); // Respects cooldown — zero additional upstream hits

    const diag = getCricketDataDiagnostics();
    expect(diag.circuitBreaker.open).toBe(true);
    expect(diag.circuitBreaker.errorKind).toBe("rate_limit");
    expect(JSON.stringify(diag)).not.toContain("test-secret-key-12345");
  });

  it("classifies Match starts at fixtures accurately as upcoming", () => {
    expect(classifyMatchState({ status: "Match starts at Jan 08, 03:30 GMT", matchStarted: true, matchEnded: false })).toBe("upcoming");
    expect(classifyMatchState({ status: "Haryana need 267 runs", matchStarted: true, matchEnded: false })).toBe("live");
    expect(classifyMatchState({ status: "India won by 5 wickets", matchStarted: true, matchEnded: true })).toBe("completed");
  });

  it("normalizes Tbc team names to TBC", async () => {
    mockedGet.mockResolvedValue({
      status: 200,
      data: {
        status: "success",
        data: [
          { id: "m-tbc", name: "Tbc vs Tbc, Final, Vijay Hazare Trophy Elite 2026-27", matchType: "odi", status: "Match starts at Jan 08, 03:30 GMT", matchStarted: false, matchEnded: false, venue: "Bengaluru", date: "2027-01-08", teams: ["Tbc", "Tbc"] },
        ],
      },
    });
    const res = await fetchCricketDataMatches();
    expect(res.upcoming[0].teams).toEqual(["TBC", "TBC"]);
    expect(res.upcoming[0].name).toContain("TBC vs TBC");
  });

  it("normalizes CricketData player stats into structured batting and bowling format tables", () => {
    const out = normalizePlayerStats([
      { fn: "batting", matchtype: "odi", stat: "m", value: "295" },
      { fn: "batting", matchtype: "odi", stat: "runs", value: "13906" },
      { fn: "batting", matchtype: "odi", stat: "avg", value: "58.18" },
      { fn: "batting", matchtype: "odi", stat: "sr", value: "93.54" },
      { fn: "batting", matchtype: "odi", stat: "100s", value: "50" },
      { fn: "bowling", matchtype: "odi", stat: "wkts", value: "5" },
      { fn: "bowling", matchtype: "odi", stat: "econ", value: "6.22" },
    ]);
    expect(out.batting).toHaveLength(1);
    expect(out.batting[0]).toMatchObject({ format: "ODI", matches: "295", runs: "13906", average: "58.18", strikeRate: "93.54", hundreds: "50" });
    expect(out.bowling).toHaveLength(1);
    expect(out.bowling[0]).toMatchObject({ format: "ODI", wickets: "5", economy: "6.22" });
  });

  it("maps reversed/messy CricketData innings strings to the correct team and computes exact chase stats", () => {
    const mapped = resolveMatchInningsMapping(
      ["Thailand", "Uzbekistan"],
      [
        { name: "Thailand", shortname: "THAI" },
        { name: "Uzbekistan", shortname: "Uzbekist" },
      ],
      [
        { r: 130, w: 3, o: 20, inning: "uzbekistan Inning 1" },
        { r: 17, w: 2, o: 3, inning: "Thailand,Uzbekistan Inning 1" },
      ],
      "T20",
      "Thailand need 114 runs",
      "live",
    );

    // First innings (batting first) is Uzbekistan with 130/3 (20.0 ov)
    expect(mapped.battingFirstTeam).toBe("Uzbekistan");
    expect(mapped.currentlyBattingTeam).toBe("Thailand");
    expect(mapped.teamSummaries[0]).toMatchObject({
      name: "Uzbekistan",
      inningsOrder: 1,
      score: { r: 130, w: 3, o: 20, oversFormatted: "20.0" },
    });
    expect(mapped.teamSummaries[1]).toMatchObject({
      name: "Thailand",
      inningsOrder: 2,
      score: { r: 17, w: 2, o: 3, oversFormatted: "3.0" },
    });
    expect(mapped.score[0].inning).toBe("Uzbekistan Inning 1");
    expect(mapped.score[1].inning).toBe("Thailand Inning 2");
    expect(mapped.chase).toEqual({
      battingFirstTeam: "Uzbekistan",
      chasingTeam: "Thailand",
      targetRuns: 131,
      runsRemaining: 114,
      ballsRemaining: 102,
      oversRemaining: "17.0",
      requiredRunRate: 6.71,
      oversLimit: 20,
    });
  });

  it("handles 1-innings rain-reduced matches and arbitrary team orders without hardcoding", () => {
    const oneInn = resolveMatchInningsMapping(
      ["Sri Lanka Women", "Australia Women"],
      [],
      [{ r: 92, w: 5, o: 21, inning: "Sri Lanka Women Inning 1" }],
      "ODI",
      "Match reduced to 45 overs due to rain - Australia Women opt to bowl",
      "live",
    );
    expect(oneInn.teamSummaries[0]).toMatchObject({ name: "Sri Lanka Women", inningsOrder: 1 });
    expect(oneInn.teamSummaries[1]).toMatchObject({ name: "Australia Women", inningsOrder: null, score: null });
    expect(oneInn.chase).toBeNull();

    const reversedGeneric = resolveMatchInningsMapping(
      ["Team Alpha", "Team Beta"],
      [],
      [
        { r: 180, w: 4, o: 20, inning: "team beta Inning 1" },
        { r: 100, w: 2, o: 10.2, inning: "Team Alpha Inning 1" },
      ],
      "T20",
      "Team Alpha need 81 runs",
      "live",
    );
    expect(reversedGeneric.battingFirstTeam).toBe("Team Beta");
    expect(reversedGeneric.currentlyBattingTeam).toBe("Team Alpha");
    expect(reversedGeneric.chase).toMatchObject({
      targetRuns: 181,
      runsRemaining: 81,
      ballsRemaining: 58,
      oversRemaining: "9.4",
    });
  });

  it("answers all 6 AI questions strictly from the selected match context with zero cross-match leak", async () => {
    const savedKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    const ctx: ExternalMatchAiContext = {
      matchId: "c36c30e2-2dfe-49f2-9085-5b2deb8bee95",
      name: "Thailand vs Uzbekistan, 4th T20I",
      state: "live",
      statusText: "Thailand need 114 runs",
      venue: "Terdthai Cricket Ground, Bangkok",
      date: "2026-12-25",
      toss: null,
      battingFirstTeam: "Uzbekistan",
      currentlyBattingTeam: "Thailand",
      bowlingTeam: "Uzbekistan",
      innings: [
        { teamName: "Uzbekistan", inningsOrder: 1, runs: 130, wickets: 3, overs: "20.0", legalBalls: 120, runRate: 6.5 },
        { teamName: "Thailand", inningsOrder: 2, runs: 17, wickets: 2, overs: "3.0", legalBalls: 18, runRate: 5.67 },
      ],
      chase: { battingFirstTeam: "Uzbekistan", chasingTeam: "Thailand", targetRuns: 131, runsRemaining: 114, ballsRemaining: 102, oversRemaining: "17.0", requiredRunRate: 6.71, oversLimit: 20 },
      topBatters: [],
      topBowlers: [],
      dataAvailable: true,
    };

    const questions = [
      "What is the current run rate?",
      "Who is batting now?",
      "How many runs are required to win?",
      "Who is performing better?",
      "Give me the current match summary.",
      "What are the winning chances?",
    ];

    for (const q of questions) {
      const res = await askGeminiExternalMatchAssistant(q, ctx);
      const full = `${res.headline} ${res.bullets.join(" ")}`;
      expect(full.toLowerCase()).not.toContain("india");
      expect(full.toLowerCase()).not.toContain("australia");
    }

    const rr = await askGeminiExternalMatchAssistant("What is the current run rate?", ctx);
    expect(rr.headline).toContain("5.67");
    expect(rr.headline).toContain("Thailand");

    const need = await askGeminiExternalMatchAssistant("How many runs are required to win?", ctx);
    expect(need.headline).toContain("114");
    expect(need.bullets.join(" ")).toContain("131");
    expect(need.bullets.join(" ")).toContain("6.71");

    const bat = await askGeminiExternalMatchAssistant("Who is batting now?", ctx);
    expect(bat.headline).toContain("Thailand");

    if (savedKey) process.env.GEMINI_API_KEY = savedKey;
  });
});
