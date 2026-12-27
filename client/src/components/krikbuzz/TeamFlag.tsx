import { useEffect, useId, useMemo, useState } from "react";
import {
  buildLogoCandidates,
  resolveInternationalFlag,
  resolveTeamPalette,
  type InternationalFlagId,
} from "@/lib/teamLogos";

function NationalFlagSvg({ id, size, label }: { id: InternationalFlagId; size: number; label: string }) {
  const uid = useId().replace(/:/g, "");
  const clipId = `flag-clip-${uid}`;

  const renderStripes = () => {
    switch (id) {
      case "india":
        return (
          <>
            <rect x="0" y="0" width="48" height="16" fill="#ff9933" />
            <rect x="0" y="16" width="48" height="16" fill="#ffffff" />
            <rect x="0" y="32" width="48" height="16" fill="#138808" />
            <circle cx="24" cy="24" r="5" fill="none" stroke="#1e3a8a" strokeWidth="1.4" />
            <circle cx="24" cy="24" r="1.4" fill="#1e3a8a" />
          </>
        );
      case "australia":
        return (
          <>
            <rect x="0" y="0" width="48" height="48" fill="#012169" />
            <path d="M0 0 L24 24 M24 0 L0 24" stroke="#ffffff" strokeWidth="4" />
            <path d="M0 0 L24 24 M24 0 L0 24" stroke="#c8102e" strokeWidth="1.8" />
            <path d="M12 0 V24 M0 12 H24" stroke="#ffffff" strokeWidth="6" />
            <path d="M12 0 V24 M0 12 H24" stroke="#c8102e" strokeWidth="3" />
            <circle cx="35" cy="13" r="1.9" fill="#ffffff" />
            <circle cx="40" cy="23" r="1.6" fill="#ffffff" />
            <circle cx="31" cy="26" r="1.6" fill="#ffffff" />
            <circle cx="35" cy="36" r="2.1" fill="#ffffff" />
            <circle cx="13" cy="36" r="3" fill="#ffffff" />
          </>
        );
      case "england":
        return (
          <>
            <rect x="0" y="0" width="48" height="48" fill="#ffffff" />
            <rect x="20" y="0" width="8" height="48" fill="#ce1124" />
            <rect x="0" y="20" width="48" height="8" fill="#ce1124" />
          </>
        );
      case "pakistan":
        return (
          <>
            <rect x="0" y="0" width="13" height="48" fill="#ffffff" />
            <rect x="13" y="0" width="35" height="48" fill="#01411c" />
            <circle cx="30" cy="24" r="9.5" fill="#ffffff" />
            <circle cx="33" cy="22" r="8.2" fill="#01411c" />
            <polygon points="36,15 37.3,18.7 41.2,18.7 38,21 39.2,24.7 36,22.4 32.8,24.7 34,21 30.8,18.7 34.7,18.7" fill="#ffffff" />
          </>
        );
      case "new-zealand":
        return (
          <>
            <rect x="0" y="0" width="48" height="48" fill="#00247d" />
            <path d="M0 0 L24 24 M24 0 L0 24" stroke="#ffffff" strokeWidth="3.6" />
            <path d="M0 0 L24 24 M24 0 L0 24" stroke="#cc142b" strokeWidth="1.5" />
            <path d="M12 0 V24 M0 12 H24" stroke="#ffffff" strokeWidth="5.4" />
            <path d="M12 0 V24 M0 12 H24" stroke="#cc142b" strokeWidth="2.8" />
            <circle cx="35" cy="14" r="2.2" fill="#cc142b" stroke="#ffffff" strokeWidth="1" />
            <circle cx="40" cy="24" r="2" fill="#cc142b" stroke="#ffffff" strokeWidth="1" />
            <circle cx="30" cy="26" r="2" fill="#cc142b" stroke="#ffffff" strokeWidth="1" />
            <circle cx="35" cy="36" r="2.5" fill="#cc142b" stroke="#ffffff" strokeWidth="1" />
          </>
        );
      case "south-africa":
        return (
          <>
            <rect x="0" y="0" width="48" height="24" fill="#e03c31" />
            <rect x="0" y="24" width="48" height="24" fill="#001489" />
            <polygon points="0,0 24,24 0,48" fill="#007749" />
            <rect x="16" y="19" width="32" height="10" fill="#ffffff" />
            <rect x="16" y="21" width="32" height="6" fill="#007749" />
            <polygon points="0,6 18,24 0,42" fill="#ffb81c" />
            <polygon points="0,11 13,24 0,37" fill="#000000" />
          </>
        );
      case "sri-lanka":
        return (
          <>
            <rect x="0" y="0" width="48" height="48" fill="#ffbe29" />
            <rect x="4" y="4" width="9" height="40" fill="#00534e" />
            <rect x="13" y="4" width="9" height="40" fill="#eb7400" />
            <rect x="24" y="4" width="20" height="40" fill="#8d153a" />
            <circle cx="34" cy="24" r="6" fill="#ffbe29" />
          </>
        );
      case "bangladesh":
        return (
          <>
            <rect x="0" y="0" width="48" height="48" fill="#006a4e" />
            <circle cx="22" cy="24" r="11" fill="#f42a41" />
          </>
        );
      case "west-indies":
        return (
          <>
            <rect x="0" y="0" width="48" height="48" fill="#7b0041" />
            <circle cx="24" cy="24" r="15" fill="none" stroke="#facc15" strokeWidth="1.6" strokeDasharray="3 2" />
            <text x="24" y="29" textAnchor="middle" fill="#ffffff" fontSize="14" fontWeight="900" fontFamily="Inter, sans-serif">WI</text>
          </>
        );
      case "afghanistan":
        return (
          <>
            <rect x="0" y="0" width="16" height="48" fill="#000000" />
            <rect x="16" y="0" width="16" height="48" fill="#bf0000" />
            <rect x="32" y="0" width="16" height="48" fill="#009900" />
            <circle cx="24" cy="24" r="5" fill="none" stroke="#ffffff" strokeWidth="1.5" />
          </>
        );
      case "zimbabwe":
        return (
          <>
            <rect x="0" y="0" width="48" height="7" fill="#006400" />
            <rect x="0" y="7" width="48" height="7" fill="#ffd200" />
            <rect x="0" y="14" width="48" height="7" fill="#d40000" />
            <rect x="0" y="21" width="48" height="6" fill="#000000" />
            <rect x="0" y="27" width="48" height="7" fill="#d40000" />
            <rect x="0" y="34" width="48" height="7" fill="#ffd200" />
            <rect x="0" y="41" width="48" height="7" fill="#006400" />
            <polygon points="0,0 22,24 0,48" fill="#ffffff" stroke="#000000" strokeWidth="2" />
            <circle cx="9" cy="24" r="4.5" fill="#d40000" />
          </>
        );
      case "ireland":
        return (
          <>
            <rect x="0" y="0" width="16" height="48" fill="#169b62" />
            <rect x="16" y="0" width="16" height="48" fill="#ffffff" />
            <rect x="32" y="0" width="16" height="48" fill="#ff883e" />
          </>
        );
      case "netherlands":
        return (
          <>
            <rect x="0" y="0" width="48" height="16" fill="#ae1c28" />
            <rect x="0" y="16" width="48" height="16" fill="#ffffff" />
            <rect x="0" y="32" width="48" height="16" fill="#21468b" />
          </>
        );
      case "scotland":
        return (
          <>
            <rect x="0" y="0" width="48" height="48" fill="#0065bf" />
            <path d="M0 0 L48 48 M48 0 L0 48" stroke="#ffffff" strokeWidth="9" />
          </>
        );
      case "thailand":
        return (
          <>
            <rect x="0" y="0" width="48" height="8" fill="#a51931" />
            <rect x="0" y="8" width="48" height="8" fill="#ffffff" />
            <rect x="0" y="16" width="48" height="16" fill="#2d2a4a" />
            <rect x="0" y="32" width="48" height="8" fill="#ffffff" />
            <rect x="0" y="40" width="48" height="8" fill="#a51931" />
          </>
        );
      case "uzbekistan":
        return (
          <>
            <rect x="0" y="0" width="48" height="15" fill="#0099b5" />
            <rect x="0" y="15" width="48" height="2" fill="#ce1126" />
            <rect x="0" y="17" width="48" height="14" fill="#ffffff" />
            <rect x="0" y="31" width="48" height="2" fill="#ce1126" />
            <rect x="0" y="33" width="48" height="15" fill="#1eb53a" />
            <circle cx="13" cy="8" r="3.5" fill="#ffffff" />
            <circle cx="14.5" cy="8" r="3" fill="#0099b5" />
          </>
        );
      case "nepal":
        return (
          <>
            <rect x="0" y="0" width="48" height="48" fill="#003893" />
            <polygon points="8,4 40,22 22,22 40,44 8,44" fill="#dc143c" stroke="#ffffff" strokeWidth="2.5" />
          </>
        );
      case "uae":
        return (
          <>
            <rect x="0" y="0" width="13" height="48" fill="#ff0000" />
            <rect x="13" y="0" width="35" height="16" fill="#00732f" />
            <rect x="13" y="16" width="35" height="16" fill="#ffffff" />
            <rect x="13" y="32" width="35" height="16" fill="#000000" />
          </>
        );
      case "usa":
        return (
          <>
            <rect x="0" y="0" width="48" height="48" fill="#b22234" />
            <rect x="0" y="7" width="48" height="6" fill="#ffffff" />
            <rect x="0" y="19" width="48" height="6" fill="#ffffff" />
            <rect x="0" y="31" width="48" height="6" fill="#ffffff" />
            <rect x="0" y="42" width="48" height="6" fill="#ffffff" />
            <rect x="0" y="0" width="24" height="25" fill="#3c3b6e" />
          </>
        );
      case "oman":
        return (
          <>
            <rect x="0" y="0" width="14" height="48" fill="#db161b" />
            <rect x="14" y="0" width="34" height="16" fill="#ffffff" />
            <rect x="14" y="16" width="34" height="16" fill="#db161b" />
            <rect x="14" y="32" width="34" height="16" fill="#008000" />
          </>
        );
      case "namibia":
        return (
          <>
            <rect x="0" y="0" width="48" height="48" fill="#003580" />
            <polygon points="0,48 48,0 48,48" fill="#009543" />
            <path d="M-4 50 L50 -4" stroke="#ffffff" strokeWidth="12" />
            <path d="M-4 50 L50 -4" stroke="#d21034" strokeWidth="7" />
            <circle cx="12" cy="12" r="5" fill="#ffce00" />
          </>
        );
      case "canada":
        return (
          <>
            <rect x="0" y="0" width="12" height="48" fill="#ff0000" />
            <rect x="12" y="0" width="24" height="48" fill="#ffffff" />
            <rect x="36" y="0" width="12" height="48" fill="#ff0000" />
            <circle cx="24" cy="24" r="6" fill="#ff0000" />
          </>
        );
      case "indonesia":
        return (
          <>
            <rect x="0" y="0" width="48" height="24" fill="#ce1126" />
            <rect x="0" y="24" width="48" height="24" fill="#ffffff" />
          </>
        );
      case "singapore":
        return (
          <>
            <rect x="0" y="0" width="48" height="24" fill="#ed2939" />
            <rect x="0" y="24" width="48" height="24" fill="#ffffff" />
            <circle cx="16" cy="12" r="5.5" fill="#ffffff" />
            <circle cx="18" cy="12" r="4.5" fill="#ed2939" />
          </>
        );
      case "malaysia":
        return (
          <>
            <rect x="0" y="0" width="48" height="48" fill="#cc0001" />
            <rect x="0" y="8" width="48" height="6" fill="#ffffff" />
            <rect x="0" y="20" width="48" height="6" fill="#ffffff" />
            <rect x="0" y="32" width="48" height="6" fill="#ffffff" />
            <rect x="0" y="0" width="24" height="24" fill="#010066" />
            <circle cx="12" cy="12" r="5.5" fill="#ffcc00" />
          </>
        );
      case "philippines":
        return (
          <>
            <rect x="0" y="0" width="48" height="24" fill="#0038a8" />
            <rect x="0" y="24" width="48" height="24" fill="#ce1126" />
            <polygon points="0,0 22,24 0,48" fill="#ffffff" />
            <circle cx="8" cy="24" r="3.5" fill="#fcd116" />
          </>
        );
      case "hong-kong":
        return (
          <>
            <rect x="0" y="0" width="48" height="48" fill="#de2910" />
            <circle cx="24" cy="24" r="9" fill="none" stroke="#ffffff" strokeWidth="2.5" strokeDasharray="5 3" />
          </>
        );
      case "kenya":
        return (
          <>
            <rect x="0" y="0" width="48" height="15" fill="#000000" />
            <rect x="0" y="15" width="48" height="2" fill="#ffffff" />
            <rect x="0" y="17" width="48" height="14" fill="#bb0000" />
            <rect x="0" y="31" width="48" height="2" fill="#ffffff" />
            <rect x="0" y="33" width="48" height="15" fill="#006600" />
          </>
        );
      case "uganda":
        return (
          <>
            <rect x="0" y="0" width="48" height="16" fill="#000000" />
            <rect x="0" y="16" width="48" height="16" fill="#fcdc04" />
            <rect x="0" y="32" width="48" height="16" fill="#d90000" />
            <circle cx="24" cy="24" r="6" fill="#ffffff" />
          </>
        );
    }
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      className="kb-team-flag"
      role="img"
      aria-label={label}
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="24" cy="24" r="22" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>{renderStripes()}</g>
      <circle cx="24" cy="24" r="22" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="1.5" />
    </svg>
  );
}

