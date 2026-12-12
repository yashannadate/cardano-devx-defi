import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import {
  type Credential,
  SETTINGS_TOKEN_NAME,
  type SpendingPeriodState,
  spendingPeriodStateToData,
  type WalletConfig,
  type WalletDatum,
} from "@contracts-library/meshjs";
import {
  deserializeAddress,
  deserializeDatum,
  MeshWallet,
  type UTxO,
} from "@meshsdk/core";

import {
  type ChainProvider,
  createProvider,
  inspectEnv,
  resolveNetwork,
} from "./node.js";
import {
  type AccountingMetadata,
  deriveTreasuryScripts,
  hasOuroGrantsBlueprint,
  releaseStream,
  type TreasuryReferenceUtxos,
  type TreasuryState,
} from "./ourogrants.js";

const ADA = 1_000_000n;
export const RELEASE_CLI_GRACE_MS = 60 * 60_000; // 60 minutes

export interface PreprodDeploymentManifest {
  network: string;
  networkId: number;
  walletTokenName: string;
  walletNftUnit: string;
  locker: Credential & { address?: string };
  scriptAddresses: {
    settings: string;
    wallet: string;
    vesting: string;
    referenceScriptStore: string;
  };
  scriptHashes: {
    settings: string;
    wallet: string;
    vesting: string;
    periodLimit: string;
    streamGuard: string;
  };
  policyIds: {
    settings: string;
    smartWallet: string;
  };
  referenceScripts: Record<
    "settings" | "wallet" | "vesting" | "periodLimit" | "streamGuard",
    {
      txHash: string;
      outputIndex: number;
      scriptHash: string;
      address: string;
    }
  >;
  parameters: {
    periodLimit: {
      intervalMs: number;
      maxSpendLovelace: string;
    };
    streamGuard: {
      maxReleaseLovelace: string;
      minDurationMs: number;
      minGraceMs: number;
    };
    walletConfig: {
      threshold: number;
      members: string[];
    };
    seeds: {
      settingsSeed: string;
      walletSeed: string;
    };
  };
}

export interface ParsedReleaseArgs {
  beneficiaryAddress: string;
  adaInput: string;
  amountLovelace: bigint;
  durationMinutesInput: string;
  durationMs: number;
  yes: boolean;
  profile?: string;
  accountingMetadata?: AccountingMetadata;
}

export function parseOutRef(outRef: string): UTxO["input"] {
  const match = /^([0-9a-fA-F]{64})#(\d+)$/.exec(outRef.trim());
  if (!match) {
    throw new Error(`Invalid UTxO out-ref "${outRef}"`);
  }
  return {
    txHash: match[1]!.toLowerCase(),
    outputIndex: Number(match[2]!),
  };
}

export function parseAdaToLovelace(adaInput: string): bigint {
  const trimmed = adaInput.trim();
  const match = /^(\d+)(?:\.(\d{1,6}))?$/.exec(trimmed);
  if (!match) {
    throw new Error(
      `Invalid ADA amount "${adaInput}": expected a positive number with at most 6 decimal places`,
    );
  }
  const whole = BigInt(match[1]!);
  const frac = (match[2] ?? "").padEnd(6, "0");
  const lovelace = whole * ADA + BigInt(frac);
  if (lovelace <= 0n) {
    throw new Error("Release ADA amount must be positive");
  }
  return lovelace;
}

export function parseDurationMinutesToMs(minutesInput: string): number {
  const trimmed = minutesInput.trim();
  const mins = Number(trimmed);
  if (!Number.isFinite(mins) || mins <= 0) {
    throw new Error(
      `Invalid duration_minutes "${minutesInput}": must be a positive number`,
    );
  }
  return Math.round(mins * 60_000);
}

