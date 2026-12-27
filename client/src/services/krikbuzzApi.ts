import type {
  AiConversationItem,
  AiMatchOption,
  ApiError,
  Ball,
  ChatMessage,
  CricketDataPayload,
  FavouritePlayerRecord,
  IntegrationsStatus,
  Leader,
  Match,
  MatchAnalytics,
  NormalizedMatchDetails,
  PlayerProfile,
  PlayerSummary,
  User,
  WinPrediction,
} from "@/types/krikbuzz";

export const TOKEN_KEY = "krikbuzz.access-token";

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = (() => {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  })();

  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(path, { ...init, headers, credentials: "same-origin" });
  const contentType = response.headers.get("content-type") || "";
  if (contentType && !contentType.includes("application/json")) {
    const failure = new Error(
      "API route returned a non-JSON response. Please restart the backend server in Terminal 2 to load the latest routes.",
    ) as ApiError;
    failure.status = response.status;
    throw failure;
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const failure = new Error(payload?.message || "Something went wrong. Please try again.") as ApiError;
    failure.status = response.status;
    failure.code = payload?.error;
    throw failure;
  }
  return payload as T;
}

export const krikbuzzApi = {
  getMatches: () => apiRequest<Match[]>("/api/matches"),
  getBallsSince: (matchId: string, since: number) =>
    apiRequest<{ balls: Ball[] }>(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`),
  getAnalytics: (matchId: string, cycle?: number | "all") =>
    apiRequest<MatchAnalytics>(
      cycle === undefined
        ? `/api/matches/${encodeURIComponent(matchId)}/analytics`
        : `/api/matches/${encodeURIComponent(matchId)}/analytics?cycle=${cycle}`,
    ),
  getLeaderboard: (matchId: string) =>
    apiRequest<Leader[]>(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`),
  getMyPrediction: (matchId: string, innings: number, over: number) =>
    apiRequest<{ prediction: { bucket: string; innings: number; over: number; points: number; scored: boolean } | null }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions/me?innings=${innings}&over=${over}`,
    ),
  placePrediction: (matchId: string, body: { innings: number; over: number; bucket: "0-5" | "6-10" | "11+" }) =>
    apiRequest<{ success: boolean; message: string }>(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  getChat: (matchId: string) =>
    apiRequest<{ messages: ChatMessage[] }>(`/api/matches/${encodeURIComponent(matchId)}/chat`),
  postChat: (matchId: string, text: string) =>
    apiRequest<{ message: ChatMessage }>(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  askFacts: (matchId: string, question: string) =>
    apiRequest<{ answer: string }>(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
      method: "POST",
      body: JSON.stringify({ question }),
    }),
  aiChat: (matchId: string, question: string) =>
    apiRequest<{
      headline: string;
      bullets: string[];
      answer: string;
      provider: "gemini" | "scorecard-facts";
      model?: string;
      timestamp: string;
    }>(`/api/matches/${encodeURIComponent(matchId)}/ai-chat`, {
      method: "POST",
      body: JSON.stringify({ question }),
    }),
  externalAiChat: (externalId: string | null, question: string) =>
    apiRequest<{
      headline: string;
      bullets: string[];
      answer: string;
      provider: "gemini" | "scorecard-facts";
      model?: string;
      timestamp: string;
      matchedMatches?: AiMatchOption[];
    }>(
      externalId
        ? `/api/cricketdata/matches/${encodeURIComponent(externalId)}/ai-chat`
        : `/api/cricketdata/ai-chat`,
      {
        method: "POST",
        body: JSON.stringify(externalId ? { question } : { question }),
      },
    ),
  controlSimulator: (action: "pause" | "resume" | "step") =>
    apiRequest<{ success: boolean; paused?: boolean; stepped?: boolean }>("/api/matches/demo/simulate", {
      method: "POST",
      body: JSON.stringify({ action }),
    }),
  login: (email: string, password: string) =>
    apiRequest<{ token: string; user: User }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  signup: (name: string, email: string, password: string) =>
    apiRequest<{ token: string; user: User }>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    }),
  getIntegrationsStatus: () => apiRequest<IntegrationsStatus>("/api/integrations/status"),
  getCricketDataMatches: (force = false) =>
    apiRequest<CricketDataPayload>(force ? "/api/cricketdata/matches?refresh=1" : "/api/cricketdata/matches"),
  getExternalDetails: (externalId: string) =>
    apiRequest<NormalizedMatchDetails>(`/api/cricketdata/matches/${encodeURIComponent(externalId)}/details`),
  getExternalScorecard: (externalId: string) =>
    apiRequest<{ configured: boolean; scorecard: unknown }>(`/api/cricketdata/matches/${encodeURIComponent(externalId)}/scorecard`),
  getExternalSquad: (externalId: string) =>
    apiRequest<{ configured: boolean; squad: unknown }>(`/api/cricketdata/matches/${encodeURIComponent(externalId)}/squad`),
  predictMatch: (body: { teamA: string; teamB: string; scoreSummary: string; statusText?: string }) =>
    apiRequest<WinPrediction>("/api/matches/predict", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  searchPlayers: (q: string) =>
    apiRequest<{ configured: boolean; players: PlayerSummary[]; error?: string; errorKind?: string; retryAfterSeconds?: number }>(
      `/api/cricketdata/players?q=${encodeURIComponent(q)}`,
    ),
  getPlayerProfile: (playerId: string) =>
    apiRequest<PlayerProfile>(`/api/cricketdata/players/${encodeURIComponent(playerId)}`),
  getFavouritePlayers: () =>
    apiRequest<{ players: FavouritePlayerRecord[] }>("/api/players/favourites"),
  addFavouritePlayer: (body: FavouritePlayerRecord) =>
    apiRequest<{ players: FavouritePlayerRecord[] }>("/api/players/favourites", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  removeFavouritePlayer: (playerId: string) =>
    apiRequest<{ players: FavouritePlayerRecord[] }>(`/api/players/favourites/${encodeURIComponent(playerId)}`, {
      method: "DELETE",
    }),
};

export function createAssistantMessage(res: {
  headline: string;
  bullets: string[];
  answer: string;
  provider: "gemini" | "scorecard-facts";
  model?: string;
  timestamp: string;
  matchedMatches?: AiMatchOption[];
}): AiConversationItem {
  return {
    id: `ai-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    role: "assistant",
    headline: res.headline,
    bullets: res.bullets,
    text: res.answer,
    provider: res.provider,
    model: res.model,
    timestamp: res.timestamp,
    feedback: null,
    matchedMatches: res.matchedMatches,
  };
}
