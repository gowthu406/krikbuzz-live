import type { BallEvent } from "./repository";

const API_URL = process.env.MANUS_API_URL;
const API_KEY = process.env.MANUS_API_KEY;
const TOXIC_FALLBACK = /\b(?:fuck(?:ing)?|shit|bitch|bastard|asshole|cunt|slur|kill yourself|kill you|i(?:'ll| will) kill|go die|you should die)\b/i;

async function complete(system: string, user: string, timeoutMs = 1800): Promise<string | null> {
  if (!API_URL || !API_KEY) return null;
  const base = API_URL.replace(/\/$/, "");
  try {
    const response = await fetch(`${base}/v1/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        temperature: 0.2,
        max_tokens: 90,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return null;
    const data = await response.json() as { choices?: Array<{ message?: { content?: unknown } }>; error?: unknown };
    if (data.error) return null;
    const content = data.choices?.[0]?.message?.content;
    return typeof content === "string" && content.trim() ? content.trim() : null;
  } catch {
    return null;
  }
}

export function fallbackCommentary(ball: Pick<BallEvent, "batter" | "bowler" | "batterRuns" | "totalRuns" | "isWicket" | "isLegal" | "extraType">) {
  if (ball.isWicket) return `OUT! ${ball.bowler} finds the breakthrough — ${ball.batter} has to go.`;
  if (ball.extraType) return `${ball.extraType === "wide" ? "Wide" : "No-ball"} called. ${ball.totalRuns} extra run${ball.totalRuns === 1 ? "" : "s"} to the total.`;
  if (ball.batterRuns === 6) return `That's launched! ${ball.batter} clears the rope for six.`;
  if (ball.batterRuns === 4) return `Cracked away! ${ball.batter} finds the boundary for four.`;
  if (ball.batterRuns === 0) return `Tidy from ${ball.bowler} — no run off that delivery.`;
  return `${ball.batter} takes ${ball.batterRuns} run${ball.batterRuns === 1 ? "" : "s"} from ${ball.bowler}.`;
}

export async function generateBallCommentary(ball: BallEvent): Promise<string> {
  const fallback = fallbackCommentary(ball);
  const result = await complete(
    "You are a cricket commentator. Write exactly one concise, lively sentence using only the delivery facts provided. Never add match scores, names, or statistics that are not present. No hashtags or emojis.",
    JSON.stringify({ batter: ball.batter, bowler: ball.bowler, batterRuns: ball.batterRuns, extras: ball.extras, totalRuns: ball.totalRuns, isWicket: ball.isWicket, isLegal: ball.isLegal, extraType: ball.extraType }),
    2400,
  );
  if (!result) return fallback;
  const sentence = result.replace(/[\r\n]+/g, " ").replace(/^['"“”]+|['"“”]+$/g, "").trim();
  return sentence.length > 180 ? `${sentence.slice(0, 177).trimEnd()}…` : sentence || fallback;
}

export async function moderateChat(text: string): Promise<{ blocked: boolean; reason?: string }> {
  const fallbackBlocked = TOXIC_FALLBACK.test(text);
  const verdict = await complete(
    "Moderate one fan chat message. Reply with only ALLOW or BLOCK. BLOCK direct abuse, slurs, threats, or targeted harassment. Allow ordinary sports banter and criticism.",
    text,
    1400,
  );
  if (!verdict) return fallbackBlocked ? { blocked: true, reason: "This message was blocked by chat moderation." } : { blocked: false };
  const blocked = /^\s*BLOCK\b/i.test(verdict) || fallbackBlocked;
  return blocked ? { blocked: true, reason: "This message was blocked by chat moderation." } : { blocked: false };
}

function directAnswer(question: string, facts: Record<string, unknown>): string | null {
  const q = question.toLowerCase();
  if (/top scorer|most runs|who.*scor/.test(q)) {
    const top = facts.topScorer as { batter: string; runs: number } | null;
    return top ? `${top.batter} is the top scorer on the stored scorecard with ${top.runs} runs.` : "A top scorer is not available in the stored scorecard yet.";
  }
  if (/wicket|out/.test(q)) return `${facts.wickets} wicket${facts.wickets === 1 ? "" : "s"} have fallen in this innings.`;
  if (/run rate|current rate|crr/.test(q)) return `The current run rate is ${facts.runRate} runs per over from ${facts.overs} overs.`;
  if (/how many runs|current score|score now|total runs/.test(q)) return `${facts.homeTeam} have ${facts.runs}/${facts.wickets} after ${facts.overs} overs.`;
  if (/how many overs|overs bowled/.test(q)) return `${facts.overs} overs have been completed in the current innings.`;
  if (/required|need.*run|target|chase/.test(q) && typeof facts.requiredRuns === "number") return `${facts.homeTeam} need ${facts.requiredRuns} more from ${facts.ballsRemaining} balls to reach ${facts.targetRuns}.`;
  if (/who.*(?:bowling|bowler)|who has the ball/.test(q)) {
    return typeof facts.bowler === "string" ? `${facts.bowler} is bowling in the current innings.` : "The current bowler is not available in the stored scorecard yet.";
  }
  if (/who.*(?:on strike|at the crease|batting)|striker/.test(q)) {
    return typeof facts.striker === "string" ? `${facts.striker} is on strike, with ${facts.nonStriker} at the other end.` : "The batters are not available in the stored scorecard yet.";
  }
  if (/last ball|last delivery|what happened/.test(q)) {
    const last = facts.lastDelivery as Record<string, unknown> | null;
    if (!last) return "There is no delivery in the stored scorecard yet.";
    if (last.isWicket) return `The last stored delivery was a wicket in over ${last.over}.${last.ballNo}.`;
    return `The last stored delivery added ${last.totalRuns} run${last.totalRuns === 1 ? "" : "s"} (${last.over}.${last.ballNo}).`;
  }
  return null;
}

export async function answerFromFacts(question: string, facts: Record<string, unknown>): Promise<string> {
  const direct = directAnswer(question, facts);
  return direct || "I can only confirm facts that are stored in this match's scorecard, and that detail is not available yet.";
}