export function validatePreprodBeneficiaryAddress(
  beneficiaryAddress: string,
): Credential {
  const addr = beneficiaryAddress.trim();
  if (!addr.startsWith("addr_test1")) {
    throw new Error(
      `Refusing beneficiary "${addr}": must be a Preprod payment address (addr_test1...)`,
    );
  }
  let parsed: ReturnType<typeof deserializeAddress>;
  try {
    parsed = deserializeAddress(addr);
  } catch (err) {
    throw new Error(
      `Invalid beneficiary address "${addr}": ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!parsed.pubKeyHash || parsed.scriptHash) {
    throw new Error(
      `Refusing script-address beneficiary "${addr}": only verification-key addresses are allowed`,
    );
  }
  return { kind: "key", hash: parsed.pubKeyHash };
}

const SAFE_PROFILE_NAME_RE = /^[a-zA-Z0-9_-]+$/;

export function parseReleaseCliArgs(argv: string[]): ParsedReleaseArgs {
  const positional: string[] = [];
  let yes = false;
  let profile: string | undefined;
  const accounting: AccountingMetadata = {};

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--yes" || arg === "-y") {
      yes = true;
    } else if (arg === "--profile" || arg.startsWith("--profile=")) {
      const val =
        arg === "--profile" ? argv[++i] : arg.slice("--profile=".length);
      if (!val) throw new Error("Missing value for --profile");
      profile = val.trim();
      if (!SAFE_PROFILE_NAME_RE.test(profile)) {
        throw new Error(
          `Invalid deployment profile name "${profile}": expected [a-zA-Z0-9_-]+`,
        );
      }
    } else if (arg === "--program" || arg.startsWith("--program=")) {
      const val =
        arg === "--program" ? argv[++i] : arg.slice("--program=".length);
      if (val === undefined) throw new Error("Missing value for --program");
      accounting.program = val;
    } else if (arg === "--category" || arg.startsWith("--category=")) {
      const val =
        arg === "--category" ? argv[++i] : arg.slice("--category=".length);
      if (val === undefined) throw new Error("Missing value for --category");
      accounting.category = val;
    } else if (arg === "--memo" || arg.startsWith("--memo=")) {
      const val = arg === "--memo" ? argv[++i] : arg.slice("--memo=".length);
      if (val === undefined) throw new Error("Missing value for --memo");
      accounting.memo = val;
    } else if (
      arg === "--evidence-hash" ||
      arg.startsWith("--evidence-hash=")
    ) {
      const val =
        arg === "--evidence-hash"
          ? argv[++i]
          : arg.slice("--evidence-hash=".length);
      if (val === undefined) {
        throw new Error("Missing value for --evidence-hash");
      }
      accounting.evidenceHash = val;
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown flag "${arg}"`);
    } else {
      positional.push(arg);
    }
  }

  if (positional.length !== 3) {
    throw new Error(
      "Usage: just release <beneficiary_addr> <ada> <duration_minutes> [--yes] [--profile <name>] [--program <text>] [--category <text>] [--memo <text>] [--evidence-hash <text>]",
    );
  }

  const [beneficiaryAddress, adaInput, durationMinutesInput] = positional as [
    string,
    string,
    string,
  ];
  validatePreprodBeneficiaryAddress(beneficiaryAddress);
  const amountLovelace = parseAdaToLovelace(adaInput);
  const durationMs = parseDurationMinutesToMs(durationMinutesInput);

  const hasAccounting = Boolean(
    accounting.program?.trim() ||
      accounting.category?.trim() ||
      accounting.memo?.trim() ||
      accounting.evidenceHash?.trim(),
  );

  return {
    beneficiaryAddress: beneficiaryAddress.trim(),
    adaInput: adaInput.trim(),
    amountLovelace,
    durationMinutesInput: durationMinutesInput.trim(),
    durationMs,
    yes,
    ...(profile ? { profile } : {}),
    ...(hasAccounting ? { accountingMetadata: accounting } : {}),
  };
}

interface PlutusJsonNode {
  constructor?: string | number;
  fields?: PlutusJsonNode[];
  map?: Array<{ k: PlutusJsonNode; v: PlutusJsonNode }>;
  list?: PlutusJsonNode[];
  bytes?: string;
  int?: string | number | bigint;
}

