import {
  type ActivityEvent,
  parseStreamHash,
  streamHashHref,
  type StreamRef,
  type StreamStatus,
  type StreamViewModel,
} from "./ourogrants-data.js";

export interface StreamFilterCriteria {
  category: string;
  status: StreamStatus | "all";
}

export const OFFCHAIN_SDK_BUILDERS = [
  {
    symbol: "releaseStream",
    kind: "Single Release Builder",
    note: "Builds and submits one vesting stream through smart_wallet, period limit, and unit-tested, self-reviewed stream_guard.",
  },
  {
    symbol: "releaseBatch",
    kind: "Atomic Batch Builder",
    note: "Releases multiple linear_vesting outputs in one transaction with cumulative period tracking and optional label 67400 accounting metadata.",
  },
  {
    symbol: "payrollRunSpecs",
    kind: "Off-Chain Spec Helper",
    note: "Maps recipient payout rows sharing start, duration, and grace into BatchStreamSpec inputs.",
  },
  {
    symbol: "milestoneTrancheSpecs",
    kind: "Off-Chain Spec Helper",
    note: "Generates chronological milestone tranche specs for a beneficiary.",
  },
  {
    symbol: "recoverStream / recover",
    kind: "Locker Recovery Builder",
    note: "Reclaims unvested or expired stream funds back to the configured locker after recovery_time.",
  },
] as const;

export const CLI_RELEASE_TEMPLATE =
  'just release <beneficiary_addr> <ada> <duration_minutes> --program "Grants Q4" --category "Tooling"';

/** Accepts `#stream=<txhash>#<idx>`, `stream=<txhash>#<idx>`, or bare `<txhash>#<idx>`. */
export function parseStreamRefInput(rawInput: string): StreamRef | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("#")) {
    return parseStreamHash(trimmed);
  }
  if (trimmed.startsWith("stream=")) {
    return parseStreamHash(`#${trimmed}`);
  }
  return parseStreamHash(`#stream=${trimmed}`);
}

/** Builds a shareable `#stream=<txhash>#<index>` claim link anchored at window origin. */
export function buildClaimLinkUrl(
  origin: string,
  txHash: string,
  outputIndex: number,
): string {
  const cleanOrigin = origin.replace(/\/+$/, "");
  return `${cleanOrigin}/${streamHashHref(txHash, outputIndex)}`;
}

/** Filters active streams strictly by selected category and lifecycle status. */
export function filterDashboardStreams(
  streams: StreamViewModel[],
  filters: StreamFilterCriteria,
): StreamViewModel[] {
  return streams.filter((stream) => {
    const categoryName = stream.accountingMetadata?.category ?? "Uncategorized";
    const categoryMatches =
      filters.category === "all" || categoryName === filters.category;
    const statusMatches =
      filters.status === "all" || stream.status === filters.status;
    return categoryMatches && statusMatches;
  });
}

/** Filters activity timeline items by active label 67400 category (public visibility only). */
export function filterDashboardActivity(
  activity: ActivityEvent[],
  category: string,
): ActivityEvent[] {
  if (category === "all") return activity;
  return activity.filter(
    (event) => (event.accountingMetadata?.category ?? "Uncategorized") === category,
  );
}

/** Infers a display token badge symbol from a Blockfrost native asset unit or policy/hex name. */
export function inferTokenSymbol(unit: string): string {
  if (unit === "lovelace" || unit === "") return "tADA";
  const hexName = unit.slice(56);
  if (hexName) {
    let ascii = "";
    for (let i = 0; i + 1 < hexName.length; i += 2) {
      const code = Number.parseInt(hexName.slice(i, i + 2), 16);
      if (code >= 32 && code <= 126) {
        ascii += String.fromCharCode(code);
      }
    }
    const clean = ascii.trim().toUpperCase();
    if (clean === "USDM" || clean === "DJED" || clean === "IUSD") {
      return clean === "IUSD" ? "iUSD" : clean;
    }
    if (clean.length > 0 && clean.length <= 8) {
      return clean;
    }
  }
  return "TOKEN";
}

/** Formats remaining milliseconds cleanly using tabular countdown text. */
export function formatCountdownMs(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return "00m 00s";
  }
  const totalSec = Math.floor(remainingMs / 1000);
  const days = Math.floor(totalSec / 86_400);
  const hours = Math.floor((totalSec % 86_400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (days > 0) return `${days}d ${pad(hours)}h ${pad(mins)}m`;
  if (hours > 0) return `${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`;
  return `${pad(mins)}m ${pad(secs)}s`;
}

/** Validates a safe deployment profile slug `[a-zA-Z0-9_-]+`. */
export function normalizeProfileParam(raw: string | null | undefined): string | null {
  const cleaned = raw?.trim();
  return cleaned && /^[a-zA-Z0-9_-]+$/.test(cleaned) ? cleaned : null;
}

/** Returns human-readable summary pill text for Lace connection status in navbar. */
export function formatLaceNavbarStatus(params: {
  wrongTestnetDetected?: boolean;
  networkId?: number;
  changeAddress?: string;
} | null): { label: string; tone: "neutral" | "ok" | "error" } {
  if (!params) {
    return { label: "Lace: Not Connected", tone: "neutral" };
  }
  if (params.wrongTestnetDetected || params.networkId !== 0) {
    return { label: "Lace: Wrong Network", tone: "error" };
  }
  const addr = params.changeAddress ?? "";
  const short =
    addr.length > 18 ? `${addr.slice(0, 12)}…${addr.slice(-6)}` : addr;
  return { label: `Lace Preprod · ${short || "Ready"}`, tone: "ok" };
}
