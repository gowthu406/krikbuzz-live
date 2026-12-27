import { and, asc, desc, eq, gt, sql } from "drizzle-orm";
import { getDb } from "../db";
import { authUsers, balls, chatMessages, favouritePlayers, matches, predictions } from "../../drizzle/schema";
import { currentOverFromLegalBalls, oversFromLegalBalls, runRate, scorePrediction, type RunsBucket } from "./scoring";

export type PublicMatch = Awaited<ReturnType<typeof toPublicMatch>>;
export type BallEvent = {
  type: "ball";
  seq: number;
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  ballNo: number;
  batter: string;
  bowler: string;
  batterRuns: number;
  extras: number;
  totalRuns: number;
  isWicket: boolean;
  isLegal: boolean;
  extraType: string | null;
  commentary: string;
  createdAt: string;
};

export async function toPublicMatch(match: typeof matches.$inferSelect) {
  return {
    ...match,
    overs: oversFromLegalBalls(match.legalBalls),
    currentOver: currentOverFromLegalBalls(match.legalBalls),
    runRate: Number(runRate(match.runs, match.legalBalls).toFixed(2)),
    requiredRuns: match.targetRuns === null ? null : Math.max(0, match.targetRuns - match.runs),
    ballsRemaining: Math.max(0, match.oversLimit * 6 - match.legalBalls),
  };
}

export async function ensureDemoMatch() {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  const [existing] = await db.select().from(matches).where(eq(matches.id, "demo")).limit(1);
  if (existing) return toPublicMatch(existing);
  await db.insert(matches).values({
    id: "demo",
    homeTeam: "India",
    awayTeam: "Australia",
    homeAbbr: "IND",
    awayAbbr: "AUS",
    status: "live",
    innings: 1,
    cycle: 1,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    oversLimit: 20,
    currentOverRuns: 0,
    currentOverStarted: false,
    striker: "R. Sharma",
    nonStriker: "S. Gill",
    bowler: "P. Cummins",
    lastBallSeq: 0,
  });
  const [created] = await db.select().from(matches).where(eq(matches.id, "demo")).limit(1);
  if (!created) throw new Error("Unable to initialize demo match");
  return toPublicMatch(created);
}

export async function getMatch(id: string) {
  const db = await getDb();
  if (!db) return null;
  const [match] = await db.select().from(matches).where(eq(matches.id, id)).limit(1);
  return match || null;
}

export async function getPublicMatch(id: string) {
  const match = await getMatch(id);
  return match ? toPublicMatch(match) : null;
}

export async function listPublicMatches() {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select().from(matches).orderBy(desc(matches.updatedAt));
  return Promise.all(rows.map(toPublicMatch));
}

export async function getBallsSince(matchId: string, since: number): Promise<BallEvent[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select().from(balls)
    .where(and(eq(balls.matchId, matchId), gt(balls.seq, Math.max(0, since))))
    .orderBy(asc(balls.seq));
  return rows.map((ball) => ({
    type: "ball",
    seq: ball.seq,
    matchId: ball.matchId,
    cycle: ball.cycle,
    innings: ball.innings,
    over: ball.over,
    ballNo: ball.ballNo,
    batter: ball.batter,
    bowler: ball.bowler,
    batterRuns: ball.batterRuns,
    extras: ball.extras,
    totalRuns: ball.totalRuns,
    isWicket: ball.isWicket,
    isLegal: ball.isLegal,
    extraType: ball.extraType,
    commentary: ball.commentary || "",
    createdAt: ball.createdAt.toISOString(),
  }));
}

export async function updateBallCommentary(seq: number, commentary: string) {
  const db = await getDb();
  if (!db) return;
  await db.update(balls).set({ commentary }).where(eq(balls.seq, seq));
}

