import type { SVGProps } from "react";

/** Brushed Gold DJED Coin — dark #0a0b0a geometric double-bar D monogram. */
export function DjedCoinSvg({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      className={className}
      aria-hidden="true"
      {...props}
    >
      <defs>
        <linearGradient id="djedRimGrad" x1="16" y1="12" x2="104" y2="108" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fef08a" />
          <stop offset="32%" stopColor="#fde047" />
          <stop offset="68%" stopColor="#ca8a04" />
          <stop offset="100%" stopColor="#854d0e" />
        </linearGradient>
        <radialGradient id="djedFaceGrad" cx="38%" cy="32%" r="68%">
          <stop offset="0%" stopColor="#fef9c3" />
          <stop offset="28%" stopColor="#fde047" />
          <stop offset="72%" stopColor="#ca8a04" />
          <stop offset="100%" stopColor="#92400e" />
        </radialGradient>
        <linearGradient id="djedSheen" x1="20" y1="18" x2="88" y2="92" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.45" />
          <stop offset="45%" stopColor="#ffffff" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#0a0b0a" stopOpacity="0.18" />
        </linearGradient>
      </defs>
      <circle cx="60" cy="60" r="56" fill="url(#djedRimGrad)" />
      <circle cx="60" cy="60" r="51.5" stroke="#fef9c3" strokeOpacity="0.45" strokeWidth="1.2" />
      <circle cx="60" cy="60" r="47.5" fill="url(#djedFaceGrad)" stroke="#713f12" strokeWidth="1.5" />
      <circle cx="60" cy="60" r="42" stroke="#fef08a" strokeOpacity="0.35" strokeWidth="1" />
      <circle cx="60" cy="60" r="47" fill="url(#djedSheen)" />
      {/* Double-bar geometric D monogram */}
      <g fill="#0a0b0a">
        <path d="M44 37H62.5C74.2 37 82.5 45.2 82.5 60C82.5 74.8 74.2 83 62.5 83H44V37ZM52 44.5V75.5H61.8C69.2 75.5 74.2 70 74.2 60C74.2 50 69.2 44.5 61.8 44.5H52Z" />
        <rect x="35" y="51.5" width="49" height="5.5" rx="2" />
        <rect x="35" y="63" width="49" height="5.5" rx="2" />
      </g>
    </svg>
  );
}

