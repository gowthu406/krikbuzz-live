import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";

type Json = Record<string, any>;
type Frame = { type: string; [key: string]: any };
type Waiter = { predicate: (frame: Frame) => boolean; resolve: (frame: Frame) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> };
type Client = { socket: WebSocket; messages: Frame[]; waitFor: (predicate: (frame: Frame) => boolean, timeoutMs?: number) => Promise<Frame> };

const baseUrl = process.env.MANUS_WEBDEV_TEST_BASE_URL;
const testSuite = baseUrl ? describe.sequential : describe.skip;
const clients: Client[] = [];
let fanToken = "";
let fanId = "";
let adminToken = "";
let emailCounter = 0;

function url(path: string) {
  if (!baseUrl) throw new Error("Run this suite inside manus-webdev-test with --server.");
  return new URL(path, baseUrl);
}

async function get(path: string, token?: string) {
  return fetch(url(path), { headers: token ? { Authorization: `Bearer ${token}` } : {} });
}

async function post(path: string, body: Json, token?: string) {
  return fetch(url(path), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
}

async function payload(response: Response): Promise<Json> {
  return response.json() as Promise<Json>;
}

async function signup(name = "Contract Fan") {
  emailCounter += 1;
  const email = `fan-${Date.now()}-${emailCounter}@contract.krikbuzz.test`;
  const response = await post("/api/auth/signup", { email, password: "TestFan!Pass2026", name });
  return { response, body: await payload(response), email };
}

async function login(email: string, password: string) {
  const response = await post("/api/auth/login", { email, password });
  return { response, body: await payload(response) };
}

async function currentMatch() {
  const response = await get("/api/matches");
  const matches = await payload(response) as Array<Json>;
  const match = matches.find((item) => item.id === "demo");
  if (!match) throw new Error("The demo match was not returned.");
  return match;
}

async function step() {
  const response = await post("/api/matches/demo/simulate", { action: "step" }, adminToken);
  if (!response.ok) throw new Error(`Admin step failed with HTTP ${response.status}.`);
  return payload(response);
}

async function openSocket(since: number): Promise<Client> {
  const socketUrl = url("/ws");
  socketUrl.protocol = socketUrl.protocol === "https:" ? "wss:" : "ws:";
  socketUrl.searchParams.set("matchId", "demo");
  socketUrl.searchParams.set("since", String(since));
  const socket = new WebSocket(socketUrl);
  const messages: Frame[] = [];
  const waiters: Waiter[] = [];
  socket.on("message", (raw) => {
    let frame: Frame;
    try { frame = JSON.parse(String(raw)) as Frame; } catch { return; }
    messages.push(frame);
    for (let index = waiters.length - 1; index >= 0; index -= 1) {
      const waiter = waiters[index];
      if (!waiter.predicate(frame)) continue;
      clearTimeout(waiter.timer);
      waiters.splice(index, 1);
      waiter.resolve(frame);
    }
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("WebSocket connection timed out.")), 10_000);
    socket.once("open", () => { clearTimeout(timer); resolve(); });
    socket.once("error", (error) => { clearTimeout(timer); reject(error); });
  });
  const client: Client = {
    socket,
    messages,
    waitFor(predicate, timeoutMs = 5000) {
      const found = messages.find(predicate);
      if (found) return Promise.resolve(found);
      return new Promise<Frame>((resolve, reject) => {
        const waiter: Waiter = {
          predicate,
          resolve,
          reject,
          timer: setTimeout(() => {
            const index = waiters.indexOf(waiter);
            if (index >= 0) waiters.splice(index, 1);
            reject(new Error("Timed out waiting for a WebSocket frame."));
          }, timeoutMs),
        };
        waiters.push(waiter);
      });
    },
  };
  clients.push(client);
  return client;
}

