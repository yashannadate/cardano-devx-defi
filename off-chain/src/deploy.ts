import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  type BuiltTx,
  deserializeAddress,
  MeshWallet,
  type Protocol,
  TxBuilder,
  type UTxO,
  YaciProvider,
} from "@meshsdk/core";

import {
  type ChainProvider,
  createProvider,
  inspectEnv,
  type Network,
  resolveNetwork,
} from "./node.js";
import {
  claimStream,
  createTreasury,
  DEFAULT_WALLET_TOKEN_NAME,
  hasOuroGrantsBlueprint,
  publishTreasuryReferenceScripts,
  releaseStream,
  type TreasuryScriptRole,
  waitForChainTimeMs,
} from "./ourogrants.js";

const ADA = 1_000_000n;
const MIN_DEPLOYER_LOVELACE = 110n * ADA;

export interface DerivedSigner {
  accountIndex: number;
  wallet: MeshWallet;
  address: string;
  keyHash: string;
}

export interface TxSummary {
  step: string;
  txHash: string;
  sizeBytes: number;
  maxTxSize: number;
  feeLovelace: string;
  mem: string;
  steps: string;
}

export interface DeployReport {
  network: Network;
  deployerAddress: string;
  scriptAddresses: {
    settingsAddress: string;
    walletAddress: string;
    vestingAddress: string;
    referenceScriptStoreAddress: string;
  };
  policyIds: {
    settingsPolicyId: string;
    smartWalletPolicyId: string;
    walletNftUnit: string;
    linearVestingHash: string;
    periodLimitHash: string;
    streamGuardHash: string;
  };
  referenceScripts: Record<
    TreasuryScriptRole,
    { txHash: string; outputIndex: number; scriptHash: string }
  >;
  transactions: {
    settingsLaunch: TxSummary;
    walletMint: TxSummary;
    treasuryDeposit: TxSummary;
    publishReferenceScripts: TxSummary[];
    releaseStream: TxSummary;
    claimStream: TxSummary;
  };
  demoStream: {
    beneficiaryAddress: string;
    lockerAddress: string;
    amountLovelace: string;
    startTime: number;
    endTime: number;
    recoveryTime: number;
    vestingUtxo: string;
    remainingVestingUtxo: string | null;
    remainingLovelace: string;
  };
}

function summarizeTx(
  step: string,
  built: BuiltTx,
  params: Protocol,
): TxSummary {
  const sizeBytes = built.signedTx ? built.signedTx.length / 2 : 0;
  return {
    step,
    txHash: built.txHash,
    sizeBytes,
    maxTxSize: params.maxTxSize,
    feeLovelace: built.fee.toString(),
    mem: built.exUnits.mem.toString(),
    steps: built.exUnits.steps.toString(),
  };
}

function formatLov(utxos: UTxO[]): bigint {
  return utxos.reduce((sum, u) => {
    const entry = u.output.amount.find((a) => a.unit === "lovelace");
    return sum + BigInt(entry?.quantity ?? "0");
  }, 0n);
}

function brewMnemonicWords(): string[] {
  const brewed = MeshWallet.brew();
  return Array.isArray(brewed) ? brewed : String(brewed).trim().split(/\s+/);
}

async function deriveAccount(
  mnemonic: string[],
  networkId: 0 | 1,
  provider: ChainProvider,
  accountIndex: number,
): Promise<DerivedSigner> {
  const wallet = new MeshWallet({
    networkId,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words: mnemonic },
    accountIndex,
  });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  const { pubKeyHash } = deserializeAddress(address);
  return { accountIndex, wallet, address, keyHash: pubKeyHash };
}

async function waitForAddressIndexingSync(
  provider: ChainProvider,
  address: string,
  expectedTxHash: string,
  pollIntervalMs: number,
  timeoutMs = 60_000,
): Promise<void> {
  if (provider instanceof YaciProvider) return;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const utxos = await provider.fetchAddressUTxOs(address);
      if (utxos.some((u) => u.input.txHash === expectedTxHash)) {
        return;
      }
    } catch {
      // Retry while indexer catches up.
    }
    await new Promise((resolvePromise) =>
      setTimeout(resolvePromise, pollIntervalMs),
    );
  }
}

