import {
  BarChart3,
  Calendar,
  Home,
  Radio,
  Settings,
  Star,
  Trophy,
  User,
  UserRoundSearch,
  Users,
  X,
} from "lucide-react";
import type { NavKey } from "@/types/krikbuzz";

export const NAV_ITEMS: Array<{ key: NavKey; label: string; icon: typeof Home }> = [
  { key: "overview", label: "Overview", icon: Home },
  { key: "live", label: "Live Matches", icon: Radio },
  { key: "upcoming", label: "Upcoming", icon: Calendar },
  { key: "results", label: "Results", icon: Trophy },
  { key: "statistics", label: "Statistics", icon: BarChart3 },
  { key: "players", label: "Players", icon: UserRoundSearch },
  { key: "fan-lounge", label: "Fan Lounge", icon: Users },
  { key: "favourites", label: "Favourites", icon: Star },
  { key: "profile", label: "Profile", icon: User },
  { key: "settings", label: "Settings", icon: Settings },
];

export function KrikbuzzLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="kb-logo">
      <div className="kb-logo-k-box" aria-hidden="true">
        <span>K</span>
      </div>
      {!compact && (
        <div className="kb-logo-text">
          <div className="kb-logo-title">
            Krikbuzz <span>Live</span>
          </div>
          <div className="kb-logo-sub">Every ball. Every call.</div>
        </div>
      )}
    </div>
  );
}

export function Sidebar({
  active,
  onSelect,
  mobileOpen,
  onCloseMobile,
  liveCount,
  favouriteCount,
}: {
  active: NavKey;
  onSelect: (key: NavKey) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  liveCount: number;
  favouriteCount: number;
}) {
  return (
    <>
      {mobileOpen && (
        <div
          className="kb-sidebar-backdrop"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}
      <aside className={`kb-sidebar ${mobileOpen ? "is-open" : ""}`} aria-label="Primary navigation">
        <div className="kb-sidebar-top">
          <button
            type="button"
            className="kb-logo-btn"
            onClick={() => {
              onSelect("overview");
              onCloseMobile();
            }}
            aria-label="Krikbuzz Live home"
          >
            <KrikbuzzLogo />
          </button>
          <button
            type="button"
            className="kb-sidebar-close"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="kb-nav-list">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.key;
            return (
              <button
                key={item.key}
                type="button"
                className={`kb-nav-item ${isActive ? "is-active" : ""}`}
                aria-current={isActive ? "page" : undefined}
                onClick={() => {
                  onSelect(item.key);
                  onCloseMobile();
                }}
              >
                <span className="kb-nav-icon">
                  <Icon size={17} strokeWidth={2} />
                </span>
                <span className="kb-nav-label">{item.label}</span>
                {item.key === "live" && liveCount > 0 && (
                  <span className="kb-nav-live-pill">
                    <span className="kb-nav-live-dot" />
                    LIVE
                  </span>
                )}
                {item.key === "favourites" && favouriteCount > 0 && !isActive && (
                  <span className="kb-nav-badge">{favouriteCount}</span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Subtle framed batsman illustration card */}
        <div className="kb-sidebar-art-card" aria-hidden="true">
          <div className="kb-sidebar-art-inner">
            <svg viewBox="0 0 180 140" fill="none" className="w-full h-full">
              <defs>
                <radialGradient id="kbBatGlow" cx="50%" cy="78%" r="55%">
                  <stop offset="0%" stopColor="#22c55e" stopOpacity="0.35" />
                  <stop offset="100%" stopColor="#22c55e" stopOpacity="0" />
                </radialGradient>
                <linearGradient id="kbBatPlayer" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#86efac" stopOpacity="0.92" />
                  <stop offset="100%" stopColor="#16a34a" stopOpacity="0.72" />
                </linearGradient>
              </defs>
              <ellipse cx="90" cy="128" rx="64" ry="18" fill="url(#kbBatGlow)" />
              <path d="M110 58 L150 32 L156 41 L116 67 Z" fill="url(#kbBatPlayer)" />
              <path d="M104 64 L114 57 L117 61 L107 68 Z" fill="#4ade80" />
              <circle cx="86" cy="42" r="10" fill="url(#kbBatPlayer)" />
              <path d="M92 44 L100 42" stroke="#4ade80" strokeWidth="2.5" strokeLinecap="round" />
              <path d="M78 54 L95 54 L101 86 L76 86 Z" fill="url(#kbBatPlayer)" />
              <path d="M91 57 L109 64" stroke="url(#kbBatPlayer)" strokeWidth="7" strokeLinecap="round" />
              <path d="M79 59 L100 67" stroke="url(#kbBatPlayer)" strokeWidth="6" strokeLinecap="round" />
              <path d="M82 86 L68 111 L56 125" stroke="url(#kbBatPlayer)" strokeWidth="8.5" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M95 86 L104 109 L112 125" stroke="url(#kbBatPlayer)" strokeWidth="8.5" strokeLinecap="round" strokeLinejoin="round" />
              <line x1="26" y1="127" x2="154" y2="127" stroke="#22c55e" strokeOpacity="0.4" strokeWidth="1.5" />
            </svg>
          </div>
          <div className="text-center text-[10px] font-medium tracking-wide text-[#64748b] mt-1">
            Every ball. Every call.
          </div>
        </div>
      </aside>
    </>
  );
}
