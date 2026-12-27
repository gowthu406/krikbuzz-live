import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import axios from "axios";
import {
  __resetCricketDataStateForTests,
  fetchCricketDataMatches,
  type MatchesResult,
} from "./cricketdata";
import {
  SPORTSCORE_ATTRIBUTION,
  __resetSportScoreStateForTests,
  normalizeSportScoreDetails,
  normalizeSportScoreMatch,
} from "./sportscore";
import {
  fetchCricketMatchDetails,
  fetchCricketMatches,
} from "./cricketProvider";

vi.mock("axios");
const mockedAxiosGet = vi.mocked(axios.get);

const SAMPLE_SPORTSCORE_LIVE = {
  home: "Central Stags",
  away: "Wellington Firebirds",
  home_logo: "https://img.thesports.com/home.png",
  away_logo: "https://img.thesports.com/away.png",
  home_score: "194/6",
  away_score: "47/4",
  status: "live",
  // Real quirk observed in live API: says "1st innings (away)" even though home already batted 20 overs
  status_text: "1st innings (away)",
  time: "2026-12-27T02:45:00+00:00",
  competition: "Super Smash",
  competition_slug: "super-smash",
  url: "/cricket/match/wellington-firebirds-vs-central-stags/",
  country: "New Zealand",
  home_innings: [{ runs: 194, wickets: 6, overs: "20", super_over: false }],
  away_innings: [{ runs: 47, wickets: 4, overs: "7", super_over: false }],
  result_text: "",
  winner: "",
};

const SAMPLE_SPORTSCORE_UPCOMING = {
  home: "Fortune Barishal",
  away: "Seven Rings Cement",
  home_score: null,
  away_score: null,
  status: "upcoming",
  status_text: "Not started",
  time: "2026-12-28T05:00:00+00:00",
  competition: "D3 Trophy T20",
  competition_slug: "d3-trophy-t20",
  url: "/cricket/match/fortune-barishal-vs-seven-rings-cement/",
  home_innings: [],
  away_innings: [],
  result_text: "",
  winner: "",
};

const SAMPLE_SPORTSCORE_COMPLETED = {
  home: "Seven Rings Cement",
  away: "Citizens Bank",
  home_score: "136/7",
  away_score: "61/10",
  status: "finished",
  status_text: "Finished",
  time: "2026-12-26T06:30:00+00:00",
  competition: "D3 Trophy T20",
  competition_slug: "d3-trophy-t20",
  url: "/cricket/match/citizens-bank-vs-seven-rings-cement/",
  home_innings: [{ runs: 136, wickets: 7, overs: "20", super_over: false }],
  away_innings: [{ runs: 61, wickets: 10, overs: "13.4", super_over: false }],
  result_text: "Seven Rings Cement won by 75 runs",
  winner: "home",
};