export async function placePrediction(input: {
  matchId: string;
  innings: number;
  over: number;
  bucket: RunsBucket;
  userId: string;
  userName: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  return db.transaction(async (tx) => {
    const [match] = await tx.select().from(matches).where(eq(matches.id, input.matchId)).for("update").limit(1);
    if (!match) return { error: "match_not_found" as const };
    if (match.status !== "live" || input.innings !== match.innings) return { error: "prediction_unavailable" as const };
    const nextOpenOver = match.currentOverStarted ? currentOverFromLegalBalls(match.legalBalls) + 1 : currentOverFromLegalBalls(match.legalBalls);
    if (input.over !== nextOpenOver) return { error: "prediction_locked" as const };

    const [existing] = await tx.select().from(predictions).where(and(
      eq(predictions.matchId, input.matchId),
      eq(predictions.cycle, match.cycle),
      eq(predictions.innings, input.innings),
      eq(predictions.over, input.over),
      eq(predictions.userId, input.userId),
    )).limit(1);
    if (existing) return { error: "already_predicted" as const };

    await tx.insert(predictions).values({
      matchId: input.matchId,
      cycle: match.cycle,
      innings: input.innings,
      over: input.over,
      userId: input.userId,
      userName: input.userName,
      bucket: input.bucket,
      points: 0,
      scored: false,
    });
    return { ok: true as const, cycle: match.cycle, nextOver: nextOpenOver };
  });
}

export async function getUserPrediction(matchId: string, cycle: number, innings: number, over: number, userId: string) {
  const db = await getDb();
  if (!db) return null;
  const [row] = await db.select().from(predictions).where(and(
    eq(predictions.matchId, matchId), eq(predictions.cycle, cycle), eq(predictions.innings, innings),
    eq(predictions.over, over), eq(predictions.userId, userId),
  )).limit(1);
  return row || null;
}

export async function getLeaderboard(matchId: string) {
  const db = await getDb();
  if (!db) return [];
  const totalPoints = sql<number>`coalesce(sum(${predictions.points}), 0)`;
  const exactCalls = sql<number>`sum(case when ${predictions.points} = 10 then 1 else 0 end)`;
  return db.select({
    userId: predictions.userId,
    name: predictions.userName,
    points: totalPoints,
    exact: exactCalls,
  }).from(predictions)
    .where(eq(predictions.matchId, matchId))
    .groupBy(predictions.userId, predictions.userName)
    .orderBy(desc(totalPoints), asc(predictions.userName))
    .limit(25);
}

export async function getRecentChat(matchId: string, limit = 50) {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select().from(chatMessages)
    .where(eq(chatMessages.matchId, matchId))
    .orderBy(desc(chatMessages.id)).limit(limit);
  return rows.reverse().map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
}

export async function saveChat(input: { matchId: string; userId: string; userName: string; text: string }) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  const inserted = await db.insert(chatMessages).values(input).$returningId();
  const id = inserted[0]?.id;
  if (!id) throw new Error("Chat message was not persisted");
  const [row] = await db.select().from(chatMessages).where(eq(chatMessages.id, id)).limit(1);
  if (!row) throw new Error("Chat message disappeared after insert");
  return { ...row, createdAt: row.createdAt.toISOString() };
}

export async function getMatchFacts(matchId: string) {
  const db = await getDb();
  if (!db) return null;
  const [match] = await db.select().from(matches).where(eq(matches.id, matchId)).limit(1);
  if (!match) return null;
  const [top] = await db.select({ batter: balls.batter, runs: sql<number>`sum(${balls.batterRuns})` })
    .from(balls).where(and(eq(balls.matchId, matchId), eq(balls.cycle, match.cycle), eq(balls.innings, match.innings)))
    .groupBy(balls.batter).orderBy(desc(sql`sum(${balls.batterRuns})`), asc(balls.batter)).limit(1);
  const recent = await db.select().from(balls)
    .where(and(eq(balls.matchId, matchId), eq(balls.cycle, match.cycle), eq(balls.innings, match.innings)))
    .orderBy(desc(balls.seq)).limit(1);
  const publicMatch = await toPublicMatch(match);
  return {
    homeTeam: match.homeTeam,
    awayTeam: match.awayTeam,
    innings: match.innings,
    runs: match.runs,
    wickets: match.wickets,
    overs: publicMatch.overs,
    runRate: publicMatch.runRate,
    targetRuns: match.targetRuns,
    requiredRuns: publicMatch.requiredRuns,
    ballsRemaining: publicMatch.ballsRemaining,
    striker: match.striker,
    nonStriker: match.nonStriker,
    bowler: match.bowler,
    topScorer: top ? { batter: top.batter, runs: Number(top.runs || 0) } : null,
    lastDelivery: recent[0] ? {
      over: recent[0].over,
      ballNo: recent[0].ballNo,
      batterRuns: recent[0].batterRuns,
      extras: recent[0].extras,
      totalRuns: recent[0].totalRuns,
      isWicket: recent[0].isWicket,
      extraType: recent[0].extraType,
    } : null,
  };
}

