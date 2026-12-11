import { existsSync } from "node:fs";

import {
  launchParts,
  lockParts,
  lovelaceSpendingLimitScript,
  lovelaceSpendingPeriodLimitScript,
  SETTINGS_TOKEN_NAME,
  type SettingsDatum,
  type SettingsParams,
  settingsScript,
  settingsScriptAddress,
  slotStart,
  smartWalletScript,
  smartWalletScriptAddress,
  spendingPeriodStateToData,
  type VestingDatum,
  vestingScriptAddress,
  type WalletConfig,
  type WalletDatum,
  type WalletParams,
  walletConfigToData,
  walletDepositParts,
  walletMintParts,
  walletSpendParts,
} from "@contracts-library/meshjs";
import {
  type Asset,
  type BuiltTx,
  deserializeAddress,
  MeshWallet,
  type Protocol,
  resolveScriptHash,
  TxBuilder,
  type UTxO,
  YaciProvider,
} from "@meshsdk/core";
import { config as loadDotenv } from "dotenv";
import { describe, expect, it } from "vitest";

import { resolveNetwork } from "./node.js";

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
  describe("OuroGrants ContractsLibrary Yaci e2e", () => {
    it("requires a reachable devnet when CARDANO_INIT_REQUIRE_DEVNET is set", () => {
      throw new Error(
        `CARDANO_INIT_REQUIRE_DEVNET is set, but devnet at ${indexerUrl} is unreachable.`,
      );
    });
  });
}

const WALLET_TOKEN_NAME = "57414c4c4554"; // hex "WALLET"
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

async function waitForTx(
  provider: YaciProvider,
  txHash: string,
  timeoutMs = 90_000,
): Promise<UTxO[]> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const outputs = await provider.fetchUTxOs(txHash);
      if (outputs.length > 0) return outputs;
    } catch {
      // Not indexed yet.
    }
    await sleep(1_000);
  }
  throw new Error(`Transaction ${txHash} was not confirmed within ${timeoutMs}ms`);
}

function largestUtxo(utxos: UTxO[]): UTxO {
  if (utxos.length === 0) throw new Error("Expected at least one UTxO");
  return [...utxos].sort((a, b) => Number(lovelaceOf(b) - lovelaceOf(a)))[0];
}

function lovelaceOf(utxo: UTxO): bigint {
  const entry = utxo.output.amount.find((a) => a.unit === "lovelace");
  return BigInt(entry?.quantity ?? "0");
}

