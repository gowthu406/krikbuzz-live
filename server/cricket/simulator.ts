import { and, eq } from "drizzle-orm";
import { getDb } from "../db";
import { balls, matches, predictions } from "../../drizzle/schema";
import type { BallEvent } from "./repository";
import { ensureDemoMatch, getBallsSince, toPublicMatch, updateBallCommentary, type PublicMatch } from "./repository";
import { generateBallCommentary } from "./ai";
import { applyDelivery, bucketForRuns, currentOverFromLegalBalls, scorePrediction } from "./scoring";

const MATCH_ID = "demo";
const TICK_MS = 2_500;
const FINISH_PAUSE_MS = 7_500;
let timer: ReturnType<typeof setInterval> | null = null;
let tickRunning = false;
let paused = false;
let lastCallbacks: SimulatorCallbacks | null = null;

export type SimulatorCallbacks = {
  onBall: (ball: BallEvent) => void;
  onMatch: (match: PublicMatch) => void;
  onCommentary: (seq: number, commentary: string) => void;
};

type Delivery = { batterRuns: number; extras: number; totalRuns: number; isWicket: boolean; isLegal: boolean; extraType: string | null };

export function chooseDelivery(wickets: number, random = Math.random): Delivery {
  const roll = random();
  if (roll < 0.035) return { batterRuns: 0, extras: 1, totalRuns: 1, isWicket: false, isLegal: false, extraType: "wide" };
  if (roll < 0.055) return { batterRuns: 0, extras: 1, totalRuns: 1, isWicket: false, isLegal: false, extraType: "no-ball" };
  if (roll < 0.115 && wickets < 9) return { batterRuns: 0, extras: 0, totalRuns: 0, isWicket: true, isLegal: true, extraType: null };
  if (roll < 0.44) return { batterRuns: 1, extras: 0, totalRuns: 1, isWicket: false, isLegal: true, extraType: null };
  if (roll < 0.59) return { batterRuns: 0, extras: 0, totalRuns: 0, isWicket: false, isLegal: true, extraType: null };
  if (roll < 0.70) return { batterRuns: 2, extras: 0, totalRuns: 2, isWicket: false, isLegal: true, extraType: null };
  if (roll < 0.83) return { batterRuns: 4, extras: 0, totalRuns: 4, isWicket: false, isLegal: true, extraType: null };
  if (roll < 0.90) return { batterRuns: 6, extras: 0, totalRuns: 6, isWicket: false, isLegal: true, extraType: null };
  return { batterRuns: 3, extras: 0, totalRuns: 3, isWicket: false, isLegal: true, extraType: null };
}

async function resetFinishedMatch(callbacks: SimulatorCallbacks) {
  const db = await getDb();
  if (!db) return;
  const [match] = await db.select().from(matches).where(eq(matches.id, MATCH_ID)).limit(1);
  if (!match || match.status !== "finished" || Date.now() - match.updatedAt.getTime() < FINISH_PAUSE_MS) return;
  const cycle = match.cycle + 1;
  await db.update(matches).set({
    status: "live", innings: 1, cycle, runs: 0, wickets: 0, legalBalls: 0, targetRuns: null,
    currentOverRuns: 0, currentOverStarted: false, striker: "R. Sharma", nonStriker: "S. Gill",
    bowler: "P. Cummins", lastBallSeq: match.lastBallSeq,
  }).where(eq(matches.id, MATCH_ID));
  const [updated] = await db.select().from(matches).where(eq(matches.id, MATCH_ID)).limit(1);
  if (updated) callbacks.onMatch(await toPublicMatch(updated));
}