export async function scoreCompletedOver(matchId: string, cycle: number, innings: number, over: number, runs: number) {
  const db = await getDb();
  if (!db) return;
  const rows = await db.select().from(predictions).where(and(
    eq(predictions.matchId, matchId), eq(predictions.cycle, cycle), eq(predictions.innings, innings),
    eq(predictions.over, over), eq(predictions.scored, false),
  ));
  for (const row of rows) {
    await db.update(predictions).set({ points: scorePrediction(row.bucket, runs), scored: true }).where(eq(predictions.id, row.id));
  }
}

export async function currentUserByEmail(email: string) {
  const db = await getDb();
  if (!db) return null;
  const [user] = await db.select().from(authUsers).where(eq(authUsers.email, email.toLowerCase())).limit(1);
  return user || null;
}

export async function getMatchAnalytics(matchId: string, cycleFilter?: number | "all") {
  const db = await getDb();
  if (!db) return null;
  const [match] = await db.select().from(matches).where(eq(matches.id, matchId)).limit(1);
  if (!match) return null;

  const allBalls = await db.select().from(balls)
    .where(eq(balls.matchId, matchId))
    .orderBy(asc(balls.seq));

  const targetCycle = cycleFilter === "all" ? null : (typeof cycleFilter === "number" ? cycleFilter : match.cycle);
  const filtered = targetCycle === null ? allBalls : allBalls.filter((b) => b.cycle === targetCycle);

  const battingMap = new Map<string, { batter: string; runs: number; balls: number; fours: number; sixes: number; outs: number; team: string }>();
  const bowlingMap = new Map<string, { bowler: string; legalBalls: number; runs: number; wickets: number; dots: number; team: string }>();
  const overMap = new Map<number, { over: number; runs: number; wickets: number; legalBalls: number }>();
  const cycleMap = new Map<number, { cycle: number; runs: number; wickets: number; legalBalls: number; fours: number; sixes: number; firstAt: Date; lastAt: Date }>();

  const breakdown = { dots: 0, ones: 0, twos: 0, threes: 0, fours: 0, sixes: 0, extras: 0, wickets: 0 };

  for (const ball of allBalls) {
    const c = cycleMap.get(ball.cycle) || {
      cycle: ball.cycle, runs: 0, wickets: 0, legalBalls: 0, fours: 0, sixes: 0, firstAt: ball.createdAt, lastAt: ball.createdAt,
    };
    c.runs += ball.totalRuns;
    c.wickets += ball.isWicket ? 1 : 0;
    c.legalBalls += ball.isLegal ? 1 : 0;
    if (ball.batterRuns === 4) c.fours += 1;
    if (ball.batterRuns === 6) c.sixes += 1;
    c.lastAt = ball.createdAt;
    cycleMap.set(ball.cycle, c);
  }

  for (const ball of filtered) {
    const bat = battingMap.get(ball.batter) || { batter: ball.batter, runs: 0, balls: 0, fours: 0, sixes: 0, outs: 0, team: match.homeAbbr };
    bat.runs += ball.batterRuns;
    if (ball.isLegal) bat.balls += 1;
    if (ball.batterRuns === 4) bat.fours += 1;
    if (ball.batterRuns === 6) bat.sixes += 1;
    if (ball.isWicket) bat.outs += 1;
    battingMap.set(ball.batter, bat);

    const bowl = bowlingMap.get(ball.bowler) || { bowler: ball.bowler, legalBalls: 0, runs: 0, wickets: 0, dots: 0, team: match.awayAbbr };
    bowl.runs += ball.totalRuns;
    if (ball.isLegal) bowl.legalBalls += 1;
    if (ball.isWicket) bowl.wickets += 1;
    if (ball.isLegal && ball.totalRuns === 0 && !ball.isWicket) bowl.dots += 1;
    bowlingMap.set(ball.bowler, bowl);

    const ov = overMap.get(ball.over) || { over: ball.over, runs: 0, wickets: 0, legalBalls: 0 };
    ov.runs += ball.totalRuns;
    if (ball.isWicket) ov.wickets += 1;
    if (ball.isLegal) ov.legalBalls += 1;
    overMap.set(ball.over, ov);

    if (ball.isWicket) breakdown.wickets += 1;
    else if (ball.extraType) breakdown.extras += 1;
    else if (ball.batterRuns === 0) breakdown.dots += 1;
    else if (ball.batterRuns === 1) breakdown.ones += 1;
    else if (ball.batterRuns === 2) breakdown.twos += 1;
    else if (ball.batterRuns === 3) breakdown.threes += 1;
    else if (ball.batterRuns === 4) breakdown.fours += 1;
    else if (ball.batterRuns === 6) breakdown.sixes += 1;
  }

  const batting = Array.from(battingMap.values())
    .map((b) => ({
      ...b,
      avg: b.outs > 0 ? Number((b.runs / b.outs).toFixed(1)) : b.runs,
      sr: b.balls > 0 ? Number(((b.runs * 100) / b.balls).toFixed(1)) : 0,
      notOut: b.outs === 0,
    }))
    .sort((a, b) => b.runs - a.runs || a.balls - b.balls);

  const bowling = Array.from(bowlingMap.values())
    .map((b) => ({
      ...b,
      overs: oversFromLegalBalls(b.legalBalls),
      econ: b.legalBalls > 0 ? Number(((b.runs * 6) / b.legalBalls).toFixed(2)) : 0,
      avg: b.wickets > 0 ? Number((b.runs / b.wickets).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.wickets - a.wickets || a.econ - b.econ);

  let cumulative = 0;
  let cumulativeBalls = 0;
  const overProgression = Array.from(overMap.values())
    .sort((a, b) => a.over - b.over)
    .map((ov) => {
      cumulative += ov.runs;
      cumulativeBalls += ov.legalBalls;
      return {
        over: ov.over,
        runs: ov.runs,
        wickets: ov.wickets,
        cumulativeRuns: cumulative,
        runRate: cumulativeBalls > 0 ? Number(((cumulative * 6) / cumulativeBalls).toFixed(2)) : 0,
      };
    });

  const cycleHistory = Array.from(cycleMap.values())
    .sort((a, b) => b.cycle - a.cycle)
    .map((c) => ({
      cycle: c.cycle,
      runs: c.runs,
      wickets: c.wickets,
      legalBalls: c.legalBalls,
      overs: oversFromLegalBalls(c.legalBalls),
      runRate: Number(runRate(c.runs, c.legalBalls).toFixed(2)),
      fours: c.fours,
      sixes: c.sixes,
      status: c.cycle === match.cycle ? match.status : "finished",
      startedAt: c.firstAt.toISOString(),
      updatedAt: c.lastAt.toISOString(),
    }));

  const publicMatch = await toPublicMatch(match);
  return {
    match: publicMatch,
    cycle: targetCycle ?? "all",
    totalBalls: filtered.length,
    batting,
    bowling,
    overProgression,
    breakdown,
    cycleHistory,
    squads: {
      home: {
        name: match.homeTeam,
        abbr: match.homeAbbr,
        players: ["R. Sharma", "S. Gill", "V. Kohli", "Y. Jaiswal", "S. Iyer", "H. Pandya", "R. Jadeja", "A. Patel", "J. Bumrah", "M. Siraj", "A. Singh"],
      },
      away: {
        name: match.awayTeam,
        abbr: match.awayAbbr,
        players: ["T. Head", "M. Marsh", "S. Smith", "M. Labuschagne", "G. Maxwell", "J. Inglis", "M. Stoinis", "P. Cummins", "M. Starc", "A. Zampa", "J. Hazlewood"],
      },
    },
    recentBalls: filtered.slice(-8).map((b) => ({
      over: b.over,
      ballNo: b.ballNo,
      totalRuns: b.totalRuns,
      isWicket: b.isWicket,
      batter: b.batter,
      bowler: b.bowler,
      commentary: b.commentary || "",
    })),
  };
}

export async function listFavouritePlayers(userId: string) {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select().from(favouritePlayers)
    .where(eq(favouritePlayers.userId, userId))
    .orderBy(desc(favouritePlayers.createdAt));
  return rows.map((r) => ({
    playerId: r.playerId,
    playerName: r.playerName,
    country: r.country,
    role: r.role,
    playerImg: r.playerImg,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function addFavouritePlayer(input: {
  userId: string;
  playerId: string;
  playerName: string;
  country?: string | null;
  role?: string | null;
  playerImg?: string | null;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  await db.insert(favouritePlayers).values({
    userId: input.userId,
    playerId: input.playerId,
    playerName: input.playerName,
    country: input.country ?? null,
    role: input.role ?? null,
    playerImg: input.playerImg ?? null,
  }).onDuplicateKeyUpdate({
    set: {
      playerName: input.playerName,
      country: input.country ?? null,
      role: input.role ?? null,
      playerImg: input.playerImg ?? null,
    },
  });
  return listFavouritePlayers(input.userId);
}

export async function removeFavouritePlayer(userId: string, playerId: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  await db.delete(favouritePlayers).where(
    and(eq(favouritePlayers.userId, userId), eq(favouritePlayers.playerId, playerId)),
  );
  return listFavouritePlayers(userId);
}
