import type { Ball } from "@/types/krikbuzz";

export function deliveryLabel(ball: Pick<Ball, "isWicket" | "extraType" | "totalRuns">) {
  if (ball.isWicket) return "W";
  if (ball.extraType === "wide") return "Wd";
  if (ball.extraType === "no-ball") return "Nb";
  return String(ball.totalRuns);
}

export function deliveryTone(ball: Pick<Ball, "isWicket" | "extraType" | "totalRuns">) {
  if (ball.isWicket) return "is-wicket";
  if (ball.totalRuns >= 4 && !ball.extraType) return "is-boundary";
  if (ball.extraType) return "is-extra";
  if (ball.totalRuns === 0) return "is-dot";
  return "is-run";
}

export function BallChip({
  ball,
  size = "md",
}: {
  ball: Ball;
  size?: "sm" | "md" | "lg";
}) {
  return (
    <span
      className={`kb-ball-chip ${deliveryTone(ball)} size-${size}`}
      title={`${ball.over}.${ball.ballNo} · ${ball.batter} vs ${ball.bowler}${ball.commentary ? ` — ${ball.commentary}` : ""}`}
    >
      {deliveryLabel(ball)}
    </span>
  );
}