testSuite("Krikbuzz Live HTTP and WebSocket contracts (isolated DB)", () => {
  beforeAll(async () => {
    const admin = await login("admin@krikbuzz.local", "KrikbuzzAdmin!2026");
    if (!admin.response.ok || typeof admin.body.token !== "string") throw new Error("Development admin login failed; start the server in development mode.");
    adminToken = admin.body.token;
    const pause = await post("/api/matches/demo/simulate", { action: "pause" }, adminToken);
    if (!pause.ok) throw new Error("Could not pause the isolated simulator for deterministic contracts.");
  });

  afterAll(async () => {
    for (const client of clients) {
      if (client.socket.readyState === WebSocket.OPEN || client.socket.readyState === WebSocket.CONNECTING) client.socket.close();
    }
    if (adminToken) await post("/api/matches/demo/simulate", { action: "resume" }, adminToken).catch(() => undefined);
  });

  it("returns the health contract and signs up / logs in a fan with the exact user fields", async () => {
    const health = await get("/api/health");
    expect(health.status).toBe(200);
    expect(await payload(health)).toEqual({ status: "ok" });

    const created = await signup("Contract Fan");
    expect(created.response.status).toBe(201);
    expect(typeof created.body.token).toBe("string");
    expect(Object.keys(created.body.user).sort()).toEqual(["email", "id", "name", "role"]);
    expect(created.body.user.role).toBe("fan");
    fanToken = created.body.token;
    fanId = created.body.user.id;

    const signedIn = await login(created.email, "TestFan!Pass2026");
    expect(signedIn.response.status).toBe(200);
    expect(typeof signedIn.body.token).toBe("string");
    expect(signedIn.body.user).toMatchObject({ id: fanId, email: created.email, name: "Contract Fan", role: "fan" });
  });

  it("always lists demo and returns ball history strictly after the cursor in ascending sequence", async () => {
    const matchesResponse = await get("/api/matches");
    expect(matchesResponse.status).toBe(200);
    const matches = await payload(matchesResponse) as Array<Json>;
    expect(matches.some((match) => match.id === "demo" && match.status === "live")).toBe(true);

    const initial = await get("/api/matches/demo/balls?since=0");
    expect(initial.status).toBe(200);
    const before = (await payload(initial)).balls as Array<Json>;
    const cursor = before.at(-1)?.seq ?? 0;
    await step();
    const replay = await get(`/api/matches/demo/balls?since=${cursor}`);
    const balls = (await payload(replay)).balls as Array<Json>;
    expect(balls.length).toBeGreaterThan(0);
    expect(balls.every((ball) => ball.seq > cursor)).toBe(true);
    expect(balls.map((ball) => ball.seq)).toEqual([...balls.map((ball) => ball.seq)].sort((a, b) => a - b));
  });

  it("replays missed WebSocket balls in order before announcing the live connection", async () => {
    const all = await get("/api/matches/demo/balls?since=0");
    const current = (await payload(all)).balls as Array<Json>;
    const cursor = current.at(-1)?.seq ?? 0;
    await step();
    const expectedResponse = await get(`/api/matches/demo/balls?since=${cursor}`);
    const expected = (await payload(expectedResponse)).balls as Array<Json>;
    const client = await openSocket(cursor);
    await client.waitFor((frame) => frame.type === "connected");
    const replayed = client.messages.filter((frame) => frame.type === "ball");
    expect(replayed.map((frame) => frame.seq)).toEqual(expected.map((ball) => ball.seq));
    expect(client.messages.findIndex((frame) => frame.type === "connected")).toBeGreaterThan(replayed.length - 1);
  });

  it("broadcasts a normalized public scorecard with each live match update", async () => {
    const match = await currentMatch();
    const client = await openSocket(match.lastBallSeq as number);
    await client.waitFor((frame) => frame.type === "connected");
    await step();
    const update = await client.waitFor((frame) => frame.type === "match" && frame.match?.id === "demo");
    expect(update.match.runRate).toEqual(expect.any(Number));
    expect(update.match.overs).toEqual(expect.any(String));
    expect(update.match.currentOver).toEqual(expect.any(Number));
  });

  it("locks one prediction per fan/over, rejects calls after first delivery, scores the over, and updates the board", async () => {
    let match = await currentMatch();
    if (!match.currentOverStarted) {
      await step();
      match = await currentMatch();
    }
    const innings = match.innings as number;
    const targetOver = (match.currentOver as number) + 1;
    const prediction = { innings, over: targetOver, bucket: "6-10" };
    const created = await post("/api/matches/demo/predictions", prediction, fanToken);
    expect(created.status).toBe(201);
    const duplicate = await post("/api/matches/demo/predictions", prediction, fanToken);
    expect(duplicate.status).toBe(409);

    let started = false;
    for (let index = 0; index < 35; index += 1) {
      match = await currentMatch();
      if (match.currentOver === targetOver && match.currentOverStarted) { started = true; break; }
      await step();
    }
    expect(started).toBe(true);
    const locked = await post("/api/matches/demo/predictions", prediction, fanToken);
    expect(locked.status).toBe(409);

    let completed = false;
    for (let index = 0; index < 35; index += 1) {
      match = await currentMatch();
      if (match.currentOver > targetOver || match.status === "finished") { completed = true; break; }
      await step();
    }
    expect(completed).toBe(true);
    const mine = await get(`/api/matches/demo/predictions/me?innings=${innings}&over=${targetOver}`, fanToken);
    const myPrediction = (await payload(mine)).prediction;
    expect(myPrediction).toMatchObject({ bucket: "6-10", innings, over: targetOver, scored: true });
    expect([0, 3, 10]).toContain(myPrediction.points);

    const board = await get("/api/matches/demo/leaderboard");
    const leaders = await payload(board) as Array<Json>;
    expect(leaders.find((leader) => leader.userId === fanId)).toBeTruthy();
  });

  it("returns scorecard-grounded answers and explicitly refuses unavailable facts", async () => {
    const score = await post("/api/matches/demo/ask", { question: "How many wickets have fallen?" });
    expect(score.status).toBe(200);
    expect((await payload(score)).answer).toMatch(/wicket/i);
    const unavailable = await post("/api/matches/demo/ask", { question: "How many people are in the crowd?" });
    expect(unavailable.status).toBe(200);
    expect((await payload(unavailable)).answer).toMatch(/not available|cannot confirm/i);
  });

  it("blocks toxic chat, rate-limits the sixth message, and broadcasts accepted chat", async () => {
    const toxicUser = await signup("Moderation Fan");
    const blocked = await post("/api/matches/demo/chat", { text: "I will kill you" }, toxicUser.body.token);
    expect(blocked.status).toBe(422);

    const chatUser = await signup("Chat Fan");
    const match = await currentMatch();
    const client = await openSocket(match.lastBallSeq || 0);
    await client.waitFor((frame) => frame.type === "connected");
    const sent = await post("/api/matches/demo/chat", { text: "What a brilliant over!" }, chatUser.body.token);
    expect(sent.status).toBe(201);
    const accepted = (await payload(sent)).message;
    const broadcast = await client.waitFor((frame) => frame.type === "chat" && frame.message?.id === accepted.id);
    expect(broadcast.message.text).toBe("What a brilliant over!");

    const rateUser = await signup("Rate Limit Fan");
    for (let index = 0; index < 5; index += 1) {
      const response = await post("/api/matches/demo/chat", { text: `Go India ${index + 1}!` }, rateUser.body.token);
      expect(response.status).toBe(201);
    }
    const limited = await post("/api/matches/demo/chat", { text: "One more message" }, rateUser.body.token);
    expect(limited.status).toBe(429);
  });

  it("denies fan simulation and fans without a token", async () => {
    const fanDenied = await post("/api/matches/demo/simulate", { action: "step" }, fanToken);
    expect(fanDenied.status).toBe(403);
    const anonymousDenied = await post("/api/matches/demo/simulate", { action: "step" });
    expect(anonymousDenied.status).toBe(401);
  });

  it("fans out a new ball to 50 concurrent WebSocket clients within one second", async () => {
    const match = await currentMatch();
    const cursor = match.lastBallSeq as number;
    const crowd = await Promise.all(Array.from({ length: 50 }, () => openSocket(cursor)));
    await Promise.all(crowd.map((client) => client.waitFor((frame) => frame.type === "connected", 10_000)));
    const startedAt = Date.now();
    await step();
    const deliveries = await Promise.all(crowd.map((client) => client.waitFor((frame) => frame.type === "ball" && frame.seq > cursor, 5_000)));
    const elapsed = Date.now() - startedAt;
    expect(new Set(deliveries.map((frame) => frame.seq)).size).toBe(1);
    expect(deliveries[0].seq).toBeGreaterThan(cursor);
    expect(elapsed).toBeLessThan(1000);
  }, 30_000);
});
