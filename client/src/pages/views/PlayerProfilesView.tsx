import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  Calendar,
  Globe2,
  Info,
  LoaderCircle,
  MapPin,
  Search,
  Star,
  Target,
  Trophy,
  UserRoundSearch,
} from "lucide-react";
import { krikbuzzApi } from "@/services/krikbuzzApi";
import type {
  FavouritePlayerRecord,
  PlayerProfile,
  PlayerSummary,
  User,
} from "@/types/krikbuzz";

const LOCAL_FAV_PLAYERS_KEY = "krikbuzz.favourite-players";
const QUICK_QUERIES = ["Virat Kohli", "Rohit Sharma", "Jasprit Bumrah", "Pat Cummins", "Travis Head"];

function readLocalFavPlayers(): FavouritePlayerRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_FAV_PLAYERS_KEY);
    const parsed = raw ? (JSON.parse(raw) as FavouritePlayerRecord[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalFavPlayers(list: FavouritePlayerRecord[]) {
  try {
    localStorage.setItem(LOCAL_FAV_PLAYERS_KEY, JSON.stringify(list));
  } catch {
    /* optional */
  }
}

function initialsOf(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function formatDob(iso: string | null) {
  if (!iso) return null;
  try {
    return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return iso.slice(0, 10);
  }
}

export function PlayerProfilesView({
  currentUser,
  onToast,
}: {
  currentUser: User | null;
  onToast: (msg: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PlayerSummary[]>([]);
  const [searched, setSearched] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [configured, setConfigured] = useState(true);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [imgFailed, setImgFailed] = useState(false);

  const [favPlayers, setFavPlayers] = useState<FavouritePlayerRecord[]>(() =>
    currentUser ? [] : readLocalFavPlayers(),
  );
  const [favBusy, setFavBusy] = useState(false);

  // Load favourite players from MySQL when signed in, or localStorage for guests
  useEffect(() => {
    let alive = true;
    if (!currentUser) {
      setFavPlayers(readLocalFavPlayers());
      return;
    }
    void krikbuzzApi
      .getFavouritePlayers()
      .then((res) => {
        if (alive) setFavPlayers(res.players);
      })
      .catch(() => {
        if (alive) setFavPlayers(readLocalFavPlayers());
      });
    return () => {
      alive = false;
    };
  }, [currentUser]);

  const runSearch = useCallback(async (raw = query) => {
    const clean = raw.trim();
    if (clean.length < 2) {
      setSearchError("Enter at least 2 characters to search for a player.");
      return;
    }
    setQuery(clean);
    setSearchLoading(true);
    setSearchError("");
    setSearched(true);
    setSelectedId(null);
    setProfile(null);
    try {
      const res = await krikbuzzApi.searchPlayers(clean);
      setConfigured(res.configured);
      setResults(res.players || []);
      if (res.error) setSearchError(res.error);
    } catch (err) {
      setResults([]);
      setSearchError(err instanceof Error ? err.message : "Could not search players.");
    } finally {
      setSearchLoading(false);
    }
  }, [query]);

  const openProfile = useCallback(async (playerId: string) => {
    setSelectedId(playerId);
    setProfile(null);
    setProfileError("");
    setImgFailed(false);
    setProfileLoading(true);
    try {
      const data = await krikbuzzApi.getPlayerProfile(playerId);
      setConfigured(data.configured);
      setProfile(data);
      if (data.error) setProfileError(data.error);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : "Could not load player profile.");
    } finally {
      setProfileLoading(false);
    }
  }, []);

  const isFav = Boolean(selectedId && favPlayers.some((p) => p.playerId === selectedId));

  const toggleFavourite = async (target: FavouritePlayerRecord) => {
    if (favBusy) return;
    const exists = favPlayers.some((p) => p.playerId === target.playerId);
    setFavBusy(true);
    try {
      if (currentUser) {
        const res = exists
          ? await krikbuzzApi.removeFavouritePlayer(target.playerId)
          : await krikbuzzApi.addFavouritePlayer(target);
        setFavPlayers(res.players);
        onToast(exists ? `Removed ${target.playerName} from MySQL favourites.` : `Saved ${target.playerName} to favourites.`);
      } else {
        const next = exists
          ? favPlayers.filter((p) => p.playerId !== target.playerId)
          : [target, ...favPlayers.filter((p) => p.playerId !== target.playerId)];
        setFavPlayers(next);
        saveLocalFavPlayers(next);
        onToast(exists ? `Removed ${target.playerName}.` : `Saved ${target.playerName} locally (sign in to sync to MySQL).`);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not update favourite player.");
    } finally {
      setFavBusy(false);
    }
  };

  // Profile detail view
  if (selectedId) {
    return (
      <div className="kb-page space-y-5">
        <button
          type="button"
          className="kb-btn-ghost"
          onClick={() => {
            setSelectedId(null);
            setProfile(null);
            setProfileError("");
          }}
        >
          <ArrowLeft size={14} /> Back to Player Search
        </button>

        {profileLoading && (
          <div className="kb-card p-12 flex items-center justify-center gap-2 text-sm text-[#8df02a]">
            <LoaderCircle size={18} className="animate-spin" />
            <span>Loading official player profile from CricketData API…</span>
          </div>
        )}

        {!profileLoading && profileError && !profile?.batting.length && !profile?.bowling.length && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 text-xs text-amber-100">
            <strong className="block font-bold mb-1">Player Profile Unavailable</strong>
            <span>{profileError}</span>
          </div>
        )}

        {!profileLoading && profile && (
          <>
            {/* Header Card */}
            <section className="kb-ref-scoreboard">
              <div className="flex items-start gap-5 flex-wrap">
                <div className="w-24 h-24 rounded-2xl overflow-hidden border-2 border-[#8df02a]/40 bg-[#0b121b] flex items-center justify-center shrink-0">
                  {profile.playerImg && !imgFailed ? (
                    <img
                      src={profile.playerImg}
                      alt={profile.name}
                      className="w-full h-full object-cover object-top"
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={() => setImgFailed(true)}
                    />
                  ) : (
                    <span className="text-2xl font-extrabold text-[#8df02a]">{initialsOf(profile.name)}</span>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div>
                      <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                        {profile.name}
                      </h1>
                      <div className="flex items-center gap-2 flex-wrap mt-1">
                        {profile.country && (
                          <span className="inline-flex items-center gap-1 text-xs text-[#cbd5e1]">
                            <Globe2 size={13} className="text-[#8df02a]" /> {profile.country}
                          </span>
                        )}
                        {profile.role && (
                          <span className="text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-[#8df02a]/15 text-[#8df02a] border border-[#8df02a]/30">
                            {profile.role}
                          </span>
                        )}
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-sky-400/15 text-sky-300 border border-sky-400/25">
                          Official · CricketData
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={favBusy}
                      onClick={() =>
                        void toggleFavourite({
                          playerId: profile.id,
                          playerName: profile.name,
                          country: profile.country,
                          role: profile.role,
                          playerImg: profile.playerImg,
                        })
                      }
                      className={isFav ? "kb-btn-lime" : "kb-btn-ghost"}
                    >
                      <Star size={14} fill={isFav ? "#081204" : "none"} />
                      <span>{isFav ? "Favourited" : "Add Favourite"}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 text-xs">
                    <div className="rounded-lg bg-[#0b121b] border border-white/5 px-3 py-2">
                      <span className="text-[#64748b] block text-[10px] uppercase tracking-wider font-bold">Batting Style</span>
                      <strong className="text-white">{profile.battingStyle || "Data unavailable"}</strong>
                    </div>
                    <div className="rounded-lg bg-[#0b121b] border border-white/5 px-3 py-2">
                      <span className="text-[#64748b] block text-[10px] uppercase tracking-wider font-bold">Bowling Style</span>
                      <strong className="text-white">{profile.bowlingStyle || "Data unavailable"}</strong>
                    </div>
                    <div className="rounded-lg bg-[#0b121b] border border-white/5 px-3 py-2">
                      <span className="text-[#64748b] text-[10px] uppercase tracking-wider font-bold flex items-center gap-1">
                        <Calendar size={10} /> Born
                      </span>
                      <strong className="text-white">{formatDob(profile.dateOfBirth) || "Data unavailable"}</strong>
                    </div>
                    <div className="rounded-lg bg-[#0b121b] border border-white/5 px-3 py-2">
                      <span className="text-[#64748b] text-[10px] uppercase tracking-wider font-bold flex items-center gap-1">
                        <MapPin size={10} /> Birthplace
                      </span>
                      <strong className="text-white truncate block">{profile.placeOfBirth || "Data unavailable"}</strong>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Career Batting Table */}
            <section className="kb-card overflow-hidden">
              <div className="kb-card-header-bar flex items-center gap-2">
                <Trophy size={15} className="text-[#facc15]" />
                <span>Career Batting Statistics</span>
              </div>
              <div className="overflow-x-auto">
                <table className="kb-table">
                  <thead>
                    <tr>
                      <th>Format</th>
                      <th className="text-right">M</th>
                      <th className="text-right">Inn</th>
                      <th className="text-right">NO</th>
                      <th className="text-right">Runs</th>
                      <th className="text-right">HS</th>
                      <th className="text-right">Avg</th>
                      <th className="text-right">SR</th>
                      <th className="text-right">100s</th>
                      <th className="text-right">50s</th>
                      <th className="text-right">4s</th>
                      <th className="text-right">6s</th>
                    </tr>
                  </thead>
                  <tbody>
                    {profile.batting.length ? (
                      profile.batting.map((row) => (
                        <tr key={row.format}>
                          <td className="font-bold text-white">{row.format}</td>
                          <td className="text-right tabular-nums">{row.matches ?? "—"}</td>
                          <td className="text-right tabular-nums">{row.innings ?? "—"}</td>
                          <td className="text-right tabular-nums">{row.notOuts ?? "—"}</td>
                          <td className="text-right font-extrabold text-white tabular-nums">{row.runs ?? "—"}</td>
                          <td className="text-right tabular-nums">{row.highestScore ?? "—"}</td>
                          <td className="text-right tabular-nums">{row.average ?? "—"}</td>
                          <td className="text-right tabular-nums text-[#8df02a]">{row.strikeRate ?? "—"}</td>
                          <td className="text-right tabular-nums">{row.hundreds ?? "—"}</td>
                          <td className="text-right tabular-nums">{row.fifties ?? "—"}</td>
                          <td className="text-right tabular-nums">{row.fours ?? "—"}</td>
                          <td className="text-right tabular-nums">{row.sixes ?? "—"}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={12} className="py-8 text-center text-xs text-[#8b9ab0]">
                          Batting career statistics unavailable for this player.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Career Bowling Table */}
            <section className="kb-card overflow-hidden">
              <div className="kb-card-header-bar flex items-center gap-2">
                <Target size={15} className="text-[#8df02a]" />
                <span>Career Bowling Statistics</span>
              </div>
              <div className="overflow-x-auto">
                <table className="kb-table">
                  <thead>
                    <tr>
                      <th>Format</th>
                      <th className="text-right">M</th>
                      <th className="text-right">Inn</th>
                      <th className="text-right">Wkts</th>
                      <th className="text-right">Runs</th>
                      <th className="text-right">Avg</th>
                      <th className="text-right">Econ</th>
                      <th className="text-right">SR</th>
                      <th className="text-right">BBI</th>
                      <th className="text-right">BBM</th>
                      <th className="text-right">5W</th>
                    </tr>
                  </thead>
                  <tbody>
                    {profile.bowling.length ? (
                      profile.bowling.map((row) => (
                        <tr key={row.format}>
                          <td className="font-bold text-white">{row.format}</td>
                          <td className="text-right tabular-nums">{row.matches ?? "—"}</td>
                          <td className="text-right tabular-nums">{row.innings ?? "—"}</td>
                          <td className="text-right font-extrabold text-white tabular-nums">{row.wickets ?? "—"}</td>
                          <td className="text-right tabular-nums">{row.runs ?? "—"}</td>
                          <td className="text-right tabular-nums">{row.average ?? "—"}</td>
                          <td className="text-right tabular-nums text-[#8df02a]">{row.economy ?? "—"}</td>
                          <td className="text-right tabular-nums">{row.strikeRate ?? "—"}</td>
                          <td className="text-right tabular-nums">{row.bbi ?? "—"}</td>
                          <td className="text-right tabular-nums">{row.bbm ?? "—"}</td>
                          <td className="text-right tabular-nums">{row.fiveWickets ?? "—"}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={11} className="py-8 text-center text-xs text-[#8b9ab0]">
                          Bowling career statistics unavailable for this player.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Honest API limitation note for recent performances */}
            <div className="rounded-xl border border-white/10 bg-[#0d151f] px-4 py-3 flex items-start gap-2.5 text-xs text-[#8b9ab0]">
              <Info size={14} className="text-[#8df02a] shrink-0 mt-0.5" />
              <span>{profile.note}</span>
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="kb-page space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-white tracking-tight flex items-center gap-2">
          <UserRoundSearch size={24} className="text-[#8df02a]" /> Player Profiles
        </h1>
        <p className="text-xs text-[#8b9ab0] mt-0.5">
          Search official cricket players and explore career batting &amp; bowling statistics via CricketData API.
        </p>
      </div>

      {/* Search Form */}
      <form
        className="kb-card p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void runSearch();
        }}
      >
        <div className="flex-1 flex items-center gap-2.5 bg-[#0b121b] border border-[#243344] rounded-xl px-3.5 h-11 focus-within:border-[#8df02a]">
          <Search size={16} className="text-[#8b9ab0] shrink-0" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search cricket players by name (e.g. Virat Kohli)..."
            aria-label="Search cricket players by name"
            className="w-full bg-transparent outline-none text-sm text-white placeholder:text-[#64748b]"
          />
        </div>
        <button type="submit" disabled={searchLoading} className="kb-btn-lime justify-center h-11 px-6">
          {searchLoading ? <LoaderCircle size={15} className="animate-spin" /> : <Search size={15} />}
          <span>Search</span>
        </button>
      </form>

      {/* Quick query buttons (triggers live API search — no fake stats) */}
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-[11px] text-[#64748b] font-semibold">Try:</span>
        {QUICK_QUERIES.map((name) => (
          <button
            key={name}
            type="button"
            onClick={() => void runSearch(name)}
            className="kb-suggest-chip"
          >
            {name}
          </button>
        ))}
      </div>

      {!configured && (
        <div className="rounded-xl border border-sky-400/25 bg-sky-400/[0.06] p-4 text-xs text-[#cbd5e1]">
          <strong className="text-white block mb-0.5">CricketData API key not configured</strong>
          Add <code className="text-[#8df02a]">CRICKETDATA_API_KEY</code> to your server <code>.env</code> file to search real players.
        </div>
      )}

      {searchError && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 text-xs text-amber-100">
          {searchError}
        </div>
      )}

      {/* Search Results */}
      {searchLoading && (
        <div className="kb-card p-10 flex items-center justify-center gap-2 text-sm text-[#8df02a]">
          <LoaderCircle size={18} className="animate-spin" />
          <span>Searching players…</span>
        </div>
      )}

      {!searchLoading && searched && results.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-sm font-bold text-white">Search Results ({results.length})</h2>
            <span className="text-[11px] text-[#64748b]">
              Select a player to load photo, playing role, and full career stats.
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {results.map((p) => {
              const saved = favPlayers.some((f) => f.playerId === p.id);
              return (
                <div key={p.id} className="kb-card p-4 flex items-center gap-3 hover:border-[#8df02a]/40 transition-colors">
                  <button
                    type="button"
                    onClick={() => void openProfile(p.id)}
                    className="flex items-center gap-3 text-left flex-1 min-w-0"
                  >
                    <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#213449] to-[#132030] border border-[#2d435b] flex items-center justify-center text-xs font-extrabold text-[#8df02a] shrink-0">
                      {initialsOf(p.name)}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-white truncate">{p.name}</div>
                      <div className="text-xs text-[#8b9ab0] truncate">{p.country}</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    className={`kb-icon-circle w-8 h-8 shrink-0 ${saved ? "text-[#facc15]" : ""}`}
                    onClick={() =>
                      void toggleFavourite({
                        playerId: p.id,
                        playerName: p.name,
                        country: p.country,
                        role: null,
                        playerImg: null,
                      })
                    }
                    aria-label={saved ? "Remove favourite player" : "Save favourite player"}
                  >
                    <Star size={14} fill={saved ? "#facc15" : "none"} />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {!searchLoading && searched && !searchError && results.length === 0 && (
        <div className="kb-card p-10 text-center text-xs text-[#8b9ab0]">
          No players matched <strong className="text-white">&ldquo;{query}&rdquo;</strong>. Try a different spelling or full surname.
        </div>
      )}

      {/* Saved Favourite Players */}
      <section className="space-y-3 pt-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Star size={15} className="text-[#facc15]" /> Favourite Players ({favPlayers.length})
          </h2>
          <span className="text-[11px] text-[#64748b]">
            {currentUser ? "Synced to MySQL account" : "Stored locally — sign in to sync to MySQL"}
          </span>
        </div>

        {favPlayers.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {favPlayers.map((p) => (
              <div key={p.playerId} className="kb-card p-4 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => void openProfile(p.playerId)}
                  className="flex items-center gap-3 text-left flex-1 min-w-0"
                >
                  <div className="w-11 h-11 rounded-full overflow-hidden bg-[#15202e] border border-[#8df02a]/35 flex items-center justify-center text-xs font-extrabold text-[#8df02a] shrink-0">
                    {p.playerImg ? (
                      <img src={p.playerImg} alt={p.playerName} className="w-full h-full object-cover object-top" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                    ) : (
                      initialsOf(p.playerName)
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white truncate">{p.playerName}</div>
                    <div className="text-xs text-[#8b9ab0] truncate">
                      {[p.country, p.role].filter(Boolean).join(" · ") || "Tap to view profile"}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  className="kb-icon-circle w-8 h-8 text-[#facc15] shrink-0"
                  onClick={() => void toggleFavourite(p)}
                  aria-label="Remove favourite player"
                >
                  <Star size={14} fill="#facc15" />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="kb-card p-8 text-center text-xs text-[#8b9ab0]">
            Search for a player above and tap the star icon to pin them here.
          </div>
        )}
      </section>
    </div>
  );
}