function minusLovelace(amount: Asset[], lovelace: bigint): Asset[] {
  return amount.map((a) =>
    a.unit === "lovelace"
      ? { unit: "lovelace", quantity: (BigInt(a.quantity) - lovelace).toString() }
      : a,
  );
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
    it("creates settings, mints a 2-of-3 smart wallet with both lovelace limits, spends from it, and locks linear vesting", async () => {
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

      const admin = await createFundedAccount(provider);
      const member1 = await createFundedAccount(provider);
      const member2 = await createSignerAccount(provider);
      const member3 = await createSignerAccount(provider);
      const beneficiary = await createSignerAccount(provider);

      const allMetrics: TxMetrics[] = [];

      // 1. Create Settings holding the 2-of-3 WalletConfig.
      const settingsSeed = largestUtxo(await admin.wallet.getUtxos());
      const settingsParams: SettingsParams = {
        seedUtxo: settingsSeed.input,
        proposeAuth: { kind: "key", hash: admin.keyHash },
        applyAuth: { kind: "key", hash: admin.keyHash },
        applyDelay: 4_000,
        settingsTokenName: SETTINGS_TOKEN_NAME,
      };
      const settings = settingsScript(settingsParams);
      const settingsAddr = settingsScriptAddress(settings, NETWORK_ID);
      const settingsPolicy = resolveScriptHash(settings.code, settings.version);

      const walletConfig: WalletConfig = {
        members: [member1.keyHash, member2.keyHash, member3.keyHash],
        threshold: 2,
      };
      const settingsDatum: SettingsDatum = {
        current: walletConfigToData(walletConfig),
        next: null,
        nextApply: null,
      };

      const settingsBuilt = await txBuilder.build(
        launchParts({
          script: settings,
          seedUtxo: settingsSeed,
          datum: settingsDatum,
          applyAuth: { kind: "key", hash: admin.keyHash },
          networkId: NETWORK_ID,
          minUtxoLovelace: 2_000_000n,
        }),
        { payer: admin.wallet },
      );
      await settingsBuilt.sign({ signers: [admin.wallet], partial: false });
      allMetrics.push(
        collectMetrics("1. settings.launch", settingsBuilt, protocolParams),
      );
      await settingsBuilt.submit();
      const settingsOutputs = await waitForTx(provider, settingsBuilt.txHash);
      const settingsUtxo = settingsOutputs.find(
        (u) => u.output.address === settingsAddr,
      );
      expect(settingsUtxo).toBeDefined();
      expect(
        settingsUtxo!.output.amount.some(
          (a) =>
            a.unit === settingsPolicy + SETTINGS_TOKEN_NAME &&
            a.quantity === "1",
        ),
      ).toBe(true);

      // 2. Mint 2-of-3 smart wallet with both lovelace limit spender scripts.
      const walletSeed = largestUtxo(await admin.wallet.getUtxos());
      const walletParams: WalletParams = {
        seedUtxo: walletSeed.input,
        settingsPolicy,
        settingsTokenName: SETTINGS_TOKEN_NAME,
        walletTokenName: WALLET_TOKEN_NAME,
        admin: { kind: "key", hash: admin.keyHash },
      };
      const walletScript = smartWalletScript(walletParams);
      const walletAddr = smartWalletScriptAddress(walletScript, NETWORK_ID);
      const walletHash = resolveScriptHash(
        walletScript.code,
        walletScript.version,
      );

      const perTxLimitLovelace = 10_000_000; // strict upper bound (< 10 ADA)
      const periodIntervalMs = 86_400_000; // 24h fixed period in POSIX ms
      const periodMaxSpendLovelace = 15_000_000; // <= 15 ADA per period

      const spendingLimitScript = lovelaceSpendingLimitScript({
        wallet: { kind: "script", hash: walletHash },
        walletTokenName: WALLET_TOKEN_NAME,
        bound: perTxLimitLovelace,
      });
      const spendingLimitHash = resolveScriptHash(
        spendingLimitScript.code,
        spendingLimitScript.version,
      );

      const periodLimitScript = lovelaceSpendingPeriodLimitScript({
        wallet: { kind: "script", hash: walletHash },
        walletTokenName: WALLET_TOKEN_NAME,
        interval: periodIntervalMs,
        maxSpend: periodMaxSpendLovelace,
      });
      const periodLimitHash = resolveScriptHash(
        periodLimitScript.code,
        periodLimitScript.version,
      );

      const initialWalletDatum: WalletDatum = {
        spenders: [
          { scriptHash: spendingLimitHash, data: 0 },
          {
            scriptHash: periodLimitHash,
            data: spendingPeriodStateToData({ period: 0, accSpend: 0 }),
          },
        ],
        depositors: [],
      };

      const mintBuilt = await txBuilder.build(
        walletMintParts({
          script: walletScript,
          walletTokenName: WALLET_TOKEN_NAME,
          seedUtxo: walletSeed,
          datum: initialWalletDatum,
          admin: { kind: "key", hash: admin.keyHash },
          registerScripts: [spendingLimitScript, periodLimitScript],
          networkId: NETWORK_ID,
        }),
        { payer: admin.wallet },
      );
      await mintBuilt.sign({ signers: [admin.wallet], partial: false });
      allMetrics.push(
        collectMetrics("2. smart_wallet.mint", mintBuilt, protocolParams),
      );
      await mintBuilt.submit();
      const mintOutputs = await waitForTx(provider, mintBuilt.txHash);
      const mintedWalletUtxo = mintOutputs.find(
        (u) => u.output.address === walletAddr,
      );
      expect(mintedWalletUtxo).toBeDefined();
      expect(
        mintedWalletUtxo!.output.amount.some(
          (a) =>
            a.unit === walletHash + WALLET_TOKEN_NAME && a.quantity === "1",
        ),
      ).toBe(true);

      // 3. Deposit 25 ADA into the smart wallet so it can fund payouts.
      const depositLovelace = 25n * ADA;
      const depositBuilt = await txBuilder.build(
        walletDepositParts({
          script: walletScript,
          walletUtxo: mintedWalletUtxo!,
          datum: initialWalletDatum,
          deposit: [
            { unit: "lovelace", quantity: depositLovelace.toString() },
          ],
        }),
        { payer: admin.wallet },
      );
      await depositBuilt.sign({ signers: [admin.wallet], partial: false });
      allMetrics.push(
        collectMetrics("3. smart_wallet.deposit", depositBuilt, protocolParams),
      );
      await depositBuilt.submit();
      const depositOutputs = await waitForTx(provider, depositBuilt.txHash);
      const fundedWalletUtxo = depositOutputs.find(
        (u) => u.output.address === walletAddr,
      );
      expect(fundedWalletUtxo).toBeDefined();
      expect(lovelaceOf(fundedWalletUtxo!)).toBe(
        lovelaceOf(mintedWalletUtxo!) + depositLovelace,
      );

      // 4. Spend 5 ADA from the 2-of-3 smart wallet with both lovelace limit scripts.
      const latestBlock = (await provider.get("blocks/latest")) as {
        time: number;
      };
      const chainNowMs = Number(latestBlock.time) * 1000;
      const validFrom = slotStart(txBuilder, chainNowMs);
      const periodEnd =
        (Math.floor(validFrom / periodIntervalMs) + 1) * periodIntervalMs;
      const validUntil = slotStart(
        txBuilder,
        Math.min(validFrom + 60_000, periodEnd - 1_000),
      );
      expect(validUntil).toBeGreaterThan(validFrom);
      expect(validUntil).toBeLessThanOrEqual(periodEnd);

      const payoutLovelace = 5n * ADA;
      const nextWalletDatum: WalletDatum = {
        spenders: [
          { scriptHash: spendingLimitHash, data: 0 },
          {
            scriptHash: periodLimitHash,
            data: spendingPeriodStateToData({
              period: periodEnd,
              accSpend: Number(payoutLovelace),
            }),
          },
        ],
        depositors: [],
      };

      const spendBuilt = await txBuilder.build(
        walletSpendParts({
          script: walletScript,
          walletUtxo: fundedWalletUtxo!,
          settingsUtxo: settingsUtxo!,
          datum: nextWalletDatum,
          payoutAddress: member1.address,
          payoutAmount: [
            { unit: "lovelace", quantity: payoutLovelace.toString() },
          ],
          changeAmount: minusLovelace(
            fundedWalletUtxo!.output.amount,
            payoutLovelace,
          ),
          signers: [member1.keyHash, member2.keyHash],
          spenderScripts: [spendingLimitScript, periodLimitScript],
          validFrom,
          validUntil,
        }),
        { payer: member1.wallet },
      );

      // Verify 2-of-3 requires two member signatures before submission.
      await spendBuilt.sign({ signers: [member1.wallet], partial: true });
      expect(spendBuilt.missing.map((k) => k.keyHash)).toEqual([
        member2.keyHash,
      ]);
      await spendBuilt.sign({ signers: [member2.wallet], partial: false });
      expect(spendBuilt.missing).toHaveLength(0);

      allMetrics.push(
        collectMetrics("4. smart_wallet.spend", spendBuilt, protocolParams),
      );
      await spendBuilt.submit();
      const spendOutputs = await waitForTx(provider, spendBuilt.txHash);
      const spentWalletUtxo = spendOutputs.find(
        (u) => u.output.address === walletAddr,
      );
      expect(spentWalletUtxo).toBeDefined();
      expect(lovelaceOf(spentWalletUtxo!)).toBe(
        lovelaceOf(fundedWalletUtxo!) - payoutLovelace,
      );

      // 5. Lock one linear vesting UTxO using the 5 ADA grant payout.
      const vestingDatum: VestingDatum = {
        beneficiary: { kind: "key", hash: beneficiary.keyHash },
        locker: { kind: "key", hash: admin.keyHash },
        vesting: [{ policyId: "", assetName: "", total: payoutLovelace }],
        startTime: validFrom,
        endTime: validFrom + 60_000,
        recoveryTime: validFrom + 120_000,
      };
      const vestingAddr = vestingScriptAddress(NETWORK_ID);

      const lockBuilt = await txBuilder.build(
        lockParts({
          datum: vestingDatum,
          networkId: NETWORK_ID,
        }),
        { payer: member1.wallet },
      );
      await lockBuilt.sign({ signers: [member1.wallet], partial: false });
      allMetrics.push(
        collectMetrics("5. linear_vesting.lock", lockBuilt, protocolParams),
      );
      await lockBuilt.submit();
      const lockOutputs = await waitForTx(provider, lockBuilt.txHash);
      const vestingUtxo = lockOutputs.find(
        (u) => u.output.address === vestingAddr,
      );
      expect(vestingUtxo).toBeDefined();
      expect(lovelaceOf(vestingUtxo!)).toBe(payoutLovelace);
      expect(vestingUtxo!.output.plutusData).toBeDefined();
      expect(allMetrics).toHaveLength(5);
    }, 180_000);
  },
);
