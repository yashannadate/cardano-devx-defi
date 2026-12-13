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

/** Original geometric OuroGrants stream-vault emblem (twin vesting arcs + anchor dot). */
export function OuroGrantsMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={32}
      height={32}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      {...props}
    >
      <rect
        x="1"
        y="1"
        width="30"
        height="30"
        rx="10"
        fill="#14151f"
        stroke="rgba(255,255,255,0.16)"
        strokeWidth="1.25"
      />
      <path
        d="M8.5 19.5C11 14 14.5 11.5 23.5 11.5"
        stroke="#a78bfa"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M8.5 22.5C12.5 18 16.5 16.25 23.5 16.25"
        stroke="#34d399"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeDasharray="3 3"
      />
      <circle cx="9.25" cy="12" r="2.25" fill="#f4f4f8" />
    </svg>
  );
}

/** Subtle architectural horizon wave across the dark Hero section bottom. */
export function HeroStreamWave(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="100%"
      height={36}
      viewBox="0 0 1200 36"
      preserveAspectRatio="none"
      fill="none"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M0 24 C 180 8, 360 32, 540 18 C 720 4, 900 28, 1200 12"
        stroke="#a78bfa"
        strokeWidth="1.5"
        strokeOpacity="0.45"
      />
      <path
        d="M0 30 C 200 20, 420 34, 620 24 C 820 14, 1000 30, 1200 20"
        stroke="#34d399"
        strokeWidth="1.25"
        strokeOpacity="0.35"
        strokeDasharray="6 6"
      />
    </svg>
  );
}

/** Compact Ada treasury coin indicator with orbital cadence ring. */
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
      <circle
        cx="19"
        cy="19"
        r="17"
        stroke="#7c3aed"
        strokeWidth="1.5"
        strokeDasharray="5 4"
        className="og-coin-ring"
      />
      <circle
        cx="19"
        cy="19"
        r="12.5"
        fill="#14151f"
        stroke="rgba(167,139,250,0.45)"
        strokeWidth="1.5"
      />
      <path
        d="M19 12.2L23.5 24.8M19 12.2L14.5 24.8M15.8 20.6H22.2M14.8 18.1H23.2"
        stroke="#f4f4f8"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx="31.5"
        cy="8.5"
        r="3"
        fill="#10b981"
        stroke="#0d0e14"
        strokeWidth="1.25"
      />
    </svg>
  );
}

/** 22x22 circular Cardano asset badge for readable balance rows on dark or light surfaces. */
export function TokenBadgeSvg({
  symbol,
  ...rest
}: { symbol: string } & SVGProps<SVGSVGElement>) {
  const normalized = symbol.toUpperCase();
  const palette: Record<
    string,
    { bg: string; border: string; ink: string; glyph: string }
  > = {
    TADA: { bg: "#1b1630", border: "#7c3aed", ink: "#ddd6fe", glyph: "₳" },
    ADA: { bg: "#1b1630", border: "#7c3aed", ink: "#ddd6fe", glyph: "₳" },
    USDM: { bg: "#0d2920", border: "#10b981", ink: "#6ee7b7", glyph: "$" },
    DJED: { bg: "#29210a", border: "#eab308", ink: "#fde047", glyph: "D" },
    IUSD: { bg: "#122138", border: "#60a5fa", ink: "#bfdbfe", glyph: "i" },
  };
  const theme = palette[normalized] ?? {
    bg: "#1b1d28",
    border: "#64697d",
    ink: "#e4e4ec",
    glyph: normalized.slice(0, 1) || "•",
  };

  return (
    <svg
      width={22}
      height={22}
      viewBox="0 0 22 22"
      fill="none"
      aria-hidden="true"
      {...rest}
    >
      <circle
        cx="11"
        cy="11"
        r="10"
        fill={theme.bg}
        stroke={theme.border}
        strokeWidth="1.5"
      />
      <text
        x="11"
        y="14.5"
        textAnchor="middle"
        fill={theme.ink}
        fontSize="10.5"
        fontWeight="700"
        fontFamily="Space Grotesk, Inter, system-ui, sans-serif"
      >
        {theme.glyph}
      </text>
    </svg>
  );
}

/** 132x26 animated stream flow connector inside #stream=<outRef> Claim View. */
export function StreamFlowConnector(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={132}
      height={26}
      viewBox="0 0 132 26"
      fill="none"
      aria-hidden="true"
      {...props}
    >
      <circle
        cx="9"
        cy="13"
        r="6"
        fill="#1e1736"
        stroke="#a78bfa"
        strokeWidth="1.5"
      />
      <circle cx="9" cy="13" r="2.2" fill="#a78bfa" />
      <line
        x1="17"
        y1="13"
        x2="112"
        y2="13"
        stroke="rgba(255,255,255,0.16)"
        strokeWidth="2"
      />
      <line
        x1="17"
        y1="13"
        x2="112"
        y2="13"
        stroke="#a78bfa"
        strokeWidth="2"
        strokeDasharray="6 6"
        className="og-flow-dash"
      />
      <path
        d="M110 8.5L118 13L110 17.5"
        stroke="#34d399"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx="123"
        cy="13"
        r="6"
        fill="#0d2920"
        stroke="#34d399"
        strokeWidth="1.5"
      />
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

export function IconExternal({ size = 16, ...props }: IconProps) {
  return (
    <svg {...strokeBaseProps(size)} {...props}>
      <path d="M14 4H20V10" />
      <path d="M10 14L20 4" />
      <path d="M19 14V18.5A1.5 1.5 0 0 1 17.5 20H5.5A1.5 1.5 0 0 1 4 18.5V6.5A1.5 1.5 0 0 1 5.5 5H10" />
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
