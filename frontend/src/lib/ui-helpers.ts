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

export type PageView = "home" | "overview" | "streams" | "contracts" | "claim";

export type ExecutionModuleKey = "linear" | "vault" | "payroll" | "milestones";

export interface ExecutionModuleSpec {
  key: ExecutionModuleKey;
  tabLabel: string;
  badge: string;
  eyebrow: string;
  title: string;
  description: string;
  targetView: PageView;
  ctaLabel: string;
  policyLabel: string;
}

export const EXECUTION_MODULES: readonly ExecutionModuleSpec[] = [
  {
    key: "linear",
    tabLabel: "Linear Streams",
    badge: "Live",
    eyebrow: "On-chain UTxO receipt",
    title: "Second-by-second linear vesting",
    description:
      "Each stream locks ADA under linear_vesting rules. Recipients verify prerequisites and claim vested ADA directly in the browser with Lace.",
    targetView: "streams",
    ctaLabel: "Open Streams",
    policyLabel: "2-of-3 approval",
  },
  {
    key: "vault",
    tabLabel: "Treasury Vault",
    badge: "Live",
    eyebrow: "NFT-gated smart wallet",
    title: "Smart wallet treasury & rolling caps",
    description:
      "Every treasury spend must preserve the wallet NFT, obey rolling period spending limits, and clear unit-tested and self-reviewed stream_guard checks.",
    targetView: "overview",
    ctaLabel: "Open Overview",
    policyLabel: "Period spend limit",
  },
  {
    key: "payroll",
    tabLabel: "Batch Payroll · SDK and CLI",
    badge: "SDK and CLI",
    eyebrow: "Off-chain builder · releaseBatch",
    title: "Atomic multi-recipient payroll runs",
    description:
      "Combine multiple linear ADA streams in one transaction using payrollRunSpecs with cumulative period tracking and Label 67400 public accounting.",
    targetView: "contracts",
    ctaLabel: "Contracts & CLI",
    policyLabel: "Off-chain convention",
  },
  {
    key: "milestones",
    tabLabel: "Milestone Grants · SDK and CLI",
    badge: "SDK and CLI",
    eyebrow: "Off-chain builder · milestoneTrancheSpecs",
    title: "Staged tranche releases per team",
    description:
      "Schedule chronological ADA tranches that unlock across delivery dates while the wallet admin can reconfigure treasury parameters as needed.",
    targetView: "contracts",
    ctaLabel: "Contracts & CLI",
    policyLabel: "Public accounting",
  },
] as const;

export const PRESET_CATEGORY_CHIPS = [
  "Grants",
  "Payroll",
  "Tooling",
  "Milestones",
] as const;

export function resolvePageViewFromHash(hash: string): PageView | null {
  const clean = hash.trim().toLowerCase();
  if (clean.startsWith("#stream=")) return "claim";
  if (clean === "#overview") return "overview";
  if (clean === "#streams") return "streams";
  if (clean === "#contracts") return "contracts";
  if (clean === "#claim") return "claim";
  if (clean === "#home") return "home";
  return null;
}

export function formatCliReleaseCommand(input: {
  beneficiary: string;
  amountAda: string;
  durationMinutes: string;
  program?: string;
  category?: string;
}): string {
  const addr = input.beneficiary.trim() || "<beneficiary_addr>";
  const ada = input.amountAda.trim() || "25";
  const mins = input.durationMinutes.trim() || "120";
  const program = (input.program ?? "").trim();
  const category = (input.category ?? "").trim();
  const safeQuote = (val: string) => val.replace(/["`$\\]/g, "");
  let cmd = `just release ${addr} ${ada} ${mins}`;
  if (program) cmd += ` --program "${safeQuote(program)}"`;
  if (category) cmd += ` --category "${safeQuote(category)}"`;
  return cmd;
}

export function sanitizeUserMessage(message: string): string {
  const trimmed = message.trim();
  if (!trimmed) {
    return "Unable to complete request right now. Please try again.";
  }
  if (
    /\.env|deployments\/|BLOCKFROST|DEMETER|MNEMONIC|127\.0\.0\.1|localhost|blocks\/latest|PROXY/i.test(
      trimmed,
    )
  ) {
    return "Live chain service is unavailable right now. Please try again shortly.";
  }
  return trimmed;
}

export function formatLaceButtonText(params: {
  connected: boolean;
  wrongNetwork?: boolean;
}): { label: string; isSynced: boolean } {
  if (!params.connected) {
    return { label: "Connect Wallet", isSynced: false };
  }
  if (params.wrongNetwork) {
    return { label: "Connect · Wrong Network", isSynced: false };
  }
  return { label: "Connect", isSynced: true };
}

/** Advances a StreamViewModel snapshot live to `chainTimeMs` using exact linear vesting rules. */
export function advanceStreamForChainTime(
  stream: StreamViewModel,
  chainTimeMs: number,
): StreamViewModel {
  const { startTime, endTime, recoveryTime } = stream.datum;
  const total = stream.totalAdaLovelace;
  let vestedLovelace = 0n;
  if (chainTimeMs >= endTime) {
    vestedLovelace = total;
  } else if (chainTimeMs > startTime && endTime > startTime) {
    const elapsed = BigInt(Math.floor(chainTimeMs - startTime));
    const duration = BigInt(Math.floor(endTime - startTime));
    vestedLovelace = (total * elapsed) / duration;
  }

  const requiredRemainderLovelace =
    total > vestedLovelace ? total - vestedLovelace : 0n;
  let claimableNowLovelace = 0n;
  if (chainTimeMs >= endTime) {
    claimableNowLovelace = stream.heldLovelace;
  } else if (stream.heldLovelace > requiredRemainderLovelace) {
    claimableNowLovelace = stream.heldLovelace - requiredRemainderLovelace;
  }

  let status: StreamStatus = "Scheduled";
  if (chainTimeMs > recoveryTime) {
    status = "Recoverable";
  } else if (chainTimeMs >= endTime) {
    status = "Fully Vested";
  } else if (chainTimeMs > startTime) {
    status = "Vesting";
  }

  const vestedPercent =
    total > 0n ? Number((vestedLovelace * 10_000n) / total) / 100 : 0;

  return {
    ...stream,
    vestedLovelace,
    requiredRemainderLovelace,
    claimableNowLovelace,
    vestedPercent,
    status,
  };
}
