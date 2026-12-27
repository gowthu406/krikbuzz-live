import { useEffect, useRef, useState } from "react";
import {
  Bot,
  Copy,
  Headphones,
  LoaderCircle,
  Mic,
  MicOff,
  Send,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { createAssistantMessage, krikbuzzApi } from "@/services/krikbuzzApi";
import type { AiConversationItem, AiMatchOption, ExternalMatch, IntegrationsStatus, Match } from "@/types/krikbuzz";

const SUGGESTED_QUESTIONS = [
  "Who is performing better in this match?",
  "Give me the match summary.",
  "What is the current run rate?",
  "Analyse the player's performance.",
  "What are the chances of winning?",
];

export function AiAssistantView({
  match,
  externalMatch,
  integrations,
  voiceEnabled,
  onToast,
  compact = false,
}: {
  match: Match | null;
  externalMatch?: ExternalMatch | null;
  integrations: IntegrationsStatus | null;
  voiceEnabled: boolean;
  onToast: (msg: string) => void;
  compact?: boolean;
}) {
  const [messages, setMessages] = useState<AiConversationItem[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [overrideMatch, setOverrideMatch] = useState<AiMatchOption | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const activeContextId = overrideMatch?.id || externalMatch?.id || null;
  const activeContextLabel = overrideMatch
    ? overrideMatch.shortTitle
    : externalMatch
      ? externalMatch.name.split(",")[0].trim()
      : match
        ? `${match.homeTeam} vs ${match.awayTeam} (Demo)`
        : null;
  const activeContextKey = overrideMatch
    ? `ovr:${overrideMatch.id}`
    : externalMatch
      ? `ext:${externalMatch.id}`
      : match
        ? `demo:${match.id}`
        : "none";
  const lastContextKey = useRef<string>("");

  // Clear local override when user explicitly navigates to a different page match
  useEffect(() => {
    setOverrideMatch(null);
  }, [externalMatch?.id]);

  // Refresh greeting context whenever the user selects a different match
  useEffect(() => {
    if (lastContextKey.current === activeContextKey) return;
    lastContextKey.current = activeContextKey;
    // Do not wipe conversation history when the user picks a search result inside the chat
    if (overrideMatch) return;

    if (externalMatch) {
      const scoreParts = (externalMatch.teamSummaries || []).map((t) =>
        t.score ? `${t.name}: ${t.score.r}/${t.score.w} (${t.score.oversFormatted} ov)` : `${t.name}: Yet to bat`,
      );
      const chaseLine = externalMatch.chase
        ? `${externalMatch.chase.chasingTeam} need ${externalMatch.chase.runsRemaining} runs in ${externalMatch.chase.oversRemaining} ov (Target ${externalMatch.chase.targetRuns}, RRR ${externalMatch.chase.requiredRunRate?.toFixed(2)}).`
        : externalMatch.statusText || externalMatch.state.toUpperCase();
      setMessages([
        {
          id: `welcome-${externalMatch.id}`,
          role: "assistant",
          headline: `Ready to analyse ${externalMatch.name.split(",")[0].trim()}.`,
          bullets: [
            ...(scoreParts.length ? [scoreParts.join(" · ")] : []),
            chaseLine,
            integrations?.gemini
              ? `Connected to Google Gemini (${integrations.geminiModel || "gemini-3.5-flash-lite"}) grounded strictly on this match.`
              : "Running grounded Scorecard Fact Engine for this match.",
          ],
          text: `${externalMatch.name} — ${chaseLine}`,
          provider: integrations?.gemini ? "gemini" : "scorecard-facts",
          timestamp: new Date().toISOString(),
        },
      ]);
      return;
    }

    if (match) {
      setMessages([
        {
          id: "welcome-demo",
          role: "assistant",
          headline: `Ready to analyse ${match.homeTeam} vs ${match.awayTeam} (Demo).`,
          bullets: [
            `Current live score: ${match.homeAbbr} ${match.runs}/${match.wickets} after ${match.overs} overs (CRR ${match.runRate.toFixed(2)}).`,
            `At the crease: ${match.striker}* and ${match.nonStriker}; bowling: ${match.bowler}.`,
          ],
          text: `Ready to analyse ${match.homeTeam} vs ${match.awayTeam}.`,
          provider: integrations?.gemini ? "gemini" : "scorecard-facts",
          timestamp: new Date().toISOString(),
        },
      ]);
      return;
    }

    setMessages([
      {
        id: "welcome-none",
        role: "assistant",
        headline: "No match selected yet.",
        bullets: [
          "Open a live or completed match from Overview, Live Matches, or Results so I can answer using that match's real API data.",
          "I will never use unrelated match data as a fallback.",
        ],
        text: "Select a match to start analysing live data.",
        provider: "scorecard-facts",
        timestamp: new Date().toISOString(),
      },
    ]);
  }, [activeContextKey, externalMatch, integrations?.gemini, integrations?.geminiModel, match]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, busy]);

  async function sendQuestion(rawQuestion = input) {
    const q = rawQuestion.trim();
    if (q.length < 2 || busy) return;
    setInput("");
    const userItem: AiConversationItem = {
      id: `user-${Date.now()}`,
      role: "user",
      headline: q,
      text: q,
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userItem]);

    setBusy(true);
    try {
      const res =
        match && !activeContextId
          ? await krikbuzzApi.aiChat("demo", q)
          : await krikbuzzApi.externalAiChat(activeContextId, q);
      if (!res || (!res.headline && !res.answer)) {
        throw new Error("The backend did not return a valid AI response. Restart Terminal 2 and retry.");
      }
      setMessages((prev) => [...prev, createAssistantMessage(res)]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          headline: "Could not reach the match assistant.",
          bullets: [err instanceof Error ? err.message : "Please try again in a moment."],
          text: "Assistant unavailable",
          provider: "scorecard-facts",
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  function startVoice() {
    type Rec = {
      lang: string;
      interimResults: boolean;
      onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      onerror: (() => void) | null;
      onend: (() => void) | null;
      start: () => void;
    };
    type Win = Window & { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
    const Speech = (window as Win).SpeechRecognition || (window as Win).webkitSpeechRecognition;
    if (!Speech) {
      onToast("Voice input isn’t supported in this browser.");
      return;
    }
    const rec = new Speech();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.onresult = (e) => {
      const spoken = e.results[0]?.[0]?.transcript?.trim();
      if (spoken) void sendQuestion(spoken);
    };
    rec.onerror = () => onToast("Could not hear clearly. Try typing your question.");
    rec.onend = () => setListening(false);
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  }

  function speakText(item: AiConversationItem) {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(item.text || item.headline));
  }

  function copyItem(item: AiConversationItem) {
    const content = [item.headline, ...(item.bullets || []).map((b) => `• ${b}`)].join("\n");
    void navigator.clipboard.writeText(content).then(() => onToast("Copied AI response."));
  }

  function setFeedback(id: string, vote: "up" | "down") {
    setMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, feedback: m.feedback === vote ? null : vote } : m)),
    );
  }

  const fmtTime = (iso: string) => {
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return "";
      return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    } catch {
      return "";
    }
  };

  return (
    <div className={compact ? "kb-ai-drawer-inner" : "kb-page kb-ai-layout"}>
      {/* Header matching Panel 3 */}
      <div className="flex items-start justify-between gap-3 flex-wrap mb-3">
        <div>
          <h1 className={`${compact ? "text-lg" : "text-2xl"} font-bold text-white tracking-tight flex items-center gap-2`}>
            AI Match Assistant <Sparkles size={compact ? 17 : 20} className="text-[#facc15]" />
          </h1>
          <p className="text-xs text-[#8b9ab0] mt-0.5 flex items-center gap-2 flex-wrap">
            <span>
              {activeContextLabel
                ? `Match context: ${activeContextLabel}`
                : "Ask about any live, upcoming, or completed match."}
            </span>
            {overrideMatch && externalMatch && (
              <button
                type="button"
                className="text-[#8df02a] hover:underline font-semibold"
                onClick={() => setOverrideMatch(null)}
              >
                Reset
              </button>
            )}
          </p>
        </div>
        <span
          className={`text-[10px] font-semibold px-2.5 py-1 rounded-full border ${
            integrations?.gemini
              ? "border-[#8df02a]/40 bg-[#8df02a]/10 text-[#8df02a]"
              : "border-sky-400/30 bg-sky-400/10 text-sky-300"
          }`}
        >
          {integrations?.gemini ? `Gemini Connected` : "Scorecard Fact Engine"}
        </span>
      </div>

      {/* Chat Thread */}
      <div className="kb-ai-thread">
        {messages.map((item) =>
          item.role === "user" ? (
            <div key={item.id} className="flex flex-col items-end">
              <div className="kb-ai-user-bubble">{item.text}</div>
              <span className="text-[10px] text-[#64748b] mt-1 mr-1">{fmtTime(item.timestamp)}</span>
            </div>
          ) : (
            <div key={item.id} className="flex items-start gap-3">
              <div className="kb-ai-bot-avatar" aria-hidden="true">
                <Bot size={20} />
              </div>
              <div className="kb-ai-bot-bubble">
                <div className="text-sm font-medium text-white mb-2">{item.headline}</div>
                {item.bullets && item.bullets.length > 0 && (
                  <ul className="space-y-1.5 text-xs sm:text-[13px] text-[#cbd5e1] list-disc pl-4">
                    {item.bullets.map((b, idx) => (
                      <li key={idx}>{b}</li>
                    ))}
                  </ul>
                )}
                {item.matchedMatches && item.matchedMatches.length > 0 && (
                  <div className="mt-3 space-y-2">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#8b9ab0]">
                      Select a match for follow-up questions:
                    </div>
                    {item.matchedMatches.map((m) => {
                      const isSelected = activeContextId === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setOverrideMatch(m);
                            onToast(`Switched AI context to ${m.shortTitle}`);
                          }}
                          className={`w-full text-left rounded-xl border p-2.5 transition-colors ${
                            isSelected
                              ? "border-[#8df02a] bg-[#8df02a]/10"
                              : "border-white/10 bg-[#0b121b] hover:border-[#8df02a]/45"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <strong className="text-xs text-white truncate">{m.shortTitle}</strong>
                            <span
                              className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full shrink-0 ${
                                m.state === "live"
                                  ? "bg-red-500/20 text-red-300"
                                  : m.state === "upcoming"
                                    ? "bg-purple-500/20 text-purple-300"
                                    : "bg-white/10 text-[#cbd5e1]"
                              }`}
                            >
                              {m.state}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#8b9ab0] mt-0.5 truncate">
                            {m.matchType} · {m.venue}
                          </div>
                          <div className="text-[11px] text-[#8df02a] mt-0.5 truncate">
                            {m.state === "upcoming" ? m.date || m.statusText : m.scoreLine || m.statusText}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
                <div className="mt-3 pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2 text-[10px] text-[#64748b]">
                  <span>
                    {fmtTime(item.timestamp)} ·{" "}
                    {item.provider === "gemini" ? "Gemini AI" : "Verified scorecard facts"}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      className={`p-1 rounded hover:bg-white/5 ${item.feedback === "up" ? "text-[#8df02a]" : "text-[#8b9ab0]"}`}
                      onClick={() => setFeedback(item.id, "up")}
                      aria-label="Helpful"
                    >
                      <ThumbsUp size={13} />
                    </button>
                    <button
                      type="button"
                      className={`p-1 rounded hover:bg-white/5 ${item.feedback === "down" ? "text-red-400" : "text-[#8b9ab0]"}`}
                      onClick={() => setFeedback(item.id, "down")}
                      aria-label="Not helpful"
                    >
                      <ThumbsDown size={13} />
                    </button>
                    <button
                      type="button"
                      className="p-1 rounded hover:bg-white/5 text-[#8b9ab0] hover:text-white"
                      onClick={() => copyItem(item)}
                      aria-label="Copy answer"
                    >
                      <Copy size={13} />
                    </button>
                    <button
                      type="button"
                      className="p-1 rounded hover:bg-white/5 text-[#8b9ab0] hover:text-white"
                      onClick={() => speakText(item)}
                      aria-label="Read answer aloud"
                    >
                      <Headphones size={13} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ),
        )}

        {busy && (
          <div className="flex items-center gap-3">
            <div className="kb-ai-bot-avatar">
              <Bot size={20} />
            </div>
            <div className="kb-ai-bot-bubble flex items-center gap-2 text-xs text-[#8df02a]">
              <LoaderCircle size={15} className="animate-spin" />
              <span>Analysing live scorecard…</span>
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Suggested Question Chips */}
      <div className="flex flex-wrap gap-2 mt-4">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={busy}
            onClick={() => void sendQuestion(q)}
            className="kb-suggest-chip"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Composer */}
      <form
        className="kb-ai-composer"
        onSubmit={(e) => {
          e.preventDefault();
          void sendQuestion();
        }}
      >
        <input
          type="text"
          value={input}
          maxLength={500}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask anything about the match..."
          aria-label="Ask anything about the match"
        />
        {voiceEnabled && (
          <button
            type="button"
            onClick={startVoice}
            className={`kb-icon-circle ${listening ? "text-[#8df02a] border-[#8df02a]" : ""}`}
            aria-label={listening ? "Listening" : "Ask by voice"}
            title="Ask by voice"
          >
            {listening ? <MicOff size={16} /> : <Mic size={16} />}
          </button>
        )}
        <button
          type="submit"
          disabled={busy || input.trim().length < 2}
          className="kb-ai-send-btn"
          aria-label="Send question"
        >
          {busy ? <LoaderCircle size={17} className="animate-spin" /> : <Send size={17} />}
        </button>
      </form>
    </div>
  );
}