export function decodeLiveWalletDatumFromUtxo(
  walletUtxo: UTxO,
  periodLimitHash: string,
  streamGuardHash: string,
): { walletDatum: WalletDatum; periodState: SpendingPeriodState } {
  if (!walletUtxo.output.plutusData) {
    throw new Error("Live treasury wallet UTxO has no inline datum");
  }
  const decoded = deserializeDatum<PlutusJsonNode>(
    walletUtxo.output.plutusData,
  );
  if (
    String(decoded?.constructor) !== "0" ||
    !Array.isArray(decoded.fields) ||
    decoded.fields.length < 2
  ) {
    throw new Error("Invalid WalletDatum structure on chain");
  }

  const spendersNode = decoded.fields[0]!;
  if (!Array.isArray(spendersNode.map)) {
    throw new Error("WalletDatum spenders must be a Plutus map");
  }

  let periodState: SpendingPeriodState | null = null;
  let hasGuard = false;

  for (const entry of spendersNode.map) {
    const hash = (entry.k.bytes ?? "").toLowerCase();
    if (hash === periodLimitHash.toLowerCase()) {
      const stateFields = entry.v.fields;
      if (
        String(entry.v.constructor) !== "0" ||
        !Array.isArray(stateFields) ||
        stateFields.length < 2
      ) {
        throw new Error("Invalid SpendingPeriodState on chain");
      }
      periodState = {
        period: Number(stateFields[0]!.int ?? 0),
        accSpend: Number(stateFields[1]!.int ?? 0),
      };
    } else if (hash === streamGuardHash.toLowerCase()) {
      hasGuard = true;
    }
  }

  if (!periodState || !hasGuard) {
    throw new Error(
      "On-chain WalletDatum is missing periodLimit or streamGuard spender entries",
    );
  }

  const walletDatum: WalletDatum = {
    spenders: [
      {
        scriptHash: periodLimitHash,
        data: spendingPeriodStateToData(periodState),
      },
      {
        scriptHash: streamGuardHash,
        data: 0,
      },
    ],
    depositors: [],
  };

  return { walletDatum, periodState };
}

export function decodeLiveSettingsConfigFromUtxo(
  settingsUtxo: UTxO,
): WalletConfig {
  if (!settingsUtxo.output.plutusData) {
    throw new Error("Live settings UTxO has no inline datum");
  }
  const decoded = deserializeDatum<PlutusJsonNode>(
    settingsUtxo.output.plutusData,
  );
  const currentFields = decoded?.fields?.[0]?.fields;
  if (!Array.isArray(currentFields) || currentFields.length < 2) {
    throw new Error("Invalid SettingsDatum WalletConfig on chain");
  }
  const members = (currentFields[0]!.list ?? []).map((item) =>
    String(item.bytes ?? "").toLowerCase(),
  );
  const threshold = Number(currentFields[1]!.int ?? 0);
  if (members.length === 0 || threshold <= 0) {
    throw new Error("Decoded SettingsDatum WalletConfig is empty");
  }
  return { members, threshold };
}

export function resolveDeploymentProfilePath(
  deploymentsDir: string,
  profileName = "preprod",
): string {
  const trimmed = profileName.trim();
  if (!SAFE_PROFILE_NAME_RE.test(trimmed)) {
    throw new Error(
      `Invalid deployment profile name "${profileName}": expected [a-zA-Z0-9_-]+`,
    );
  }
  return resolve(deploymentsDir, `${trimmed}.json`);
}

export function loadPreprodManifest(
  manifestPath: string,
): PreprodDeploymentManifest {
  if (!existsSync(manifestPath)) {
    throw new Error(`Deployment manifest not found at ${manifestPath}`);
  }
  const manifest = JSON.parse(
    readFileSync(manifestPath, "utf8"),
  ) as PreprodDeploymentManifest;
  if (manifest.network !== "preprod" || manifest.networkId !== 0) {
    throw new Error(
      `Refusing manifest for network "${manifest.network}": expected preprod (networkId 0)`,
    );
  }
  return manifest;
}

