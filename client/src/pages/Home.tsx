import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Sparkles, X } from "lucide-react";
import { AuthModal } from "@/components/krikbuzz/AuthModal";
import { Sidebar } from "@/components/krikbuzz/Sidebar";
import { TopHeader } from "@/components/krikbuzz/TopHeader";
import { useKrikbuzzStore } from "@/hooks/useKrikbuzzStore";
import { AiAssistantView } from "./views/AiAssistantView";
import { FanLoungeView } from "./views/FanLoungeView";
import { LiveMatchCentreView } from "./views/LiveMatchCentreView";
import { MatchesListView } from "./views/MatchesListView";
import { OverviewView, type MatchDeepTab } from "./views/OverviewView";
import { PlayerProfilesView } from "./views/PlayerProfilesView";
import { ProfileView, SettingsView } from "./views/ProfileSettingsView";
import { StatisticsView } from "./views/StatisticsView";
import type { ExternalMatch, NavKey } from "@/types/krikbuzz";

export default function Home() {
  const store = useKrikbuzzStore();
  const [activeNav, setActiveNav] = useState<NavKey>("overview");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [showAuth, setShowAuth] = useState(false);
  const [selectedExternal, setSelectedExternal] = useState<ExternalMatch | null>(null);
  const [viewingDemo, setViewingDemo] = useState(false);
  const [matchTab, setMatchTab] = useState<MatchDeepTab>("scorecard");
  const [aiOpen, setAiOpen] = useState(false);
  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const announce = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  const allExternalMatches = useMemo(
    () => [
      ...(store.cricketData?.live || []),
      ...(store.cricketData?.upcoming || []),
      ...(store.cricketData?.completed || []),
    ],
    [store.cricketData],
  );

  const playerNames = useMemo(() => {
    const names = new Set<string>();
    store.analytics?.squads.home.players.forEach((p) => names.add(p));
    store.analytics?.squads.away.players.forEach((p) => names.add(p));
    return Array.from(names);
  }, [store.analytics]);

  const navigate = useCallback((key: NavKey) => {
    setSelectedExternal(null);
    setViewingDemo(false);
    setActiveNav(key);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const openExternal = useCallback((m: ExternalMatch, initialTab: MatchDeepTab = "scorecard") => {
    setSelectedExternal(m);
    setViewingDemo(false);
    setMatchTab(initialTab);
    setActiveNav("live");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const openDemo = useCallback(() => {
    setSelectedExternal(null);
    setViewingDemo(true);
    setMatchTab("statistics");
    setActiveNav("live");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  return (
    <div className={`kb-shell ${store.settings.compactScores ? "kb-compact" : ""}`}>
      <Sidebar
        active={activeNav}
        onSelect={navigate}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        liveCount={store.counts.live}
        favouriteCount={store.favourites.length}
      />

      <div className="kb-main">
        <TopHeader
          match={store.match}
          externalMatches={allExternalMatches}
          recentBalls={store.liveBalls}
          players={playerNames}
          currentUser={store.currentUser}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onNavigate={navigate}
          onSelectExternal={openExternal}
          onOpenMenu={() => setMobileMenuOpen(true)}
          onOpenAuth={() => setShowAuth(true)}
          onRefresh={() => void store.refreshAll()}
          refreshing={store.refreshing}
          connection={store.connection}
        />

        <main className="kb-content">
          {activeNav === "overview" && (
            <OverviewView
              demoMode={store.demoMode}
              match={store.match}
              analytics={store.analytics}
              allTimeAnalytics={store.allTimeAnalytics}
              externalLive={store.cricketData?.live || []}
              cricketData={store.cricketData}
              counts={store.counts}
              playersCount={store.integrations?.playersCount ?? 0}
              onNavigate={navigate}
              onSelectExternal={openExternal}
            />
          )}

          {activeNav === "live" && !selectedExternal && !viewingDemo && (
            <MatchesListView
              mode="live"
              demoMode={store.demoMode}
              demoMatch={store.match}
              cycleHistory={store.analytics?.cycleHistory || []}
              cricketData={store.cricketData}
              loading={store.cricketDataLoading}
              favourites={store.favourites}
              searchQuery={searchQuery}
              onToggleFavourite={store.toggleFavourite}
              onOpenDemo={openDemo}
              onOpenExternal={openExternal}
              onRefresh={() => void store.refreshCricketData(true)}
            />
          )}

          {activeNav === "live" && (selectedExternal || viewingDemo) && (
            <LiveMatchCentreView
              demoMode={store.demoMode}
              match={store.match}
              balls={store.liveBalls}
              analytics={store.analytics}
              connection={store.connection}
              isFavourite={store.favourites.includes(selectedExternal ? selectedExternal.id : "demo")}
              onToggleFavourite={store.toggleFavourite}
              onBack={() => {
                setSelectedExternal(null);
                setViewingDemo(false);
              }}
              onRefresh={() => void store.refreshAll()}
              refreshing={store.refreshing}
              onToast={announce}
              selectedExternal={selectedExternal}
              onClearExternal={() => {
                setSelectedExternal(null);
                setViewingDemo(false);
              }}
              initialTab={matchTab}
            />
          )}

          {activeNav === "upcoming" && (
            <MatchesListView
              mode="upcoming"
              demoMode={store.demoMode}
              demoMatch={store.match}
              cycleHistory={store.analytics?.cycleHistory || []}
              cricketData={store.cricketData}
              loading={store.cricketDataLoading}
              favourites={store.favourites}
              searchQuery={searchQuery}
              onToggleFavourite={store.toggleFavourite}
              onOpenDemo={() => navigate("live")}
              onOpenExternal={openExternal}
              onRefresh={() => void store.refreshCricketData(true)}
            />
          )}

          {activeNav === "results" && (
            <MatchesListView
              mode="results"
              demoMode={store.demoMode}
              demoMatch={store.match}
              cycleHistory={store.analytics?.cycleHistory || []}
              cricketData={store.cricketData}
              loading={store.cricketDataLoading}
              favourites={store.favourites}
              searchQuery={searchQuery}
              onToggleFavourite={store.toggleFavourite}
              onOpenDemo={() => navigate("live")}
              onOpenExternal={openExternal}
              onRefresh={() => void store.refreshAll()}
            />
          )}

          {activeNav === "favourites" && (
            <MatchesListView
              mode="favourites"
              demoMode={store.demoMode}
              demoMatch={store.match}
              cycleHistory={store.analytics?.cycleHistory || []}
              cricketData={store.cricketData}
              loading={store.cricketDataLoading}
              favourites={store.favourites}
              searchQuery={searchQuery}
              onToggleFavourite={store.toggleFavourite}
              onOpenDemo={() => navigate("live")}
              onOpenExternal={openExternal}
              onRefresh={() => void store.refreshAll()}
            />
          )}

          {activeNav === "statistics" && (
            <StatisticsView
              demoMode={store.demoMode}
              currentAnalytics={store.analytics}
              allTimeAnalytics={store.allTimeAnalytics}
              cricketData={store.cricketData}
              onNavigate={navigate}
              onSelectExternal={openExternal}
            />
          )}

          {activeNav === "players" && (
            <PlayerProfilesView
              currentUser={store.currentUser}
              onToast={announce}
            />
          )}

          {activeNav === "ai" && (
            <AiAssistantView
              match={store.demoMode ? store.match : null}
              externalMatch={selectedExternal || store.cricketData?.live[0] || store.cricketData?.completed[0] || null}
              integrations={store.integrations}
              voiceEnabled={store.settings.voiceInput}
              onToast={announce}
            />
          )}

          {activeNav === "fan-lounge" && (
            <FanLoungeView
              match={store.match}
              leaders={store.leaders}
              chatMessages={store.chatMessages}
              setChatMessages={store.setChatMessages}
              currentUser={store.currentUser}
              onOpenAuth={() => setShowAuth(true)}
              onRefreshLeaderboard={() => void store.refreshLeaderboard()}
              onToast={announce}
            />
          )}

          {activeNav === "profile" && (
            <ProfileView
              currentUser={store.currentUser}
              leaders={store.leaders}
              favouritesCount={store.favourites.length}
              simulatorPaused={store.simulatorPaused}
              onControlSimulator={store.controlSimulator}
              onOpenAuth={() => setShowAuth(true)}
              onSignOut={() => {
                store.clearAuth();
                announce("Signed out.");
              }}
              onToast={announce}
            />
          )}

          {activeNav === "settings" && (
            <SettingsView
              settings={store.settings}
              onUpdateSetting={store.updateSetting}
              integrations={store.integrations}
              online={store.online}
            />
          )}
        </main>
      </div>

      {/* Floating AI Assistant Button (fixed bottom-right, available on every page) */}
      {!aiOpen && (
        <button
          type="button"
          className="kb-fab-ai"
          onClick={() => setAiOpen(true)}
          aria-label="Open AI Match Assistant"
          title="Open AI Match Assistant"
        >
          <Sparkles size={20} strokeWidth={2.2} />
          <span>AI</span>
        </button>
      )}

      {/* Floating Right-Side AI Chat Panel (reuses existing AiAssistantView without losing page state) */}
      {aiOpen && (
        <>
          <div
            className="kb-ai-drawer-backdrop"
            onClick={() => setAiOpen(false)}
            aria-hidden="true"
          />
          <aside
            className="kb-ai-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="AI Match Assistant"
          >
            <button
              type="button"
              className="kb-ai-drawer-close"
              onClick={() => setAiOpen(false)}
              aria-label="Close AI Match Assistant"
              title="Close AI Match Assistant"
            >
              <X size={17} />
            </button>
            <AiAssistantView
              compact
              match={store.demoMode ? store.match : null}
              externalMatch={selectedExternal || store.cricketData?.live[0] || store.cricketData?.completed[0] || null}
              integrations={store.integrations}
              voiceEnabled={store.settings.voiceInput}
              onToast={announce}
            />
          </aside>
        </>
      )}

      {showAuth && (
        <AuthModal
          onClose={() => setShowAuth(false)}
          onSuccess={(token, user) => {
            store.setAuthSession(token, user);
            setShowAuth(false);
            announce(`Welcome, ${user.name.split(" ")[0]}!`);
          }}
        />
      )}

      {toast && (
        <div className="kb-toast" role="status" aria-live="polite">
          <Check size={15} className="text-[#8df02a]" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
