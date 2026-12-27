import type { Server, IncomingMessage } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { getMatch, getBallsSince, type BallEvent } from "./repository";

 type Peer = {
  ws: WebSocket;
  matchId: string;
  replaying: boolean;
  lastSeq: number;
  queue: BallEvent[];
};

export class CricketWebSocketHub {
  private readonly wss: WebSocketServer;
  private readonly peers = new Map<WebSocket, Peer>();

  constructor(server: Server) {
    this.wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 16 * 1024 });
    server.on("upgrade", (request, socket, head) => {
      let url: URL;
      try {
        url = new URL(request.url || "/", "http://localhost");
      } catch {
        socket.destroy();
        return;
      }
      if (url.pathname !== "/ws") return;
      this.wss.handleUpgrade(request, socket, head, (ws) => {
        this.wss.emit("connection", ws, request);
      });
    });
    this.wss.on("connection", (ws: WebSocket, request: IncomingMessage) => {
      void this.replayThenStream(ws, request);
    });
  }

  private async replayThenStream(ws: WebSocket, request: IncomingMessage) {
    let url: URL;
    try {
      url = new URL(request.url || "/ws", "http://localhost");
    } catch {
      ws.close(1008, "Invalid WebSocket URL");
      return;
    }
    const matchId = url.searchParams.get("matchId") || "demo";
    const requestedSince = Number(url.searchParams.get("since") || 0);
    const since = Number.isSafeInteger(requestedSince) && requestedSince >= 0 ? requestedSince : 0;
    const match = await getMatch(matchId).catch(() => null);
    if (!match) {
      ws.close(1008, "Unknown match");
      return;
    }

    const peer: Peer = { ws, matchId, replaying: true, lastSeq: since, queue: [] };
    this.peers.set(ws, peer);
    ws.on("close", () => this.peers.delete(ws));
    ws.on("error", () => this.peers.delete(ws));

    try {
      const missed = await getBallsSince(matchId, since);
      for (const ball of missed) this.sendBall(peer, ball);
      // Events broadcast during the DB replay query were buffered. Sort and deduplicate against
      // the persisted replay before switching to live delivery, so no gap can open at the seam.
      peer.queue.sort((a, b) => a.seq - b.seq);
      for (const ball of peer.queue) this.sendBall(peer, ball);
      peer.queue.length = 0;
      peer.replaying = false;
      this.send(peer, { type: "connected", matchId, latestSeq: peer.lastSeq });
    } catch {
      ws.close(1011, "Replay temporarily unavailable");
      this.peers.delete(ws);
    }
  }

  private send(peer: Peer, value: unknown) {
    if (peer.ws.readyState === WebSocket.OPEN) peer.ws.send(JSON.stringify(value));
  }

  private sendBall(peer: Peer, ball: BallEvent) {
    if (ball.seq <= peer.lastSeq) return;
    this.send(peer, ball);
    peer.lastSeq = ball.seq;
  }

  broadcastBall(ball: BallEvent) {
    for (const peer of this.peers.values()) {
      if (peer.matchId !== ball.matchId) continue;
      if (peer.replaying) peer.queue.push(ball);
      else this.sendBall(peer, ball);
    }
  }

  broadcastChat(message: unknown) {
    for (const peer of this.peers.values()) this.send(peer, { type: "chat", message });
  }

  broadcastCommentary(seq: number, commentary: string) {
    for (const peer of this.peers.values()) this.send(peer, { type: "commentary", seq, commentary });
  }

  broadcastMatch(match: unknown) {
    for (const peer of this.peers.values()) this.send(peer, { type: "match", match });
  }

  close() {
    for (const peer of this.peers.values()) peer.ws.close(1001, "Server shutting down");
    this.peers.clear();
    this.wss.close();
  }

  getClientCount() {
    return this.peers.size;
  }
}
