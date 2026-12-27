import { useEffect, useRef, useState } from "react";
import {
  Check,
  Crown,
  LoaderCircle,
  MessageCircle,
  Radio,
  Send,
  ShieldCheck,
  Trophy,
} from "lucide-react";
import { krikbuzzApi } from "@/services/krikbuzzApi";
import type { ApiError, ChatMessage, Leader, Match, User } from "@/types/krikbuzz";

const BUCKETS = ["0-5", "6-10", "11+"] as const;

export function FanLoungeView({
  match,
  leaders,
  chatMessages,
  setChatMessages,
  currentUser,
  onOpenAuth,
  onRefreshLeaderboard,
  onToast,
}: {
  match: Match | null;
  leaders: Leader[];
  chatMessages: ChatMessage[];
  setChatMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  currentUser: User | null;
  onOpenAuth: () => void;
  onRefreshLeaderboard: () => void;
  onToast: (msg: string) => void;
}) {
  const activeOver = match ? (match.currentOverStarted ? match.currentOver + 1 : match.currentOver) : 1;
  const [selected, setSelected] = useState<(typeof BUCKETS)[number] | null>(null);
  const [locked, setLocked] = useState(false);
  const [predBusy, setPredBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSelected(null);
    setLocked(false);
    if (!currentUser || !match) return;
    void krikbuzzApi
      .getMyPrediction("demo", match.innings, activeOver)
      .then((res) => {
        if (res.prediction) {
          setSelected(res.prediction.bucket as (typeof BUCKETS)[number]);
          setLocked(true);
        }
      })
      .catch(() => undefined);
  }, [activeOver, currentUser, match?.cycle, match?.innings]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [chatMessages.length]);

  async function lockPrediction() {
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    if (!selected || !match || locked || predBusy) return;
    setPredBusy(true);
    try {
      await krikbuzzApi.placePrediction("demo", {
        innings: match.innings,
        over: activeOver,
        bucket: selected,
      });
      setLocked(true);
      onToast(`Call locked: ${selected} runs in over ${activeOver}.`);
      onRefreshLeaderboard();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not lock call.");
    } finally {
      setPredBusy(false);
    }
  }

  async function sendChat(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    const text = draft.trim();
    if (!text || chatBusy) return;
    setChatBusy(true);
    try {
      const res = await krikbuzzApi.postChat("demo", text);
      setChatMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message].slice(-100),
      );
      setDraft("");
    } catch (err) {
      const failure = err as ApiError;
      onToast(
        failure.status === 429
          ? "Rate limit active — wait a few seconds."
          : failure.status === 422
            ? "Message blocked by moderation."
            : failure.message,
      );
    } finally {
      setChatBusy(false);
    }
  }

  const timeAgo = (iso: string) => {
    const secs = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
    if (secs < 10) return "just now";
    if (secs < 60) return `${secs}s ago`;
    return `${Math.floor(secs / 60)}m ago`;
  };

  return (
    <div className="kb-page space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-white tracking-tight">Fan Lounge</h1>
        <p className="text-xs text-[#8b9ab0] mt-0.5">
          Predict the next over, climb the leaderboard, and join moderated real-time chat.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Predictions + Leaderboard */}
        <div className="xl:col-span-6 space-y-4">
          <section className="kb-card p-5">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h2 className="text-base font-bold text-white">Predict Over {activeOver}</h2>
                <p className="text-xs text-[#8b9ab0] mt-0.5">
                  10 pts exact · 3 pts adjacent · locks at first ball
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase px-2.5 py-1 rounded-full bg-[#8df02a]/15 text-[#8df02a]">
                {locked ? <Check size={12} /> : <Radio size={12} />}
                {locked ? "Locked" : "Open"}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-3 mb-4">
              {BUCKETS.map((bucket, idx) => (
                <button
                  key={bucket}
                  type="button"
                  disabled={locked}
                  onClick={() => setSelected(bucket)}
                  className={`rounded-xl border p-4 text-left transition-all ${
                    selected === bucket
                      ? "bg-[#8df02a]/15 border-[#8df02a] text-white"
                      : "bg-[#0b121b] border-white/10 text-[#cbd5e1] hover:border-[#8df02a]/50"
                  } ${locked ? "opacity-75 cursor-not-allowed" : ""}`}
                >
                  <div className="text-[10px] text-[#8b9ab0] uppercase tracking-wider font-bold">
                    {idx === 0 ? "Quiet" : idx === 1 ? "Steady" : "Big Over"}
                  </div>
                  <div className="text-2xl font-extrabold mt-1 tabular-nums">{bucket}</div>
                  <div className="text-[10px] text-[#8df02a] mt-0.5">runs</div>
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={lockPrediction}
              disabled={locked || predBusy || (Boolean(currentUser) && !selected)}
              className="kb-btn-lime w-full justify-center py-2.5"
            >
              {predBusy ? (
                <LoaderCircle size={15} className="animate-spin" />
              ) : locked ? (
                <>
                  <Check size={15} /> Call Locked ({selected} runs)
                </>
              ) : currentUser ? (
                `Lock Call for Over ${activeOver}`
              ) : (
                "Sign In to Predict"
              )}
            </button>
          </section>

          <section className="kb-card p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Trophy size={16} className="text-[#facc15]" /> Fan Leaderboard
              </h2>
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#8b9ab0]">Top 25</span>
            </div>

            {leaders.length > 0 ? (
              <div className="divide-y divide-white/[0.06]">
                {leaders.slice(0, 8).map((l, idx) => (
                  <div
                    key={l.userId}
                    className={`py-2.5 flex items-center gap-3 text-xs ${
                      l.userId === currentUser?.id ? "text-[#8df02a]" : "text-[#cbd5e1]"
                    }`}
                  >
                    <span className="w-6 text-center font-bold">
                      {idx === 0 ? <Crown size={14} className="inline text-[#facc15]" /> : idx + 1}
                    </span>
                    <span className="kb-mini-avatar is-ind">{l.name.slice(0, 1).toUpperCase()}</span>
                    <span className="font-semibold text-white flex-1 truncate">
                      {l.name}
                      {l.userId === currentUser?.id && (
                        <span className="ml-2 text-[10px] text-[#8df02a]">YOU</span>
                      )}
                    </span>
                    <span className="text-[11px] text-[#8b9ab0]">{l.exact} exact</span>
                    <strong className="text-sm font-extrabold text-[#8df02a] tabular-nums w-14 text-right">
                      {l.points} pts
                    </strong>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-[#8b9ab0]">
                No scored predictions yet. Be the first fan on the board!
              </div>
            )}
          </section>
        </div>

        {/* Right: Moderated Live Chat */}
        <section className="xl:col-span-6 kb-card p-5 flex flex-col h-[540px]">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/[0.06]">
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <MessageCircle size={16} className="text-[#8df02a]" /> Live Fan Chat
              </h2>
              <p className="text-[11px] text-[#8b9ab0] flex items-center gap-1 mt-0.5">
                <ShieldCheck size={12} className="text-[#8df02a]" /> Moderated · 5 msgs / 10 sec
              </p>
            </div>
            <span className="kb-live-pill">
              <span className="kb-live-dot" /> REAL-TIME
            </span>
          </div>

          <div className="flex-1 overflow-y-auto py-3 space-y-3 pr-1">
            {chatMessages.length > 0 ? (
              chatMessages.map((msg) => {
                const own = msg.userId === currentUser?.id;
                return (
                  <div key={msg.id} className={`flex flex-col ${own ? "items-end" : "items-start"}`}>
                    <div className="flex items-center gap-2 text-[10px] text-[#64748b] mb-1 px-1">
                      <span className="font-semibold text-[#cbd5e1]">{msg.userName}</span>
                      <span>{timeAgo(msg.createdAt)}</span>
                    </div>
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed ${
                        own
                          ? "bg-[#8df02a] text-[#0b1305] font-medium rounded-br-sm"
                          : "bg-[#0b121b] border border-white/10 text-[#e2e8f0] rounded-bl-sm"
                      }`}
                    >
                      {msg.text}
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-xs text-[#8b9ab0]">
                <MessageCircle size={24} className="mb-2 text-[#8df02a]/70" />
                <span>Start the match conversation!</span>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {currentUser ? (
            <form onSubmit={sendChat} className="flex items-center gap-2 pt-3 border-t border-white/[0.06]">
              <input
                type="text"
                maxLength={280}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Share your call with the stands..."
                className="kb-input flex-1"
              />
              <button
                type="submit"
                disabled={chatBusy || !draft.trim()}
                className="kb-ai-send-btn"
                aria-label="Send message"
              >
                {chatBusy ? <LoaderCircle size={16} className="animate-spin" /> : <Send size={16} />}
              </button>
            </form>
          ) : (
            <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between gap-3">
              <span className="text-xs text-[#8b9ab0]">Sign in to join the live chat.</span>
              <button type="button" className="kb-btn-lime" onClick={onOpenAuth}>
                Sign In
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