describe("SportScore normalization", () => {
  it("normalizes live match accurately despite faulty '1st innings (away)' status text", () => {
    const m = normalizeSportScoreMatch(SAMPLE_SPORTSCORE_LIVE)!;
    expect(m.id).toBe("ss-wellington-firebirds-vs-central-stags");
    expect(m.source).toBe("sportscore");
    expect(m.state).toBe("live");
    expect(m.matchType).toBe("T20");
    expect(m.battingFirstTeam).toBe("Central Stags");
    expect(m.currentlyBattingTeam).toBe("Wellington Firebirds");
    expect(m.chase).toMatchObject({
      battingFirstTeam: "Central Stags",
      chasingTeam: "Wellington Firebirds",
      targetRuns: 195,
      runsRemaining: 148,
      ballsRemaining: 78,
      oversRemaining: "13.0",
      requiredRunRate: 11.38,
    });
  });

  it("normalizes upcoming and completed matches without inventing scores", () => {
    const upc = normalizeSportScoreMatch(SAMPLE_SPORTSCORE_UPCOMING)!;
    expect(upc.state).toBe("upcoming");
    expect(upc.score).toHaveLength(0);
    expect(upc.chase).toBeNull();
    expect(upc.teamSummaries.every((t) => t.score === null)).toBe(true);

    const comp = normalizeSportScoreMatch(SAMPLE_SPORTSCORE_COMPLETED)!;
    expect(comp.state).toBe("completed");
    expect(comp.battingFirstTeam).toBe("Seven Rings Cement");
    expect(comp.currentlyBattingTeam).toBeNull();
    expect(comp.statusText).toBe("Seven Rings Cement won by 75 runs");
  });

  it("ignores SportScore 0/0 (0 ov) unstarted innings placeholders so 1st-innings matches never show fake chases", () => {
    const firstInn = normalizeSportScoreMatch({
      home: "Tripura",
      away: "Bengal",
      status: "live",
      status_text: "1st innings (home)",
      time: "2026-12-27T03:30:00+00:00",
      competition: "Vijay Hazare Trophy",
      competition_slug: "vijay-hazare-trophy",
      url: "/cricket/match/tripura-vs-bengal/",
      home_innings: [{ runs: 158, wickets: 5, overs: "38", super_over: false }],
      away_innings: [{ runs: 0, wickets: 0, overs: "0", super_over: false }],
    })!;
    expect(firstInn.state).toBe("live");
    expect(firstInn.matchType).toBe("ODI");
    expect(firstInn.battingFirstTeam).toBe("Tripura");
    expect(firstInn.currentlyBattingTeam).toBe("Tripura");
    expect(firstInn.chase).toBeNull();
    expect(firstInn.teamSummaries[1].score).toBeNull();
    expect(firstInn.statusText).not.toMatch(/need 0 runs/i);
  });

  it("maps scorecard innings strictly by runs total and handles missing fields cleanly", () => {
    const detail = normalizeSportScoreDetails({
      ...SAMPLE_SPORTSCORE_LIVE,
      venue: "McLean Park",
      venue_city: "Napier",
      scorecard: {
        innings: [
          {
            inning: 1,
            batting_runs: 194,
            batting_balls: 121,
            extras: 9,
            batting: [{ name: "Batter A", runs: 50, balls: 30, fours: 5, sixes: 2, sr: "166.67", out: true, dismissal: "b Bowler X" }],
            bowling: [{ name: "Bowler X", overs: 4, maidens: 0, runs: 32, wickets: 2, econ: "8.0" }],
          },
          {
            inning: 2,
            batting_runs: 47,
            batting_balls: 42,
            extras: 1,
            batting: [{ name: "Batter B", runs: 17, balls: 10, fours: 2, sixes: 1, sr: "170.0", out: false }],
            bowling: [{ name: "Bowler Y", overs: 3, maidens: 0, runs: 15, wickets: 1, econ: "5.0" }],
          },
        ],
      },
    });
    expect(detail.info.venue).toBe("McLean Park, Napier");
    expect(detail.attribution).toEqual(SPORTSCORE_ATTRIBUTION);
    expect(detail.innings[0].teamName).toBe("Central Stags");
    expect(detail.innings[0].overs).toBe("20.0");
    expect(detail.innings[1].teamName).toBe("Wellington Firebirds");
    expect(detail.innings[1].overs).toBe("7.0");
    expect(detail.commentary).toEqual([]);
    expect(detail.squads).toEqual([]);

    const bare = normalizeSportScoreDetails(SAMPLE_SPORTSCORE_COMPLETED);
    expect(bare.info.venue).toBe("Data unavailable");
    expect(bare.innings).toEqual([]);
  });
});

