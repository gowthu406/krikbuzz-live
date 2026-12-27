import { useEffect, useMemo, useRef, useState } from "react";
import { Bell, Menu, Radio, RefreshCw, Search, Trophy, User, X } from "lucide-react";
import type { Ball, ExternalMatch, Match, NavKey, User as AuthUser } from "@/types/krikbuzz";

export function TopHeader({
  match,
  externalMatches,
  recentBalls,
  players,
  currentUser,
  searchQuery,
  onSearchChange,
  onNavigate,
  onSelectExternal,
  onOpenMenu,
  onOpenAuth,
  onRefresh,
  refreshing,
  connection,
}: {
  match: Match | null;
  externalMatches: ExternalMatch[];
  recentBalls: Ball[];
  players: string[];
  currentUser: AuthUser | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onNavigate: (key: NavKey) => void;
  onSelectExternal: (m: ExternalMatch) => void;
  onOpenMenu: () => void;
  onOpenAuth: () => void;
  onRefresh: () => void;
  refreshing: boolean;
  connection: "connecting" | "live" | "reconnecting" | "offline";
}) {
  const [searchFocused, setSearchFocused] = useState(false);
  const [showNotifs, setShowNotifs] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return { matches: [] as ExternalMatch[], hasDemo: false, players: [] as string[] };
    const hasDemo = Boolean(
      match &&
        `${match.homeTeam} ${match.awayTeam} ${match.homeAbbr} ${match.awayAbbr} ${match.striker} ${match.nonStriker} ${match.bowler}`
          .toLowerCase()
          .includes(q),
    );
    const matches = externalMatches
      .filter((m) => `${m.name} ${m.venue} ${m.teams.join(" ")} ${m.matchType}`.toLowerCase().includes(q))
      .slice(0, 4);
    const matchedPlayers = players.filter((p) => p.toLowerCase().includes(q)).slice(0, 4);
    return { matches, hasDemo, players: matchedPlayers };
  }, [externalMatches, match, players, searchQuery]);

  const showDropdown =
    searchFocused &&
    searchQuery.trim().length > 0 &&
    (searchResults.hasDemo || searchResults.matches.length > 0 || searchResults.players.length > 0);

  const alerts = useMemo(() => recentBalls.slice(-4).reverse(), [recentBalls]);

  return (
    <header className="kb-topbar">
      <div className="kb-topbar-left">
        <button
          type="button"
          className="kb-mobile-menu-btn"
          onClick={onOpenMenu}
          aria-label="Open navigation menu"
        >
          <Menu size={20} />
        </button>

        <div className="kb-search-wrap" ref={containerRef}>
          <Search size={16} className="kb-search-icon" />
          <input
            ref={inputRef}
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
            placeholder="Search teams, players, matches..."
            aria-label="Search matches, teams, players"
          />
          {!searchQuery && (
            <kbd className="kb-kbd-hint" aria-hidden="true">
              Ctrl + K
            </kbd>
          )}
          {searchQuery && (
            <button
              type="button"
              className="kb-search-clear"
              onClick={() => onSearchChange("")}
              aria-label="Clear search"
            >
              <X size={14} />
            </button>
          )}

          {showDropdown && (
            <div className="kb-search-dropdown" role="listbox">
              {searchResults.hasDemo && match && (
                <button
                  type="button"
                  className="kb-search-result"
                  onMouseDown={() => {
                    onNavigate("live");
                    setSearchFocused(false);
                  }}
                >
                  <Radio size={14} className="text-[#ef3b45]" />
                  <div>
                    <strong>
                      {match.homeAbbr} vs {match.awayAbbr}
                    </strong>
                    <span>
                      {match.runs}/{match.wickets} ({match.overs} ov) · Live Demo
                    </span>
                  </div>
                </button>
              )}
              {searchResults.matches.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="kb-search-result"
                  onMouseDown={() => {
                    onSelectExternal(m);
                    setSearchFocused(false);
                  }}
                >
                  <Trophy size={14} className="text-[#8df02a]" />
                  <div>
                    <strong>{m.name}</strong>
                    <span>
                      {m.matchType} · {m.venue}
                    </span>
                  </div>
                </button>
              ))}
              {searchResults.players.map((p) => (
                <button
                  key={p}
                  type="button"
                  className="kb-search-result"
                  onMouseDown={() => {
                    onNavigate("players");
                    setSearchFocused(false);
                  }}
                >
                  <User size={14} className="text-[#38bdf8]" />
                  <div>
                    <strong>{p}</strong>
                    <span>View player profile</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="kb-topbar-right">
        <button
          type="button"
          className="kb-icon-circle"
          onClick={onRefresh}
          title="Refresh match data"
          aria-label="Refresh match data"
        >
          <RefreshCw size={16} className={refreshing ? "animate-spin text-[#8df02a]" : ""} />
        </button>

        <div className="kb-notif-wrap">
          <button
            type="button"
            className="kb-icon-circle"
            onClick={() => setShowNotifs((v) => !v)}
            aria-label="Match notifications"
            title="Match notifications"
          >
            <Bell size={17} />
            {connection === "live" && alerts.length > 0 && <span className="kb-notif-dot" />}
          </button>

          {showNotifs && (
            <div className="kb-notif-popover">
              <div className="kb-notif-head">
                <span>Live Alerts</span>
                <button type="button" onClick={() => setShowNotifs(false)} aria-label="Close alerts">
                  <X size={14} />
                </button>
              </div>
              {alerts.length ? (
                alerts.map((b) => (
                  <button
                    key={b.seq}
                    type="button"
                    className="kb-notif-item"
                    onClick={() => {
                      setShowNotifs(false);
                      onNavigate("live");
                    }}
                  >
                    <span className={`kb-notif-tag ${b.isWicket ? "is-wicket" : b.totalRuns >= 4 ? "is-boundary" : ""}`}>
                      {b.isWicket ? "W" : b.extraType ? b.extraType.toUpperCase() : b.totalRuns}
                    </span>
                    <div>
                      <strong>
                        {b.over}.{b.ballNo} · {b.batter}
                      </strong>
                      <p>{b.commentary || `${b.totalRuns} run(s)`}</p>
                    </div>
                  </button>
                ))
              ) : (
                <div className="kb-notif-empty">No recent ball alerts yet.</div>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          className="kb-avatar-btn"
          onClick={() => (currentUser ? onNavigate("profile") : onOpenAuth())}
          title={currentUser ? `${currentUser.name} (${currentUser.role})` : "Sign in"}
          aria-label={currentUser ? "Open profile" : "Sign in"}
        >
          {currentUser ? (
            <span>{currentUser.name.slice(0, 1).toUpperCase()}</span>
          ) : (
            <User size={17} />
          )}
        </button>
      </div>
    </header>
  );
}
