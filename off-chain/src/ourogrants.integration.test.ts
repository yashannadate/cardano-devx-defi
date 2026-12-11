import { existsSync } from "node:fs";

import {
  cancelParts,
  spendingPeriodStateToData,
  type WalletDatum,
  walletSpendParts,
} from "@contracts-library/meshjs";
import {
  type Asset,
  type BuiltTx,
  deserializeAddress,
  MeshWallet,
  type Protocol,
  TxBuilder,
  YaciProvider,
} from "@meshsdk/core";
import { config as loadDotenv } from "dotenv";
import { describe, expect, it } from "vitest";

import { deployOuroGrantsProtocol } from "./deploy.js";
import { resolveNetwork } from "./node.js";
import {
  claimStream,
  computeNextPeriodState,
  computeReleaseValidityWindow,
  createTreasury,
  getChainTip,
  recoverStream,
  recoverStreamParts,
  releaseStream,
  releaseStreamParts,
  subtractLovelaceFromAssets,
  waitForChainTimeMs,
} from "./ourogrants.js";

// Load connection details from the shared root ../.env (without reading or
// printing any secret files). In `just test`, devnet-test.sh sets INDEXER_URL
// and YACI_ADMIN_URL in the process environment.
for (const path of ["../.env", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const requireDevnet =
  (process.env.CARDANO_INIT_REQUIRE_DEVNET ?? "").trim() !== "";

async function isDevnetReachable(url: string): Promise<boolean> {
  if (!url) return false;
  const base = url.endsWith("/") ? url : `${url}/`;
  try {
    const res = await fetch(`${base}blocks/latest`, {
      signal: AbortSignal.timeout(5_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

const reachable = await isDevnetReachable(indexerUrl);

if (requireDevnet && indexerUrl !== "" && !reachable) {
  describe("OuroGrants Yaci e2e", () => {
    it("requires a reachable devnet when CARDANO_INIT_REQUIRE_DEVNET is set", () => {
      throw new Error(
        `CARDANO_INIT_REQUIRE_DEVNET is set, but devnet at ${indexerUrl} is unreachable.`,
      );
    });
  });
}

const ADA = 1_000_000n;
const NETWORK_ID = 0 as const;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface WalletAccount {
  wallet: MeshWallet;
  address: string;
  keyHash: string;
}

interface TxMetrics {
  step: string;
  txHash: string;
  sizeBytes: number;
  maxTxSize: number;
  feeLovelace: bigint;
  totalMem: bigint;
  maxTxExMem: bigint;
  totalSteps: bigint;
  maxTxExSteps: bigint;
  redeemers: Array<{
    tag: string;
    index: number;
    label?: string;
    mem: bigint;
    steps: bigint;
  }>;
}

function brewWords(): string[] {
  const brewed = MeshWallet.brew();
  return Array.isArray(brewed) ? brewed : String(brewed).trim().split(/\s+/);
}

async function createSignerAccount(
  provider: YaciProvider,
): Promise<WalletAccount> {
  const wallet = new MeshWallet({
    networkId: NETWORK_ID,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words: brewWords() },
  });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  const { pubKeyHash } = deserializeAddress(address);
  return { wallet, address, keyHash: pubKeyHash };
}

async function createFundedAccount(
  provider: YaciProvider,
  adaTopups: string[] = ["10", "10000"],
): Promise<WalletAccount> {
  const account = await createSignerAccount(provider);
  for (const ada of adaTopups) {
    for (let attempt = 1; ; attempt++) {
      try {
        await provider.addressTopup(account.address, ada);
        break;
      } catch (err) {
        if (attempt >= 5) throw err;
        await sleep(1_500 * attempt);
      }
    }
  }
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const utxos = await provider.fetchAddressUTxOs(account.address);
    if (utxos.length >= adaTopups.length) return account;
    await sleep(1_000);
  }
  throw new Error(
    `Timed out waiting for ${adaTopups.length} UTxOs at ${account.address}`,
  );
}

function lovelaceInAssets(amount: Asset[]): bigint {
  const entry = amount.find((a) => a.unit === "lovelace");
  return BigInt(entry?.quantity ?? "0");
}

function collectMetrics(
  step: string,
  built: BuiltTx,
  params: Protocol,
): TxMetrics {
  expect(built.signedTx, `${step} must be fully signed`).toBeDefined();
  const sizeBytes = built.signedTx!.length / 2;
  const maxTxExMem = BigInt(params.maxTxExMem);
  const maxTxExSteps = BigInt(params.maxTxExSteps);

  expect(sizeBytes).toBeLessThanOrEqual(params.maxTxSize);
  expect(built.exUnits.mem).toBeLessThanOrEqual(maxTxExMem);
  expect(built.exUnits.steps).toBeLessThanOrEqual(maxTxExSteps);

  const metrics: TxMetrics = {
    step,
    txHash: built.txHash,
    sizeBytes,
    maxTxSize: params.maxTxSize,
    feeLovelace: built.fee,
    totalMem: built.exUnits.mem,
    maxTxExMem,
    totalSteps: built.exUnits.steps,
    maxTxExSteps,
    redeemers: built.redeemers.map((r) => ({
      tag: r.tag,
      index: r.index,
      label: r.label ?? r.part?.kind,
      mem: r.exUnits.mem,
      steps: r.exUnits.steps,
    })),
  };

  const sizePct = ((sizeBytes / params.maxTxSize) * 100).toFixed(2);
  const memPct = (
    (Number(built.exUnits.mem) / Number(maxTxExMem)) *
    100
  ).toFixed(2);
  const stepsPct = (
    (Number(built.exUnits.steps) / Number(maxTxExSteps)) *
    100
  ).toFixed(2);

  console.log(
    `[tx-metrics] ${step} | hash=${built.txHash} | size=${sizeBytes}/${params.maxTxSize} B (${sizePct}%) | fee=${built.fee} lovelace | exUnits(mem=${built.exUnits.mem}/${maxTxExMem} [${memPct}%], steps=${built.exUnits.steps}/${maxTxExSteps} [${stepsPct}%])`,
  );
  for (const r of metrics.redeemers) {
    console.log(
      `  redeemer ${r.tag}[${r.index}] (${r.label ?? "script"}): mem=${r.mem}, steps=${r.steps}`,
    );
  }

  return metrics;
}

(reachable ? describe : describe.skip)(
  "OuroGrants ContractsLibrary v0.2.0 Yaci e2e",
  () => {
    it("runs create, release, partial claim, post-recovery cancel, and rejects invalid spends", async () => {
      const provider = new YaciProvider(indexerUrl, adminUrl);
      const protocolParams = await provider.fetchProtocolParameters();
      const network = await resolveNetwork(
        {
          network: "preview",
          networkId: NETWORK_ID,
          provider: { kind: "yaci", url: indexerUrl, adminUrl },
          mnemonic: [],
        },
        provider,
      );
      const txBuilder = new TxBuilder({ network, provider });

      const admin = await createFundedAccount(provider, ["10", "10000"]);
      const locker = await createFundedAccount(provider, ["10", "50"]);
      const member1 = await createFundedAccount(provider, ["10", "10000"]);
      const member2 = await createSignerAccount(provider);
      const member3 = await createSignerAccount(provider);
      const beneficiary = await createFundedAccount(provider, ["10", "50"]);

      const allMetrics: TxMetrics[] = [];

      const intervalMs = 300_000; // 5-minute fixed period
      const maxPeriodSpend = 15n * ADA;
      const maxRelease = 10n * ADA;
      const minDurationMs = 10_000;
      const minGraceMs = 4_000;
      const initialDepositLovelace = 25n * ADA;

      // 1. Create Treasury: settings.launch + smart_wallet.mint (registering
      //    lovelace_spending_period_limit & stream_guard for withdraw-0) + deposit.
      const created = await createTreasury({
        provider,
        network,
        payer: admin.wallet,
        adminWallet: admin.wallet,
        admin: { kind: "key", hash: admin.keyHash },
        locker: { kind: "key", hash: locker.keyHash },
        members: [member1.keyHash, member2.keyHash, member3.keyHash],
        threshold: 2,
        intervalMs,
        maxPeriodSpend,
        maxRelease,
        minDurationMs,
        minGraceMs,
        initialDepositLovelace,
        networkId: NETWORK_ID,
      });

      let treasury = created.treasury;

      allMetrics.push(
        collectMetrics(
          "1. settings.launch",
          created.builtTxs.settingsLaunch,
          protocolParams,
        ),
        collectMetrics(
          "2. smart_wallet.mint",
          created.builtTxs.walletMint,
          protocolParams,
        ),
        collectMetrics(
          "3. smart_wallet.deposit",
          created.builtTxs.deposit!,
          protocolParams,
        ),
      );

      expect(treasury.walletDatum.spenders.map((s) => s.scriptHash)).toEqual([
        treasury.hashes.periodLimitHash,
        treasury.hashes.streamGuardHash,
      ]);
      expect(lovelaceInAssets(treasury.walletUtxo.output.amount)).toBe(
        2n * ADA + initialDepositLovelace,
      );

      // 2. Release an 8 ADA vesting stream to beneficiary from the 2-of-3 wallet.
      const releaseAmount = 8n * ADA;
      const durationMs = 15_000;
      const graceMs = 5_000;
      const released = await releaseStream({
        provider,
        network,
        payer: member1.wallet,
        treasury,
        coSignerWallets: [member1.wallet, member2.wallet],
        signerKeyHashes: [member1.keyHash, member2.keyHash],
        beneficiary: { kind: "key", hash: beneficiary.keyHash },
        amountLovelace: releaseAmount,
        durationMs,
        graceMs,
        ttlMs: 8_000,
        minRemainingInPeriodMs: 60_000,
      });

      treasury = released.treasury;
      const stream = released.stream;

      allMetrics.push(
        collectMetrics("4. ourogrants.release", released.built, protocolParams),
      );

      expect(lovelaceInAssets(treasury.walletUtxo.output.amount)).toBe(
        2n * ADA + initialDepositLovelace - releaseAmount,
      );
      expect(treasury.periodState.accSpend).toBe(Number(releaseAmount));
      expect(lovelaceInAssets(stream.vestingUtxo.output.amount)).toBe(
        releaseAmount,
      );
      expect(stream.vestingUtxo.output.plutusData).toBeDefined();

      // 3. Rejection checks while the vesting stream clock ticks toward startTime.
      const rejTip = await getChainTip(provider, txBuilder);
      const rejWindow = computeReleaseValidityWindow(
        txBuilder,
        rejTip.timeMs,
        treasury.intervalMs,
        10_000,
      );

      // 3a. Direct payment out of treasury to a normal pubkey address -> rejected by stream_guard.
      const directPayAmount = 5n * ADA;
      const directNextPeriod = computeNextPeriodState(
        treasury.periodState,
        rejWindow.periodEnd,
        directPayAmount,
      );
      const directNextDatum: WalletDatum = {
        spenders: [
          {
            scriptHash: treasury.hashes.periodLimitHash,
            data: spendingPeriodStateToData(directNextPeriod),
          },
          {
            scriptHash: treasury.hashes.streamGuardHash,
            data: 0,
          },
        ],
        depositors: [],
      };
      await expect(
        txBuilder.build(
          walletSpendParts({
            script: treasury.scripts.wallet,
            walletUtxo: treasury.walletUtxo,
            settingsUtxo: treasury.settingsUtxo,
            datum: directNextDatum,
            payoutAddress: member1.address,
            payoutAmount: [
              { unit: "lovelace", quantity: directPayAmount.toString() },
            ],
            changeAmount: subtractLovelaceFromAssets(
              treasury.walletUtxo.output.amount,
              directPayAmount,
            ),
            signers: [member1.keyHash, member2.keyHash],
            spenderScripts: [
              treasury.scripts.periodLimit,
              treasury.scripts.streamGuard,
            ],
            validFrom: rejWindow.validFrom,
            validUntil: rejWindow.validUntil,
          }),
          { payer: member1.wallet },
        ),
      ).rejects.toThrow();

      // 3b. Release above per-release maxRelease (12 ADA > 10 ADA) -> rejected by stream_guard.
      const overMaxRelease = releaseStreamParts({
        treasury,
        beneficiary: { kind: "key", hash: beneficiary.keyHash },
        amountLovelace: 12n * ADA,
        signerKeyHashes: [member1.keyHash, member2.keyHash],
        validFrom: rejWindow.validFrom,
        validUntil: rejWindow.validUntil,
        periodEnd: rejWindow.periodEnd,
        durationMs,
        graceMs,
        enforcePolicyChecks: false,
      });
      await expect(
        txBuilder.build(overMaxRelease.parts, { payer: member1.wallet }),
      ).rejects.toThrow();

      // 3c. Release above period maxPeriodSpend (8 + 8 = 16 ADA > 15 ADA) -> rejected by period limit.
      expect(rejWindow.periodEnd).toBe(treasury.periodState.period);
      const overPeriodCap = releaseStreamParts({
        treasury,
        beneficiary: { kind: "key", hash: beneficiary.keyHash },
        amountLovelace: 8n * ADA,
        signerKeyHashes: [member1.keyHash, member2.keyHash],
        validFrom: rejWindow.validFrom,
        validUntil: rejWindow.validUntil,
        periodEnd: rejWindow.periodEnd,
        durationMs,
        graceMs,
        enforcePolicyChecks: false,
      });
      await expect(
        txBuilder.build(overPeriodCap.parts, { payer: member1.wallet }),
      ).rejects.toThrow();

      // 3d. Insufficient signers (1-of-3 on 2-of-3 smart wallet):
      //     (i) on-chain M-of-N validator rejects building with only 1 required signer;
      //     (ii) partial: false rejects signing when only 1 of 2 required signers signs.
      const oneSignerRelease = releaseStreamParts({
        treasury,
        beneficiary: { kind: "key", hash: beneficiary.keyHash },
        amountLovelace: 4n * ADA,
        signerKeyHashes: [member1.keyHash],
        validFrom: rejWindow.validFrom,
        validUntil: rejWindow.validUntil,
        periodEnd: rejWindow.periodEnd,
        durationMs,
        graceMs,
      });
      await expect(
        txBuilder.build(oneSignerRelease.parts, { payer: member1.wallet }),
      ).rejects.toThrow();

      const twoSignerRelease = releaseStreamParts({
        treasury,
        beneficiary: { kind: "key", hash: beneficiary.keyHash },
        amountLovelace: 4n * ADA,
        signerKeyHashes: [member1.keyHash, member2.keyHash],
        validFrom: rejWindow.validFrom,
        validUntil: rejWindow.validUntil,
        periodEnd: rejWindow.periodEnd,
        durationMs,
        graceMs,
      });
      const builtTwoSigner = await txBuilder.build(twoSignerRelease.parts, {
        payer: member1.wallet,
      });
      await expect(
        builtTwoSigner.sign({ signers: [member1.wallet], partial: false }),
      ).rejects.toThrow();

      // 4. Wait until partway through [startTime, endTime] and perform a partial claim.
      await waitForChainTimeMs(
        provider,
        stream.datum.startTime + 4_000,
        txBuilder,
        { timeoutMs: 60_000 },
      );

      const claimed = await claimStream({
        provider,
        network,
        payer: beneficiary.wallet,
        beneficiaryWallet: beneficiary.wallet,
        stream,
      });

      allMetrics.push(
        collectMetrics("5. ourogrants.claim", claimed.built, protocolParams),
      );

      expect(claimed.remainingStream).not.toBeNull();
      const remainingStream = claimed.remainingStream!;
      const remainingLovelace = lovelaceInAssets(
        remainingStream.vestingUtxo.output.amount,
      );
      expect(remainingLovelace).toBeGreaterThanOrEqual(1_500_000n);
      expect(remainingLovelace).toBeLessThan(releaseAmount);

      // 5. Verify recover is rejected before recovery_time, then recover after recovery_time.
      expect(() =>
        recoverStreamParts({
          vestingUtxo: remainingStream.vestingUtxo,
          datum: remainingStream.datum,
          validFrom: remainingStream.datum.recoveryTime,
        }),
      ).toThrow(/Cannot recover/);
      await expect(
        txBuilder.build(
          cancelParts({
            vestingUtxo: remainingStream.vestingUtxo,
            datum: remainingStream.datum,
            validFrom: remainingStream.datum.recoveryTime,
          }),
          { payer: locker.wallet },
        ),
      ).rejects.toThrow();

      const recovered = await recoverStream({
        provider,
        network,
        payer: locker.wallet,
        lockerWallet: locker.wallet,
        stream: remainingStream,
        waitForRecovery: true,
        waitTimeoutMs: 90_000,
      });

      allMetrics.push(
        collectMetrics("6. ourogrants.recover", recovered.built, protocolParams),
      );

      const postRecoverVestingUtxos = await provider.fetchAddressUTxOs(
        treasury.addresses.vestingAddress,
      );
      expect(
        postRecoverVestingUtxos.some(
          (u) =>
            u.input.txHash === remainingStream.vestingUtxo.input.txHash &&
            u.input.outputIndex ===
              remainingStream.vestingUtxo.input.outputIndex,
        ),
      ).toBe(false);

      expect(allMetrics).toHaveLength(6);
    }, 240_000);

    it("exercises the full deploy flow with published reference scripts on Yaci devnet", async () => {
      const provider = new YaciProvider(indexerUrl, adminUrl);
      const report = await deployOuroGrantsProtocol({
        network: "preprod",
        networkId: NETWORK_ID,
        provider,
        mnemonic: brewWords(),
      });

      expect(report.policyIds.settingsPolicyId).toMatch(/^[0-9a-f]{56}$/);
      expect(report.policyIds.smartWalletPolicyId).toMatch(/^[0-9a-f]{56}$/);
      expect(report.policyIds.streamGuardHash).toMatch(/^[0-9a-f]{56}$/);
      expect(
        report.transactions.publishReferenceScripts.length,
      ).toBeGreaterThanOrEqual(2);
      expect(report.transactions.releaseStream.txHash).toMatch(
        /^[0-9a-f]{64}$/,
      );
      expect(report.transactions.claimStream.txHash).toMatch(/^[0-9a-f]{64}$/);
      expect(report.demoStream.remainingVestingUtxo).not.toBeNull();
    }, 180_000);
  },
);
