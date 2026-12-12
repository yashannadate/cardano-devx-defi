import { describe, expect, it } from "vitest";

import {
  classifyProtocolTransaction,
  computeCategorySpendSummary,
  computeOperationsSummary,
  computePeriodUsage,
  computeVestedQuantity,
  computeVerifiedStreamTotals,
  decodeSettingsDatum,
  decodeVestingDatum,
  decodeWalletDatum,
  type DeploymentManifest,
  didTxSpendTreasuryNft,
  extractAccountingMetadata,
  filterStreamsByLocker,
  OUROGRANTS_ACCOUNTING_METADATA_LABEL,
  parseStreamHash,
  streamHashHref,
  type StreamViewModel,
} from "./ourogrants-data.js";

// Verbatim public inline datum hex payloads captured from Preprod txs:
// - c74d0085... (settings.launch)
// - d3e7ea09...#0 (release VestingDatum)
// - d3e7ea09...#1 (release WalletDatum)
const PREPROD_SETTINGS_DATUM_HEX =
  "d8799fd8799f9f581ce17e69ff281a734f5f99791c5b674c9f497321e0c19ac658450260cf581c5354249ffa84a4d501a8cd66fa7b721ba450775f068e08b9c51c91e6581c59fd23290a24bf06cdc63c9181133747661419d73d75ed2a4701f0ebff02ffd87a80d87a80ff";

const PREPROD_VESTING_DATUM_HEX =
  "d8799fd8799f581cc5ad8d114fb97a3abbdce90251957d0b61709441bada19fefde4cd99ffd8799f581ce17e69ff281a734f5f99791c5b674c9f497321e0c19ac658450260cfff9fd8799f40401a004c4b40ffff1b000001a265b10e001b000001a265b2e2c01b000001a265b3cd20ff";

const PREPROD_WALLET_DATUM_HEX =
  "d8799fa2581c592127e94e495624a47f1ecca30cb689c5b1a92a3b75342b6236d969d8799f1b000001a265d530001a004c4b40ff581c97f91384bfbcebb39893c61ced0b5f20bb0a27f67723abad8ddd354200a0ff";