export function loadDeploymentProfileManifest(
  deploymentsDir: string,
  profileName = "preprod",
): PreprodDeploymentManifest {
  return loadPreprodManifest(
    resolveDeploymentProfilePath(deploymentsDir, profileName),
  );
}

export async function reconstructTreasuryFromChain(opts: {
  manifest: PreprodDeploymentManifest;
  provider: ChainProvider;
}): Promise<{
  treasury: TreasuryState;
  referenceScripts: TreasuryReferenceUtxos;
}> {
  const { manifest, provider } = opts;

  const derived = deriveTreasuryScripts({
    settingsSeedUtxo: parseOutRef(manifest.parameters.seeds.settingsSeed),
    walletSeedUtxo: parseOutRef(manifest.parameters.seeds.walletSeed),
    admin: manifest.locker,
    locker: manifest.locker,
    intervalMs: manifest.parameters.periodLimit.intervalMs,
    maxPeriodSpend: BigInt(manifest.parameters.periodLimit.maxSpendLovelace),
    maxRelease: BigInt(manifest.parameters.streamGuard.maxReleaseLovelace),
    minDurationMs: manifest.parameters.streamGuard.minDurationMs,
    minGraceMs: manifest.parameters.streamGuard.minGraceMs,
    walletTokenName: manifest.walletTokenName,
    networkId: 0,
  });

  if (
    derived.hashes.settingsPolicy !== manifest.policyIds.settings ||
    derived.hashes.walletHash !== manifest.policyIds.smartWallet ||
    derived.hashes.vestingHash !== manifest.scriptHashes.vesting ||
    derived.hashes.periodLimitHash !== manifest.scriptHashes.periodLimit ||
    derived.hashes.streamGuardHash !== manifest.scriptHashes.streamGuard
  ) {
    throw new Error(
      "Derived script hashes from blueprint do not match deployments/preprod.json",
    );
  }

  const [settingsUtxos, walletUtxos, walletRefList, periodRefList, guardRefList] =
    await Promise.all([
      provider.fetchAddressUTxOs(manifest.scriptAddresses.settings),
      provider.fetchAddressUTxOs(manifest.scriptAddresses.wallet),
      provider.fetchUTxOs(
        manifest.referenceScripts.wallet.txHash,
        manifest.referenceScripts.wallet.outputIndex,
      ),
      provider.fetchUTxOs(
        manifest.referenceScripts.periodLimit.txHash,
        manifest.referenceScripts.periodLimit.outputIndex,
      ),
      provider.fetchUTxOs(
        manifest.referenceScripts.streamGuard.txHash,
        manifest.referenceScripts.streamGuard.outputIndex,
      ),
    ]);

  const settingsUnit = manifest.policyIds.settings + SETTINGS_TOKEN_NAME;
  const settingsUtxo = settingsUtxos.find((u) =>
    u.output.amount.some((a) => a.unit === settingsUnit && a.quantity === "1"),
  );
  if (!settingsUtxo) {
    throw new Error(
      `Live settings UTxO carrying ${settingsUnit} not found at ${manifest.scriptAddresses.settings}`,
    );
  }

  const walletUtxo = walletUtxos.find((u) =>
    u.output.amount.some(
      (a) => a.unit === manifest.walletNftUnit && a.quantity === "1",
    ),
  );
  if (!walletUtxo) {
    throw new Error(
      `Live treasury wallet UTxO carrying ${manifest.walletNftUnit} not found at ${manifest.scriptAddresses.wallet}`,
    );
  }

  const walletConfig = decodeLiveSettingsConfigFromUtxo(settingsUtxo);
  const { walletDatum, periodState } = decodeLiveWalletDatumFromUtxo(
    walletUtxo,
    manifest.scriptHashes.periodLimit,
    manifest.scriptHashes.streamGuard,
  );

  const walletRef = walletRefList[0];
  const periodRef = periodRefList[0];
  const guardRef = guardRefList[0];
  if (!walletRef || !periodRef || !guardRef) {
    throw new Error(
      "One or more published reference script UTxOs from deployments/preprod.json could not be fetched from Preprod",
    );
  }

  const treasury: TreasuryState = {
    ...derived,
    admin: manifest.locker,
    locker: manifest.locker,
    walletConfig,
    intervalMs: manifest.parameters.periodLimit.intervalMs,
    maxPeriodSpend: BigInt(manifest.parameters.periodLimit.maxSpendLovelace),
    maxRelease: BigInt(manifest.parameters.streamGuard.maxReleaseLovelace),
    minDurationMs: manifest.parameters.streamGuard.minDurationMs,
    minGraceMs: manifest.parameters.streamGuard.minGraceMs,
    settingsUtxo,
    walletUtxo,
    walletDatum,
    periodState,
  };

  return {
    treasury,
    referenceScripts: {
      wallet: walletRef,
      periodLimit: periodRef,
      streamGuard: guardRef,
    },
  };
}

