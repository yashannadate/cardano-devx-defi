import { type Credential, slotStart } from "@contracts-library/meshjs";
import {
  pubKeyAddress,
  serializeAddressObj,
  TxBuilder,
  type UTxO,
} from "@meshsdk/core";
import { toScriptRef } from "@meshsdk/core-cst";
import { describe, expect, it } from "vitest";

import {
  accountingMetadataParts,
  chunkReferenceScripts,
  claimStreamParts,
  computeRecoveryValidFrom,
  computeReleaseValidityWindow,
  DEFAULT_VESTING_MIN_LOVELACE,
  DEFAULT_WALLET_TOKEN_NAME,
  deriveTreasuryScripts,
  earliestRecoverySlotStart,
  formatAccountingMetadataValue,
  getStreamGuardCode,
  hasOuroGrantsBlueprint,
  launchTreasurySettingsParts,
  MAX_BATCH_STREAMS,
  milestoneTrancheSpecs,
  mintTreasuryWalletParts,
  OUROGRANTS_ACCOUNTING_METADATA_LABEL,
  parseAccountingMetadata,
  payrollRunSpecs,
  publishReferenceScriptsParts,
  recoverStreamParts,
  releaseBatchParts,
  releaseStreamParts,
  streamGuardScript,
  unspendableReferenceAddress,
} from "./ourogrants.js";

const bundled = hasOuroGrantsBlueprint();

const HASH_A = "11111111111111111111111111111111111111111111111111111111";
const HASH_B = "22222222222222222222222222222222222222222222222222222222";
const HASH_C = "33333333333333333333333333333333333333333333333333333333";

const ADMIN_CRED: Credential = { kind: "key", hash: HASH_A };
const LOCKER_CRED: Credential = { kind: "key", hash: HASH_B };
const BENEFICIARY_CRED: Credential = { kind: "key", hash: HASH_C };

const TEST_ADDR = serializeAddressObj(pubKeyAddress(HASH_A), 0);

const SEED_A: UTxO = {
  input: { txHash: "a".repeat(64), outputIndex: 0 },
  output: {
    address: TEST_ADDR,
    amount: [{ unit: "lovelace", quantity: "50000000" }],
  },
};

const SEED_B: UTxO = {
  input: { txHash: "b".repeat(64), outputIndex: 1 },
  output: {
    address: TEST_ADDR,
    amount: [{ unit: "lovelace", quantity: "50000000" }],
  },
};

