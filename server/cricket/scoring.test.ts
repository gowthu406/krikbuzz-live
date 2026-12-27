import { describe, expect, it } from "vitest";
import { applyDelivery, bucketForRuns, currentOverFromLegalBalls, oversFromLegalBalls, runRate, scorePrediction } from "./scoring";

describe("cricket scoring", () => {
  it("formats overs from legal deliveries only", () => {
    expect(oversFromLegalBalls(0)).toBe("0.0");
    expect(oversFromLegalBalls(5)).toBe("0.5");
    expect(oversFromLegalBalls(6)).toBe("1.0");
    expect(oversFromLegalBalls(17)).toBe("2.5");
    expect(currentOverFromLegalBalls(17)).toBe(3);
  });

  it("does not increment legal balls for wides or no-balls", () => {
    const afterLegal = applyDelivery({ runs: 10, wickets: 0, legalBalls: 5 }, { totalRuns: 1, isWicket: false, isLegal: true });
    expect(afterLegal).toEqual({ runs: 11, wickets: 0, legalBalls: 6 });
    const afterWide = applyDelivery(afterLegal, { totalRuns: 2, isWicket: false, isLegal: false });
    expect(afterWide).toEqual({ runs: 13, wickets: 0, legalBalls: 6 });
    const afterWicket = applyDelivery(afterWide, { totalRuns: 0, isWicket: true, isLegal: true });
    expect(afterWicket).toEqual({ runs: 13, wickets: 1, legalBalls: 7 });
  });

  it("calculates current run rate from legal balls only", () => {
    expect(runRate(30, 12)).toBe(15);
    expect(runRate(2, 0)).toBe(0);
  });

  it("maps runs and exact/adjacent prediction scores", () => {
    expect(bucketForRuns(5)).toBe("0-5");
    expect(bucketForRuns(6)).toBe("6-10");
    expect(bucketForRuns(10)).toBe("6-10");
    expect(bucketForRuns(11)).toBe("11+");
    expect(scorePrediction("6-10", 8)).toBe(10);
    expect(scorePrediction("0-5", 8)).toBe(3);
    expect(scorePrediction("0-5", 14)).toBe(0);
  });
});
