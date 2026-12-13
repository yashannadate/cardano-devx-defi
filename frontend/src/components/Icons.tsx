import type { SVGProps } from "react";

interface IconProps extends SVGProps<SVGSVGElement> {
  size?: number;
}

function strokeBaseProps(size = 16): SVGProps<SVGSVGElement> {
  return {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
  };
}

/** 30x30 dark-ledger Ouroboros dual-ring mark for sticky navbar. */
export function OuroGrantsMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={30}
      height={30}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      {...props}
    >
      <circle
        cx="16"
        cy="16"
        r="12"
        stroke="#68b777"
        strokeWidth="2.5"
        strokeDasharray="56 18"
      />
      <circle
        cx="16"
        cy="16"
        r="7"
        stroke="#9d8df1"
        strokeWidth="2"
        strokeDasharray="30 12"
      />
      <circle cx="16" cy="16" r="2.5" fill="#68b777" />
    </svg>
  );
}

/** Decorative bottom divider circuit wave for treasury sections. */
export function HeroStreamWave(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="100%"
      height={32}
      viewBox="0 0 1200 32"
      preserveAspectRatio="none"
      fill="none"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M0 20 C 160 6, 320 28, 480 16 C 640 4, 800 26, 960 14 C 1070 5, 1145 18, 1200 12"
        stroke="#68b777"
        strokeWidth="1.5"
        strokeOpacity="0.45"
      />
      <path
        d="M0 26 C 180 18, 360 30, 540 22 C 720 14, 900 28, 1080 19 C 1135 17, 1170 20, 1200 18"
        stroke="#9d8df1"
        strokeWidth="1.2"
        strokeOpacity="0.35"
        strokeDasharray="6 6"
      />
      <line x1="0" y1="31" x2="1200" y2="31" stroke="#232724" strokeWidth="1" />
    </svg>
  );
}

/** 38x38 coin emblem left of Treasury Balance. */
export function AdaStreamCoin(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={38}
      height={38}
      viewBox="0 0 38 38"
      fill="none"
      aria-hidden="true"
      {...props}
    >
      <circle cx="19" cy="19" r="17" fill="#171a18" stroke="#232724" strokeWidth="1.5" />
      <circle
        cx="19"
        cy="19"
        r="12"
        stroke="#68b777"
        strokeWidth="1.75"
        strokeDasharray="24 6"
        className="og-spin-slow"
      />
      <circle cx="19" cy="19" r="3.2" fill="#68b777" />
      <circle cx="19" cy="10.5" r="1.4" fill="#8be09a" />
      <circle cx="19" cy="27.5" r="1.4" fill="#8be09a" />
      <circle cx="10.5" cy="19" r="1.4" fill="#9d8df1" />
      <circle cx="27.5" cy="19" r="1.4" fill="#9d8df1" />
    </svg>
  );
}

/** Lightweight 22x22 Cardano asset circular badge. */
export function TokenBadgeSvg({
  symbol,
  className,
}: {
  symbol: "tADA" | "USDM" | "DJED" | "iUSD";
  className?: string;
}) {
  const palette: Record<
    "tADA" | "USDM" | "DJED" | "iUSD",
    { bg: string; ring: string; fg: string; text: string }
  > = {
    tADA: { bg: "#122717", ring: "#68b777", fg: "#8be09a", text: "A" },
    USDM: { bg: "#0e2439", ring: "#93c5fd", fg: "#93c5fd", text: "$" },
    DJED: { bg: "#2d240b", ring: "#fcd34d", fg: "#fcd34d", text: "D" },
    iUSD: { bg: "#32121b", ring: "#fda4af", fg: "#fda4af", text: "i" },
  };
  const colors = palette[symbol];
  return (
    <svg
      width={22}
      height={22}
      viewBox="0 0 22 22"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="10" fill={colors.bg} stroke={colors.ring} strokeWidth="1.5" />
      <text
        x="11"
        y="14.5"
        textAnchor="middle"
        fill={colors.fg}
        fontFamily="IBM Plex Mono, ui-monospace, monospace"
        fontSize="10.5"
        fontWeight="600"
      >
        {colors.text}
      </text>
    </svg>
  );
}

