import { describe, expect, it } from "vitest";

import { type ActivityEvent, type StreamViewModel } from "./ourogrants-data.js";
import {
  advanceStreamForChainTime,
  buildClaimLinkUrl,
  CLI_RELEASE_TEMPLATE,
  EXECUTION_MODULES,
  filterDashboardActivity,
  filterDashboardStreams,
  formatCliReleaseCommand,
  formatCountdownMs,
  formatLaceButtonText,
  formatLaceNavbarStatus,
  inferTokenSymbol,
  normalizeProfileParam,
  OFFCHAIN_SDK_BUILDERS,
  parseStreamRefInput,
  PRESET_CATEGORY_CHIPS,
  resolvePageViewFromHash,
  sanitizeUserMessage,
} from "./ui-helpers.js";

const SAMPLE_HASH_A = "a".repeat(64);
const SAMPLE_HASH_B = "b".repeat(64);
const SAMPLE_LOCKER = { kind: "key" as const, hash: "11".repeat(28) };

function makeSampleStream(opts: {
  txHash: string;
  status: StreamViewModel["status"];
  category?: string;
}): StreamViewModel {
  return {
    txHash: opts.txHash,
    outputIndex: 0,
    outRef: `${opts.txHash}#0`,
    datum: {
      beneficiary: { kind: "key", hash: "22".repeat(28) },
      locker: SAMPLE_LOCKER,
      vesting: [{ policyId: "", assetName: "", total: 5_000_000n }],
      startTime: 1_797_002_432_000,
      endTime: 1_797_002_552_000,
      recoveryTime: 1_797_002_612_000,
    },
    totalAdaLovelace: 5_000_000n,
    heldLovelace: 5_000_000n,
    vestedLovelace: 2_500_000n,
    requiredRemainderLovelace: 2_500_000n,
    claimableNowLovelace: 2_500_000n,
    vestedPercent: 50,
    status: opts.status,
    verified: true,
    accountingMetadata: opts.category ? { category: opts.category } : null,
  };
}