const MANIFEST: DeploymentManifest = {
  network: "preprod",
  networkId: 0,
  walletTokenName: "57414c4c4554",
  walletNftUnit:
    "ab83023009d25a1f790d0eb44d3eaea66f92097bdd1064a2b1bae3bc57414c4c4554",
  locker: {
    kind: "key",
    hash: "e17e69ff281a734f5f99791c5b674c9f497321e0c19ac658450260cf",
    address:
      "addr_test1qrshu60l9qd8xn6ln9u3ckm8fj05juepurqe43jcg5pxpnmjky9tncjqakmmda0qx8tjf3cnu6u3xxdgwwdflpk26kcqaxk4h8",
  },
  scriptAddresses: {
    settings: "addr_test1wq5ayc8ka6h78clrp808nezpmxhwd89hd0gamfmrwpzns4gmm0tn3",
    wallet: "addr_test1wz4cxq3sp8f958mep58tgnf746nxlysf00w3qe9zkxaw80quqcjfl",
    vesting: "addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq",
    referenceScriptStore:
      "addr_test1wpfdc02rkmfyvh5kzzwwwk4kr2l9a8qa3g7feehl3ga022qez7f2d",
  },
  scriptHashes: {
    settings: "29d260f6eeafe3e3e309de79e441d9aee69cb76bd1dda76370453855",
    wallet: "ab83023009d25a1f790d0eb44d3eaea66f92097bdd1064a2b1bae3bc",
    vesting: "22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1",
    periodLimit: "592127e94e495624a47f1ecca30cb689c5b1a92a3b75342b6236d969",
    streamGuard: "97f91384bfbcebb39893c61ced0b5f20bb0a27f67723abad8ddd3542",
  },
  policyIds: {
    settings: "29d260f6eeafe3e3e309de79e441d9aee69cb76bd1dda76370453855",
    smartWallet: "ab83023009d25a1f790d0eb44d3eaea66f92097bdd1064a2b1bae3bc",
  },
  referenceScripts: {
    settings: {
      txHash: "5df3069a09affe4d4ecc3b2a10ae76339132494c483df40207dfe60ed88533c4",
      outputIndex: 0,
      scriptHash: "29d260f6eeafe3e3e309de79e441d9aee69cb76bd1dda76370453855",
      address: "addr_test1wpfdc02rkmfyvh5kzzwwwk4kr2l9a8qa3g7feehl3ga022qez7f2d",
    },
    wallet: {
      txHash: "5df3069a09affe4d4ecc3b2a10ae76339132494c483df40207dfe60ed88533c4",
      outputIndex: 1,
      scriptHash: "ab83023009d25a1f790d0eb44d3eaea66f92097bdd1064a2b1bae3bc",
      address: "addr_test1wpfdc02rkmfyvh5kzzwwwk4kr2l9a8qa3g7feehl3ga022qez7f2d",
    },
    vesting: {
      txHash: "5df3069a09affe4d4ecc3b2a10ae76339132494c483df40207dfe60ed88533c4",
      outputIndex: 2,
      scriptHash: "22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1",
      address: "addr_test1wpfdc02rkmfyvh5kzzwwwk4kr2l9a8qa3g7feehl3ga022qez7f2d",
    },
    periodLimit: {
      txHash: "446b31dc1695c9958920f824b5115c8ceae0101088a3783409cc7ffcc99f57f4",
      outputIndex: 0,
      scriptHash: "592127e94e495624a47f1ecca30cb689c5b1a92a3b75342b6236d969",
      address: "addr_test1wpfdc02rkmfyvh5kzzwwwk4kr2l9a8qa3g7feehl3ga022qez7f2d",
    },
    streamGuard: {
      txHash: "446b31dc1695c9958920f824b5115c8ceae0101088a3783409cc7ffcc99f57f4",
      outputIndex: 1,
      scriptHash: "97f91384bfbcebb39893c61ced0b5f20bb0a27f67723abad8ddd3542",
      address: "addr_test1wpfdc02rkmfyvh5kzzwwwk4kr2l9a8qa3g7feehl3ga022qez7f2d",
    },
  },
  transactions: {
    settingsLaunch:
      "c74d008569c10c05c3c80b26664937b75407a2fc65ccdb3edac7fb2557ec23c3",
    walletMint:
      "637db4b878a007cdc14b009cf60c4517f629b1e1934765434e81a05f2c4de95a",
    treasuryDeposit:
      "898cd104b028dbd92ed464e361ccd07090cf136fddbd06f4b480bf6324d5ce72",
    publishRefScripts1:
      "5df3069a09affe4d4ecc3b2a10ae76339132494c483df40207dfe60ed88533c4",
    publishRefScripts2:
      "446b31dc1695c9958920f824b5115c8ceae0101088a3783409cc7ffcc99f57f4",
    release:
      "d3e7ea09376bc37a2b14017c18ee3a220d3656b828070d2a8b29874deee7213a",
    claim:
      "5cc2dee76effdc7443af3353bcaeffa57809a79b519ce732062c5776791837f7",
  },
  parameters: {
    periodLimit: { intervalMs: 3_600_000, maxSpendLovelace: "25000000" },
    streamGuard: {
      maxReleaseLovelace: "10000000",
      minDurationMs: 60_000,
      minGraceMs: 60_000,
    },
    walletConfig: {
      threshold: 2,
      members: [
        "e17e69ff281a734f5f99791c5b674c9f497321e0c19ac658450260cf",
        "5354249ffa84a4d501a8cd66fa7b721ba450775f068e08b9c51c91e6",
        "59fd23290a24bf06cdc63c9181133747661419d73d75ed2a4701f0eb",
      ],
    },
  },
};

