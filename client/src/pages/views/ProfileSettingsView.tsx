import { useState } from "react";
import {
  CheckCircle2,
  Database,
  LogOut,
  Pause,
  Play,
  Shield,
  Sparkles,
  Star,
  StepForward,
  Trophy,
  Wifi,
  WifiOff,
  XCircle,
} from "lucide-react";
import { ProviderBadge } from "@/components/krikbuzz/ProviderBadge";
import type { AppSettings, IntegrationsStatus, Leader, User } from "@/types/krikbuzz";

export function ProfileView({
  currentUser,
  leaders,
  favouritesCount,
  simulatorPaused,
  onControlSimulator,
  onOpenAuth,
  onSignOut,
  onToast,
}: {
  currentUser: User | null;
  leaders: Leader[];
  favouritesCount: number;
  simulatorPaused: boolean;
  onControlSimulator: (action: "pause" | "resume" | "step") => Promise<unknown>;
  onOpenAuth: () => void;
  onSignOut: () => void;
  onToast: (msg: string) => void;
}) {
  const [simBusy, setSimBusy] = useState(false);

  const myStanding = currentUser
    ? leaders.findIndex((l) => l.userId === currentUser.id)
    : -1;
  const myLeader = myStanding >= 0 ? leaders[myStanding] : null;

  async function runSim(action: "pause" | "resume" | "step") {
    setSimBusy(true);
    try {
      await onControlSimulator(action);
      onToast(
        action === "pause"
          ? "Demo simulator paused."
          : action === "resume"
            ? "Demo simulator resumed."
            : "Stepped one delivery.",
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setSimBusy(false);
    }
  }

  return (
    <div className="kb-page space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-white tracking-tight">Profile</h1>
        <p className="text-xs text-[#8b9ab0] mt-0.5">
          Manage your fan account, leaderboard stats, and admin match controls.
        </p>
      </div>

      {!currentUser ? (
        <div className="kb-card p-10 text-center max-w-xl">
          <div className="w-14 h-14 rounded-2xl bg-[#8df02a]/15 text-[#8df02a] mx-auto flex items-center justify-center mb-4">
            <Shield size={26} />
          </div>
          <h2 className="text-lg font-bold text-white">Sign in to your Krikbuzz account</h2>
          <p className="text-xs text-[#8b9ab0] mt-1.5 mb-5">
            Track your prediction points, join live moderated chat, and keep your favourite matches synced.
          </p>
          <button type="button" className="kb-btn-lime" onClick={onOpenAuth}>
            Sign In / Create Account
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="kb-card p-6 lg:col-span-7">
            <div className="flex items-center gap-4 flex-wrap">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#8df02a] to-[#3f8f10] text-[#0b1305] font-extrabold text-2xl flex items-center justify-center">
                {currentUser.name.slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-xl font-bold text-white">{currentUser.name}</h2>
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#8df02a]/15 text-[#8df02a]">
                    {currentUser.role}
                  </span>
                </div>
                <p className="text-xs text-[#8b9ab0] mt-0.5">{currentUser.email}</p>
              </div>
              <button type="button" className="kb-btn-ghost text-red-300 border-red-500/20 hover:bg-red-500/10" onClick={onSignOut}>
                <LogOut size={14} /> Sign Out
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 mt-6">
              <div className="rounded-xl bg-[#0b121b] border border-white/5 p-4 text-center">
                <Trophy size={16} className="text-[#facc15] mx-auto mb-1" />
                <div className="text-xl font-extrabold text-white tabular-nums">
                  {myLeader?.points ?? 0}
                </div>
                <div className="text-[11px] text-[#8b9ab0]">Points</div>
              </div>
              <div className="rounded-xl bg-[#0b121b] border border-white/5 p-4 text-center">
                <Sparkles size={16} className="text-[#8df02a] mx-auto mb-1" />
                <div className="text-xl font-extrabold text-white tabular-nums">
                  {myStanding >= 0 ? `#${myStanding + 1}` : "—"}
                </div>
                <div className="text-[11px] text-[#8b9ab0]">Rank</div>
              </div>
              <div className="rounded-xl bg-[#0b121b] border border-white/5 p-4 text-center">
                <Star size={16} className="text-[#38bdf8] mx-auto mb-1" />
                <div className="text-xl font-extrabold text-white tabular-nums">{favouritesCount}</div>
                <div className="text-[11px] text-[#8b9ab0]">Favourites</div>
              </div>
            </div>
          </div>

          {currentUser.role === "admin" && (
            <div className="kb-card p-6 lg:col-span-5">
              <h3 className="text-sm font-bold text-white mb-1">Admin Simulator Controls</h3>
              <p className="text-xs text-[#8b9ab0] mb-4">
                Control the live persisted `demo` match delivery engine.
              </p>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={simBusy}
                  onClick={() => void runSim(simulatorPaused ? "resume" : "pause")}
                  className="kb-btn-lime flex-1 justify-center"
                >
                  {simulatorPaused ? <Play size={15} /> : <Pause size={15} />}
                  <span>{simulatorPaused ? "Resume" : "Pause"}</span>
                </button>
                <button
                  type="button"
                  disabled={simBusy}
                  onClick={() => void runSim("step")}
                  className="kb-btn-ghost flex-1 justify-center"
                >
                  <StepForward size={15} />
                  <span>Step Ball</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function SettingsView({
  settings,
  onUpdateSetting,
  integrations,
  online,
}: {
  settings: AppSettings;
  onUpdateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void;
  integrations: IntegrationsStatus | null;
  online: boolean;
}) {
  const toggles: Array<{ key: keyof AppSettings; label: string; desc: string }> = [
    { key: "autoRefresh", label: "Auto-refresh analytics", desc: "Keep scorecard stats and charts synced every 6 seconds." },
    { key: "voiceInput", label: "Enable voice input", desc: "Show microphone button in AI Match Assistant when browser supports speech." },
    { key: "soundCommentary", label: "Commentary audio cues", desc: "Prefer audio playback controls for match updates." },
    { key: "compactScores", label: "Compact score tables", desc: "Tighter density for tables on laptop and mobile screens." },
  ];

  const statusRows = [
    { label: "Data Mode", ok: !integrations?.demoMode, detail: integrations?.demoMode ? "Demo Mode Enabled (USE_DEMO_DATA=true)" : "Live API Providers Only (USE_DEMO_DATA=false)" },
    { label: "MySQL Live Database", ok: Boolean(integrations?.database), detail: "Stores user accounts, chat, predictions & preferences" },
    { label: "Live Demo Match Engine", ok: Boolean(integrations?.demoSimulator), detail: integrations?.demoSimulator ? "Active (2.5s simulator)" : "Disabled (USE_DEMO_DATA=false)" },
    { label: "CricketData Live API (Primary)", ok: Boolean(integrations?.cricketData), detail: integrations?.cricketData ? (integrations?.activeProvider === "cricketdata" ? "Active primary source" : "Configured (standby / recovering)") : "Add CRICKETDATA_API_KEY in .env" },
    { label: "SportScore API (Backup)", ok: Boolean(integrations?.sportScore), detail: integrations?.sportScore ? (integrations?.activeProvider === "sportscore" ? "Active backup source — Powered by SportScore (sportscore.com)" : "Ready — called only if CricketData fails or is rate-limited") : "Disabled (ENABLE_SPORTSCORE_BACKUP=false)" },
    { label: "Gemini AI Assistant", ok: Boolean(integrations?.gemini), detail: integrations?.gemini ? `Active (${integrations.geminiModel})` : "Fallback Scorecard Fact Engine active — add GEMINI_API_KEY in .env" },
  ];

  return (
    <div className="kb-page space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-white tracking-tight">Settings</h1>
        <p className="text-xs text-[#8b9ab0] mt-0.5">
          Dashboard preferences and backend integration diagnostics.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="kb-card p-5 lg:col-span-7 space-y-1">
          <h2 className="text-sm font-bold text-white mb-3">Display & Experience</h2>
          {toggles.map((t) => (
            <label
              key={t.key}
              className="flex items-center justify-between gap-4 py-3 border-b border-white/[0.06] last:border-b-0 cursor-pointer"
            >
              <div>
                <div className="text-sm font-medium text-white">{t.label}</div>
                <div className="text-xs text-[#8b9ab0]">{t.desc}</div>
              </div>
              <input
                type="checkbox"
                checked={settings[t.key]}
                onChange={(e) => onUpdateSetting(t.key, e.target.checked)}
                className="w-4 h-4 accent-[#8df02a] cursor-pointer shrink-0"
              />
            </label>
          ))}
        </div>

        <div className="kb-card p-5 lg:col-span-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Database size={15} className="text-[#8df02a]" /> Backend Integrations
            </h2>
            <span className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase ${online ? "text-[#8df02a]" : "text-amber-300"}`}>
              {online ? <Wifi size={12} /> : <WifiOff size={12} />} {online ? "Online" : "Offline"}
            </span>
          </div>

          <div className="space-y-2.5">
            {statusRows.map((row) => (
              <div key={row.label} className="rounded-xl bg-[#0b121b] border border-white/5 p-3 flex items-start gap-2.5">
                {row.ok ? (
                  <CheckCircle2 size={16} className="text-[#8df02a] shrink-0 mt-0.5" />
                ) : (
                  <XCircle size={16} className="text-[#64748b] shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white">{row.label}</div>
                  <div className="text-[11px] text-[#8b9ab0] mt-0.5">{row.detail}</div>
                </div>
              </div>
            ))}
          </div>
          {integrations?.sportScore && (
            <div className="pt-1 flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] text-[#8b9ab0]">Backup provider attribution:</span>
              <ProviderBadge source="sportscore" attribution={integrations.sportScoreAttribution} compact />
            </div>
          )}
          <p className="text-[10px] text-[#64748b]">
            Secret keys are strictly server-side environment variables and are never sent to the browser.
          </p>
        </div>
      </div>
    </div>
  );
}