describe("OuroGrants frontend UI helpers", () => {
  it("parses stream lookup inputs and builds canonical #stream=<txhash>#<idx> claim links", () => {
    expect(parseStreamRefInput(`#stream=${SAMPLE_HASH_A.toUpperCase()}#1`)).toEqual({
      txHash: SAMPLE_HASH_A,
      outputIndex: 1,
      outRef: `${SAMPLE_HASH_A}#1`,
    });
    expect(parseStreamRefInput(`stream=${SAMPLE_HASH_A}#2`)).toEqual({
      txHash: SAMPLE_HASH_A,
      outputIndex: 2,
      outRef: `${SAMPLE_HASH_A}#2`,
    });
    expect(parseStreamRefInput(`${SAMPLE_HASH_A}#0`)).toEqual({
      txHash: SAMPLE_HASH_A,
      outputIndex: 0,
      outRef: `${SAMPLE_HASH_A}#0`,
    });
    expect(parseStreamRefInput("bad-ref")).toBeNull();
    expect(parseStreamRefInput("")).toBeNull();

    expect(buildClaimLinkUrl("http://127.0.0.1:4173/", SAMPLE_HASH_A.toUpperCase(), 3)).toBe(
      `http://127.0.0.1:4173/#stream=${SAMPLE_HASH_A}#3`,
    );
  });

  it("filters dashboard streams and activity by category and lifecycle status", () => {
    const streams: StreamViewModel[] = [
      makeSampleStream({ txHash: SAMPLE_HASH_A, status: "Vesting", category: "Tooling" }),
      makeSampleStream({ txHash: SAMPLE_HASH_B, status: "Fully Vested" }),
    ];

    expect(
      filterDashboardStreams(streams, { category: "all", status: "all" }),
    ).toHaveLength(2);
    expect(
      filterDashboardStreams(streams, { category: "Tooling", status: "all" }).map(
        (s) => s.txHash,
      ),
    ).toEqual([SAMPLE_HASH_A]);
    expect(
      filterDashboardStreams(streams, {
        category: "Uncategorized",
        status: "Fully Vested",
      }).map((s) => s.txHash),
    ).toEqual([SAMPLE_HASH_B]);
    expect(
      filterDashboardStreams(streams, {
        category: "Tooling",
        status: "Recoverable",
      }),
    ).toHaveLength(0);

    const events: ActivityEvent[] = [
      {
        txHash: SAMPLE_HASH_A,
        blockHeight: 10,
        blockTimeMs: 1_000,
        kind: "Release Stream",
        summary: "Released Tooling",
        verified: true,
        accountingMetadata: { category: "Tooling" },
      },
      {
        txHash: SAMPLE_HASH_B,
        blockHeight: 11,
        blockTimeMs: 2_000,
        kind: "Treasury Deposit",
        summary: "Deposit",
        verified: true,
      },
    ];
    expect(filterDashboardActivity(events, "all")).toHaveLength(2);
    expect(filterDashboardActivity(events, "Tooling").map((e) => e.txHash)).toEqual([
      SAMPLE_HASH_A,
    ]);
    expect(
      filterDashboardActivity(events, "Uncategorized").map((e) => e.txHash),
    ).toEqual([SAMPLE_HASH_B]);
  });

  it("formats token badges, countdowns, deployment profiles, and Lace navbar states safely", () => {
    expect(inferTokenSymbol("lovelace")).toBe("tADA");
    expect(inferTokenSymbol(`${"a".repeat(56)}5553444d`)).toBe("USDM");
    expect(inferTokenSymbol(`${"b".repeat(56)}444a4544`)).toBe("DJED");
    expect(inferTokenSymbol(`${"c".repeat(56)}69555344`)).toBe("iUSD");

    expect(formatCountdownMs(0)).toBe("00m 00s");
    expect(formatCountdownMs(65_000)).toBe("01m 05s");
    expect(formatCountdownMs(3_661_000)).toBe("01h 01m 01s");

    expect(normalizeProfileParam("preprod")).toBe("preprod");
    expect(normalizeProfileParam(" ../secret ")).toBeNull();

    expect(formatLaceNavbarStatus(null)).toEqual({
      label: "Lace: Not Connected",
      tone: "neutral",
    });
    expect(
      formatLaceNavbarStatus({ wrongTestnetDetected: true, networkId: 1 }),
    ).toEqual({
      label: "Lace: Wrong Network",
      tone: "error",
    });
    expect(
      formatLaceNavbarStatus({
        wrongTestnetDetected: false,
        networkId: 0,
        changeAddress: "addr_test1qrz6mrg3f7uh5w4mmn5sy5v4059kzuy5gxad5x07lhjvmxfmn7e",
      }),
    ).toEqual({
      label: "Lace Preprod · addr_test1qr…xfmn7e",
      tone: "ok",
    });
  });

  it("documents only exported off-chain builders and contains zero forbidden strings", () => {
    const text = JSON.stringify({ OFFCHAIN_SDK_BUILDERS, CLI_RELEASE_TEMPLATE });
    expect(text).not.toMatch(/audited/i);
    expect(text).not.toContain("withServiceFeeStreamSpecs");
    expect(OFFCHAIN_SDK_BUILDERS.map((b) => b.symbol)).toEqual([
      "releaseStream",
      "releaseBatch",
      "payrollRunSpecs",
      "milestoneTrancheSpecs",
      "recoverStream / recover",
    ]);
  });

  it("resolves views, formats CLI release planner commands, and sanitizes internal error strings", () => {
    expect(resolvePageViewFromHash(`#stream=${SAMPLE_HASH_A}#0`)).toBe("claim");
    expect(resolvePageViewFromHash("#overview")).toBe("overview");
    expect(resolvePageViewFromHash("#streams")).toBe("streams");
    expect(resolvePageViewFromHash("#contracts")).toBe("contracts");
    expect(resolvePageViewFromHash("#unknown")).toBeNull();

    expect(EXECUTION_MODULES.map((m) => m.tabLabel)).toEqual([
      "Linear Streams",
      "Treasury Vault",
      "Batch Payroll · SDK and CLI",
      "Milestone Grants · SDK and CLI",
    ]);
    expect(PRESET_CATEGORY_CHIPS).toEqual(["Grants", "Payroll", "Tooling", "Milestones"]);

    expect(
      formatCliReleaseCommand({
        beneficiary: "addr_test1qrecipient",
        amountAda: "50",
        durationMinutes: "60",
        program: "Core Q4",
        category: "Tooling",
      }),
    ).toBe(
      'just release addr_test1qrecipient 50 60 --program "Core Q4" --category "Tooling"',
    );

    expect(
      sanitizeUserMessage("Missing BLOCKFROST_PROJECT_ID in frontend/.env.local"),
    ).toBe("Live chain service is unavailable right now. Please try again shortly.");
    expect(sanitizeUserMessage("Lace wallet not detected")).toBe("Lace wallet not detected");

    expect(formatLaceButtonText({ connected: false })).toEqual({
      label: "Connect Wallet",
      isSynced: false,
    });
    expect(formatLaceButtonText({ connected: true, wrongNetwork: false })).toEqual({
      label: "Connected",
      isSynced: true,
    });
    expect(formatLaceButtonText({ connected: true, wrongNetwork: true })).toEqual({
      label: "Wrong Network",
      isSynced: false,
    });

    const baseStream = makeSampleStream({ txHash: SAMPLE_HASH_A, status: "Scheduled" });
    const halfway = advanceStreamForChainTime(
      baseStream,
      baseStream.datum.startTime +
        (baseStream.datum.endTime - baseStream.datum.startTime) / 2,
    );
    expect(halfway.status).toBe("Vesting");
    expect(halfway.claimableNowLovelace).toBeGreaterThan(0n);
  });
});
