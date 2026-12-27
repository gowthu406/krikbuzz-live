export type RunsBucket = "0-5" | "6-10" | "11+";

export function oversFromLegalBalls(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(Number.isFinite(legalBalls) ? legalBalls : 0));
  return `${Math.floor(safeBalls / 6)}.${safeBalls % 6}`;
}

export function currentOverFromLegalBalls(legalBalls: number): number {
  return Math.floor(Math.max(0, legalBalls) / 6) + 1;
}

export function runRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return (runs * 6) / legalBalls;
}

export function bucketForRuns(runs: number): RunsBucket {
  if (runs <= 5) return "0-5";
  if (runs <= 10) return "6-10";
  return "11+";
}

const BUCKET_ORDER: RunsBucket[] = ["0-5", "6-10", "11+"];

export function scorePrediction(predicted: RunsBucket, actualRuns: number): 10 | 3 | 0 {
  const actual = bucketForRuns(actualRuns);
  if (predicted === actual) return 10;
  const distance = Math.abs(BUCKET_ORDER.indexOf(predicted) - BUCKET_ORDER.indexOf(actual));
  return distance === 1 ? 3 : 0;
}

export function applyDelivery(
  previous: { runs: number; wickets: number; legalBalls: number },
  delivery: { totalRuns: number; isWicket: boolean; isLegal: boolean },
) {
  return {
    runs: previous.runs + delivery.totalRuns,
    wickets: previous.wickets + (delivery.isWicket ? 1 : 0),
    legalBalls: previous.legalBalls + (delivery.isLegal ? 1 : 0),
  };
}