describe("Primary/backup failover coordinator", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetCricketDataStateForTests();
    __resetSportScoreStateForTests();
    process.env.CRICKETDATA_API_KEY = "test-primary-key-only";
    process.env.ENABLE_SPORTSCORE_BACKUP = "true";
  });

  afterEach(() => {
    delete process.env.CRICKETDATA_API_KEY;
    delete process.env.ENABLE_SPORTSCORE_BACKUP;
  });

  function mockCricketDataHealthy() {
    mockedAxiosGet.mockImplementation(async (url: string) => {
      if (url.includes("/currentMatches")) {
        return {
          status: 200,
          data: {
            status: "success",
            data: [
              {
                id: "cd-match-1",
                name: "India vs Australia, 1st T20I",
                matchType: "t20",
                status: "India need 10 runs",
                venue: "MCG",
                date: "2026-12-27",
                dateTimeGMT: "2026-12-27T08:00:00Z",
                teams: ["India", "Australia"],
                matchStarted: true,
                matchEnded: false,
                score: [{ r: 150, w: 4, o: 18, inning: "India Inning 1" }],
              },
            ],
          },
        };
      }
      if (url.includes("/matches")) {
        return { status: 200, data: { status: "success", data: [] } };
      }
      throw new Error(`Unexpected call to ${url}`);
    });
  }

  function mockCricketDataRateLimitedAndSportScoreUp() {
    mockedAxiosGet.mockImplementation(async (url: string) => {
      if (url.includes("cricapi.com")) {
        return {
          status: 200,
          data: { status: "failure", reason: "Blocked for 15 minutes" },
        };
      }
      if (url.includes("sportscore.com/api/v1/fixtures/")) {
        return {
          status: 200,
          data: {
            sport: "cricket",
            matches: [SAMPLE_SPORTSCORE_LIVE, SAMPLE_SPORTSCORE_UPCOMING, SAMPLE_SPORTSCORE_COMPLETED],
          },
        };
      }
      throw new Error(`Unexpected call to ${url}`);
    });
  }

  it("uses CricketData exclusively when healthy and makes ZERO SportScore calls", async () => {
    mockCricketDataHealthy();
    const res = await fetchCricketMatches({ force: true });
    expect(res.activeProvider).toBe("cricketdata");
    expect(res.attribution).toBeNull();
    expect(res.live).toHaveLength(1);
    expect(res.live[0].source).toBe("cricketdata");
    expect(mockedAxiosGet.mock.calls.some(([u]) => String(u).includes("sportscore.com"))).toBe(false);
  });

  it("fails over to SportScore when CricketData is rate-limited, never mixing providers", async () => {
    mockCricketDataRateLimitedAndSportScoreUp();
    const res = await fetchCricketMatches({ force: true });
    expect(res.activeProvider).toBe("sportscore");
    expect(res.attribution).toEqual(SPORTSCORE_ATTRIBUTION);
    expect(res.live.length).toBe(1);
    expect(res.upcoming.length).toBe(1);
    expect(res.completed.length).toBe(1);
    const all = [...res.live, ...res.upcoming, ...res.completed];
    expect(all.every((m) => m.source === "sportscore" && m.id.startsWith("ss-"))).toBe(true);
    expect(res.fallbackReason).toMatch(/15 minutes|blocked|rate/i);
  });

  it("automatically switches back to CricketData once CricketData recovers", async () => {
    mockCricketDataRateLimitedAndSportScoreUp();
    const failedOver = await fetchCricketMatches({ force: true });
    expect(failedOver.activeProvider).toBe("sportscore");

    // Reset CricketData circuit to simulate cooldown expiration / provider recovery
    __resetCricketDataStateForTests();
    mockCricketDataHealthy();
    const callsBefore = mockedAxiosGet.mock.calls.length;

    const recovered: MatchesResult = await fetchCricketMatches({ force: true });
    expect(recovered.activeProvider).toBe("cricketdata");
    expect(recovered.attribution).toBeNull();
    expect(recovered.live.every((m) => m.source === "cricketdata")).toBe(true);
    const newCalls = mockedAxiosGet.mock.calls.slice(callsBefore).map(([u]) => String(u));
    expect(newCalls.some((u) => u.includes("sportscore.com"))).toBe(false);
  });

  it("reports a clear combined error without fake matches when both providers fail", async () => {
    mockedAxiosGet.mockImplementation(async (url: string) => {
      if (url.includes("cricapi.com")) {
        return { status: 200, data: { status: "failure", reason: "hits today exceeded hits limit" } };
      }
      throw new Error("network timeout");
    });
    const res = await fetchCricketMatches({ force: true });
    expect(res.activeProvider).toBe("none");
    expect(res.live).toEqual([]);
    expect(res.upcoming).toEqual([]);
    expect(res.completed).toEqual([]);
    expect(res.error).toContain("CricketData:");
    expect(res.error).toContain("SportScore backup:");
  });

  it("routes ss-* match details strictly to SportScore and never calls CricketData", async () => {
    mockedAxiosGet.mockImplementation(async (url: string) => {
      if (url.includes("sportscore.com/api/widget/match/")) {
        return { status: 200, data: { sport: "cricket", match: SAMPLE_SPORTSCORE_LIVE } };
      }
      throw new Error(`Unexpected detail call to ${url}`);
    });
    const detail = await fetchCricketMatchDetails("ss-wellington-firebirds-vs-central-stags");
    expect(detail.source).toBe("sportscore");
    expect(detail.attribution).toEqual(SPORTSCORE_ATTRIBUTION);
    expect(mockedAxiosGet.mock.calls.every(([u]) => String(u).includes("sportscore.com"))).toBe(true);
  });

  it("does not swallow CricketData direct helper behaviour", async () => {
    mockCricketDataHealthy();
    const direct = await fetchCricketDataMatches({ force: true });
    expect(direct.connectionStatus).toBe("connected");
    expect(direct.live[0].id).toBe("cd-match-1");
  });
});