/** Brushed Silver & Royal Cobalt USDM Coin — silver curved brackets + raised white $ emblem. */
export function UsdmCoinSvg({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      className={className}
      aria-hidden="true"
      {...props}
    >
      <defs>
        <linearGradient id="usdmRimGrad" x1="14" y1="14" x2="106" y2="106" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#f8fafc" />
          <stop offset="35%" stopColor="#cbd5e1" />
          <stop offset="70%" stopColor="#64748b" />
          <stop offset="100%" stopColor="#94a3b8" />
        </linearGradient>
        <radialGradient id="usdmCoreGrad" cx="36%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#3b82f6" />
          <stop offset="40%" stopColor="#1d4ed8" />
          <stop offset="100%" stopColor="#1e3a8a" />
        </radialGradient>
        <linearGradient id="usdmSheen" x1="18" y1="16" x2="90" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.34" />
          <stop offset="50%" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="100%" stopColor="#020617" stopOpacity="0.22" />
        </linearGradient>
      </defs>
      <circle cx="60" cy="60" r="56" fill="url(#usdmRimGrad)" />
      <circle cx="60" cy="60" r="51" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="1.2" />
      <circle cx="60" cy="60" r="46" stroke="#334155" strokeWidth="1.5" fill="#cbd5e1" />
      <circle cx="60" cy="60" r="39" fill="url(#usdmCoreGrad)" stroke="#94a3b8" strokeWidth="1.75" />
      {/* Subtle silver circuit-notch bezel detail */}
      <circle
        cx="60"
        cy="60"
        r="42.5"
        stroke="#475569"
        strokeWidth="1.2"
        strokeDasharray="10 6"
      />
      <circle cx="60" cy="60" r="39" fill="url(#usdmSheen)" />
      {/* Silver curved brackets */}
      <path
        d="M44 41C35.8 48.8 35.8 71.2 44 79"
        stroke="#e2e8f0"
        strokeWidth="4.2"
        strokeLinecap="round"
      />
      <path
        d="M76 41C84.2 48.8 84.2 71.2 76 79"
        stroke="#e2e8f0"
        strokeWidth="4.2"
        strokeLinecap="round"
      />
      {/* Raised white $ emblem */}
      <path
        d="M60 36V84"
        stroke="#ffffff"
        strokeWidth="4.4"
        strokeLinecap="round"
      />
      <path
        d="M69 47.5C69 43.2 64.9 40.5 59.8 40.5C54.6 40.5 51 43.3 51 47.2C51 51.6 55.2 53.5 60.4 54.8C65.8 56.1 69.8 58.1 69.8 63C69.8 67.6 65.5 70.6 59.8 70.6C54.2 70.6 50.2 67.7 50.2 63.1"
        stroke="#ffffff"
        strokeWidth="4.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Brushed Rose-Copper iUSD Coin — raised silver i & $ emblem. */
export function IusdCoinSvg({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      className={className}
      aria-hidden="true"
      {...props}
    >
      <defs>
        <linearGradient id="iusdRimGrad" x1="16" y1="12" x2="104" y2="108" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fbe2e2" />
          <stop offset="36%" stopColor="#e5a4a4" />
          <stop offset="72%" stopColor="#b76e79" />
          <stop offset="100%" stopColor="#86414b" />
        </linearGradient>
        <radialGradient id="iusdFaceGrad" cx="35%" cy="32%" r="68%">
          <stop offset="0%" stopColor="#f5cccc" />
          <stop offset="35%" stopColor="#e5a4a4" />
          <stop offset="82%" stopColor="#b76e79" />
          <stop offset="100%" stopColor="#7f3b45" />
        </radialGradient>
        <linearGradient id="iusdSilver" x1="48" y1="32" x2="72" y2="88" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="65%" stopColor="#e2e8f0" />
          <stop offset="100%" stopColor="#cbd5e1" />
        </linearGradient>
      </defs>
      <circle cx="60" cy="60" r="56" fill="url(#iusdRimGrad)" />
      <circle cx="60" cy="60" r="51" stroke="#fff1f2" strokeOpacity="0.48" strokeWidth="1.2" />
      <circle cx="60" cy="60" r="46" fill="url(#iusdFaceGrad)" stroke="#7c3a44" strokeWidth="1.5" />
      <circle
        cx="60"
        cy="60"
        r="39"
        stroke="#fff1f2"
        strokeOpacity="0.32"
        strokeWidth="1.2"
        strokeDasharray="3 5"
      />
      {/* Raised silver lowercase 'i' emblem */}
      <circle cx="60" cy="39.5" r="5.8" fill="url(#iusdSilver)" stroke="#88444e" strokeWidth="1" />
      <rect
        x="52"
        y="50.5"
        width="13.5"
        height="31"
        rx="3.5"
        fill="url(#iusdSilver)"
        stroke="#88444e"
        strokeWidth="1"
      />
      {/* Small raised silver $ subscript emblem */}
      <path
        d="M75.5 64V80"
        stroke="#ffffff"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M79.5 68C79.5 66.2 77.7 65.2 75.5 65.2C73.3 65.2 71.7 66.3 71.7 68C71.7 69.8 73.5 70.6 75.7 71.2C78 71.8 79.8 72.7 79.8 74.8C79.8 76.8 77.9 77.9 75.5 77.9C73.1 77.9 71.4 76.7 71.4 74.7"
        stroke="#ffffff"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Fallback metallic ADA starburst coin if image fails to load. */
export function AdaFallbackCoinSvg({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 160 160" fill="none" className={className} aria-hidden="true" {...props}>
      <defs>
        <radialGradient id="adaFallbackGrad" cx="36%" cy="32%" r="68%">
          <stop offset="0%" stopColor="#f1f5f9" />
          <stop offset="45%" stopColor="#cbd5e1" />
          <stop offset="100%" stopColor="#64748b" />
        </radialGradient>
      </defs>
      <circle cx="80" cy="80" r="74" fill="url(#adaFallbackGrad)" stroke="#475569" strokeWidth="2" />
      <circle cx="80" cy="80" r="64" stroke="#ffffff" strokeOpacity="0.45" strokeWidth="1.5" />
      <g fill="#0f172a">
        <circle cx="80" cy="80" r="6" />
        <circle cx="62" cy="80" r="5" />
        <circle cx="98" cy="80" r="5" />
        <circle cx="71" cy="64" r="5" />
        <circle cx="89" cy="64" r="5" />
        <circle cx="71" cy="96" r="5" />
        <circle cx="89" cy="96" r="5" />
      </g>
    </svg>
  );
}