export async function deployOuroGrantsProtocol(opts: {
  network: Network;
  networkId: 0 | 1;
  provider: ChainProvider;
  mnemonic: string[];
  depositLovelace?: bigint;
  releaseLovelace?: bigint;
}): Promise<DeployReport> {
  const isYaci = opts.provider instanceof YaciProvider;
  const pollIntervalMs = isYaci ? 1_000 : 5_000;
  const confirmTimeoutMs = isYaci ? 90_000 : 300_000;

  const meshNetwork = await resolveNetwork(
    {
      network: opts.network,
      networkId: opts.networkId,
      provider: { kind: isYaci ? "yaci" : "blockfrost", url: "" },
      mnemonic: opts.mnemonic,
    },
    opts.provider,
  );
  const protocolParams = await opts.provider.fetchProtocolParameters();

  const deployer = await deriveAccount(
    opts.mnemonic,
    opts.networkId,
    opts.provider,
    0,
  );
  const member2 = await deriveAccount(
    opts.mnemonic,
    opts.networkId,
    opts.provider,
    1,
  );
  const member3 = await deriveAccount(
    opts.mnemonic,
    opts.networkId,
    opts.provider,
    2,
  );
  const beneficiary = await deriveAccount(
    opts.mnemonic,
    opts.networkId,
    opts.provider,
    3,
  );

  const depositLovelace = opts.depositLovelace ?? 15n * ADA;
  const releaseLovelace = opts.releaseLovelace ?? 5n * ADA;
  if (releaseLovelace > 10n * ADA || depositLovelace < releaseLovelace) {
    throw new Error(
      `Invalid demo amounts: deposit (${depositLovelace}) must cover release (${releaseLovelace} <= 10 ADA)`,
    );
  }

  let initialUtxos = await opts.provider.fetchAddressUTxOs(deployer.address);
  if (isYaci && formatLov(initialUtxos) < MIN_DEPLOYER_LOVELACE) {
    const yaci = opts.provider as YaciProvider;
    await yaci.addressTopup(deployer.address, "10");
    await yaci.addressTopup(deployer.address, "10000");
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      initialUtxos = await opts.provider.fetchAddressUTxOs(deployer.address);
      if (formatLov(initialUtxos) >= MIN_DEPLOYER_LOVELACE) break;
      await new Promise((r) => setTimeout(r, 1_000));
    }
  }

  const balanceLovelace = formatLov(initialUtxos);
  if (balanceLovelace < MIN_DEPLOYER_LOVELACE) {
    const currentAda = (Number(balanceLovelace) / Number(ADA)).toFixed(2);
    const needAda = (Number(MIN_DEPLOYER_LOVELACE) / Number(ADA)).toFixed(0);
    throw new Error(
      `Deployer wallet ${deployer.address} on ${opts.network} has ${currentAda} tADA, ` +
        `which is below the ~${needAda} tADA required for publishing reference scripts, ` +
        `treasury creation, deposit, release, claim, and fees. Fund it via the Preprod faucet or Lace and retry.`,
    );
  }

  console.log(
    `[deploy] Network=${opts.network} | Deployer=${deployer.address} | Balance=${(Number(balanceLovelace) / Number(ADA)).toFixed(2)} ADA`,
  );

  const bundle = {
    provider: opts.provider,
    network: meshNetwork,
    confirmTimeoutMs,
    pollIntervalMs,
  };

  const intervalMs = 3_600_000;
  const maxPeriodSpend = 25n * ADA;
  const maxRelease = 10n * ADA;
  const minDurationMs = isYaci ? 10_000 : 60_000;
  const minGraceMs = isYaci ? 4_000 : 60_000;

  console.log(
    "[deploy] 1/4 Creating OuroGrants treasury (settings.launch -> smart_wallet.mint -> deposit)...",
  );
  const created = await createTreasury({
    ...bundle,
    payer: deployer.wallet,
    adminWallet: deployer.wallet,
    admin: { kind: "key", hash: deployer.keyHash },
    locker: { kind: "key", hash: deployer.keyHash },
    members: [deployer.keyHash, member2.keyHash, member3.keyHash],
    threshold: 2,
    intervalMs,
    maxPeriodSpend,
    maxRelease,
    minDurationMs,
    minGraceMs,
    walletTokenName: DEFAULT_WALLET_TOKEN_NAME,
    initialDepositLovelace: depositLovelace,
    networkId: opts.networkId,
  });

  const { treasury } = created;
  const lastCreateTxHash =
    created.builtTxs.deposit?.txHash ?? created.builtTxs.walletMint.txHash;
  await waitForAddressIndexingSync(
    opts.provider,
    deployer.address,
    lastCreateTxHash,
    pollIntervalMs,
  );

  console.log(
    "[deploy] 2/4 Publishing all 5 OuroGrants scripts as on-chain reference scripts...",
  );
  const published = await publishTreasuryReferenceScripts({
    ...bundle,
    payer: deployer.wallet,
    treasury,
  });
  await waitForAddressIndexingSync(
    opts.provider,
    deployer.address,
    published.txHashes[published.txHashes.length - 1]!,
    pollIntervalMs,
  );

  console.log(
    "[deploy] 3/4 Releasing a linear vesting stream using published reference scripts...",
  );
  const releaseTtlMs = isYaci ? 10_000 : 90_000;
  const streamDurationMs = isYaci ? 12_000 : 120_000;
  const streamGraceMs = minGraceMs;

  const released = await releaseStream({
    ...bundle,
    payer: deployer.wallet,
    treasury,
    coSignerWallets: [deployer.wallet, member2.wallet],
    signerKeyHashes: [deployer.keyHash, member2.keyHash],
    beneficiary: { kind: "key", hash: beneficiary.keyHash },
    amountLovelace: releaseLovelace,
    durationMs: streamDurationMs,
    graceMs: streamGraceMs,
    ttlMs: releaseTtlMs,
    minRemainingInPeriodMs: releaseTtlMs + 5_000,
    referenceScripts: published.referenceUtxos,
  });
  await waitForAddressIndexingSync(
    opts.provider,
    deployer.address,
    released.txHash,
    pollIntervalMs,
  );

  const txBuilder = new TxBuilder({
    provider: opts.provider,
    network: meshNetwork,
  });
  const claimTargetMs =
    released.stream.datum.startTime + (isYaci ? 3_000 : 35_000);
  console.log(
    `[deploy] 4/4 Waiting for chain time >= ${new Date(claimTargetMs).toISOString()} before claiming stream...`,
  );
  await waitForChainTimeMs(opts.provider, claimTargetMs, txBuilder, {
    timeoutMs: isYaci ? 60_000 : 300_000,
    pollIntervalMs,
  });

  const claimed = await claimStream({
    ...bundle,
    payer: deployer.wallet,
    beneficiaryWallet: beneficiary.wallet,
    stream: released.stream,
    referenceScripts: published.referenceUtxos,
  });

  const remainingUtxo = claimed.remainingStream?.vestingUtxo ?? null;
  const remainingLovelace = remainingUtxo
    ? formatLov([remainingUtxo]).toString()
    : "0";

  const roles: TreasuryScriptRole[] = [
    "settings",
    "wallet",
    "vesting",
    "periodLimit",
    "streamGuard",
  ];
  const referenceScripts = Object.fromEntries(
    roles.map((role) => {
      const u = published.referenceUtxos[role];
      return [
        role,
        {
          txHash: u.input.txHash,
          outputIndex: u.input.outputIndex,
          scriptHash:
            u.output.scriptHash ??
            (role === "settings"
              ? treasury.hashes.settingsPolicy
              : role === "wallet"
                ? treasury.hashes.walletHash
                : role === "vesting"
                  ? treasury.hashes.vestingHash
                  : role === "periodLimit"
                    ? treasury.hashes.periodLimitHash
                    : treasury.hashes.streamGuardHash),
        },
      ];
    }),
  ) as DeployReport["referenceScripts"];

  return {
    network: opts.network,
    deployerAddress: deployer.address,
    scriptAddresses: {
      settingsAddress: treasury.addresses.settingsAddress,
      walletAddress: treasury.addresses.walletAddress,
      vestingAddress: treasury.addresses.vestingAddress,
      referenceScriptStoreAddress: published.referenceAddress,
    },
    policyIds: {
      settingsPolicyId: treasury.hashes.settingsPolicy,
      smartWalletPolicyId: treasury.hashes.walletHash,
      walletNftUnit: treasury.hashes.walletHash + treasury.walletTokenName,
      linearVestingHash: treasury.hashes.vestingHash,
      periodLimitHash: treasury.hashes.periodLimitHash,
      streamGuardHash: treasury.hashes.streamGuardHash,
    },
    referenceScripts,
    transactions: {
      settingsLaunch: summarizeTx(
        "settings.launch",
        created.builtTxs.settingsLaunch,
        protocolParams,
      ),
      walletMint: summarizeTx(
        "smart_wallet.mint",
        created.builtTxs.walletMint,
        protocolParams,
      ),
      treasuryDeposit: summarizeTx(
        "smart_wallet.deposit",
        created.builtTxs.deposit!,
        protocolParams,
      ),
      publishReferenceScripts: published.builtTxs.map((b, i) =>
        summarizeTx(
          `reference_scripts.publish_${i + 1}`,
          b,
          protocolParams,
        ),
      ),
      releaseStream: summarizeTx(
        "ourogrants.release",
        released.built,
        protocolParams,
      ),
      claimStream: summarizeTx(
        "ourogrants.claim",
        claimed.built,
        protocolParams,
      ),
    },
    demoStream: {
      beneficiaryAddress: beneficiary.address,
      lockerAddress: deployer.address,
      amountLovelace: releaseLovelace.toString(),
      startTime: released.stream.datum.startTime,
      endTime: released.stream.datum.endTime,
      recoveryTime: released.stream.datum.recoveryTime,
      vestingUtxo: `${released.stream.vestingUtxo.input.txHash}#${released.stream.vestingUtxo.input.outputIndex}`,
      remainingVestingUtxo: remainingUtxo
        ? `${remainingUtxo.input.txHash}#${remainingUtxo.input.outputIndex}`
        : null,
      remainingLovelace,
    },
  };
}

