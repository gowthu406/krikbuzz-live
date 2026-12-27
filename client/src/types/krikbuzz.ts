export type NavKey =
  | "overview"
  | "live"
  | "upcoming"
  | "results"
  | "statistics"
  | "players"
  | "ai"
  | "fan-lounge"
  | "favourites"
  | "profile"
  | "settings";

export type User = {
  id: string;
  email: string;
  name: string;
  role: "fan" | "admin";
};

export type Match = {
  id: string;
  homeTeam: string;
  awayTeam: string;
  homeAbbr: string;
  awayAbbr: string;
  status: "live" | "finished";
  innings: number;
  cycle: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  oversLimit: number;
  overs: string;
  currentOver: number;
  currentOverStarted: boolean;
  currentOverRuns: number;
  runRate: number;
  targetRuns: number | null;
  requiredRuns: number | null;
  ballsRemaining: number;
  striker: string;
  nonStriker: string;
  bowler: string;
  lastBallSeq: number;
  updatedAt: string;
  createdAt?: string;
};

export type Ball = {
  type?: "ball";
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

export type BattingStat = {
  batter: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  outs: number;
  avg: number;
  sr: number;
  notOut: boolean;
  team: string;
};

export type BowlingStat = {
  bowler: string;
  legalBalls: number;
  overs: string;
  runs: number;
  wickets: number;
  dots: number;
  econ: number;
  avg: number;
  team: string;
};

export type OverProgression = {
  over: number;
  runs: number;
  wickets: number;
  cumulativeRuns: number;
  runRate: number;
};

export type CycleResult = {
  cycle: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  fours: number;
  sixes: number;
  status: "live" | "finished";
  startedAt: string;
  updatedAt: string;
};

export type MatchAnalytics = {
  match: Match;
  cycle: number | "all";
  totalBalls: number;
  batting: BattingStat[];
  bowling: BowlingStat[];
  overProgression: OverProgression[];
  breakdown: {
    dots: number;
    ones: number;
    twos: number;
    threes: number;
    fours: number;
    sixes: number;
    extras: number;
    wickets: number;
  };
  cycleHistory: CycleResult[];
  squads: {
    home: { name: string; abbr: string; players: string[] };
    away: { name: string; abbr: string; players: string[] };
  };
  recentBalls: Array<{
    over: number;
    ballNo: number;
    totalRuns: number;
    isWicket: boolean;
    batter: string;
    bowler: string;
    commentary: string;
  }>;
};

export type MappedTeamSummary = {
  name: string;
  shortname: string;
  img?: string;
  inningsOrder: 1 | 2 | null;
  score: { r: number; w: number; o: number; oversFormatted: string } | null;
};

export type MatchChaseInfo = {
  battingFirstTeam: string;
  chasingTeam: string;
  targetRuns: number;
  runsRemaining: number;
  ballsRemaining: number;
  oversRemaining: string;
  requiredRunRate: number | null;
  oversLimit: number;
};

export type ProviderAttribution = {
  label: string;
  url: string;
};

export type ExternalMatch = {
  id: string;
  source: "cricketdata" | "sportscore";
  name: string;
  tournament?: string;
  group?: string | null;
  matchType: string;
  statusText: string;
  venue: string;
  date: string;
  dateTimeGMT: string;
  teams: string[];
  teamInfo: Array<{ name: string; shortname: string; img?: string }>;
  score: Array<{ r: number; w: number; o: number; inning: string }>;
  teamSummaries?: MappedTeamSummary[];
  battingFirstTeam?: string | null;
  currentlyBattingTeam?: string | null;
  chase?: MatchChaseInfo | null;
  state: "live" | "upcoming" | "completed";
  seriesId?: string;
  toss?: string | null;
};

export type NormalizedBattingRow = {
  batter: string;
  dismissal: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  sr: number;
};

export type NormalizedBowlingRow = {
  bowler: string;
  overs: string;
  maidens: number;
  runs: number;
  wickets: number;
  economy: number;
};

export type NormalizedInning = {
  inning: string;
  teamName: string;
  runs: number | null;
  wickets: number | null;
  overs: string | null;
  runRate: number | null;
  batting: NormalizedBattingRow[];
  bowling: NormalizedBowlingRow[];
  extras: { total: number; b: number; lb: number; w: number; nb: number; p: number } | null;
  fallOfWickets: string[];
  partnerships: Array<{ batters: string; runs: number; balls: number | null }>;
};

export type NormalizedRecentOver = {
  over: number;
  teamLabel: string;
  balls: Array<{ label: string; tone: "boundary" | "wicket" | "extra" | "dot" | "run" }>;
};

export type NormalizedSquadTeam = {
  teamName: string;
  shortname: string;
  img?: string;
  players: Array<{ id: string; name: string; role: string; battingStyle?: string; bowlingStyle?: string }>;
};

export type NormalizedMatchDetails = {
  configured: boolean;
  stale: boolean;
  fetchedAt: string;
  lastSuccessAt?: string | null;
  source?: "cricketdata" | "sportscore";
  providerLabel?: string;
  attribution?: ProviderAttribution | null;
  error?: string;
  info: {
    tournament: string;
    group: string | null;
    venue: string;
    date: string;
    toss: string | null;
    statusText: string;
  };
  innings: NormalizedInning[];
  recentOvers: NormalizedRecentOver[];
  commentary: Array<{ over: string; text: string; tone: "boundary" | "wicket" | "extra" | "dot" | "run" }>;
  squads: NormalizedSquadTeam[];
};

export type WinPrediction = {
  teamA: { name: string; pct: number };
  teamB: { name: string; pct: number };
  note: string;
  provider: "gemini" | "estimate";
};

export type CricketDataPayload = {
  configured: boolean;
  stale?: boolean;
  fetchedAt: string;
  lastSuccessAt?: string | null;
  connectionStatus?: "connected" | "rate_limited" | "auth_error" | "degraded" | "unconfigured";
  activeProvider?: "cricketdata" | "sportscore" | "none";
  providerLabel?: string;
  attribution?: ProviderAttribution | null;
  fallbackReason?: string;
  errorKind?: "rate_limit" | "auth_error" | "server_error" | "network_error" | "unknown";
  retryAfterSeconds?: number;
  live: ExternalMatch[];
  upcoming: ExternalMatch[];
  completed: ExternalMatch[];
  error?: string;
};

export type IntegrationsStatus = {
  database: boolean;
  demoMode?: boolean;
  demoSimulator: boolean;
  cricketData: boolean;
  sportScore?: boolean;
  activeProvider?: "cricketdata" | "sportscore" | "none";
  sportScoreAttribution?: ProviderAttribution | null;
  gemini: boolean;
  geminiModel: string | null;
  manusAi: boolean;
  playersCount?: number;
};

export type ChatMessage = {
  id: number;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
};

export type Leader = {
  userId: string;
  name: string;
  points: number;
  exact: number;
};

export type AiMatchOption = {
  id: string;
  name: string;
  shortTitle: string;
  matchType: string;
  tournament: string;
  venue: string;
  date: string;
  dateTimeGMT: string;
  state: "live" | "upcoming" | "completed";
  statusText: string;
  scoreLine: string;
};

export type AiConversationItem = {
  id: string;
  role: "user" | "assistant";
  headline: string;
  bullets?: string[];
  text: string;
  provider?: "gemini" | "scorecard-facts";
  model?: string;
  timestamp: string;
  feedback?: "up" | "down" | null;
  matchedMatches?: AiMatchOption[];
};

export type AppSettings = {
  autoRefresh: boolean;
  soundCommentary: boolean;
  voiceInput: boolean;
  compactScores: boolean;
};

export type PlayerSummary = {
  id: string;
  name: string;
  country: string;
};

export type PlayerBattingFormat = {
  format: string;
  matches: string | null;
  innings: string | null;
  notOuts: string | null;
  runs: string | null;
  highestScore: string | null;
  average: string | null;
  ballsFaced: string | null;
  strikeRate: string | null;
  hundreds: string | null;
  doubleHundreds: string | null;
  fifties: string | null;
  fours: string | null;
  sixes: string | null;
};

export type PlayerBowlingFormat = {
  format: string;
  matches: string | null;
  innings: string | null;
  balls: string | null;
  runs: string | null;
  wickets: string | null;
  bbi: string | null;
  bbm: string | null;
  economy: string | null;
  average: string | null;
  strikeRate: string | null;
  fiveWickets: string | null;
  tenWickets: string | null;
};

export type PlayerProfile = {
  configured: boolean;
  id: string;
  name: string;
  country: string | null;
  role: string | null;
  battingStyle: string | null;
  bowlingStyle: string | null;
  placeOfBirth: string | null;
  dateOfBirth: string | null;
  playerImg: string | null;
  batting: PlayerBattingFormat[];
  bowling: PlayerBowlingFormat[];
  recentPerformancesSupported: boolean;
  note: string;
  error?: string;
  errorKind?: "rate_limit" | "auth_error" | "server_error" | "network_error" | "unknown";
  retryAfterSeconds?: number;
};

export type FavouritePlayerRecord = {
  playerId: string;
  playerName: string;
  country: string | null;
  role: string | null;
  playerImg: string | null;
  createdAt?: string;
};

export type ApiError = Error & { status?: number; code?: string };