export async function tickDemo(callbacks = lastCallbacks) {
  if (!callbacks || tickRunning || paused) return;
  tickRunning = true;
  try {
    const db = await getDb();
    if (!db) return;
    let event: BallEvent | null = null;
    let matchSnapshot: PublicMatch | null = null;

    await db.transaction(async (tx) => {
      const [match] = await tx.select().from(matches).where(eq(matches.id, MATCH_ID)).for("update").limit(1);
      if (!match || match.status === "finished") return;
      const delivery = chooseDelivery(match.wickets);
      const over = currentOverFromLegalBalls(match.legalBalls);
      const ballNo = (match.legalBalls % 6) + 1;
      const batter = match.striker;
      const before = { runs: match.runs, wickets: match.wickets, legalBalls: match.legalBalls };
      const after = applyDelivery(before, delivery);
      const overRuns = match.currentOverRuns + delivery.totalRuns;
      const overComplete = delivery.isLegal && after.legalBalls > 0 && after.legalBalls % 6 === 0;
      const [created] = await tx.insert(balls).values({
        matchId: MATCH_ID, cycle: match.cycle, innings: match.innings, over, ballNo,
        batter, bowler: match.bowler, batterRuns: delivery.batterRuns, extras: delivery.extras,
        totalRuns: delivery.totalRuns, isWicket: delivery.isWicket, isLegal: delivery.isLegal,
        extraType: delivery.extraType,
        commentary: delivery.isWicket ? `${match.bowler} takes a wicket.` : `${delivery.totalRuns} run${delivery.totalRuns === 1 ? "" : "s"}.`,
      }).$returningId();
      const seq = created?.seq;
      if (!seq) throw new Error("Delivery insert did not return its sequence");

      let nextStriker = match.striker;
      let nextNonStriker = match.nonStriker;
      if (!delivery.isWicket && delivery.batterRuns % 2 === 1) [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
      if (delivery.isWicket) nextStriker = ["Y. Jaiswal", "S. Iyer", "H. Pandya", "R. Jadeja"][match.wickets % 4];
      if (overComplete) [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];

      const finished = after.wickets >= 10 || after.legalBalls >= match.oversLimit * 6;
      await tx.update(matches).set({
        runs: after.runs, wickets: after.wickets, legalBalls: after.legalBalls,
        status: finished ? "finished" : "live",
        currentOverRuns: overComplete ? 0 : overRuns,
        currentOverStarted: overComplete ? false : true,
        striker: nextStriker, nonStriker: nextNonStriker,
        lastBallSeq: seq,
      }).where(eq(matches.id, MATCH_ID));

      if (overComplete) {
        const predictionsForOver = await tx.select().from(predictions).where(and(
          eq(predictions.matchId, MATCH_ID), eq(predictions.cycle, match.cycle),
          eq(predictions.innings, match.innings), eq(predictions.over, over), eq(predictions.scored, false),
        ));
        const actualBucket = bucketForRuns(overRuns);
        for (const prediction of predictionsForOver) {
          await tx.update(predictions).set({
            points: scorePrediction(prediction.bucket, overRuns),
            scored: true,
          }).where(eq(predictions.id, prediction.id));
        }
        void actualBucket;
      }

      const row = await tx.select().from(balls).where(eq(balls.seq, seq)).limit(1);
      const ball = row[0];
      if (ball) {
        event = {
          type: "ball", seq, matchId: MATCH_ID, cycle: ball.cycle, innings: ball.innings,
          over: ball.over, ballNo: ball.ballNo, batter: ball.batter, bowler: ball.bowler,
          batterRuns: ball.batterRuns, extras: ball.extras, totalRuns: ball.totalRuns,
          isWicket: ball.isWicket, isLegal: ball.isLegal, extraType: ball.extraType,
          commentary: ball.commentary || "", createdAt: ball.createdAt.toISOString(),
        };
      }
      const [updated] = await tx.select().from(matches).where(eq(matches.id, MATCH_ID)).limit(1);
      matchSnapshot = updated ? await toPublicMatch(updated) : null;
    });

    if (!event) {
      await resetFinishedMatch(callbacks);
      return;
    }
    callbacks.onBall(event);
    if (matchSnapshot) callbacks.onMatch(matchSnapshot);
    // Commentary is intentionally after persistence and broadcast; it cannot delay score delivery.
    void generateBallCommentary(event).then(async (commentary) => {
      await updateBallCommentary(event!.seq, commentary);
      callbacks.onCommentary(event!.seq, commentary);
    }).catch(() => undefined);
  } catch (error) {
    console.error("[Krikbuzz] simulator tick failed", error instanceof Error ? error.message : "unknown");
  } finally {
    tickRunning = false;
  }
}

export function isDemoDataEnabled() {
  return String(process.env.USE_DEMO_DATA || "false").trim().toLowerCase() === "true";
}

export async function startSimulator(callbacks: SimulatorCallbacks) {
  lastCallbacks = callbacks;
  if (!isDemoDataEnabled()) {
    console.log("[Krikbuzz] USE_DEMO_DATA=false — demo match simulator disabled (official CricketData API mode).");
    return;
  }
  await ensureDemoMatch();
  if (!timer) timer = setInterval(() => { void tickDemo(callbacks); }, TICK_MS);
}

export function setSimulatorPaused(value: boolean) {
  paused = value;
  return { paused };
}

export async function stepSimulator(callbacks = lastCallbacks) {
  const wasPaused = paused;
  paused = false;
  await tickDemo(callbacks);
  paused = wasPaused;
}

export function stopSimulator() {
  if (timer) clearInterval(timer);
  timer = null;
  lastCallbacks = null;
}

export async function getLatestDemoBalls(since = 0) {
  return getBallsSince(MATCH_ID, since);
}
