import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TOKEN_KEY, krikbuzzApi } from "@/services/krikbuzzApi";
import type {
  ApiError,
  AppSettings,
  Ball,
  ChatMessage,
  CricketDataPayload,
  IntegrationsStatus,
  Leader,
  Match,
  MatchAnalytics,
  User,
} from "@/types/krikbuzz";

const USER_KEY = "krikbuzz.user";
const CURSOR_KEY = "krikbuzz.demo.cursor";
const OFFLINE_MATCH_KEY = "krikbuzz.offline.match";
const OFFLINE_BALLS_KEY = "krikbuzz.offline.balls";
const FAVS_KEY = "krikbuzz.favourites";
const SETTINGS_KEY = "krikbuzz.settings";

const DEFAULT_SETTINGS: AppSettings = {
  autoRefresh: true,
  soundCommentary: false,
  voiceInput: true,
  compactScores: false,
};

function safeJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function readCursor() {
  try {
    return Number(localStorage.getItem(CURSOR_KEY) || 0) || 0;
  } catch {
    return 0;
  }
}

export function useKrikbuzzStore() {
  const [match, setMatch] = useState<Match | null>(null);
  const [balls, setBalls] = useState<Ball[]>([]);
  const [analytics, setAnalytics] = useState<MatchAnalytics | null>(null);
  const [allTimeAnalytics, setAllTimeAnalytics] = useState<MatchAnalytics | null>(null);
  const [cricketData, setCricketData] = useState<CricketDataPayload | null>(null);
  const [cricketDataLoading, setCricketDataLoading] = useState(false);
  const [integrations, setIntegrations] = useState<IntegrationsStatus | null>(null);
  const [connection, setConnection] = useState<"connecting" | "live" | "reconnecting" | "offline">("connecting");
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  const [currentUser, setCurrentUser] = useState<User | null>(() => safeJson<User | null>(USER_KEY, null));
  const [leaders, setLeaders] = useState<Leader[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [favourites, setFavourites] = useState<string[]>(() => safeJson<string[]>(FAVS_KEY, []));
  const [settings, setSettings] = useState<AppSettings>(() => ({
    ...DEFAULT_SETTINGS,
    ...safeJson<Partial<AppSettings>>(SETTINGS_KEY, {}),
  }));
  const [simulatorPaused, setSimulatorPaused] = useState(false);
  const [latestCommentary, setLatestCommentary] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const demoMode = Boolean(integrations?.demoMode);

  const lastSeq = useRef(readCursor());
  const socketRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fallbackTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const applyBall = useCallback((ball: Ball) => {
    if (!Number.isSafeInteger(ball.seq) || ball.seq <= 0) return;
    setBalls((current) => {
      if (current.some((item) => item.seq === ball.seq)) return current;
      return [...current, ball].sort((a, b) => a.seq - b.seq).slice(-200);
    });
    if (ball.seq > lastSeq.current) {
      lastSeq.current = ball.seq;
      try {
        localStorage.setItem(CURSOR_KEY, String(ball.seq));
      } catch {
        /* ignore */
      }
    }
    if (ball.commentary) setLatestCommentary(ball.commentary);
  }, []);

  const clearAuth = useCallback(() => {
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    } catch {
      /* ignore */
    }
    setCurrentUser(null);
  }, []);

  const refreshMatch = useCallback(async () => {
    try {
      const list = await krikbuzzApi.getMatches();
      const demo = list.find((m) => m.id === "demo");
      if (demo) setMatch(demo);
    } catch (err) {
      if ((err as ApiError).status === 401) clearAuth();
      if (!navigator.onLine) setConnection("offline");
    }
  }, [clearAuth]);

  const refreshAnalytics = useCallback(async (cycle?: number) => {
    try {
      const [currentRes, allRes] = await Promise.all([
        krikbuzzApi.getAnalytics("demo", cycle ?? undefined),
        krikbuzzApi.getAnalytics("demo", "all"),
      ]);
      setAnalytics(currentRes);
      setAllTimeAnalytics(allRes);
    } catch {
      /* offline or transient */
    }
  }, []);

  const refreshCricketData = useCallback(async (force = false) => {
    setCricketDataLoading(true);
    try {
      const data = await krikbuzzApi.getCricketDataMatches(force);
      setCricketData(data);
    } catch {
      /* keep prior state */
    } finally {
      setCricketDataLoading(false);
    }
  }, []);

  const refreshLeaderboard = useCallback(async () => {
    try {
      setLeaders(await krikbuzzApi.getLeaderboard("demo"));
    } catch {
      /* ignore */
    }
  }, []);

  const refreshChat = useCallback(async () => {
    try {
      const res = await krikbuzzApi.getChat("demo");
      setChatMessages(res.messages);
    } catch {
      /* ignore */
    }
  }, []);

  const refreshAll = useCallback(async () => {
    setRefreshing(true);
    try {
      const tasks: Array<Promise<unknown>> = [
        refreshLeaderboard(),
        refreshCricketData(true),
      ];
      if (demoMode) {
        tasks.push(
          refreshMatch(),
          krikbuzzApi.getBallsSince("demo", lastSeq.current).then((res) => {
            for (const b of res.balls) applyBall(b);
          }),
          refreshAnalytics(),
        );
      }
      await Promise.allSettled(tasks);
    } finally {
      setRefreshing(false);
    }
  }, [applyBall, demoMode, refreshAnalytics, refreshCricketData, refreshLeaderboard, refreshMatch]);

  // Initial load: always fetch integrations, official CricketData, leaderboard, and chat
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const status = await krikbuzzApi.getIntegrationsStatus();
        if (cancelled) return;
        setIntegrations(status);
        if (status.demoMode) {
          const cachedMatch = safeJson<Match | null>(OFFLINE_MATCH_KEY, null);
          const cachedBalls = safeJson<Ball[]>(OFFLINE_BALLS_KEY, []).filter((b) => Number.isSafeInteger(b.seq)).slice(-200);
          if (cachedMatch) setMatch(cachedMatch);
          if (cachedBalls.length) setBalls(cachedBalls);
        }
      } catch {
        /* backend initializing */
      }
      await Promise.allSettled([
        refreshCricketData(false),
        refreshLeaderboard(),
        refreshChat(),
      ]);
    })();

    const onOnline = () => {
      setOnline(true);
      void refreshCricketData(false);
    };
    const onOffline = () => {
      setOnline(false);
      setConnection("offline");
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    return () => {
      cancelled = true;
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [refreshChat, refreshCricketData, refreshLeaderboard]);

  // Connect demo simulator WebSocket ONLY when USE_DEMO_DATA=true
  useEffect(() => {
    if (!demoMode) {
      setMatch(null);
      setBalls([]);
      setAnalytics(null);
      setAllTimeAnalytics(null);
      setConnection(online ? "live" : "offline");
      return;
    }

    let stopped = false;
    let delay = 900;
    let polling = false;

    const connect = () => {
      if (stopped || !navigator.onLine) {
        setConnection("offline");
        return;
      }
      setConnection(lastSeq.current ? "reconnecting" : "connecting");
      const scheme = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${scheme}//${window.location.host}/ws?matchId=demo&since=${lastSeq.current}`);
      socketRef.current = ws;
      ws.onopen = () => {
        delay = 900;
        setConnection("live");
      };
      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(String(event.data));
          if (payload.type === "ball") applyBall(payload as Ball);
          if (payload.type === "commentary" && typeof payload.seq === "number") {
            setBalls((items) =>
              items.map((b) => (b.seq === payload.seq ? { ...b, commentary: payload.commentary } : b)),
            );
            setLatestCommentary(String(payload.commentary || ""));
          }
          if (payload.type === "match" && payload.match?.id === "demo") {
            setMatch(payload.match as Match);
          }
          if (payload.type === "chat" && payload.message?.id) {
            const incoming = payload.message as ChatMessage;
            setChatMessages((items) =>
              items.some((m) => m.id === incoming.id) ? items : [...items, incoming].slice(-100),
            );
          }
        } catch {
          /* ignore malformed frame */
        }
      };
      ws.onclose = () => {
        if (stopped) return;
        setConnection(navigator.onLine ? "reconnecting" : "offline");
        reconnectTimer.current = setTimeout(connect, delay);
        delay = Math.min(10_000, Math.round(delay * 1.7));
      };
      ws.onerror = () => ws.close();
    };

    void Promise.allSettled([
      refreshMatch(),
      krikbuzzApi.getBallsSince("demo", lastSeq.current).then((res) => {
        for (const b of res.balls) applyBall(b);
      }),
      refreshAnalytics(),
    ]).finally(() => {
      if (!stopped) connect();
    });

    fallbackTimer.current = setInterval(() => {
      if (polling || socketRef.current?.readyState === WebSocket.OPEN || !navigator.onLine) return;
      polling = true;
      void refreshMatch()
        .then(() => krikbuzzApi.getBallsSince("demo", lastSeq.current))
        .then((res) => {
          for (const b of res.balls) applyBall(b);
        })
        .catch(() => undefined)
        .finally(() => {
          polling = false;
        });
    }, 3500);

    return () => {
      stopped = true;
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
      if (fallbackTimer.current) clearInterval(fallbackTimer.current);
      socketRef.current?.close();
    };
  }, [applyBall, demoMode, online, refreshAnalytics, refreshMatch]);

  // Keep demo analytics synced only when demoMode is enabled
  useEffect(() => {
    if (!demoMode || !settings.autoRefresh || !online) return;
    const id = setInterval(() => {
      void refreshAnalytics();
    }, 6_000);
    return () => clearInterval(id);
  }, [demoMode, online, refreshAnalytics, settings.autoRefresh]);

  useEffect(() => {
    try {
      if (match) localStorage.setItem(OFFLINE_MATCH_KEY, JSON.stringify(match));
    } catch {
      /* ignore */
    }
  }, [match]);

  useEffect(() => {
    try {
      localStorage.setItem(OFFLINE_BALLS_KEY, JSON.stringify(balls.slice(-200)));
    } catch {
      /* ignore */
    }
  }, [balls]);

  useEffect(() => {
    try {
      localStorage.setItem(FAVS_KEY, JSON.stringify(favourites));
    } catch {
      /* ignore */
    }
  }, [favourites]);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      /* ignore */
    }
  }, [settings]);

  const toggleFavourite = useCallback((matchId: string) => {
    setFavourites((prev) => (prev.includes(matchId) ? prev.filter((id) => id !== matchId) : [...prev, matchId]));
  }, []);

  const updateSetting = useCallback(<K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  }, []);

  const setAuthSession = useCallback((token: string, user: User) => {
    try {
      localStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(USER_KEY, JSON.stringify(user));
    } catch {
      /* ignore */
    }
    setCurrentUser(user);
  }, []);

  const controlSimulator = useCallback(async (action: "pause" | "resume" | "step") => {
    const res = await krikbuzzApi.controlSimulator(action);
    if (typeof res.paused === "boolean") setSimulatorPaused(res.paused);
    await Promise.allSettled([refreshMatch(), refreshAnalytics()]);
    return res;
  }, [refreshAnalytics, refreshMatch]);

  const liveBalls = useMemo(
    () => balls.filter((b) => !match || (b.cycle === match.cycle && b.innings === match.innings)),
    [balls, match],
  );

  const counts = useMemo(() => {
    const extLive = (cricketData?.live || []).filter((m) => m.state === "live").length;
    const extUpcoming = (cricketData?.upcoming || []).filter((m) => m.state === "upcoming").length;
    const extCompleted = (cricketData?.completed || []).filter((m) => m.state === "completed").length;
    // Always use verified provider counts when demoMode is false (never inflate with demo data)
    if (!demoMode || cricketData?.configured) {
      return {
        live: extLive,
        upcoming: extUpcoming,
        completed: extCompleted,
        total: extLive + extUpcoming + extCompleted,
      };
    }
    const liveDemoCount = match?.status === "live" ? 1 : 0;
    const completedDemoCount = (analytics?.cycleHistory || []).filter((c) => c.status === "finished").length;
    return {
      live: liveDemoCount,
      upcoming: 0,
      completed: completedDemoCount,
      total: liveDemoCount + completedDemoCount,
    };
  }, [analytics?.cycleHistory, cricketData, demoMode, match?.status]);

  return {
    demoMode,
    match,
    balls,
    liveBalls,
    analytics,
    allTimeAnalytics,
    cricketData,
    cricketDataLoading,
    integrations,
    connection,
    online,
    currentUser,
    leaders,
    chatMessages,
    setChatMessages,
    favourites,
    toggleFavourite,
    settings,
    updateSetting,
    simulatorPaused,
    controlSimulator,
    latestCommentary,
    refreshing,
    refreshAll,
    refreshAnalytics,
    refreshCricketData,
    refreshLeaderboard,
    refreshChat,
    setAuthSession,
    clearAuth,
    counts,
  };
}