async function resolveMnemonicMembers(opts: {
  mnemonic: string[];
  provider: ChainProvider;
  members: string[];
  threshold: number;
  lockerHash: string;
}): Promise<{
  payer: MeshWallet;
  coSignerWallets: MeshWallet[];
  signerKeyHashes: string[];
}> {
  const memberSet = new Set(opts.members.map((m) => m.toLowerCase()));
  const coSignerWallets: MeshWallet[] = [];
  const signerKeyHashes: string[] = [];
  let payer: MeshWallet | null = null;

  for (let accountIndex = 0; accountIndex < 10; accountIndex++) {
    const wallet = new MeshWallet({
      networkId: 0,
      fetcher: opts.provider,
      submitter: opts.provider,
      key: { type: "mnemonic", words: opts.mnemonic },
      accountIndex,
    });
    await wallet.init();
    const addr = await wallet.getChangeAddress();
    const { pubKeyHash } = deserializeAddress(addr);
    const hashLower = pubKeyHash.toLowerCase();

    if (hashLower === opts.lockerHash.toLowerCase()) {
      payer = wallet;
    }
    if (memberSet.has(hashLower) && !signerKeyHashes.includes(pubKeyHash)) {
      if (coSignerWallets.length < opts.threshold) {
        coSignerWallets.push(wallet);
        signerKeyHashes.push(pubKeyHash);
      }
    }
    if (payer && coSignerWallets.length >= opts.threshold) {
      break;
    }
  }

  if (coSignerWallets.length < opts.threshold) {
    throw new Error(
      `Derived only ${coSignerWallets.length} of ${opts.threshold} required multisig member keys from MNEMONIC`,
    );
  }
  if (!payer) {
    payer = coSignerWallets[0]!;
  }

  return { payer, coSignerWallets, signerKeyHashes };
}

async function promptForConfirmation(question: string): Promise<boolean> {
  process.stderr.write(question);
  const rl = createInterface({
    input: process.stdin,
    output: process.stderr,
  });
  return new Promise((resolveAnswer) => {
    rl.question("", (answer) => {
      rl.close();
      const normalized = answer.trim().toLowerCase();
      resolveAnswer(normalized === "y" || normalized === "yes");
    });
  });
}

