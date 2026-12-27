/**
 * Centralized team logo & identity resolver for Krikbuzz Live.
 * Handles international teams (men's, women's, U19, A), IPL/WPL/global
 * franchises, and Indian/NZ domestic teams consistently across every screen.
 */

export type TeamPalette = {
  monogram: string;
  primary: string;
  secondary: string;
  accent: string;
  text: string;
};

export type InternationalFlagId =
  | "india"
  | "australia"
  | "england"
  | "pakistan"
  | "new-zealand"
  | "south-africa"
  | "sri-lanka"
  | "bangladesh"
  | "west-indies"
  | "afghanistan"
  | "zimbabwe"
  | "ireland"
  | "netherlands"
  | "scotland"
  | "nepal"
  | "uae"
  | "usa"
  | "thailand"
  | "uzbekistan"
  | "oman"
  | "namibia"
  | "canada"
  | "hong-kong"
  | "singapore"
  | "malaysia"
  | "indonesia"
  | "philippines"
  | "kenya"
  | "uganda";

/**
 * Removes gender/age/tour qualifiers so Men's, Women's, U19, and A teams
 * resolve accurately to the same official national flag.
 */
export function normalizeTeamKey(rawName: string): string {
  return rawName
    .toLowerCase()
    .replace(/\b(women|woman|womens|w|men|mens|u19|u-19|under-19|under 19|a|xi|emerging|shaheens|lions|wolves)\b/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const INTERNATIONAL_ALIASES: Array<{ id: InternationalFlagId; names: string[]; codes: string[] }> = [
  { id: "west-indies", names: ["west indies", "windies"], codes: ["wi", "win"] },
  { id: "new-zealand", names: ["new zealand", "blackcaps", "black caps", "white ferns"], codes: ["nz", "nzl"] },
  { id: "south-africa", names: ["south africa", "proteas"], codes: ["sa", "rsa"] },
  { id: "sri-lanka", names: ["sri lanka"], codes: ["sl", "slk", "sri"] },
  { id: "hong-kong", names: ["hong kong"], codes: ["hk", "hkg"] },
  { id: "india", names: ["india", "team india"], codes: ["ind"] },
  { id: "australia", names: ["australia", "aussies"], codes: ["aus"] },
  { id: "england", names: ["england"], codes: ["eng"] },
  { id: "pakistan", names: ["pakistan"], codes: ["pak"] },
  { id: "bangladesh", names: ["bangladesh", "tigers"], codes: ["ban"] },
  { id: "afghanistan", names: ["afghanistan"], codes: ["afg"] },
  { id: "zimbabwe", names: ["zimbabwe"], codes: ["zim"] },
  { id: "ireland", names: ["ireland"], codes: ["ire", "irl"] },
  { id: "netherlands", names: ["netherlands", "holland"], codes: ["ned", "nld"] },
  { id: "scotland", names: ["scotland"], codes: ["sco"] },
  { id: "nepal", names: ["nepal"], codes: ["nep"] },
  { id: "uae", names: ["united arab emirates", "uae"], codes: ["uae"] },
  { id: "usa", names: ["united states", "usa"], codes: ["usa"] },
  { id: "thailand", names: ["thailand"], codes: ["tha", "thai"] },
  { id: "uzbekistan", names: ["uzbekistan"], codes: ["uzb"] },
  { id: "oman", names: ["oman"], codes: ["oma", "omn"] },
  { id: "namibia", names: ["namibia"], codes: ["nam"] },
  { id: "canada", names: ["canada"], codes: ["can"] },
  { id: "singapore", names: ["singapore"], codes: ["sin", "sgp"] },
  { id: "malaysia", names: ["malaysia"], codes: ["mas", "mys"] },
  { id: "indonesia", names: ["indonesia"], codes: ["ino", "idn"] },
  { id: "philippines", names: ["philippines"], codes: ["phi", "phl"] },
  { id: "kenya", names: ["kenya"], codes: ["ken"] },
  { id: "uganda", names: ["uganda"], codes: ["uga"] },
];

/**
 * Distinct official-inspired color palettes and monograms for franchise and
 * domestic teams when an API logo is missing, broken, or too low-res.
 */
const TEAM_PALETTES: Record<string, TeamPalette> = {
  // IPL / WPL Franchises
  "gujarat titans": { monogram: "GT", primary: "#1b2845", secondary: "#0f172a", accent: "#d4af37", text: "#f8fafc" },
  "mumbai indians": { monogram: "MI", primary: "#004ba0", secondary: "#002d62", accent: "#d1ab3e", text: "#ffffff" },
  "chennai super kings": { monogram: "CSK", primary: "#f5c518", secondary: "#b8860b", accent: "#004ba0", text: "#0c1220" },
  "royal challengers bengaluru": { monogram: "RCB", primary: "#c8102e", secondary: "#141414", accent: "#d4af37", text: "#ffffff" },
  "royal challengers bangalore": { monogram: "RCB", primary: "#c8102e", secondary: "#141414", accent: "#d4af37", text: "#ffffff" },
  "kolkata knight riders": { monogram: "KKR", primary: "#3a225d", secondary: "#1e1033", accent: "#d4af37", text: "#f9e79f" },
  "sunrisers hyderabad": { monogram: "SRH", primary: "#f26522", secondary: "#b33a00", accent: "#111827", text: "#ffffff" },
  "rajasthan royals": { monogram: "RR", primary: "#ea1a85", secondary: "#074ea2", accent: "#ffffff", text: "#ffffff" },
  "delhi capitals": { monogram: "DC", primary: "#17479e", secondary: "#0d2859", accent: "#d71921", text: "#ffffff" },
  "punjab kings": { monogram: "PBKS", primary: "#dc2626", secondary: "#7f1d1d", accent: "#e5e7eb", text: "#ffffff" },
  "lucknow super giants": { monogram: "LSG", primary: "#0284c7", secondary: "#0b2447", accent: "#f97316", text: "#ffffff" },
  // Indian Domestic Teams (Vijay Hazare / Ranji / SMAT)
  "hyderabad": { monogram: "HYD", primary: "#1e3a8a", secondary: "#0f172a", accent: "#f59e0b", text: "#ffffff" },
  "jharkhand": { monogram: "JHA", primary: "#0f766e", secondary: "#042f2e", accent: "#facc15", text: "#ffffff" },
  "services": { monogram: "SER", primary: "#334155", secondary: "#0f172a", accent: "#22c55e", text: "#ffffff" },
  "haryana": { monogram: "HAR", primary: "#1d4ed8", secondary: "#0c1e4a", accent: "#38bdf8", text: "#ffffff" },
  "tripura": { monogram: "TRI", primary: "#b91c1c", secondary: "#450a0a", accent: "#fbbf24", text: "#ffffff" },
  "bengal": { monogram: "BEN", primary: "#0369a1", secondary: "#082f49", accent: "#f59e0b", text: "#ffffff" },
  "kerala": { monogram: "KER", primary: "#15803d", secondary: "#052e16", accent: "#facc15", text: "#ffffff" },
  "odisha": { monogram: "ODI", primary: "#ea580c", secondary: "#431407", accent: "#fef08a", text: "#ffffff" },
  "pondicherry": { monogram: "PON", primary: "#2563eb", secondary: "#1e1b4b", accent: "#60a5fa", text: "#ffffff" },
  "assam": { monogram: "ASM", primary: "#047857", secondary: "#022c22", accent: "#fde047", text: "#ffffff" },
  "karnataka": { monogram: "KAR", primary: "#b45309", secondary: "#7c2d12", accent: "#facc15", text: "#ffffff" },
  "uttar pradesh": { monogram: "UP", primary: "#d97706", secondary: "#1e3a8a", accent: "#ffffff", text: "#ffffff" },
  "mumbai": { monogram: "MUM", primary: "#1e40af", secondary: "#0f172a", accent: "#38bdf8", text: "#ffffff" },
  "tamil nadu": { monogram: "TN", primary: "#0e7490", secondary: "#164e63", accent: "#fbbf24", text: "#ffffff" },
  "gujarat": { monogram: "GUJ", primary: "#0284c7", secondary: "#082f49", accent: "#f59e0b", text: "#ffffff" },
  "maharashtra": { monogram: "MAH", primary: "#c2410c", secondary: "#431407", accent: "#fbbf24", text: "#ffffff" },
  "vidarbha": { monogram: "VID", primary: "#6d28d9", secondary: "#2e1065", accent: "#c4b5fd", text: "#ffffff" },
  "delhi": { monogram: "DEL", primary: "#2563eb", secondary: "#172554", accent: "#ef4444", text: "#ffffff" },
  "punjab": { monogram: "PUN", primary: "#dc2626", secondary: "#450a0a", accent: "#facc15", text: "#ffffff" },
  "rajasthan": { monogram: "RAJ", primary: "#be185d", secondary: "#500724", accent: "#f9a8d4", text: "#ffffff" },
  "baroda": { monogram: "BAR", primary: "#4338ca", secondary: "#1e1b4b", accent: "#f97316", text: "#ffffff" },
  "saurashtra": { monogram: "SAU", primary: "#ca8a04", secondary: "#1e293b", accent: "#fef08a", text: "#ffffff" },
  "madhya pradesh": { monogram: "MP", primary: "#0f766e", secondary: "#134e4a", accent: "#e2e8f0", text: "#ffffff" },
  "andhra": { monogram: "AND", primary: "#0369a1", secondary: "#0c4a6e", accent: "#facc15", text: "#ffffff" },
  "railways": { monogram: "RLY", primary: "#7c2d12", secondary: "#1f2937", accent: "#f59e0b", text: "#ffffff" },
  "goa": { monogram: "GOA", primary: "#0d9488", secondary: "#042f2e", accent: "#fb923c", text: "#ffffff" },
  // New Zealand Super Smash & Domestic
  "central stags": { monogram: "CS", primary: "#15803d", secondary: "#052e16", accent: "#84cc16", text: "#ffffff" },
  "wellington firebirds": { monogram: "WF", primary: "#eab308", secondary: "#111827", accent: "#facc15", text: "#111827" },
  "auckland aces": { monogram: "AA", primary: "#0284c7", secondary: "#082f49", accent: "#e0f2fe", text: "#ffffff" },
  "auckland hearts": { monogram: "AH", primary: "#0369a1", secondary: "#0f172a", accent: "#38bdf8", text: "#ffffff" },
  "northern districts": { monogram: "ND", primary: "#7f1d1d", secondary: "#1c1917", accent: "#f8fafc", text: "#ffffff" },
  "northern spirit": { monogram: "NS", primary: "#991b1b", secondary: "#1f2937", accent: "#fca5a5", text: "#ffffff" },
  "otago volts": { monogram: "OV", primary: "#1d4ed8", secondary: "#0f172a", accent: "#facc15", text: "#ffffff" },
  "canterbury kings": { monogram: "CK", primary: "#dc2626", secondary: "#111827", accent: "#f8fafc", text: "#ffffff" },
  // Bangladesh / Regional T20
  "fortune barishal": { monogram: "FB", primary: "#b91c1c", secondary: "#1e1b4b", accent: "#facc15", text: "#ffffff" },
  "seven rings cement": { monogram: "SRC", primary: "#0f766e", secondary: "#0f172a", accent: "#5eead4", text: "#ffffff" },
  "citizens bank": { monogram: "CB", primary: "#1e40af", secondary: "#0f172a", accent: "#93c5fd", text: "#ffffff" },
};

const FALLBACK_HUES: Array<[string, string, string]> = [
  ["#1d4ed8", "#0f172a", "#60a5fa"],
  ["#0f766e", "#042f2e", "#2dd4bf"],
  ["#6d28d9", "#1e1b4b", "#c084fc"],
  ["#b45309", "#1c1917", "#fbbf24"],
  ["#be123c", "#1f0912", "#fb7185"],
  ["#0369a1", "#082f49", "#38bdf8"],
  ["#15803d", "#052e16", "#8df02a"],
  ["#c2410c", "#271005", "#fb923c"],
];

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export function resolveInternationalFlag(code?: string, name?: string): InternationalFlagId | null {
  const normName = normalizeTeamKey(name || "");
  const normCode = (code || "").toLowerCase().replace(/[^a-z]/g, "");

  // Reject franchise names that happen to include a country token (e.g. "Mumbai Indians")
  if (/\b(indians|super kings|knight riders|royals|capitals|titans|sunrisers|giants|kings|challengers|strikers|scorchers|hurricanes|heat|thunder|sixers|stars|renegades|zalmi|qalandars|gladiators|united|sultans)\b/.test(normName)) {
    return null;
  }

  for (const entry of INTERNATIONAL_ALIASES) {
    if (normName && entry.names.some((n) => normName === n || normName.startsWith(`${n} `) || normName.endsWith(` ${n}`))) {
      return entry.id;
    }
  }
  for (const entry of INTERNATIONAL_ALIASES) {
    if (normCode && entry.codes.includes(normCode) && !normName) {
      return entry.id;
    }
  }
  // Exact 3-letter code match only when team name is short or agrees
  if (normCode.length === 3 && normName.length <= 20) {
    for (const entry of INTERNATIONAL_ALIASES) {
      if (entry.codes.includes(normCode) && entry.names.some((n) => normName.includes(n.split(" ")[0]))) {
        return entry.id;
      }
    }
  }
  return null;
}

export function makeTeamMonogram(code?: string, name?: string): string {
  const cleanCode = (code || "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  if (cleanCode.length >= 2 && cleanCode.length <= 4) return cleanCode;
  const words = (name || cleanCode || "TM")
    .replace(/[^a-zA-Z0-9\s]/g, "")
    .trim()
    .split(/\s+/)
    .filter((w) => w && !/^(women|men|xi)$/i.test(w));
  if (!words.length) return "TM";
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words.map((w) => w[0]).join("").slice(0, 3).toUpperCase();
}

export function resolveTeamPalette(code?: string, name?: string): TeamPalette {
  const normName = normalizeTeamKey(name || "");
  if (normName && TEAM_PALETTES[normName]) return TEAM_PALETTES[normName];

  const exactLower = (name || "").toLowerCase().trim();
  if (exactLower && TEAM_PALETTES[exactLower]) return TEAM_PALETTES[exactLower];

  // Match known domestic/franchise substring cleanly
  for (const [key, palette] of Object.entries(TEAM_PALETTES)) {
    if (key.length >= 5 && normName === key) return palette;
  }

  const monogram = makeTeamMonogram(code, name);
  const [primary, secondary, accent] = FALLBACK_HUES[hashString(normName || monogram) % FALLBACK_HUES.length];
  return {
    monogram,
    primary,
    secondary,
    accent,
    text: "#f8fafc",
  };
}

/**
 * Returns candidate image URLs ordered from highest-resolution to original.
 * Upgrades CricketData's tiny `?h=48&w=48` query thumbnails to crisp 240px
 * while gracefully falling back to the original URL if the host rejects it.
 */
export function buildLogoCandidates(rawUrl?: string): string[] {
  if (!rawUrl || typeof rawUrl !== "string") return [];
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) return [];
  const candidates: string[] = [];

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host.includes("cricapi.com")) {
      const hasSmallDim =
        (parsed.searchParams.has("h") && Number(parsed.searchParams.get("h")) <= 96) ||
        (parsed.searchParams.has("w") && Number(parsed.searchParams.get("w")) <= 96);
      if (hasSmallDim) {
        const upgraded = new URL(trimmed);
        upgraded.searchParams.set("h", "240");
        upgraded.searchParams.set("w", "240");
        candidates.push(upgraded.toString());
        const stripped = new URL(trimmed);
        stripped.searchParams.delete("h");
        stripped.searchParams.delete("w");
        if (stripped.toString() !== upgraded.toString()) candidates.push(stripped.toString());
      }
    }
  } catch {
    // Keep original trimmed URL only
  }

  if (!candidates.includes(trimmed)) candidates.push(trimmed);
  return candidates;
}
