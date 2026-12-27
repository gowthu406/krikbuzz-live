import type { Server } from "node:http";
import type { Express as ExpressApp } from "express";
import { registerCricketRoutes, bootstrapKrikbuzz } from "./routes";
import { CricketWebSocketHub } from "./websocket";
import { startSimulator } from "./simulator";

export async function installCricketCenter(app: ExpressApp, server: Server) {
  const hub = new CricketWebSocketHub(server);
  const callbacks = {
    onBall: (ball: Parameters<typeof hub.broadcastBall>[0]) => hub.broadcastBall(ball),
    onMatch: (match: unknown) => hub.broadcastMatch(match),
    onCommentary: (seq: number, commentary: string) => hub.broadcastCommentary(seq, commentary),
  };
  registerCricketRoutes(app, hub, callbacks);
  await bootstrapKrikbuzz();
  await startSimulator(callbacks);
  return hub;
}