function TeamCrestSvg({ code, name, size }: { code?: string; name?: string; size: number }) {
  const uid = useId().replace(/:/g, "");
  const gradId = `crest-grad-${uid}`;
  const palette = resolveTeamPalette(code, name);
  const fontSize = palette.monogram.length >= 4 ? 12.5 : palette.monogram.length === 3 ? 15 : 17.5;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      className="kb-team-flag"
      role="img"
      aria-label={name || code || palette.monogram}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={palette.primary} />
          <stop offset="100%" stopColor={palette.secondary} />
        </linearGradient>
      </defs>
      <path
        d="M24 3 L41 9 V23 C41 34 33.5 41.5 24 45 C14.5 41.5 7 34 7 23 V9 Z"
        fill={`url(#${gradId})`}
        stroke={palette.accent}
        strokeWidth="2"
      />
      <path
        d="M24 7 L37.5 11.8 V22.5 C37.5 31.2 31.5 37.5 24 40.6 C16.5 37.5 10.5 31.2 10.5 22.5 V11.8 Z"
        fill="none"
        stroke="rgba(255,255,255,0.22)"
        strokeWidth="0.9"
      />
      <text
        x="24"
        y="29"
        textAnchor="middle"
        fill={palette.text}
        fontSize={fontSize}
        fontWeight="800"
        letterSpacing="-0.03em"
        fontFamily="Inter, ui-sans-serif, system-ui, sans-serif"
      >
        {palette.monogram}
      </text>
    </svg>
  );
}