function formatReport(report: DeployReport): string {
  const lines = [
    "",
    "=== OuroGrants Deployment Summary ===",
    `Network:                      ${report.network}`,
    `Deployer / Locker Address:    ${report.deployerAddress}`,
    "",
    "Script Addresses:",
    `  settings:                   ${report.scriptAddresses.settingsAddress}`,
    `  smart_wallet (treasury):    ${report.scriptAddresses.walletAddress}`,
    `  linear_vesting:             ${report.scriptAddresses.vestingAddress}`,
    `  reference_script_store:     ${report.scriptAddresses.referenceScriptStoreAddress}`,
    "",
    "Policy IDs & Script Hashes:",
    `  settings policy ID:         ${report.policyIds.settingsPolicyId}`,
    `  smart_wallet policy ID:     ${report.policyIds.smartWalletPolicyId}`,
    `  smart_wallet NFT unit:      ${report.policyIds.walletNftUnit}`,
    `  linear_vesting script hash: ${report.policyIds.linearVestingHash}`,
    `  period_limit script hash:   ${report.policyIds.periodLimitHash}`,
    `  stream_guard script hash:   ${report.policyIds.streamGuardHash}`,
    "",
    "Published Reference Scripts:",
    ...Object.entries(report.referenceScripts).map(
      ([role, ref]) =>
        `  ${role.padEnd(26)} ${ref.txHash}#${ref.outputIndex} (${ref.scriptHash})`,
    ),
    "",
    "Transactions:",
    ...[
      report.transactions.settingsLaunch,
      report.transactions.walletMint,
      report.transactions.treasuryDeposit,
      ...report.transactions.publishReferenceScripts,
      report.transactions.releaseStream,
      report.transactions.claimStream,
    ].map(
      (t) =>
        `  ${t.step.padEnd(28)} ${t.txHash} | ${t.sizeBytes}/${t.maxTxSize} B | fee=${t.feeLovelace} | mem=${t.mem}, steps=${t.steps}`,
    ),
    "",
    "Demo Release & Claim:",
    `  beneficiary:                ${report.demoStream.beneficiaryAddress}`,
    `  amount (lovelace):          ${report.demoStream.amountLovelace}`,
    `  vesting UTxO (released):    ${report.demoStream.vestingUtxo}`,
    `  remaining UTxO (claimed):   ${report.demoStream.remainingVestingUtxo ?? "fully claimed"} (lovelace=${report.demoStream.remainingLovelace})`,
    `  schedule (ms):              start=${report.demoStream.startTime}, end=${report.demoStream.endTime}, recovery=${report.demoStream.recoveryTime}`,
    "",
  ];
  return lines.join("\n");
}

function parseArgFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(
      [
        "OuroGrants Preprod Deployment Script",
        "",
        "Usage:",
        "  npm run deploy [-- --init-wallet] [-- --deposit-lovelace 15000000] [-- --release-lovelace 5000000]",
        "",
        "Reads root ../.env (CARDANO_NETWORK) and off-chain/.env.local (provider credentials + MNEMONIC).",
      ].join("\n"),
    );
    return;
  }

  if (!hasOuroGrantsBlueprint()) {
    throw new Error(
      "Missing CIP-57 blueprint (blueprint/plutus.json). Run `just build` first.",
    );
  }

  const offChainDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const repoRoot = resolve(offChainDir, "..");
  const envLocalPath = resolve(offChainDir, ".env.local");
  const envFiles = [
    resolve(repoRoot, ".env"),
    envLocalPath,
    resolve(offChainDir, ".env"),
  ];

  const envState = inspectEnv(envFiles);
  if (envState.missingProvider.length > 0 || !envState.provider) {
    throw new Error(
      `Missing provider configuration: ${envState.missingProvider.join(", ")}. Check ../.env and off-chain/.env.local.`,
    );
  }

  if (args.includes("--init-wallet")) {
    if (envState.hasMnemonic && envState.mnemonic) {
      const provider = createProvider(envState.provider);
      const deployer = await deriveAccount(
        envState.mnemonic,
        envState.networkId,
        provider,
        0,
      );
      console.log(
        `MNEMONIC is already set in off-chain/.env.local. Deployer address (${envState.network}): ${deployer.address}`,
      );
      return;
    }

    const words = brewMnemonicWords();
    const provider = createProvider(envState.provider);
    const deployer = await deriveAccount(words, envState.networkId, provider, 0);
    const existing = existsSync(envLocalPath)
      ? readFileSync(envLocalPath, "utf-8")
      : "";
    const prefix = existing.length > 0 && !existing.endsWith("\n") ? "\n" : "";
    appendFileSync(envLocalPath, `${prefix}MNEMONIC="${words.join(" ")}"\n`, {
      encoding: "utf-8",
      mode: 0o600,
    });
    console.log(
      `Generated throwaway wallet in off-chain/.env.local (mnemonic omitted from output).`,
    );
    console.log(
      `Fund this ${envState.network} deployer address with >= 115 tADA before running \`npm run deploy\`:`,
    );
    console.log(`  ${deployer.address}`);
    return;
  }

  if (!envState.hasMnemonic || !envState.mnemonic) {
    throw new Error(
      "MNEMONIC is not set in off-chain/.env.local.\n" +
        "Set MNEMONIC=\"...\" in off-chain/.env.local (a separate funded throwaway Preprod wallet), " +
        "or run `npm run deploy -- --init-wallet` to generate one into off-chain/.env.local and print its funding address.",
    );
  }

  const allowNonPreprod =
    envState.provider.kind === "yaci" || args.includes("--allow-network");
  if (!allowNonPreprod && envState.network !== "preprod") {
    throw new Error(
      `Expected CARDANO_NETWORK=preprod in root .env (got "${envState.network}").`,
    );
  }

  const depositArg = parseArgFlag(args, "--deposit-lovelace");
  const releaseArg = parseArgFlag(args, "--release-lovelace");
  const provider = createProvider(envState.provider);

  const report = await deployOuroGrantsProtocol({
    network: envState.network,
    networkId: envState.networkId,
    provider,
    mnemonic: envState.mnemonic,
    depositLovelace: depositArg ? BigInt(depositArg) : undefined,
    releaseLovelace: releaseArg ? BigInt(releaseArg) : undefined,
  });

  console.log(formatReport(report));
}

const isEntrypoint =
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