describe("OuroGrants off-chain unit tests", () => {
  it("degrades gracefully when the blueprint is missing", () => {
    expect(() => getStreamGuardCode(null)).toThrow(/plutus\.json/);
  });

  it("computes release validity windows strictly inside one spending period", () => {
    const txBuilder = new TxBuilder({ network: "preprod" });
    const intervalMs = 60_000;
    const tipMs = 1_700_000_010_500;
    const window = computeReleaseValidityWindow(
      txBuilder,
      tipMs,
      intervalMs,
      20_000,
    );

    expect(window.validFrom).toBe(slotStart(txBuilder, tipMs));
    expect(window.validUntil).toBeGreaterThan(window.validFrom);
    expect(window.validUntil).toBeLessThanOrEqual(window.periodEnd);

    // Near end of period: validUntil clamps to <= periodEnd.
    const nearBoundaryMs = window.periodEnd - 5_000;
    const clamped = computeReleaseValidityWindow(
      txBuilder,
      nearBoundaryMs,
      intervalMs,
      20_000,
    );
    expect(clamped.validFrom).toBe(slotStart(txBuilder, nearBoundaryMs));
    expect(clamped.validUntil).toBeLessThanOrEqual(clamped.periodEnd);
    expect(clamped.validUntil).toBeGreaterThan(clamped.validFrom);
  });

  it("enforces strict > recoveryTime for recover validity lower bound", () => {
    const txBuilder = new TxBuilder({ network: "preprod" });
    const recoveryTime = 1_700_000_020_000;
    const earliest = earliestRecoverySlotStart(txBuilder, recoveryTime);
    expect(earliest).toBeGreaterThan(recoveryTime);
    expect(
      computeRecoveryValidFrom(txBuilder, earliest, recoveryTime),
    ).toBeGreaterThan(recoveryTime);
    expect(() =>
      computeRecoveryValidFrom(txBuilder, recoveryTime, recoveryTime),
    ).toThrow(/has not passed recoveryTime/);
  });

  it.runIf(bundled)(
    "derives parameterized stream_guard + period limit treasury scripts and parts",
    () => {
      expect(() =>
        streamGuardScript({
          wallet: { kind: "script", hash: HASH_A },
          walletTokenName: DEFAULT_WALLET_TOKEN_NAME,
          vestingHash: HASH_B,
          locker: LOCKER_CRED,
          maxRelease: 0n,
          minDuration: 6_000,
          minGrace: 4_000,
        }),
      ).toThrow(/positive/);

      const derived = deriveTreasuryScripts({
        settingsSeedUtxo: SEED_A.input,
        walletSeedUtxo: SEED_B.input,
        admin: ADMIN_CRED,
        locker: LOCKER_CRED,
        intervalMs: 120_000,
        maxPeriodSpend: 15_000_000n,
        maxRelease: 10_000_000n,
        minDurationMs: 10_000,
        minGraceMs: 5_000,
        networkId: 0,
      });

      expect(derived.hashes.settingsPolicy).toMatch(/^[0-9a-f]{56}$/);
      expect(derived.hashes.walletHash).toMatch(/^[0-9a-f]{56}$/);
      expect(derived.hashes.periodLimitHash).toMatch(/^[0-9a-f]{56}$/);
      expect(derived.hashes.streamGuardHash).toMatch(/^[0-9a-f]{56}$/);
      expect(derived.addresses.walletAddress.startsWith("addr_test")).toBe(
        true,
      );
      expect(derived.initialWalletDatum.spenders.map((s) => s.scriptHash)).toEqual([
        derived.hashes.periodLimitHash,
        derived.hashes.streamGuardHash,
      ]);

      const settingsParts = launchTreasurySettingsParts({
        settingsScript: derived.scripts.settings,
        seedUtxo: SEED_A,
        walletConfig: { members: [HASH_A, HASH_B, HASH_C], threshold: 2 },
        admin: ADMIN_CRED,
      });
      expect(settingsParts.length).toBeGreaterThan(0);

      const mintParts = mintTreasuryWalletParts({
        walletScript: derived.scripts.wallet,
        periodLimitScript: derived.scripts.periodLimit,
        streamGuardScript: derived.scripts.streamGuard,
        seedUtxo: SEED_B,
        initialDatum: derived.initialWalletDatum,
        admin: ADMIN_CRED,
      });
      expect(mintParts.length).toBeGreaterThan(0);

      const settingsUtxo: UTxO = {
        input: { txHash: "c".repeat(64), outputIndex: 0 },
        output: {
          address: derived.addresses.settingsAddress,
          amount: [{ unit: "lovelace", quantity: "2000000" }],
        },
      };
      const walletUtxo: UTxO = {
        input: { txHash: "d".repeat(64), outputIndex: 0 },
        output: {
          address: derived.addresses.walletAddress,
          amount: [
            { unit: "lovelace", quantity: "30000000" },
            {
              unit: derived.hashes.walletHash + derived.walletTokenName,
              quantity: "1",
            },
          ],
        },
      };

      const txBuilder = new TxBuilder({ network: "preprod" });
      const { validFrom, validUntil, periodEnd } = computeReleaseValidityWindow(
        txBuilder,
        1_700_000_010_000,
        120_000,
      );

      const treasurySlice = {
        networkId: derived.networkId,
        scripts: derived.scripts,
        hashes: derived.hashes,
        locker: LOCKER_CRED,
        intervalMs: 120_000,
        maxPeriodSpend: 15_000_000n,
        maxRelease: 10_000_000n,
        minDurationMs: 10_000,
        minGraceMs: 5_000,
        settingsUtxo,
        walletUtxo,
        walletDatum: derived.initialWalletDatum,
        periodState: derived.initialPeriodState,
      };

      const release = releaseStreamParts({
        treasury: treasurySlice,
        beneficiary: BENEFICIARY_CRED,
        amountLovelace: 8_000_000n,
        signerKeyHashes: [HASH_A, HASH_B],
        validFrom,
        validUntil,
        periodEnd,
        durationMs: 12_000,
        graceMs: 6_000,
      });

      expect(release.vestingDatum.startTime).toBeGreaterThanOrEqual(validUntil);
      expect(release.nextPeriodState).toEqual({
        period: periodEnd,
        accSpend: 8_000_000,
      });

      expect(() =>
        releaseStreamParts({
          treasury: treasurySlice,
          beneficiary: BENEFICIARY_CRED,
          amountLovelace: 11_000_000n,
          signerKeyHashes: [HASH_A, HASH_B],
          validFrom,
          validUntil,
          periodEnd,
          durationMs: 12_000,
          graceMs: 6_000,
        }),
      ).toThrow(/exceeds maxRelease/);

      const vestingUtxo: UTxO = {
        input: { txHash: "e".repeat(64), outputIndex: 0 },
        output: {
          address: derived.addresses.vestingAddress,
          amount: [{ unit: "lovelace", quantity: "8000000" }],
        },
      };

      expect(
        claimStreamParts({
          vestingUtxo,
          datum: release.vestingDatum,
          validFrom: release.vestingDatum.startTime + 6_000,
        }).length,
      ).toBeGreaterThan(0);

      expect(() =>
        recoverStreamParts({
          vestingUtxo,
          datum: release.vestingDatum,
          validFrom: release.vestingDatum.recoveryTime,
        }),
      ).toThrow(/Cannot recover/);

      expect(
        recoverStreamParts({
          vestingUtxo,
          datum: release.vestingDatum,
          validFrom: release.vestingDatum.recoveryTime + 1_000,
        }).length,
      ).toBeGreaterThan(0);

      const refAddr = unspendableReferenceAddress(0);
      expect(refAddr.startsWith("addr_test1")).toBe(true);

      const scriptEntries = [
        { key: "settings" as const, script: derived.scripts.settings },
        { key: "wallet" as const, script: derived.scripts.wallet },
        { key: "vesting" as const, script: derived.scripts.vesting },
        { key: "periodLimit" as const, script: derived.scripts.periodLimit },
        { key: "streamGuard" as const, script: derived.scripts.streamGuard },
      ];
      const batches = chunkReferenceScripts(scriptEntries, 12_000);
      expect(batches.length).toBeGreaterThanOrEqual(2);
      for (const batch of batches) {
        const batchBytes = batch.reduce(
          (sum, e) => sum + e.script.code.length / 2,
          0,
        );
        expect(batchBytes).toBeLessThanOrEqual(12_000);
        expect(
          publishReferenceScriptsParts({
            entries: batch,
            destinationAddress: refAddr,
          }).length,
        ).toBe(batch.length);
      }

      const mockRef = (keyHashSeed: string, script: typeof derived.scripts.wallet, idx: number): UTxO => ({
        input: { txHash: keyHashSeed.repeat(64), outputIndex: idx },
        output: {
          address: refAddr,
          amount: [{ unit: "lovelace", quantity: "25000000" }],
          scriptHash: derived.hashes[
            keyHashSeed === "1"
              ? "walletHash"
              : keyHashSeed === "2"
                ? "periodLimitHash"
                : keyHashSeed === "3"
                  ? "streamGuardHash"
                  : "vestingHash"
          ],
          scriptRef: toScriptRef(script).toCbor().toString(),
        },
      });
      const referenceScripts = {
        wallet: mockRef("1", derived.scripts.wallet, 0),
        periodLimit: mockRef("2", derived.scripts.periodLimit, 1),
        streamGuard: mockRef("3", derived.scripts.streamGuard, 2),
        vesting: mockRef("4", derived.scripts.vesting, 3),
      };

      expect(
        releaseStreamParts({
          treasury: treasurySlice,
          beneficiary: BENEFICIARY_CRED,
          amountLovelace: 8_000_000n,
          signerKeyHashes: [HASH_A, HASH_B],
          validFrom,
          validUntil,
          periodEnd,
          durationMs: 12_000,
          graceMs: 6_000,
          referenceScripts,
        }).parts.length,
      ).toBeGreaterThan(0);

      expect(
        claimStreamParts({
          vestingUtxo,
          datum: release.vestingDatum,
          validFrom: release.vestingDatum.startTime + 6_000,
          referenceScripts,
        }).length,
      ).toBeGreaterThan(0);

      expect(
        recoverStreamParts({
          vestingUtxo,
          datum: release.vestingDatum,
          validFrom: release.vestingDatum.recoveryTime + 1_000,
          referenceScripts,
        }).length,
      ).toBeGreaterThan(0);

      // --- Batch release unit tests (no devnet) ---
      const largeTreasury = {
        ...treasurySlice,
        walletUtxo: {
          ...walletUtxo,
          output: {
            ...walletUtxo.output,
            amount: [
              { unit: "lovelace", quantity: "100000000" },
              walletUtxo.output.amount[1]!,
            ],
          },
        },
        maxRelease: 30_000_000n,
        maxPeriodSpend: 50_000_000n,
      };
      const CRED_D: Credential = { kind: "key", hash: "44".repeat(28) };
      const SCRIPT_CRED: Credential = { kind: "script", hash: "55".repeat(28) };

      // Repeated beneficiary allowed (via payrollRunSpecs & milestoneTrancheSpecs)
      const payroll = payrollRunSpecs({
        recipients: [
          { beneficiary: BENEFICIARY_CRED, amountLovelace: 2_000_000n },
          { beneficiary: BENEFICIARY_CRED, amountLovelace: 3_000_000n },
          { beneficiary: CRED_D, amountLovelace: 4_000_000n },
        ],
        startTime: validUntil + 5_000,
        durationMs: 12_000,
        graceMs: 6_000,
      });
      const batchOk = releaseBatchParts({
        treasury: largeTreasury,
        streams: payroll,
        signerKeyHashes: [HASH_A, HASH_B],
        validFrom,
        validUntil,
        periodEnd,
        referenceScripts,
      });
      expect(batchOk.vestingDatums).toHaveLength(3);
      expect(batchOk.totalAmountLovelace).toBe(9_000_000n);
      expect(batchOk.nextPeriodState).toEqual({
        period: periodEnd,
        accSpend: 9_000_000,
      });

      const tranchesOk = milestoneTrancheSpecs({
        beneficiary: BENEFICIARY_CRED,
        tranches: [
          { amountLovelace: 2_000_000n, startTime: validUntil, durationMs: 10_000 },
          {
            amountLovelace: 3_000_000n,
            startTime: validUntil + 10_000,
            durationMs: 15_000,
          },
        ],
        graceMs: 5_000,
      });
      expect(
        releaseBatchParts({
          treasury: largeTreasury,
          streams: tranchesOk,
          signerKeyHashes: [HASH_A, HASH_B],
          validFrom,
          validUntil,
          periodEnd,
        }).totalAmountLovelace,
      ).toBe(5_000_000n);

      // Out-of-order milestone tranches rejected
      expect(() =>
        milestoneTrancheSpecs({
          beneficiary: BENEFICIARY_CRED,
          tranches: [
            {
              amountLovelace: 2_000_000n,
              startTime: validUntil + 20_000,
              durationMs: 10_000,
            },
            {
              amountLovelace: 2_000_000n,
              startTime: validUntil + 5_000,
              durationMs: 10_000,
            },
          ],
          graceMs: 5_000,
        }),
      ).toThrow(/startTime order/i);

      // Empty batch rejected
      expect(() =>
        releaseBatchParts({
          treasury: largeTreasury,
          streams: [],
          signerKeyHashes: [HASH_A, HASH_B],
          validFrom,
          validUntil,
          periodEnd,
        }),
      ).toThrow(/between 1 and/);

      // N above MAX_BATCH_STREAMS rejected
      expect(() =>
        releaseBatchParts({
          treasury: largeTreasury,
          streams: Array.from({ length: MAX_BATCH_STREAMS + 1 }, () => ({
            beneficiary: BENEFICIARY_CRED,
            amountLovelace: DEFAULT_VESTING_MIN_LOVELACE,
            durationMs: 10_000,
            graceMs: 5_000,
          })),
          signerKeyHashes: [HASH_A, HASH_B],
          validFrom,
          validUntil,
          periodEnd,
        }),
      ).toThrow(/between 1 and/);

      // Zero and negative amounts rejected
      for (const badAmount of [0n, -1_000_000n]) {
        expect(() =>
          releaseBatchParts({
            treasury: largeTreasury,
            streams: [
              {
                beneficiary: BENEFICIARY_CRED,
                amountLovelace: badAmount,
                durationMs: 10_000,
                graceMs: 5_000,
              },
            ],
            signerKeyHashes: [HASH_A, HASH_B],
            validFrom,
            validUntil,
            periodEnd,
          }),
        ).toThrow(/positive/i);
      }

      // Amount below DEFAULT_VESTING_MIN_LOVELACE rejected
      expect(() =>
        releaseBatchParts({
          treasury: largeTreasury,
          streams: [
            {
              beneficiary: BENEFICIARY_CRED,
              amountLovelace: DEFAULT_VESTING_MIN_LOVELACE - 1n,
              durationMs: 10_000,
              graceMs: 5_000,
            },
          ],
          signerKeyHashes: [HASH_A, HASH_B],
          validFrom,
          validUntil,
          periodEnd,
        }),
      ).toThrow(/below minimum/i);

      // Script beneficiary rejected
      expect(() =>
        releaseBatchParts({
          treasury: largeTreasury,
          streams: [
            {
              beneficiary: SCRIPT_CRED,
              amountLovelace: 2_000_000n,
              durationMs: 10_000,
              graceMs: 5_000,
            },
          ],
          signerKeyHashes: [HASH_A, HASH_B],
          validFrom,
          validUntil,
          periodEnd,
        }),
      ).toThrow(/key credential/i);

      // Total above maxRelease rejected
      expect(() =>
        releaseBatchParts({
          treasury: largeTreasury,
          streams: [
            {
              beneficiary: BENEFICIARY_CRED,
              amountLovelace: 16_000_000n,
              durationMs: 10_000,
              graceMs: 5_000,
            },
            {
              beneficiary: CRED_D,
              amountLovelace: 16_000_000n,
              durationMs: 10_000,
              graceMs: 5_000,
            },
          ],
          signerKeyHashes: [HASH_A, HASH_B],
          validFrom,
          validUntil,
          periodEnd,
        }),
      ).toThrow(/exceeds maxRelease/i);

      // Start before validUntil rejected
      expect(() =>
        releaseBatchParts({
          treasury: largeTreasury,
          streams: [
            {
              beneficiary: BENEFICIARY_CRED,
              amountLovelace: 2_000_000n,
              startTime: validUntil - 1,
              durationMs: 10_000,
              graceMs: 5_000,
            },
          ],
          signerKeyHashes: [HASH_A, HASH_B],
          validFrom,
          validUntil,
          periodEnd,
        }),
      ).toThrow(/validity upper bound/);
    },
  );

  it("formats, chunks (>64 UTF-8 bytes), parses, and attaches optional public accounting metadata (label 67400)", () => {
    expect(OUROGRANTS_ACCOUNTING_METADATA_LABEL).toBe(67400);
    expect(formatAccountingMetadataValue(undefined)).toBeNull();
    expect(formatAccountingMetadataValue({ program: "   ", memo: "" })).toBeNull();
    expect(accountingMetadataParts({ category: "   " })).toEqual([]);

    const longMemo =
      "Milestone 2 engineering sprint payout with an extended UTF-8 memo exceeding 64 bytes on Cardano.";
    const formatted = formatAccountingMetadataValue({
      program: "  Builder Grants Q4 ",
      category: "DevX Infrastructure",
      memo: longMemo,
      evidenceHash: "sha256:9f86d081884c7d659a2feaa0c55ad015",
    });
    expect(formatted).not.toBeNull();
    expect(formatted!.program).toBe("Builder Grants Q4");
    expect(Array.isArray(formatted!.memo)).toBe(true);
    for (const chunk of formatted!.memo as string[]) {
      expect(new TextEncoder().encode(chunk).length).toBeLessThanOrEqual(64);
    }

    expect(parseAccountingMetadata(formatted)).toEqual({
      program: "Builder Grants Q4",
      category: "DevX Infrastructure",
      memo: longMemo,
      evidenceHash: "sha256:9f86d081884c7d659a2feaa0c55ad015",
    });

    if (!bundled) return;

    const derived = deriveTreasuryScripts({
      settingsSeedUtxo: SEED_A.input,
      walletSeedUtxo: SEED_B.input,
      admin: ADMIN_CRED,
      locker: LOCKER_CRED,
      intervalMs: 60_000,
      maxPeriodSpend: 50_000_000n,
      maxRelease: 20_000_000n,
      minDurationMs: 10_000,
      minGraceMs: 5_000,
      networkId: 0,
    });
    const baseTreasury = {
      networkId: derived.networkId,
      scripts: derived.scripts,
      hashes: derived.hashes,
      locker: LOCKER_CRED,
      intervalMs: 60_000,
      maxPeriodSpend: 50_000_000n,
      maxRelease: 20_000_000n,
      minDurationMs: 10_000,
      minGraceMs: 5_000,
      settingsUtxo: SEED_A,
      walletUtxo: {
        input: { txHash: "c".repeat(64), outputIndex: 0 },
        output: {
          address: derived.addresses.walletAddress,
          amount: [
            { unit: "lovelace", quantity: "40000000" },
            {
              unit: derived.hashes.walletHash + DEFAULT_WALLET_TOKEN_NAME,
              quantity: "1",
            },
          ],
        },
      },
      walletDatum: derived.initialWalletDatum,
      periodState: derived.initialPeriodState,
    };

    const singleWithMeta = releaseStreamParts({
      treasury: baseTreasury,
      beneficiary: BENEFICIARY_CRED,
      amountLovelace: 3_000_000n,
      signerKeyHashes: [HASH_A, HASH_B],
      validFrom: 1_700_000_000_000,
      validUntil: 1_700_000_020_000,
      periodEnd: 1_700_000_060_000,
      durationMs: 10_000,
      graceMs: 5_000,
      accountingMetadata: {
        program: "Core Tooling",
        category: "Infrastructure",
        memo: longMemo,
      },
    });
    const flatSingleParts = singleWithMeta.parts.flat();
    const metaParts = flatSingleParts.filter(
      (part) => part.kind === "metadata",
    );
    expect(metaParts).toHaveLength(1);
    expect(metaParts[0]).toMatchObject({
      kind: "metadata",
      metadataLabel: String(OUROGRANTS_ACCOUNTING_METADATA_LABEL),
    });

    const singleWithoutMeta = releaseStreamParts({
      treasury: baseTreasury,
      beneficiary: BENEFICIARY_CRED,
      amountLovelace: 3_000_000n,
      signerKeyHashes: [HASH_A, HASH_B],
      validFrom: 1_700_000_000_000,
      validUntil: 1_700_000_020_000,
      periodEnd: 1_700_000_060_000,
      durationMs: 10_000,
      graceMs: 5_000,
    });
    expect(
      singleWithoutMeta.parts.flat().some((part) => part.kind === "metadata"),
    ).toBe(false);

    const batchWithMeta = releaseBatchParts({
      treasury: baseTreasury,
      streams: [
        {
          beneficiary: BENEFICIARY_CRED,
          amountLovelace: 2_000_000n,
          durationMs: 10_000,
          graceMs: 5_000,
        },
        {
          beneficiary: ADMIN_CRED,
          amountLovelace: 2_500_000n,
          durationMs: 10_000,
          graceMs: 5_000,
        },
      ],
      signerKeyHashes: [HASH_A, HASH_B],
      validFrom: 1_700_000_000_000,
      validUntil: 1_700_000_020_000,
      periodEnd: 1_700_000_060_000,
      accountingMetadata: {
        program: "Payroll Sprint 4",
        category: "Contributors",
        evidenceHash: "sha256:beef",
      },
    });
    const batchMetaParts = batchWithMeta.parts
      .flat()
      .filter((part) => part.kind === "metadata");
    expect(batchMetaParts).toHaveLength(1);
    expect(batchMetaParts[0]).toMatchObject({
      kind: "metadata",
      metadataLabel: String(OUROGRANTS_ACCOUNTING_METADATA_LABEL),
    });
  });
});