describe("OuroGrants Preprod CBOR decoders and chain-time state math", () => {
  it("decodes real Preprod SettingsDatum, WalletDatum, and VestingDatum CBOR", () => {
    const settings = decodeSettingsDatum(PREPROD_SETTINGS_DATUM_HEX);
    expect(settings).toEqual({
      threshold: 2,
      members: MANIFEST.parameters.walletConfig.members,
      hasPendingProposal: false,
    });

    const wallet = decodeWalletDatum(
      PREPROD_WALLET_DATUM_HEX,
      MANIFEST.scriptHashes.periodLimit,
      MANIFEST.scriptHashes.streamGuard,
    );
    expect(wallet.spenderHashes).toEqual([
      MANIFEST.scriptHashes.periodLimit,
      MANIFEST.scriptHashes.streamGuard,
    ]);
    expect(wallet.periodState).toEqual({
      periodEndMs: 1_797_004_800_000,
      accSpendLovelace: 5_000_000n,
    });
    expect(wallet.streamGuardState).toBe(0n);

    const vesting = decodeVestingDatum(PREPROD_VESTING_DATUM_HEX);
    expect(vesting).toEqual({
      beneficiary: {
        kind: "key",
        hash: "c5ad8d114fb97a3abbdce90251957d0b61709441bada19fefde4cd99",
      },
      locker: {
        kind: "key",
        hash: "e17e69ff281a734f5f99791c5b674c9f497321e0c19ac658450260cf",
      },
      vesting: [{ policyId: "", assetName: "", total: 5_000_000n }],
      startTime: 1_797_002_432_000,
      endTime: 1_797_002_552_000,
      recoveryTime: 1_797_002_612_000,
    });
  });

  it("filters vesting UTxOs strictly by locker and computes ticker from chainTimeMs", () => {
    const wrongLockerHex = PREPROD_VESTING_DATUM_HEX.replace(
      "e17e69ff281a734f5f99791c5b674c9f497321e0c19ac658450260cf",
      "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    );
    const midpointMs = 1_797_002_432_000 + 60_000;
    const verifiedTxHash = "1".repeat(64);
    const spoofedTxHash = "5".repeat(64);

    const { streams, ignoredCount } = filterStreamsByLocker(
      [
        {
          tx_hash: verifiedTxHash,
          output_index: 0,
          amount: [{ unit: "lovelace", quantity: "5000000" }],
          inline_datum: PREPROD_VESTING_DATUM_HEX,
        },
        {
          tx_hash: spoofedTxHash,
          output_index: 0,
          amount: [{ unit: "lovelace", quantity: "9000000" }],
          inline_datum: PREPROD_VESTING_DATUM_HEX,
        },
        {
          tx_hash: "2".repeat(64),
          output_index: 0,
          amount: [{ unit: "lovelace", quantity: "5000000" }],
          inline_datum: wrongLockerHex,
        },
        {
          tx_hash: "3".repeat(64),
          output_index: 0,
          amount: [{ unit: "lovelace", quantity: "2000000" }],
          inline_datum: "not-valid-cbor",
        },
        {
          tx_hash: "4".repeat(64),
          output_index: 1,
          amount: [{ unit: "lovelace", quantity: "2000000" }],
          inline_datum: null,
        },
      ],
      MANIFEST.locker,
      midpointMs,
      new Set([verifiedTxHash]),
    );

    expect(ignoredCount).toBe(3);
    expect(streams).toHaveLength(2);
    expect(streams[0]!.outRef).toBe(`${verifiedTxHash}#0`);
    expect(streams[0]!.verified).toBe(true);
    expect(streams[0]!.vestedLovelace).toBe(2_500_000n);
    expect(streams[0]!.claimableNowLovelace).toBe(2_500_000n);
    expect(streams[0]!.vestedPercent).toBe(50);
    expect(streams[0]!.status).toBe("Vesting");

    // Spoofed stream with our locker stays "unverified" and is excluded from totals
    expect(streams[1]!.outRef).toBe(`${spoofedTxHash}#0`);
    expect(streams[1]!.verified).toBe(false);

    const totals = computeVerifiedStreamTotals(streams);
    expect(totals).toEqual({
      verifiedCount: 1,
      unverifiedCount: 1,
      verifiedLockedLovelace: 5_000_000n,
      verifiedVestedLovelace: 2_500_000n,
      verifiedClaimableLovelace: 2_500_000n,
    });

    expect(computeVestedQuantity(5_000_000n, 1_797_002_432_000, 1_797_002_552_000, 1_797_002_432_000)).toBe(0n);
    expect(computeVestedQuantity(5_000_000n, 1_797_002_432_000, 1_797_002_552_000, 1_797_002_552_000)).toBe(5_000_000n);
  });

  it("marks spoofed streams and spoofed claims/deposits without WALLET NFT input as unverified", () => {
    const spoofedTx = {
      hash: "9".repeat(64),
      inputs: [
        {
          // Attacker spends from a non-NFT UTxO (or even a fake UTxO at wallet address without WALLET NFT)
          address: MANIFEST.scriptAddresses.wallet,
          output_index: 0,
          amount: [{ unit: "lovelace", quantity: "10000000" }],
        },
      ],
      outputs: [
        {
          address: MANIFEST.scriptAddresses.vesting,
          output_index: 0,
          amount: [{ unit: "lovelace", quantity: "5000000" }],
          inline_datum: PREPROD_VESTING_DATUM_HEX,
        },
      ],
    };

    expect(didTxSpendTreasuryNft(spoofedTx, MANIFEST)).toBe(false);

    const spoofedEvent = classifyProtocolTransaction(
      spoofedTx.hash,
      { hash: spoofedTx.hash, block_height: 5520001, block_time: 1797003000 },
      spoofedTx,
      MANIFEST,
      new Set([MANIFEST.transactions.release]),
    );
    expect(spoofedEvent).not.toBeNull();
    expect(spoofedEvent!.verified).toBe(false);

    // Claiming a spoofed stream (within claim window <= recovery_time) is also marked unverified with no verified delta
    const spoofedClaim = classifyProtocolTransaction(
      "8".repeat(64),
      { hash: "8".repeat(64), block_height: 5520002, block_time: 1797002560 },
      {
        hash: "8".repeat(64),
        inputs: [
          {
            tx_hash: spoofedTx.hash,
            address: MANIFEST.scriptAddresses.vesting,
            output_index: 0,
            amount: [{ unit: "lovelace", quantity: "5000000" }],
            inline_datum: PREPROD_VESTING_DATUM_HEX,
          },
        ],
        outputs: [],
      },
      MANIFEST,
      new Set([MANIFEST.transactions.release]),
    );
    expect(spoofedClaim).not.toBeNull();
    expect(spoofedClaim!.kind).toBe("Claim Stream");
    expect(spoofedClaim!.verified).toBe(false);
    expect(spoofedClaim!.lovelaceDelta).toBeUndefined();
  });

  it("computes active period usage and period rollover from chain time", () => {
    const wallet = decodeWalletDatum(
      PREPROD_WALLET_DATUM_HEX,
      MANIFEST.scriptHashes.periodLimit,
      MANIFEST.scriptHashes.streamGuard,
    );

    // Inside the stored period (< 1797004800000)
    const inPeriod = computePeriodUsage(
      wallet,
      3_600_000,
      25_000_000n,
      1_797_002_500_000,
    );
    expect(inPeriod.activeSpentLovelace).toBe(5_000_000n);
    expect(inPeriod.activeRemainingLovelace).toBe(20_000_000n);
    expect(inPeriod.utilizationPercent).toBe(20);
    expect(inPeriod.rolledOverSinceLastSpend).toBe(false);

    // Next period (>= 1797004800000)
    const rolled = computePeriodUsage(
      wallet,
      3_600_000,
      25_000_000n,
      1_797_004_900_000,
    );
    expect(rolled.activeSpentLovelace).toBe(0n);
    expect(rolled.activeRemainingLovelace).toBe(25_000_000n);
    expect(rolled.rolledOverSinceLastSpend).toBe(true);
    expect(rolled.storedAccSpendLovelace).toBe(5_000_000n);
  });

  it("classifies protocol events and ignores unrelated vesting transactions", () => {
    const relTx = {
      hash: MANIFEST.transactions.release,
      inputs: [
        {
          address: MANIFEST.scriptAddresses.wallet,
          output_index: 0,
          amount: [
            { unit: "lovelace", quantity: "17000000" },
            { unit: MANIFEST.walletNftUnit, quantity: "1" },
          ],
        },
      ],
      outputs: [
        {
          address: MANIFEST.scriptAddresses.vesting,
          output_index: 0,
          amount: [{ unit: "lovelace", quantity: "5000000" }],
          inline_datum: PREPROD_VESTING_DATUM_HEX,
        },
        {
          address: MANIFEST.scriptAddresses.wallet,
          output_index: 1,
          amount: [
            { unit: "lovelace", quantity: "12000000" },
            { unit: MANIFEST.walletNftUnit, quantity: "1" },
          ],
          inline_datum: PREPROD_WALLET_DATUM_HEX,
        },
      ],
    };
    const relEvent = classifyProtocolTransaction(
      MANIFEST.transactions.release,
      {
        hash: MANIFEST.transactions.release,
        block_height: 5517012,
        block_time: 1797002400,
        valid_contract: true,
      },
      relTx,
      MANIFEST,
      new Set([MANIFEST.transactions.release]),
    );
    expect(relEvent?.kind).toBe("Release Stream");
    expect(relEvent?.streamRef).toBe(`${MANIFEST.transactions.release}#0`);
    expect(relEvent?.verified).toBe(true);

    // Unrelated tx touching linear_vesting with a different locker is ignored
    const foreignHex = PREPROD_VESTING_DATUM_HEX.replace(
      "e17e69ff281a734f5f99791c5b674c9f497321e0c19ac658450260cf",
      "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    );
    const foreign = classifyProtocolTransaction(
      "f".repeat(64),
      { hash: "f".repeat(64), block_height: 5517099, block_time: 1797009999 },
      {
        hash: "f".repeat(64),
        inputs: [
          {
            address: MANIFEST.scriptAddresses.vesting,
            output_index: 0,
            amount: [{ unit: "lovelace", quantity: "3000000" }],
            inline_datum: foreignHex,
          },
        ],
        outputs: [],
      },
      MANIFEST,
    );
    expect(foreign).toBeNull();
  });

  it("parses and builds #stream=<txhash>#<index> claim links cleanly", () => {
    const hash = "D3E7EA09376BC37A2B14017C18EE3A220D3656B828070D2A8B29874DEEE7213A";
    expect(parseStreamHash(`#stream=${hash}#2`)).toEqual({
      txHash: hash.toLowerCase(),
      outputIndex: 2,
      outRef: `${hash.toLowerCase()}#2`,
    });
    expect(streamHashHref(hash, 2)).toBe(`#stream=${hash.toLowerCase()}#2`);
    expect(parseStreamHash("#stream=short#0")).toBeNull();
    expect(parseStreamHash("#other=123")).toBeNull();
    expect(parseStreamHash("")).toBeNull();
  });

  it("extracts label 67400 accounting metadata (including chunked memos) and aggregates only verified category spend", () => {
    const parsed = extractAccountingMetadata([
      { label: "674", json_metadata: { msg: ["unrelated CIP-20"] } },
      {
        label: OUROGRANTS_ACCOUNTING_METADATA_LABEL,
        json_metadata: {
          program: "  Core Protocol Q4 ",
          category: "Infrastructure",
          memo: [
            "Long multi-chunk accounting memo exceeding 64 bytes on Cardano ",
            "for batch milestone #1 settlement.",
          ],
          evidence_hash: "sha256:deadbeef",
        },
      },
    ]);
    expect(parsed).toEqual({
      program: "Core Protocol Q4",
      category: "Infrastructure",
      memo: "Long multi-chunk accounting memo exceeding 64 bytes on Cardano for batch milestone #1 settlement.",
      evidenceHash: "sha256:deadbeef",
    });
    expect(extractAccountingMetadata([{ label: "67400", json_metadata: {} }])).toBeNull();

    const verifiedInfraHash = "a".repeat(64);
    const verifiedUncatHash = "b".repeat(64);
    const spoofedInfraHash = "c".repeat(64);

    const metadataByTx = new Map([
      [
        verifiedInfraHash,
        {
          program: "Core Protocol Q4",
          category: "Infrastructure",
          memo: "RPC cluster",
        },
      ],
      [
        spoofedInfraHash,
        {
          program: "Spoofed Program",
          category: "Infrastructure",
          memo: "Should never be counted",
        },
      ],
    ]);

    const { streams } = filterStreamsByLocker(
      [
        {
          tx_hash: verifiedInfraHash,
          output_index: 0,
          amount: [{ unit: "lovelace", quantity: "5000000" }],
          inline_datum: PREPROD_VESTING_DATUM_HEX,
        },
        {
          tx_hash: spoofedInfraHash,
          output_index: 0,
          amount: [{ unit: "lovelace", quantity: "99000000" }],
          inline_datum: PREPROD_VESTING_DATUM_HEX,
        },
      ],
      MANIFEST.locker,
      1_797_002_432_000 + 60_000,
      new Set([verifiedInfraHash]),
      metadataByTx,
    );

    const verifiedRelEvent = classifyProtocolTransaction(
      verifiedInfraHash,
      { hash: verifiedInfraHash, block_height: 100, block_time: 1_797_002_400 },
      {
        hash: verifiedInfraHash,
        inputs: [
          {
            address: MANIFEST.scriptAddresses.wallet,
            output_index: 0,
            amount: [
              { unit: "lovelace", quantity: "17000000" },
              { unit: MANIFEST.walletNftUnit, quantity: "1" },
            ],
          },
        ],
        outputs: [
          {
            address: MANIFEST.scriptAddresses.vesting,
            output_index: 0,
            amount: [{ unit: "lovelace", quantity: "5000000" }],
            inline_datum: PREPROD_VESTING_DATUM_HEX,
          },
          {
            address: MANIFEST.scriptAddresses.wallet,
            output_index: 1,
            amount: [
              { unit: "lovelace", quantity: "12000000" },
              { unit: MANIFEST.walletNftUnit, quantity: "1" },
            ],
            inline_datum: PREPROD_WALLET_DATUM_HEX,
          },
        ],
      },
      MANIFEST,
      new Set([verifiedInfraHash]),
      metadataByTx,
    )!;

    const verifiedUncatEvent = classifyProtocolTransaction(
      verifiedUncatHash,
      { hash: verifiedUncatHash, block_height: 101, block_time: 1_797_002_410 },
      {
        hash: verifiedUncatHash,
        inputs: [
          {
            address: MANIFEST.scriptAddresses.wallet,
            output_index: 0,
            amount: [
              { unit: "lovelace", quantity: "12000000" },
              { unit: MANIFEST.walletNftUnit, quantity: "1" },
            ],
          },
        ],
        outputs: [
          {
            address: MANIFEST.scriptAddresses.vesting,
            output_index: 0,
            amount: [{ unit: "lovelace", quantity: "3000000" }],
            inline_datum: PREPROD_VESTING_DATUM_HEX,
          },
          {
            address: MANIFEST.scriptAddresses.wallet,
            output_index: 1,
            amount: [
              { unit: "lovelace", quantity: "9000000" },
              { unit: MANIFEST.walletNftUnit, quantity: "1" },
            ],
            inline_datum: PREPROD_WALLET_DATUM_HEX,
          },
        ],
      },
      MANIFEST,
      new Set([verifiedUncatHash]),
      metadataByTx,
    )!;

    const spoofedRelEvent = classifyProtocolTransaction(
      spoofedInfraHash,
      { hash: spoofedInfraHash, block_height: 102, block_time: 1_797_002_420 },
      {
        hash: spoofedInfraHash,
        inputs: [
          {
            address: MANIFEST.scriptAddresses.wallet,
            output_index: 0,
            amount: [{ unit: "lovelace", quantity: "99000000" }],
          },
        ],
        outputs: [
          {
            address: MANIFEST.scriptAddresses.vesting,
            output_index: 0,
            amount: [{ unit: "lovelace", quantity: "99000000" }],
            inline_datum: PREPROD_VESTING_DATUM_HEX,
          },
        ],
      },
      MANIFEST,
      new Set([verifiedInfraHash]),
      metadataByTx,
    )!;

    const summary = computeCategorySpendSummary(streams, [
      verifiedRelEvent,
      verifiedUncatEvent,
      spoofedRelEvent,
    ]);
    expect(summary).toEqual([
      {
        category: "Infrastructure",
        programs: ["Core Protocol Q4"],
        releasedLovelace: 5_000_000n,
        releaseCount: 1,
        activeLockedLovelace: 5_000_000n,
        activeVestedLovelace: 2_500_000n,
        activeStreamCount: 1,
      },
      {
        category: "Uncategorized",
        programs: [],
        releasedLovelace: 3_000_000n,
        releaseCount: 1,
        activeLockedLovelace: 0n,
        activeVestedLovelace: 0n,
        activeStreamCount: 0,
      },
    ]);
  });

  it("computes OperationsSummary rollups, period headroom clamp, UTC unlock grouping, and excludes unverified streams", () => {
    const chainTimeMs = Date.UTC(2026, 11, 15, 12, 0, 0); // 2026-12-15T12:00:00Z
    const dec16End = Date.UTC(2026, 11, 16, 10, 0, 0);
    const dec16LateEnd = Date.UTC(2026, 11, 16, 22, 0, 0);
    const dec18End = Date.UTC(2026, 11, 18, 9, 0, 0);

    const makeStream = (opts: {
      txSuffix: string;
      status: StreamViewModel["status"];
      verified: boolean;
      heldLovelace: bigint;
      claimableNowLovelace: bigint;
      endTime: number;
      startTime?: number;
      recoveryTime?: number;
      category?: string;
      program?: string;
    }): StreamViewModel => {
      const vestedLovelace = opts.claimableNowLovelace;
      return {
        txHash: opts.txSuffix.repeat(64),
        outputIndex: 0,
        outRef: `${opts.txSuffix.repeat(64)}#0`,
        datum: {
          beneficiary: { kind: "key", hash: "11".repeat(28) },
          locker: MANIFEST.locker,
          vesting: [{ policyId: "", assetName: "", total: opts.heldLovelace }],
          startTime: opts.startTime ?? chainTimeMs - 3_600_000,
          endTime: opts.endTime,
          recoveryTime: opts.recoveryTime ?? opts.endTime + 3_600_000,
        },
        totalAdaLovelace: opts.heldLovelace,
        heldLovelace: opts.heldLovelace,
        vestedLovelace,
        requiredRemainderLovelace: opts.heldLovelace - vestedLovelace,
        claimableNowLovelace: opts.claimableNowLovelace,
        vestedPercent:
          opts.heldLovelace > 0n
            ? Number((vestedLovelace * 100n) / opts.heldLovelace)
            : 0,
        status: opts.status,
        verified: opts.verified,
        accountingMetadata: opts.category
          ? { category: opts.category, program: opts.program }
          : null,
      };
    };

    const streams: StreamViewModel[] = [
      // Scheduled verified stream finishing 2026-12-18 (0 claimable, 8 ADA upcoming)
      makeStream({
        txSuffix: "1",
        status: "Scheduled",
        verified: true,
        heldLovelace: 8_000_000n,
        claimableNowLovelace: 0n,
        startTime: chainTimeMs + 3_600_000,
        endTime: dec18End,
        category: "Tooling",
        program: "SDK 2026",
      }),
      // Two Vesting-in-progress verified streams both finishing 2026-12-16 UTC
      makeStream({
        txSuffix: "2",
        status: "Vesting",
        verified: true,
        heldLovelace: 10_000_000n,
        claimableNowLovelace: 4_000_000n, // 6 ADA unvested remaining on 2026-12-16
        endTime: dec16End,
        category: "Tooling",
        program: "SDK 2026",
      }),
      makeStream({
        txSuffix: "3",
        status: "Vesting",
        verified: true,
        heldLovelace: 6_000_000n,
        claimableNowLovelace: 1_500_000n, // 4.5 ADA unvested remaining on 2026-12-16
        endTime: dec16LateEnd,
        category: "Infrastructure",
        program: "Ops",
      }),
      // Fully vested verified stream (already mature, 5 ADA claimable now, 0 upcoming)
      makeStream({
        txSuffix: "4",
        status: "Fully Vested",
        verified: true,
        heldLovelace: 5_000_000n,
        claimableNowLovelace: 5_000_000n,
        endTime: chainTimeMs - 1_000,
        recoveryTime: chainTimeMs + 100_000,
      }),
      // Past-recovery verified stream (2 ADA claimable/recoverable, 0 upcoming)
      makeStream({
        txSuffix: "5",
        status: "Recoverable",
        verified: true,
        heldLovelace: 2_000_000n,
        claimableNowLovelace: 2_000_000n,
        endTime: chainTimeMs - 10_000,
        recoveryTime: chainTimeMs - 1_000,
      }),
      // Spoofed unverified stream finishing 2026-12-16: MUST be excluded from all metrics and unlock schedule
      makeStream({
        txSuffix: "f",
        status: "Vesting",
        verified: false,
        heldLovelace: 99_000_000n,
        claimableNowLovelace: 50_000_000n,
        endTime: dec16End,
        category: "Tooling",
        program: "Spoof",
      }),
    ];

    const categoryBreakdown = computeCategorySpendSummary(streams, []);
    const activePeriodEndMs = (Math.floor(chainTimeMs / 3_600_000) + 1) * 3_600_000;
    const periodUsage = computePeriodUsage(
      {
        spenderHashes: [MANIFEST.scriptHashes.periodLimit, MANIFEST.scriptHashes.streamGuard],
        periodState: { periodEndMs: activePeriodEndMs, accSpendLovelace: 7_500_000n },
        streamGuardState: 0n,
        depositorHashes: [],
      },
      3_600_000,
      25_000_000n,
      chainTimeMs,
    );

    const ops = computeOperationsSummary({
      treasuryBalanceLovelace: 42_000_000n,
      periodUsage,
      streams,
      categoryBreakdown,
      chainTimeMs,
    });

    expect(ops.treasuryBalanceLovelace).toBe(42_000_000n);
    expect(ops.openVerifiedStreamsLockedLovelace).toBe(31_000_000n);
    expect(ops.totalWithdrawableNowLovelace).toBe(12_500_000n);
    expect(ops.periodHeadroomLovelace).toBe(17_500_000n);
    expect(ops.scheduledCount).toBe(1);
    expect(ops.vestingInProgressCount).toBe(2);
    expect(ops.fullyVestedCount).toBe(1);
    expect(ops.pastRecoveryCount).toBe(1);
    expect(ops.unverifiedExcludedCount).toBe(1);
    expect(ops.upcomingUnlocksByDate).toEqual([
      {
        dateUtc: "2026-12-16",
        streamCount: 2,
        totalAmountLovelace: 10_500_000n,
      },
      {
        dateUtc: "2026-12-18",
        streamCount: 1,
        totalAmountLovelace: 8_000_000n,
      },
    ]);
    expect(ops.categorySpend).toEqual(categoryBreakdown);
    expect(ops.categorySpend.some((c) => c.programs.includes("Spoof"))).toBe(
      false,
    );

    // Clamp period headroom at 0n when accSpend exceeds maxSpend
    const exceededPeriod = computePeriodUsage(
      {
        spenderHashes: [MANIFEST.scriptHashes.periodLimit, MANIFEST.scriptHashes.streamGuard],
        periodState: { periodEndMs: activePeriodEndMs, accSpendLovelace: 30_000_000n },
        streamGuardState: 0n,
        depositorHashes: [],
      },
      3_600_000,
      25_000_000n,
      chainTimeMs,
    );
    const clampedOps = computeOperationsSummary({
      treasuryBalanceLovelace: 10_000_000n,
      periodUsage: exceededPeriod,
      streams: [],
      categoryBreakdown: [],
      chainTimeMs,
    });
    expect(clampedOps.periodHeadroomLovelace).toBe(0n);
  });
});