async function main(): Promise<void> {
  const rawArgs = process.argv.slice(2);
  if (rawArgs.includes("--help") || rawArgs.includes("-h")) {
    process.stderr.write(
      "Usage: just release <beneficiary_addr> <ada> <duration_minutes> [--yes]\n",
    );
    return;
  }

  if (!hasOuroGrantsBlueprint()) {
    throw new Error(
      "Missing CIP-57 blueprint (blueprint/plutus.json). Run `just build` first.",
    );
  }

  const parsed = parseReleaseCliArgs(rawArgs);

  const offChainDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const repoRoot = resolve(offChainDir, "..");
  const envState = inspectEnv([
    resolve(repoRoot, ".env"),
    resolve(offChainDir, ".env.local"),
    resolve(offChainDir, ".env"),
  ]);

  if (envState.network !== "preprod") {
    throw new Error(
      `Refusing release: CARDANO_NETWORK must be "preprod" (got "${envState.network}")`,
    );
  }
  if (envState.missingProvider.length > 0 || !envState.provider) {
    throw new Error(
      `Missing provider configuration: ${envState.missingProvider.join(", ")}`,
    );
  }
  if (envState.provider.kind !== "blockfrost") {
    throw new Error(
      "Refusing release: local INDEXER_URL devnet is active; unset INDEXER_URL to target Preprod",
    );
  }
  if (!envState.hasMnemonic || !envState.mnemonic) {
    throw new Error("MNEMONIC is not set in off-chain/.env.local");
  }

  const profileName =
    parsed.profile ?? process.env.OUROGRANTS_PROFILE?.trim() ?? "preprod";
  const manifest = loadDeploymentProfileManifest(
    resolve(repoRoot, "deployments"),
    profileName,
  );

  const provider = createProvider(envState.provider);
  const meshNetwork = await resolveNetwork(
    {
      network: envState.network,
      networkId: envState.networkId,
      provider: envState.provider,
      mnemonic: envState.mnemonic,
    },
    provider,
  );

  const { treasury, referenceScripts } = await reconstructTreasuryFromChain({
    manifest,
    provider,
  });

  if (parsed.amountLovelace > treasury.maxRelease) {
    throw new Error(
      `Requested ${parsed.adaInput} ADA exceeds stream_guard maxRelease (${Number(treasury.maxRelease) / Number(ADA)} ADA)`,
    );
  }
  if (parsed.amountLovelace < 1_500_000n) {
    throw new Error(
      "Release amount must be at least 1.5 ADA to satisfy linear_vesting min-UTxO",
    );
  }
  if (parsed.durationMs < treasury.minDurationMs) {
    throw new Error(
      `Requested duration ${parsed.durationMinutesInput}m is below minDuration (${treasury.minDurationMs / 60_000}m)`,
    );
  }

  const walletAda = BigInt(
    treasury.walletUtxo.output.amount.find((a) => a.unit === "lovelace")
      ?.quantity ?? "0",
  );
  if (walletAda - parsed.amountLovelace < 1_500_000n) {
    throw new Error(
      `Insufficient treasury balance (${Number(walletAda) / Number(ADA)} ADA) to release ${parsed.adaInput} ADA while preserving min-UTxO`,
    );
  }

  const beneficiary = validatePreprodBeneficiaryAddress(
    parsed.beneficiaryAddress,
  );
  const { payer, coSignerWallets, signerKeyHashes } =
    await resolveMnemonicMembers({
      mnemonic: envState.mnemonic,
      provider,
      members: treasury.walletConfig.members,
      threshold: treasury.walletConfig.threshold,
      lockerHash: manifest.locker.hash,
    });

  if (!parsed.yes) {
    const confirmed = await promptForConfirmation(
      `Confirm Preprod release of ${parsed.adaInput} ADA (${parsed.amountLovelace} lovelace) to ${parsed.beneficiaryAddress} over ${parsed.durationMinutesInput}m (grace 60m)? [y/N] `,
    );
    if (!confirmed) {
      throw new Error("Release cancelled by user");
    }
  }

  const released = await releaseStream({
    provider,
    network: meshNetwork,
    confirmTimeoutMs: 300_000,
    pollIntervalMs: 5_000,
    payer,
    treasury,
    coSignerWallets,
    signerKeyHashes,
    beneficiary,
    amountLovelace: parsed.amountLovelace,
    durationMs: parsed.durationMs,
    graceMs: RELEASE_CLI_GRACE_MS,
    ttlMs: 90_000,
    minRemainingInPeriodMs: 120_000,
    referenceScripts,
    accountingMetadata: parsed.accountingMetadata,
  });

  console.log(`txHash: ${released.txHash}`);
  console.log(
    `streamOutRef: ${released.stream.vestingUtxo.input.txHash}#${released.stream.vestingUtxo.input.outputIndex}`,
  );
}

const isEntrypoint =
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
