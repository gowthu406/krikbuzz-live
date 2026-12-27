import { describe, expect, it } from "vitest";
import { answerFromFacts, fallbackCommentary } from "./ai";

const facts = {
  homeTeam: "India",
  awayTeam: "Australia",
  innings: 1,
  runs: 42,
  wickets: 2,
  overs: "5.4",
  runRate: 7.41,
  targetRuns: null,
  requiredRuns: null,
  ballsRemaining: 84,
  striker: "R. Sharma",
  nonStriker: "S. Gill",
  bowler: "P. Cummins",
  topScorer: { batter: "R. Sharma", runs: 25 },
  lastDelivery: { over: 5, ballNo: 4, batterRuns: 1, extras: 0, totalRuns: 1, isWicket: false, extraType: null },
};

describe("cricket AI grounding", () => {
  it("answers supported scorecard questions from the supplied facts", async () => {
    expect(await answerFromFacts("Who is the top scorer?", facts)).toContain("R. Sharma");
    expect(await answerFromFacts("How many wickets have fallen?", facts)).toContain("2 wickets");
    expect(await answerFromFacts("What is the current run rate?", facts)).toContain("7.41");
    expect(await answerFromFacts("Who is bowling?", facts)).toContain("P. Cummins");
  });

  it("explicitly refuses questions whose requested facts are absent", async () => {
    const answer = await answerFromFacts("How many people are watching in the stadium?", facts);
    expect(answer).toMatch(/not available/i);
    expect(answer).not.toMatch(/\b(?:42|25|7\.41)\b/);
  });

  it("keeps fallback commentary limited to delivery facts", () => {
    expect(fallbackCommentary({ batter: "R. Sharma", bowler: "P. Cummins", batterRuns: 6, totalRuns: 6, isWicket: false, isLegal: true, extraType: null })).toContain("six");
    expect(fallbackCommentary({ batter: "S. Gill", bowler: "P. Cummins", batterRuns: 0, totalRuns: 1, isWicket: false, isLegal: false, extraType: "wide" })).toContain("Wide");
  });
});