export function TeamFlag({
  code,
  name,
  img,
  size = 44,
}: {
  code: string;
  name?: string;
  img?: string;
  size?: number;
}) {
  const flagId = useMemo(() => resolveInternationalFlag(code, name), [code, name]);
  const candidates = useMemo(() => buildLogoCandidates(img), [img]);
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [tooTiny, setTooTiny] = useState(false);
  const [naturalDim, setNaturalDim] = useState<number | null>(null);

  useEffect(() => {
    setCandidateIdx(0);
    setTooTiny(false);
    setNaturalDim(null);
  }, [img, code, name]);

  const activeUrl = !tooTiny ? candidates[candidateIdx] : undefined;

  // Prefer crisp, infinite-resolution vector flags for international sides (men's, women's, U19, A)
  if (flagId && !activeUrl) {
    return <NationalFlagSvg id={flagId} size={size} label={name || code} />;
  }

  // Always prefer vector SVG flag for international teams when no reliable high-res API crest is set
  if (flagId && activeUrl && /cricapi\.com/i.test(activeUrl)) {
    return <NationalFlagSvg id={flagId} size={size} label={name || code} />;
  }

  if (activeUrl) {
    // Never enlarge a tiny thumbnail beyond its crisp native pixel size
    const innerPad = Math.max(3, Math.round(size * 0.1));
    const maxInner = size - innerPad * 2;
    const clampedInner = naturalDim && naturalDim < maxInner ? naturalDim : maxInner;

    return (
      <div
        className="kb-team-logo-frame"
        style={{
          width: size,
          height: size,
          borderRadius: Math.max(8, Math.round(size * 0.24)),
        }}
        title={name || code}
      >
        <img
          src={activeUrl}
          alt={name || code}
          className="kb-team-flag-img"
          style={{ width: clampedInner, height: clampedInner }}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={(e) => {
            const el = e.currentTarget;
            const nat = Math.min(el.naturalWidth || 0, el.naturalHeight || 0);
            if (nat > 0 && nat <= 36) {
              // Too small to render crisply — fall back to vector flag or team crest
              setTooTiny(true);
            } else if (nat > 0) {
              setNaturalDim(nat);
            }
          }}
          onError={() => {
            if (candidateIdx + 1 < candidates.length) {
              setCandidateIdx((i) => i + 1);
            } else {
              setCandidateIdx(candidates.length);
            }
          }}
        />
      </div>
    );
  }

  if (flagId) {
    return <NationalFlagSvg id={flagId} size={size} label={name || code} />;
  }

  return <TeamCrestSvg code={code} name={name} size={size} />;
}