/** Isometric Vault card SVG from Home Architecture section. */
export function IsometricVaultSvg(props: SVGProps<SVGSVGElement>) {
  return (
    <svg width={64} height={64} viewBox="0 0 64 64" fill="none" aria-hidden="true" {...props}>
      <polygon points="32,8 54,20 32,32 10,20" stroke="#68b777" strokeWidth="1.5" fill="#171a18" />
      <polygon points="10,20 32,32 32,54 10,42" stroke="#232724" strokeWidth="1.5" fill="#121413" />
      <polygon points="54,20 32,32 32,54 54,42" stroke="#232724" strokeWidth="1.5" fill="#0a0b0a" />
      <circle cx="43" cy="36" r="4" stroke="#68b777" strokeWidth="1.5" />
    </svg>
  );
}

/** Isometric Coin Stack & Clock SVG from Home Architecture section. */
export function IsometricCoinClockSvg(props: SVGProps<SVGSVGElement>) {
  return (
    <svg width={64} height={64} viewBox="0 0 64 64" fill="none" aria-hidden="true" {...props}>
      <ellipse cx="32" cy="44" rx="18" ry="8" stroke="#232724" strokeWidth="1.5" fill="#121413" />
      <ellipse cx="32" cy="35" rx="18" ry="8" stroke="#232724" strokeWidth="1.5" fill="#171a18" />
      <ellipse cx="32" cy="26" rx="18" ry="8" stroke="#68b777" strokeWidth="1.5" fill="#121413" />
      <path d="M32 22V26L36 28" stroke="#68b777" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** Isometric Guard Shield SVG from Home Architecture section. */
export function IsometricShieldSvg(props: SVGProps<SVGSVGElement>) {
  return (
    <svg width={64} height={64} viewBox="0 0 64 64" fill="none" aria-hidden="true" {...props}>
      <path
        d="M32 8L50 15V31C50 42.5 42.2 51.6 32 56C21.8 51.6 14 42.5 14 31V15L32 8Z"
        stroke="#9d8df1"
        strokeWidth="1.5"
        fill="#171a18"
      />
      <path
        d="M25 32L30 37L40 26"
        stroke="#68b777"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Directional Treasury -> Stream UTxO -> Recipient flow diagram for Claim view. */
export function ClaimFlowDiagramSvg(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 480 46"
      className="og-claim-flow-svg"
      role="img"
      aria-label="Treasury to Stream UTxO to Recipient flow"
      {...props}
    >
      <rect x="4" y="8" width="110" height="30" rx="15" fill="#121413" stroke="#232724" strokeWidth="1.5" />
      <text
        x="59"
        y="27"
        textAnchor="middle"
        fontFamily="Plus Jakarta Sans, sans-serif"
        fontSize="11"
        fontWeight="600"
        fill="#f5f6f5"
      >
        Treasury
      </text>
      <line
        x1="114"
        y1="23"
        x2="180"
        y2="23"
        stroke="#68b777"
        strokeWidth="2"
        strokeDasharray="6 4"
        className="og-flow-dash"
      />
      <rect x="180" y="8" width="120" height="30" rx="15" fill="#122717" stroke="#68b777" strokeWidth="1.5" />
      <text
        x="240"
        y="27"
        textAnchor="middle"
        fontFamily="Plus Jakarta Sans, sans-serif"
        fontSize="11"
        fontWeight="600"
        fill="#8be09a"
      >
        Stream UTxO
      </text>
      <line
        x1="300"
        y1="23"
        x2="366"
        y2="23"
        stroke="#9d8df1"
        strokeWidth="2"
        strokeDasharray="6 4"
        className="og-flow-dash"
      />
      <rect x="366" y="8" width="110" height="30" rx="15" fill="#141026" stroke="#9d8df1" strokeWidth="1.5" />
      <text
        x="421"
        y="27"
        textAnchor="middle"
        fontFamily="Plus Jakarta Sans, sans-serif"
        fontSize="11"
        fontWeight="600"
        fill="#9d8df1"
      >
        Recipient
      </text>
    </svg>
  );
}

/** Backwards-compatible flow connector alias. */
export function StreamFlowConnector(props: SVGProps<SVGSVGElement>) {
  return <ClaimFlowDiagramSvg {...props} />;
}

/** Faint oversized OUROGRANTS architectural wordmark in footer. */
export function FooterWordmarkSvg(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 1200 140" className="og-footer-wordmark-svg" role="presentation" aria-hidden="true" {...props}>
      <text
        x="50%"
        y="118"
        textAnchor="middle"
        fill="#141715"
        fontFamily="'Plus Jakarta Sans', sans-serif"
        fontWeight="700"
        fontSize="138"
        letterSpacing="-5"
      >
        OUROGRANTS
      </text>
    </svg>
  );
}

export function IconCopy({ size = 16, ...props }: IconProps) {
  return (
    <svg {...strokeBaseProps(size)} {...props}>
      <rect x="9" y="9" width="11" height="11" rx="2.5" />
      <path d="M5 15H4.5A2.5 2.5 0 0 1 2 12.5V4.5A2.5 2.5 0 0 1 4.5 2H12.5A2.5 2.5 0 0 1 15 4.5V5" />
    </svg>
  );
}

export function IconCheck({ size = 16, ...props }: IconProps) {
  return (
    <svg {...strokeBaseProps(size)} {...props}>
      <path d="M5 12.5L9.5 17L19 7" />
    </svg>
  );
}

export function IconCheckCircle({ size = 16, ...props }: IconProps) {
  return (
    <svg {...strokeBaseProps(size)} {...props}>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M8.5 12.2L10.9 14.6L15.6 9.6" />
    </svg>
  );
}

export function IconXCircle({ size = 16, ...props }: IconProps) {
  return (
    <svg {...strokeBaseProps(size)} {...props}>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M9.5 9.5L14.5 14.5" />
      <path d="M14.5 9.5L9.5 14.5" />
    </svg>
  );
}

export function IconWallet({ size = 16, ...props }: IconProps) {
  return (
    <svg {...strokeBaseProps(size)} {...props}>
      <rect x="2.5" y="5.5" width="19" height="14" rx="3" />
      <path d="M2.5 9.5H21.5" />
      <path d="M16 14H18.5" />
    </svg>
  );
}

export function IconShield({ size = 16, ...props }: IconProps) {
  return (
    <svg {...strokeBaseProps(size)} {...props}>
      <path d="M12 2.75L19.5 5.75V11.25C19.5 16.05 16.3 19.85 12 21.25C7.7 19.85 4.5 16.05 4.5 11.25V5.75L12 2.75Z" />
      <path d="M9.25 12.25L11.25 14.25L15.25 9.75" />
    </svg>
  );
}

export function IconRefresh({ size = 16, ...props }: IconProps) {
  return (
    <svg {...strokeBaseProps(size)} {...props}>
      <path d="M20 11A8 8 0 0 0 6.3 5.7L4 8" />
      <path d="M4 4V8H8" />
      <path d="M4 13A8 8 0 0 0 17.7 18.3L20 16" />
      <path d="M20 20V16H16" />
    </svg>
  );
}

export function IconArrowLeft({ size = 16, ...props }: IconProps) {
  return (
    <svg {...strokeBaseProps(size)} {...props}>
      <path d="M19 12H5" />
      <path d="M11 6L5 12L11 18" />
    </svg>
  );
}

export function IconArrowRight({ size = 16, ...props }: IconProps) {
  return (
    <svg {...strokeBaseProps(size)} {...props}>
      <path d="M5 12H19" />
      <path d="M13 6L19 12L13 18" />
    </svg>
  );
}

export function IconExternal({ size = 16, ...props }: IconProps) {
  return (
    <svg {...strokeBaseProps(size)} {...props}>
      <path d="M14 4H20V10" />
      <path d="M10 14L20 4" />
      <path d="M19 14V18.5A1.5 1.5 0 0 1 17.5 20H5.5A1.5 1.5 0 0 1 4 18.5V6.5A1.5 1.5 0 0 1 5.5 5H10" />
    </svg>
  );
}

export function IconHome({ size = 16, ...props }: IconProps) {
  return (
    <svg {...strokeBaseProps(size)} {...props}>
      <path d="M3 10.5L12 3.5L21 10.5V19.5A1.5 1.5 0 0 1 19.5 21H4.5A1.5 1.5 0 0 1 3 19.5V10.5Z" />
      <path d="M9.5 21V14H14.5V21" />
    </svg>
  );
}

export function IconGrid({ size = 16, ...props }: IconProps) {
  return (
    <svg {...strokeBaseProps(size)} {...props}>
      <rect x="3" y="3" width="7.5" height="7.5" rx="2" />
      <rect x="13.5" y="3" width="7.5" height="7.5" rx="2" />
      <rect x="3" y="13.5" width="7.5" height="7.5" rx="2" />
      <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" />
    </svg>
  );
}

export function IconWaves({ size = 16, ...props }: IconProps) {
  return (
    <svg {...strokeBaseProps(size)} {...props}>
      <path d="M2 7C4.5 5 7 5 9.5 7C12 9 14.5 9 17 7C19 5.4 20.5 5.4 22 6.5" />
      <path d="M2 12C4.5 10 7 10 9.5 12C12 14 14.5 14 17 12C19 10.4 20.5 10.4 22 11.5" />
      <path d="M2 17C4.5 15 7 15 9.5 17C12 19 14.5 19 17 17C19 15.4 20.5 15.4 22 16.5" />
    </svg>
  );
}

export function IconFileCode({ size = 16, ...props }: IconProps) {
  return (
    <svg {...strokeBaseProps(size)} {...props}>
      <path d="M14 3H6.5A2 2 0 0 0 4.5 5V19A2 2 0 0 0 6.5 21H17.5A2 2 0 0 0 19.5 19V8.5L14 3Z" />
      <path d="M14 3V8.5H19.5" />
      <path d="M10 13L8 15L10 17" />
      <path d="M14 13L16 15L14 17" />
    </svg>
  );
}

export function IconClock({ size = 16, ...props }: IconProps) {
  return (
    <svg {...strokeBaseProps(size)} {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7V12L15.5 14" />
    </svg>
  );
}

export function IconPlus({ size = 16, ...props }: IconProps) {
  return (
    <svg {...strokeBaseProps(size)} {...props}>
      <path d="M12 5V19" />
      <path d="M5 12H19" />
    </svg>
  );
}

export function IconFilter({ size = 16, ...props }: IconProps) {
  return (
    <svg {...strokeBaseProps(size)} {...props}>
      <path d="M3 5H21L14 13.2V19L10 21V13.2L3 5Z" />
    </svg>
  );
}

export function IconX({ size = 16, ...props }: IconProps) {
  return (
    <svg {...strokeBaseProps(size)} {...props}>
      <path d="M6 6L18 18" />
      <path d="M18 6L6 18" />
    </svg>
  );
}

export function IconMenu({ size = 18, ...props }: IconProps) {
  return (
    <svg {...strokeBaseProps(size)} {...props}>
      <path d="M4 7H20" />
      <path d="M4 12H20" />
      <path d="M4 17H20" />
    </svg>
  );
}

export function IconChevronDown({ size = 16, ...props }: IconProps) {
  return (
    <svg {...strokeBaseProps(size)} {...props}>
      <path d="M6 9L12 15L18 9" />
    </svg>
  );
}
