import { ExternalLink } from "lucide-react";
import type { ProviderAttribution } from "@/types/krikbuzz";

export function ProviderBadge({
  source,
  attribution,
  compact = false,
}: {
  source?: "cricketdata" | "sportscore" | "none" | null;
  attribution?: ProviderAttribution | null;
  compact?: boolean;
}) {
  if (source === "sportscore") {
    const href = attribution?.url || "https://sportscore.com/";
    const label = attribution?.label || "Powered by SportScore";
    return (
      <a
        href={href}
        target="_blank"
        rel="nofollow noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className={`inline-flex items-center gap-1 font-bold tracking-wide rounded-full border border-emerald-400/35 bg-emerald-400/15 text-emerald-200 hover:bg-emerald-400/25 hover:text-white transition-colors ${
          compact ? "text-[10px] px-2 py-0.5" : "text-[11px] px-2.5 py-0.5"
        }`}
        title="Backup live cricket data supplied by SportScore"
      >
        <span>{label}</span>
        <ExternalLink size={compact ? 9 : 10} className="shrink-0 opacity-85" />
      </a>
    );
  }

  if (source === "none") {
    return (
      <span
        className={`inline-flex items-center gap-1 font-bold uppercase tracking-wider rounded-full border border-red-400/30 bg-red-500/15 text-red-200 ${
          compact ? "text-[10px] px-2 py-0.5" : "text-[11px] px-2.5 py-0.5"
        }`}
      >
        Provider Unavailable
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1 font-bold uppercase tracking-wider rounded-full border border-sky-400/25 bg-sky-400/15 text-sky-300 ${
        compact ? "text-[10px] px-2 py-0.5" : "text-[11px] px-2.5 py-0.5"
      }`}
    >
      Official · CricketData
    </span>
  );
}
