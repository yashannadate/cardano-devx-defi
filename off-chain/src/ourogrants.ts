import {
  authorizationParts,
  cancelParts,
  cancelRedeemer,
  claimParts,
  claimRedeemer,
  type Credential,
  credentialToData,
  invokeWithdrawalScript,
  launchParts,
  lockParts,
  lovelaceSpendingPeriodLimitScript,
  registerWithdrawalScript,
  requiredRemainder,
  type ScriptAuthorizer,
  SETTINGS_TOKEN_NAME,
  type SettingsDatum,
  settingsScript,
  settingsScriptAddress,
  slotStart,
  smartWalletScript,
  smartWalletScriptAddress,
  type SpendingPeriodState,
  spendingPeriodStateToData,
  type VestedAsset,
  type VestingDatum,
  vestingDatumToData,
  vestingScript,
  vestingScriptAddress,
  type WalletConfig,
  walletConfigToData,
  type WalletDatum,
  walletDatumToData,
  walletDepositParts,
  walletMintRedeemer,
  walletSpendRedeemer,
} from "@contracts-library/meshjs";
import {
  applyParamsToScript,
  type Asset,
  type BuiltTx,
  type Data,
  guard,
  type IFetcher,
  type ISubmitter,
  mConStr0,
  type MeshFormatWallet,
  metadata,
  mint,
  output,
  type PartEntry,
  type PlutusScript,
  type PlutusScriptInput,
  type Provider,
  referenceInput,
  resolveScriptHash,
  serializeNativeScript,
  type Signer,
  spend,
  TxBuilder,
  type TxBuilderOptions,
  type UTxO,
  validity,
  withdrawal,
} from "@meshsdk/core";
import { toPlutusData } from "@meshsdk/core-cst";

import {
  type Blueprint,
  bundledBlueprint,
  findValidator,
  hasBundledBlueprint,
  LANGUAGE_VERSION,
} from "./contract.js";

export type NetworkConfig = TxBuilderOptions["network"];

export const DEFAULT_WALLET_TOKEN_NAME = "57414c4c4554"; // hex "WALLET"
export const DEFAULT_SETTINGS_MIN_LOVELACE = 2_000_000n;
export const DEFAULT_WALLET_MIN_LOVELACE = 2_000_000n;
export const DEFAULT_VESTING_MIN_LOVELACE = 1_500_000n;
export const DEFAULT_SETTINGS_APPLY_DELAY_MS = 4_000;
export const DEFAULT_RELEASE_TTL_MS = 20_000;
export const STREAM_GUARD_VALIDATOR_SUFFIX = "stream_guard.withdraw";
export const MAX_BATCH_STREAMS = 10;

/**
 * Single documented Cardano metadata label for OuroGrants public accounting
 * visibility (informational only; never read or enforced on chain).
 */
export const OUROGRANTS_ACCOUNTING_METADATA_LABEL = 67400;

export interface AccountingMetadata {
  program?: string;
  category?: string;
  memo?: string;
  evidenceHash?: string;
}

export type TreasuryPayer = MeshFormatWallet & Signer;

export type TreasuryScriptRole =
  | "settings"
  | "wallet"
  | "vesting"
  | "periodLimit"
  | "streamGuard";

export type TreasuryReferenceUtxos = Partial<Record<TreasuryScriptRole, UTxO>>;

export interface ReferenceScriptEntry<K extends string = TreasuryScriptRole> {
  key: K;
  script: PlutusScript;
}

export interface PublishReferenceScriptsOptions<
  K extends string = TreasuryScriptRole,
> extends ProviderBundle {
  payer: TreasuryPayer;
  entries: Array<ReferenceScriptEntry<K>>;
  destinationAddress?: string;
  networkId?: 0 | 1;
  maxScriptBytesPerTx?: number;
}

export interface PublishReferenceScriptsResult<
  K extends string = TreasuryScriptRole,
> {
  referenceAddress: string;
  referenceUtxos: Record<K, UTxO>;
  txHashes: string[];
  builtTxs: BuiltTx[];
}

export interface StreamGuardParams {
  wallet: Credential;
  walletTokenName: string;
  vestingHash: string;
  locker: Credential;
  maxRelease: bigint;
  minDuration: number;
  minGrace: number;
}

export interface TreasuryScriptParams {
  settingsSeedUtxo: UTxO["input"];
  walletSeedUtxo: UTxO["input"];
  admin: Credential;
  locker: Credential;
  proposeAuth?: Credential;
  applyAuth?: Credential;
  applyDelayMs?: number;
  intervalMs: number;
  maxPeriodSpend: bigint;
  maxRelease: bigint;
  minDurationMs: number;
  minGraceMs: number;
  walletTokenName?: string;
  networkId?: 0 | 1;
}

export interface DerivedTreasuryScripts {
  networkId: 0 | 1;
  walletTokenName: string;
  scripts: {
    settings: PlutusScript;
    wallet: PlutusScript;
    vesting: PlutusScript;
    periodLimit: PlutusScript;
    streamGuard: PlutusScript;
  };
  hashes: {
    settingsPolicy: string;
    walletHash: string;
    vestingHash: string;
    periodLimitHash: string;
    streamGuardHash: string;
  };
  addresses: {
    settingsAddress: string;
    walletAddress: string;
    vestingAddress: string;
  };
  initialPeriodState: SpendingPeriodState;
  initialWalletDatum: WalletDatum;
}

export interface TreasuryState extends DerivedTreasuryScripts {
  admin: Credential;
  locker: Credential;
  walletConfig: WalletConfig;
  intervalMs: number;
  maxPeriodSpend: bigint;
  maxRelease: bigint;
  minDurationMs: number;
  minGraceMs: number;
  settingsUtxo: UTxO;
  walletUtxo: UTxO;
  walletDatum: WalletDatum;
  periodState: SpendingPeriodState;
}

export interface VestingStreamRecord {
  txHash: string;
  vestingUtxo: UTxO;
  datum: VestingDatum;
}

export interface ChainTip {
  slot: number;
  timeMs: number;
}

export interface ReleaseValidityWindow {
  validFrom: number;
  validUntil: number;
  periodEnd: number;
}

export interface ProviderBundle {
  provider: Provider & ISubmitter;
  network: NetworkConfig;
  confirmTimeoutMs?: number;
  pollIntervalMs?: number;
}

export interface CreateTreasuryOptions extends ProviderBundle {
  payer: TreasuryPayer;
  adminWallet: Signer;
  admin: Credential;
  locker: Credential;
  proposeAuth?: Credential;
  applyAuth?: Credential;
  applyDelayMs?: number;
  members: string[];
  threshold: number;
  intervalMs: number;
  maxPeriodSpend: bigint;
  maxRelease: bigint;
  minDurationMs: number;
  minGraceMs: number;
  walletTokenName?: string;
  initialDepositLovelace?: bigint;
  settingsMinLovelace?: bigint;
  walletMinLovelace?: bigint;
  networkId?: 0 | 1;
  blueprint?: Blueprint | null;
}

export interface CreateTreasuryResult {
  treasury: TreasuryState;
  builtTxs: {
    settingsLaunch: BuiltTx;
    walletMint: BuiltTx;
    deposit?: BuiltTx;
  };
}

export interface DepositTreasuryOptions extends ProviderBundle {
  payer: TreasuryPayer;
  treasury: TreasuryState;
  amountLovelace: bigint;
}

export interface ReleaseStreamPartsParams {
  treasury: Pick<
    TreasuryState,
    | "networkId"
    | "scripts"
    | "hashes"
    | "locker"
    | "intervalMs"
    | "maxPeriodSpend"
    | "maxRelease"
    | "minDurationMs"
    | "minGraceMs"
    | "settingsUtxo"
    | "walletUtxo"
    | "walletDatum"
    | "periodState"
  >;
  beneficiary: Credential;
  amountLovelace: bigint;
  signerKeyHashes: string[];
  validFrom: number;
  validUntil: number;
  periodEnd: number;
  startTime?: number;
  durationMs: number;
  graceMs: number;
  minVestingLovelace?: bigint;
  referenceScripts?: TreasuryReferenceUtxos;
  accountingMetadata?: AccountingMetadata;
  /**
   * When false, skips client-side policy guards so tests can construct
   * violating transactions to verify on-chain rejection. Defaults to true.
   */
  enforcePolicyChecks?: boolean;
}

export interface ReleaseStreamOptions extends ProviderBundle {
  payer: TreasuryPayer;
  treasury: TreasuryState;
  coSignerWallets: Signer[];
  signerKeyHashes: string[];
  beneficiary: Credential;
  amountLovelace: bigint;
  durationMs: number;
  graceMs: number;
  startTime?: number;
  ttlMs?: number;
  minRemainingInPeriodMs?: number;
  referenceScripts?: TreasuryReferenceUtxos;
  accountingMetadata?: AccountingMetadata;
  enforcePolicyChecks?: boolean;
}

export interface ReleaseStreamResult {
  treasury: TreasuryState;
  stream: VestingStreamRecord;
  txHash: string;
  built: BuiltTx;
  nextPeriodState: SpendingPeriodState;
  nextWalletDatum: WalletDatum;
}

export type BatchStreamSpec = {
  beneficiary: Credential;
  amountLovelace: bigint;
  startTime?: number;
  durationMs: number;
  graceMs: number;
};

export interface PayrollRecipientSpec {
  beneficiary: Credential;
  amountLovelace: bigint;
}

export interface PayrollRunParams {
  recipients: PayrollRecipientSpec[];
  startTime?: number;
  durationMs: number;
  graceMs: number;
}

export interface MilestoneTrancheInput {
  amountLovelace: bigint;
  startTime: number;
  durationMs: number;
}

export interface MilestoneTrancheParams {
  beneficiary: Credential;
  tranches: MilestoneTrancheInput[];
  graceMs: number;
}

export interface ReleaseBatchPartsParams {
  treasury: ReleaseStreamPartsParams["treasury"];
  streams: BatchStreamSpec[];
  signerKeyHashes: string[];
  validFrom: number;
  validUntil: number;
  periodEnd: number;
  minVestingLovelace?: bigint;
  referenceScripts?: TreasuryReferenceUtxos;
  accountingMetadata?: AccountingMetadata;
  /**
   * When false, skips client-side policy guards so tests can construct
   * violating transactions to verify on-chain rejection. Defaults to true.
   */
  enforcePolicyChecks?: boolean;
}

export interface ReleaseBatchPartsResult {
  parts: PartEntry[];
  vestingDatums: VestingDatum[];
  totalAmountLovelace: bigint;
  nextPeriodState: SpendingPeriodState;
  nextWalletDatum: WalletDatum;
}

export interface ReleaseBatchOptions extends ProviderBundle {
  payer: TreasuryPayer;
  treasury: TreasuryState;
  coSignerWallets: Signer[];
  signerKeyHashes: string[];
  streams: BatchStreamSpec[];
  minVestingLovelace?: bigint;
  ttlMs?: number;
  minRemainingInPeriodMs?: number;
  referenceScripts?: TreasuryReferenceUtxos;
  accountingMetadata?: AccountingMetadata;
  enforcePolicyChecks?: boolean;
}

export interface ReleaseBatchResult {
  treasury: TreasuryState;
  streams: VestingStreamRecord[];
  totalAmountLovelace: bigint;
  txHash: string;
  built: BuiltTx;
  nextPeriodState: SpendingPeriodState;
  nextWalletDatum: WalletDatum;
}

export interface ClaimStreamOptions extends ProviderBundle {
  payer: TreasuryPayer;
  beneficiaryWallet: Signer;
  stream: VestingStreamRecord;
  validFrom?: number;
  authorizer?: ScriptAuthorizer;
  minUtxoLovelace?: bigint;
  referenceScripts?: TreasuryReferenceUtxos;
}

export interface ClaimStreamResult {
  txHash: string;
  built: BuiltTx;
  remainingStream: VestingStreamRecord | null;
}

export interface RecoverStreamOptions extends ProviderBundle {
  payer: TreasuryPayer;
  lockerWallet: Signer;
  stream: VestingStreamRecord;
  validFrom?: number;
  waitForRecovery?: boolean;
  waitTimeoutMs?: number;
  authorizer?: ScriptAuthorizer;
  referenceScripts?: TreasuryReferenceUtxos;
}

export interface RecoverStreamResult {
  txHash: string;
  built: BuiltTx;
}

export function hasOuroGrantsBlueprint(): boolean {
  return hasBundledBlueprint();
}

export function getStreamGuardCode(
  blueprint: Blueprint | null = bundledBlueprint,
): string {
  if (!blueprint) {
    throw new Error(
      "Missing CIP-57 blueprint (blueprint/plutus.json). Run `just build` to generate it before building stream_guard scripts.",
    );
  }
  return findValidator(blueprint, STREAM_GUARD_VALIDATOR_SUFFIX);
}

export function streamGuardParamsToData(params: StreamGuardParams): Data[] {
  return [
    credentialToData(params.wallet),
    params.walletTokenName,
    params.vestingHash,
    credentialToData(params.locker),
    params.maxRelease,
    params.minDuration,
    params.minGrace,
  ];
}

export function streamGuardScript(
  params: StreamGuardParams,
  blueprint: Blueprint | null = bundledBlueprint,
): PlutusScript {
  if (
    params.maxRelease <= 0n ||
    params.minDuration <= 0 ||
    params.minGrace <= 0
  ) {
    throw new Error(
      "stream_guard parameters maxRelease, minDuration, and minGrace must all be positive",
    );
  }
  return {
    code: applyParamsToScript(
      getStreamGuardCode(blueprint),
      streamGuardParamsToData(params),
      "Mesh",
    ),
    version: LANGUAGE_VERSION,
  };
}

export function deriveTreasuryScripts(
  params: TreasuryScriptParams,
  blueprint: Blueprint | null = bundledBlueprint,
): DerivedTreasuryScripts {
  if (params.intervalMs <= 0) {
    throw new Error("intervalMs must be positive");
  }
  if (
    params.maxPeriodSpend < 0n ||
    params.maxPeriodSpend > BigInt(Number.MAX_SAFE_INTEGER)
  ) {
    throw new Error("maxPeriodSpend must be a non-negative safe integer");
  }
  if (params.maxRelease <= 0n) {
    throw new Error("maxRelease must be positive");
  }
  if (params.minDurationMs <= 0 || params.minGraceMs <= 0) {
    throw new Error("minDurationMs and minGraceMs must be positive");
  }

  const networkId = params.networkId ?? 0;
  const walletTokenName = params.walletTokenName ?? DEFAULT_WALLET_TOKEN_NAME;

  const applyAuth = params.applyAuth ?? params.admin;
  const proposeAuth = params.proposeAuth ?? applyAuth;
  const applyDelay = params.applyDelayMs ?? DEFAULT_SETTINGS_APPLY_DELAY_MS;
  if (applyDelay < 0) {
    throw new Error("applyDelayMs must be non-negative");
  }

  const settings = settingsScript({
    seedUtxo: params.settingsSeedUtxo,
    proposeAuth,
    applyAuth,
    applyDelay,
    settingsTokenName: SETTINGS_TOKEN_NAME,
  });
  const settingsPolicy = resolveScriptHash(settings.code, settings.version);
  const settingsAddress = settingsScriptAddress(settings, networkId);

  const wallet = smartWalletScript({
    seedUtxo: params.walletSeedUtxo,
    settingsPolicy,
    settingsTokenName: SETTINGS_TOKEN_NAME,
    walletTokenName,
    admin: params.admin,
  });
  const walletHash = resolveScriptHash(wallet.code, wallet.version);
  const walletCredential: Credential = { kind: "script", hash: walletHash };
  const walletAddress = smartWalletScriptAddress(wallet, networkId);

  const vesting = vestingScript();
  const vestingHash = resolveScriptHash(vesting.code, vesting.version);
  const vestingAddress = vestingScriptAddress(networkId);

  const periodLimit = lovelaceSpendingPeriodLimitScript({
    wallet: walletCredential,
    walletTokenName,
    interval: params.intervalMs,
    maxSpend: Number(params.maxPeriodSpend),
  });
  const periodLimitHash = resolveScriptHash(
    periodLimit.code,
    periodLimit.version,
  );

  const streamGuard = streamGuardScript(
    {
      wallet: walletCredential,
      walletTokenName,
      vestingHash,
      locker: params.locker,
      maxRelease: params.maxRelease,
      minDuration: params.minDurationMs,
      minGrace: params.minGraceMs,
    },
    blueprint,
  );
  const streamGuardHash = resolveScriptHash(
    streamGuard.code,
    streamGuard.version,
  );

  const initialPeriodState: SpendingPeriodState = { period: 0, accSpend: 0 };
  const initialWalletDatum: WalletDatum = {
    spenders: [
      {
        scriptHash: periodLimitHash,
        data: spendingPeriodStateToData(initialPeriodState),
      },
      {
        scriptHash: streamGuardHash,
        data: 0,
      },
    ],
    depositors: [],
  };

  return {
    networkId,
    walletTokenName,
    scripts: {
      settings,
      wallet,
      vesting,
      periodLimit,
      streamGuard,
    },
    hashes: {
      settingsPolicy,
      walletHash,
      vestingHash,
      periodLimitHash,
      streamGuardHash,
    },
    addresses: {
      settingsAddress,
      walletAddress,
      vestingAddress,
    },
    initialPeriodState,
    initialWalletDatum,
  };
}

export function subtractLovelaceFromAssets(
  amount: Asset[],
  lovelace: bigint,
): Asset[] {
  if (lovelace < 0n) {
    throw new Error("lovelace amount to subtract must be non-negative");
  }
  const adaEntry = amount.find((a) => a.unit === "lovelace");
  const currentLovelace = BigInt(adaEntry?.quantity ?? "0");
  if (currentLovelace < lovelace) {
    throw new Error(
      `Insufficient lovelace in wallet UTxO: have ${currentLovelace}, trying to spend ${lovelace}`,
    );
  }
  const remaining = currentLovelace - lovelace;
  return amount.map((a) =>
    a.unit === "lovelace"
      ? { unit: "lovelace", quantity: remaining.toString() }
      : { ...a },
  );
}

export function launchTreasurySettingsParts(p: {
  settingsScript: PlutusScript;
  seedUtxo: UTxO;
  walletConfig: WalletConfig;
  admin: Credential;
  authorizer?: ScriptAuthorizer;
  applyAuth?: Credential;
  networkId?: 0 | 1;
  minUtxoLovelace?: bigint;
}): PartEntry[] {
  const settingsDatum: SettingsDatum = {
    current: walletConfigToData(p.walletConfig),
    next: null,
    nextApply: null,
  };
  return launchParts({
    script: p.settingsScript,
    seedUtxo: p.seedUtxo,
    datum: settingsDatum,
    authorizer: p.authorizer,
    applyAuth: p.applyAuth ?? p.admin,
    networkId: p.networkId ?? 0,
    minUtxoLovelace: p.minUtxoLovelace ?? DEFAULT_SETTINGS_MIN_LOVELACE,
  });
}

export function mintTreasuryWalletParts(p: {
  walletScript: PlutusScript;
  periodLimitScript: PlutusScript;
  streamGuardScript: PlutusScript;
  seedUtxo: UTxO;
  initialDatum: WalletDatum;
  admin: Credential;
  authorizer?: ScriptAuthorizer;
  walletTokenName?: string;
  networkId?: 0 | 1;
  initialWalletLovelace?: bigint;
}): PartEntry[] {
  const walletTokenName = p.walletTokenName ?? DEFAULT_WALLET_TOKEN_NAME;
  const walletPolicy = resolveScriptHash(
    p.walletScript.code,
    p.walletScript.version,
  );
  const walletLovelace = p.initialWalletLovelace ?? DEFAULT_WALLET_MIN_LOVELACE;
  const registerScripts = [p.periodLimitScript, p.streamGuardScript];

  return [
    authorizationParts(p.admin, p.authorizer),
    registerScripts.map(registerWithdrawalScript),
    mint.plutus({
      script: p.walletScript,
      redeemer: { data: (tx) => walletMintRedeemer(tx.output("wallet")) },
      assets: { [walletTokenName]: 1n },
    }),
    spend.pubKey({ utxo: p.seedUtxo }),
    output({
      label: "wallet",
      address: smartWalletScriptAddress(p.walletScript, p.networkId ?? 0),
      value: {
        lovelace: walletLovelace,
        [walletPolicy + walletTokenName]: 1n,
      },
      datum: { type: "inline", data: walletDatumToData(p.initialDatum) },
    }),
  ];
}

export function depositTreasuryParts(p: {
  walletScript: PlutusScript;
  walletUtxo: UTxO;
  currentDatum: WalletDatum;
  depositLovelace: bigint;
}): PartEntry[] {
  if (p.depositLovelace <= 0n) {
    throw new Error("depositLovelace must be positive");
  }
  return walletDepositParts({
    script: p.walletScript,
    walletUtxo: p.walletUtxo,
    datum: p.currentDatum,
    deposit: [{ unit: "lovelace", quantity: p.depositLovelace.toString() }],
  });
}

export function computeNextPeriodState(
  current: SpendingPeriodState,
  periodEnd: number,
  spendLovelace: bigint,
): SpendingPeriodState {
  const spendNum = Number(spendLovelace);
  return {
    period: periodEnd,
    accSpend:
      current.period === periodEnd ? current.accSpend + spendNum : spendNum,
  };
}

export function payrollRunSpecs(params: PayrollRunParams): BatchStreamSpec[] {
  return params.recipients.map((recipient) => ({
    beneficiary: recipient.beneficiary,
    amountLovelace: recipient.amountLovelace,
    startTime: params.startTime,
    durationMs: params.durationMs,
    graceMs: params.graceMs,
  }));
}

export function milestoneTrancheSpecs(
  params: MilestoneTrancheParams,
): BatchStreamSpec[] {
  return params.tranches.map((tranche, index) => {
    if (!Number.isFinite(tranche.startTime)) {
      throw new Error(
        `Milestone tranche at index ${index} has invalid startTime`,
      );
    }
    if (index > 0 && tranche.startTime < params.tranches[index - 1]!.startTime) {
      throw new Error(
        `Milestone tranches must be in ascending startTime order (tranche ${index} startTime ${tranche.startTime} < previous ${params.tranches[index - 1]!.startTime})`,
      );
    }
    return {
      beneficiary: params.beneficiary,
      amountLovelace: tranche.amountLovelace,
      startTime: tranche.startTime,
      durationMs: tranche.durationMs,
      graceMs: params.graceMs,
    };
  });
}

function assertTreasurySpendersRegistered(
  treasury: ReleaseStreamPartsParams["treasury"],
): void {
  const hasPeriodLimit = treasury.walletDatum.spenders.some(
    (s) => s.scriptHash === treasury.hashes.periodLimitHash,
  );
  const hasStreamGuard = treasury.walletDatum.spenders.some(
    (s) => s.scriptHash === treasury.hashes.streamGuardHash,
  );
  if (!hasPeriodLimit || !hasStreamGuard) {
    throw new Error(
      "Wallet datum must register both lovelace_spending_period_limit and stream_guard",
    );
  }
}

function buildUpdatedWalletDatum(
  treasury: ReleaseStreamPartsParams["treasury"],
  periodEnd: number,
  totalSpendLovelace: bigint,
  enforce: boolean,
): { nextPeriodState: SpendingPeriodState; nextWalletDatum: WalletDatum } {
  const nextPeriodState = computeNextPeriodState(
    treasury.periodState,
    periodEnd,
    totalSpendLovelace,
  );
  if (enforce && BigInt(nextPeriodState.accSpend) > treasury.maxPeriodSpend) {
    throw new Error(
      `Cumulative period spend ${nextPeriodState.accSpend} would exceed maxPeriodSpend ${treasury.maxPeriodSpend}`,
    );
  }
  const nextWalletDatum: WalletDatum = {
    spenders: treasury.walletDatum.spenders.map((entry) =>
      entry.scriptHash === treasury.hashes.periodLimitHash
        ? {
            scriptHash: entry.scriptHash,
            data: spendingPeriodStateToData(nextPeriodState),
          }
        : entry,
    ),
    depositors: treasury.walletDatum.depositors,
  };
  return { nextPeriodState, nextWalletDatum };
}

const MAX_METADATA_TEXT_BYTES = 64;

function encodeMetadatumText(text: string): string | string[] {
  const encoder = new TextEncoder();
  if (encoder.encode(text).length <= MAX_METADATA_TEXT_BYTES) {
    return text;
  }
  const chunks: string[] = [];
  let current = "";
  let currentBytes = 0;
  for (const ch of text) {
    const chBytes = encoder.encode(ch).length;
    if (currentBytes + chBytes > MAX_METADATA_TEXT_BYTES) {
      chunks.push(current);
      current = "";
      currentBytes = 0;
    }
    current += ch;
    currentBytes += chBytes;
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

function decodeMetadatumText(raw: unknown): string | undefined {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    return trimmed ? trimmed : undefined;
  }
  if (Array.isArray(raw) && raw.every((item) => typeof item === "string")) {
    const joined = raw.join("").trim();
    return joined ? joined : undefined;
  }
  return undefined;
}

/**
 * Formats optional public accounting metadata into Cardano metadata map values
 * respecting Cardano's 64-byte UTF-8 string limit per chunk.
 * Public visibility only — never read or enforced on chain.
 */
export function formatAccountingMetadataValue(
  input?: AccountingMetadata | null,
): Record<string, string | string[]> | null {
  if (!input) return null;
  const out: Record<string, string | string[]> = {};
  for (const key of [
    "program",
    "category",
    "memo",
    "evidenceHash",
  ] as const) {
    const raw = input[key];
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    out[key] = encodeMetadatumText(trimmed);
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** Builds Mesh `metadata(...)` parts under `OUROGRANTS_ACCOUNTING_METADATA_LABEL` when non-empty. */
export function accountingMetadataParts(
  input?: AccountingMetadata | null,
  label = OUROGRANTS_ACCOUNTING_METADATA_LABEL,
): PartEntry[] {
  const value = formatAccountingMetadataValue(input);
  if (!value) return [];
  return [metadata({ metadataLabel: label, value })];
}

/** Parses public accounting metadata payload encoded under `OUROGRANTS_ACCOUNTING_METADATA_LABEL`. */
export function parseAccountingMetadata(raw: unknown): AccountingMetadata | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const parsed: AccountingMetadata = {};
  const program = decodeMetadatumText(obj.program);
  const category = decodeMetadatumText(obj.category);
  const memo = decodeMetadatumText(obj.memo);
  const evidenceHash = decodeMetadatumText(obj.evidenceHash);
  if (program) parsed.program = program;
  if (category) parsed.category = category;
  if (memo) parsed.memo = memo;
  if (evidenceHash) parsed.evidenceHash = evidenceHash;
  return Object.keys(parsed).length > 0 ? parsed : null;
}

function assembleTreasurySpendParts(p: {
  treasury: ReleaseStreamPartsParams["treasury"];
  signerKeyHashes: string[];
  validFrom: number;
  validUntil: number;
  vestingDatums: VestingDatum[];
  totalAmountLovelace: bigint;
  nextWalletDatum: WalletDatum;
  minVestingLovelace: bigint;
  referenceScripts?: TreasuryReferenceUtxos;
  accountingMetadata?: AccountingMetadata;
}): PartEntry[] {
  return [
    p.signerKeyHashes.map((keyHash) => guard.pubKey({ keyHash })),
    buildSpenderWithdrawalParts([
      {
        script: p.treasury.scripts.periodLimit,
        refUtxo: p.referenceScripts?.periodLimit,
      },
      {
        script: p.treasury.scripts.streamGuard,
        refUtxo: p.referenceScripts?.streamGuard,
      },
    ]),
    validity({ from: p.validFrom, until: p.validUntil }),
    spend.plutus({
      utxo: p.treasury.walletUtxo,
      script: toPlutusScriptInput(
        p.treasury.scripts.wallet,
        p.referenceScripts?.wallet,
      ),
      redeemer: { data: walletSpendRedeemer() },
    }),
    referenceInput({ utxo: p.treasury.settingsUtxo }),
    ...p.vestingDatums.map((datum) =>
      lockParts({
        datum,
        lockAssets: [
          { unit: "lovelace", quantity: datum.vesting[0]!.total.toString() },
        ],
        networkId: p.treasury.networkId,
        minUtxoLovelace: p.minVestingLovelace,
      }),
    ),
    output({
      label: "wallet",
      address: p.treasury.walletUtxo.output.address,
      value: subtractLovelaceFromAssets(
        p.treasury.walletUtxo.output.amount,
        p.totalAmountLovelace,
      ),
      datum: { type: "inline", data: walletDatumToData(p.nextWalletDatum) },
    }),
    ...accountingMetadataParts(p.accountingMetadata),
  ];
}

export function releaseStreamParts(p: ReleaseStreamPartsParams): {
  parts: PartEntry[];
  vestingDatum: VestingDatum;
  nextPeriodState: SpendingPeriodState;
  nextWalletDatum: WalletDatum;
} {
  const enforce = p.enforcePolicyChecks ?? true;
  if (p.amountLovelace <= 0n) {
    throw new Error("amountLovelace must be positive");
  }
  if (enforce && p.amountLovelace > p.treasury.maxRelease) {
    throw new Error(
      `Release amount ${p.amountLovelace} exceeds maxRelease ${p.treasury.maxRelease}`,
    );
  }
  if (enforce && p.durationMs < p.treasury.minDurationMs) {
    throw new Error(
      `Stream duration ${p.durationMs}ms is below minDuration ${p.treasury.minDurationMs}ms`,
    );
  }
  if (enforce && p.graceMs < p.treasury.minGraceMs) {
    throw new Error(
      `Recovery grace ${p.graceMs}ms is below minGrace ${p.treasury.minGraceMs}ms`,
    );
  }

  const startTime = p.startTime ?? p.validUntil;
  if (enforce && startTime < p.validUntil) {
    throw new Error(
      `Stream startTime (${startTime}) must be >= validity upper bound (${p.validUntil})`,
    );
  }
  const endTime = startTime + p.durationMs;
  const recoveryTime = endTime + p.graceMs;

  assertTreasurySpendersRegistered(p.treasury);
  const { nextPeriodState, nextWalletDatum } = buildUpdatedWalletDatum(
    p.treasury,
    p.periodEnd,
    p.amountLovelace,
    enforce,
  );

  const vestingDatum: VestingDatum = {
    beneficiary: p.beneficiary,
    locker: p.treasury.locker,
    vesting: [{ policyId: "", assetName: "", total: p.amountLovelace }],
    startTime,
    endTime,
    recoveryTime,
  };

  const parts = assembleTreasurySpendParts({
    treasury: p.treasury,
    signerKeyHashes: p.signerKeyHashes,
    validFrom: p.validFrom,
    validUntil: p.validUntil,
    vestingDatums: [vestingDatum],
    totalAmountLovelace: p.amountLovelace,
    nextWalletDatum,
    minVestingLovelace: p.minVestingLovelace ?? DEFAULT_VESTING_MIN_LOVELACE,
    referenceScripts: p.referenceScripts,
    accountingMetadata: p.accountingMetadata,
  });

  return { parts, vestingDatum, nextPeriodState, nextWalletDatum };
}

export function releaseBatchParts(
  p: ReleaseBatchPartsParams,
): ReleaseBatchPartsResult {
  const enforce = p.enforcePolicyChecks ?? true;
  const minVesting = p.minVestingLovelace ?? DEFAULT_VESTING_MIN_LOVELACE;

  if (enforce && (p.streams.length < 1 || p.streams.length > MAX_BATCH_STREAMS)) {
    throw new Error(
      `Batch stream count ${p.streams.length} must be between 1 and ${MAX_BATCH_STREAMS}`,
    );
  }
  if (p.streams.length === 0) {
    throw new Error("Batch release requires at least 1 stream");
  }

  assertTreasurySpendersRegistered(p.treasury);

  let totalAmountLovelace = 0n;
  const vestingDatums: VestingDatum[] = [];

  for (let i = 0; i < p.streams.length; i++) {
    const spec = p.streams[i]!;
    if (spec.amountLovelace <= 0n) {
      throw new Error(`Stream ${i} amountLovelace must be positive`);
    }
    if (enforce) {
      if (spec.beneficiary.kind !== "key") {
        throw new Error(
          `Stream ${i} beneficiary must be a key credential (script beneficiaries are not allowed in batch releases)`,
        );
      }
      if (spec.amountLovelace < minVesting) {
        throw new Error(
          `Stream ${i} amount ${spec.amountLovelace} is below minimum ${minVesting} lovelace`,
        );
      }
      if (spec.durationMs < p.treasury.minDurationMs) {
        throw new Error(
          `Stream ${i} duration ${spec.durationMs}ms is below minDuration ${p.treasury.minDurationMs}ms`,
        );
      }
      if (spec.graceMs < p.treasury.minGraceMs) {
        throw new Error(
          `Stream ${i} recovery grace ${spec.graceMs}ms is below minGrace ${p.treasury.minGraceMs}ms`,
        );
      }
    }

    const startTime = spec.startTime ?? p.validUntil;
    if (enforce && startTime < p.validUntil) {
      throw new Error(
        `Stream ${i} startTime (${startTime}) must be >= validity upper bound (${p.validUntil})`,
      );
    }
    const endTime = startTime + spec.durationMs;
    const recoveryTime = endTime + spec.graceMs;

    totalAmountLovelace += spec.amountLovelace;
    vestingDatums.push({
      beneficiary: spec.beneficiary,
      locker: p.treasury.locker,
      vesting: [{ policyId: "", assetName: "", total: spec.amountLovelace }],
      startTime,
      endTime,
      recoveryTime,
    });
  }

  if (enforce && totalAmountLovelace > p.treasury.maxRelease) {
    throw new Error(
      `Batch total ${totalAmountLovelace} exceeds maxRelease ${p.treasury.maxRelease}`,
    );
  }

  const { nextPeriodState, nextWalletDatum } = buildUpdatedWalletDatum(
    p.treasury,
    p.periodEnd,
    totalAmountLovelace,
    enforce,
  );

  const parts = assembleTreasurySpendParts({
    treasury: p.treasury,
    signerKeyHashes: p.signerKeyHashes,
    validFrom: p.validFrom,
    validUntil: p.validUntil,
    vestingDatums,
    totalAmountLovelace,
    nextWalletDatum,
    minVestingLovelace: minVesting,
    referenceScripts: p.referenceScripts,
    accountingMetadata: p.accountingMetadata,
  });

  return {
    parts,
    vestingDatums,
    totalAmountLovelace,
    nextPeriodState,
    nextWalletDatum,
  };
}

export function unspendableReferenceAddress(networkId: 0 | 1 = 0): string {
  return serializeNativeScript({ type: "any", scripts: [] }, undefined, networkId)
    .address;
}

export function toPlutusScriptInput(
  script: PlutusScript,
  refUtxo?: UTxO,
): PlutusScriptInput {
  if (!refUtxo) return script;
  return {
    reference: refUtxo,
    scriptHash: resolveScriptHash(script.code, script.version),
    version: script.version,
  };
}

function buildSpenderWithdrawalParts(
  entries: Array<{ script: PlutusScript; refUtxo?: UTxO }>,
): PartEntry[] {
  return entries.map(({ script, refUtxo }) =>
    refUtxo
      ? withdrawal.plutus({
          script: toPlutusScriptInput(script, refUtxo),
          redeemer: { data: mConStr0([]) },
          amount: 0n,
        })
      : invokeWithdrawalScript(script),
  );
}

export function chunkReferenceScripts<K extends string>(
  entries: Array<ReferenceScriptEntry<K>>,
  maxScriptBytesPerTx = 12_000,
): Array<Array<ReferenceScriptEntry<K>>> {
  if (maxScriptBytesPerTx <= 0) {
    throw new Error("maxScriptBytesPerTx must be positive");
  }
  const batches: Array<Array<ReferenceScriptEntry<K>>> = [];
  let current: Array<ReferenceScriptEntry<K>> = [];
  let currentBytes = 0;

  for (const entry of entries) {
    const bytes = entry.script.code.length / 2;
    if (current.length > 0 && currentBytes + bytes > maxScriptBytesPerTx) {
      batches.push(current);
      current = [entry];
      currentBytes = bytes;
    } else {
      current.push(entry);
      currentBytes += bytes;
    }
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

export function publishReferenceScriptsParts<K extends string>(p: {
  entries: Array<ReferenceScriptEntry<K>>;
  destinationAddress: string;
}): PartEntry[] {
  return p.entries.map((entry) =>
    output({
      label: `ref:${entry.key}`,
      address: p.destinationAddress,
      value: {},
      scriptRef: entry.script,
    }),
  );
}

function remainderAssets(
  remainder: VestedAsset[],
  minLovelace: bigint,
): Asset[] {
  const assets: Asset[] = [];
  let hasAda = false;
  for (const item of remainder) {
    const unit =
      item.policyId === "" ? "lovelace" : item.policyId + item.assetName;
    if (unit === "lovelace") {
      hasAda = true;
      const qty = item.total < minLovelace ? minLovelace : item.total;
      if (qty > 0n) assets.push({ unit, quantity: qty.toString() });
    } else if (item.total > 0n) {
      assets.push({ unit, quantity: item.total.toString() });
    }
  }
  if (!hasAda && minLovelace > 0n) {
    assets.unshift({ unit: "lovelace", quantity: minLovelace.toString() });
  }
  return assets;
}

export function claimStreamParts(p: {
  vestingUtxo: UTxO;
  datum: VestingDatum;
  validFrom: number;
  authorizer?: ScriptAuthorizer;
  minUtxoLovelace?: bigint;
  referenceScripts?: TreasuryReferenceUtxos;
}): PartEntry[] {
  if (!p.referenceScripts?.vesting) {
    return claimParts({
      vestingUtxo: p.vestingUtxo,
      datum: p.datum,
      validFrom: p.validFrom,
      authorizer: p.authorizer,
      minUtxoLovelace: p.minUtxoLovelace ?? DEFAULT_VESTING_MIN_LOVELACE,
    });
  }
  if (p.datum.startTime >= p.datum.endTime) {
    throw new Error("Invalid schedule: startTime must be < endTime");
  }
  const minLovelace = p.minUtxoLovelace ?? DEFAULT_VESTING_MIN_LOVELACE;
  const remainder = requiredRemainder(p.datum, p.validFrom);
  return [
    spend.plutus({
      utxo: p.vestingUtxo,
      script: toPlutusScriptInput(
        vestingScript(),
        p.referenceScripts.vesting,
      ),
      redeemer: { data: claimRedeemer() },
    }),
    remainder.length > 0 &&
      output({
        address: p.vestingUtxo.output.address,
        value: remainderAssets(remainder, minLovelace),
        datum: { type: "inline", data: vestingDatumToData(p.datum) },
      }),
    authorizationParts(p.datum.beneficiary, p.authorizer),
    validity({ from: p.validFrom }),
  ];
}

export function recoverStreamParts(p: {
  vestingUtxo: UTxO;
  datum: VestingDatum;
  validFrom: number;
  authorizer?: ScriptAuthorizer;
  referenceScripts?: TreasuryReferenceUtxos;
}): PartEntry[] {
  if (p.validFrom <= p.datum.recoveryTime) {
    throw new Error(
      `Cannot recover at or before recoveryTime: validFrom (${p.validFrom}) must be > recoveryTime (${p.datum.recoveryTime})`,
    );
  }
  if (!p.referenceScripts?.vesting) {
    return cancelParts({
      vestingUtxo: p.vestingUtxo,
      datum: p.datum,
      validFrom: p.validFrom,
      authorizer: p.authorizer,
    });
  }
  if (!(p.datum.startTime < p.datum.endTime && p.datum.endTime < p.datum.recoveryTime)) {
    throw new Error(
      "Invalid schedule: require startTime < endTime < recoveryTime",
    );
  }
  return [
    spend.plutus({
      utxo: p.vestingUtxo,
      script: toPlutusScriptInput(
        vestingScript(),
        p.referenceScripts.vesting,
      ),
      redeemer: { data: cancelRedeemer() },
    }),
    authorizationParts(p.datum.locker, p.authorizer),
    validity({ from: p.validFrom }),
  ];
}

export async function getChainTip(
  provider: IFetcher,
  txBuilder?: Pick<TxBuilder, "slotAt" | "timeAt">,
): Promise<ChainTip> {
  const block =
    typeof provider.fetchLatestBlock === "function"
      ? await provider.fetchLatestBlock()
      : ((await provider.get("blocks/latest")) as {
          slot?: string | number;
          time?: number;
        });
  const slot = Number(block.slot ?? 0);
  const timeMs =
    txBuilder && Number.isFinite(slot) && slot >= 0
      ? txBuilder.timeAt(slot)
      : Number(block.time ?? 0) * 1000;
  return { slot, timeMs };
}

export async function waitForChainTimeMs(
  provider: IFetcher,
  targetTimeMs: number,
  txBuilder?: Pick<TxBuilder, "slotAt" | "timeAt">,
  options: { timeoutMs?: number; pollIntervalMs?: number } = {},
): Promise<ChainTip> {
  const timeoutMs = options.timeoutMs ?? 120_000;
  const pollIntervalMs = options.pollIntervalMs ?? 1_000;
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const tip = await getChainTip(provider, txBuilder);
    if (tip.timeMs >= targetTimeMs) {
      return tip;
    }
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }

  throw new Error(
    `Chain tip did not reach ${targetTimeMs}ms within ${timeoutMs}ms`,
  );
}

export async function waitForTxConfirmation(
  provider: IFetcher,
  txHash: string,
  options: { timeoutMs?: number; pollIntervalMs?: number } = {},
): Promise<UTxO[]> {
  const timeoutMs = options.timeoutMs ?? 90_000;
  const pollIntervalMs = options.pollIntervalMs ?? 1_000;
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    try {
      const outputs = await provider.fetchUTxOs(txHash);
      if (outputs.length > 0) return outputs;
    } catch {
      // Not indexed yet.
    }
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }

  throw new Error(
    `Transaction ${txHash} was not confirmed within ${timeoutMs}ms`,
  );
}

export function computeReleaseValidityWindow(
  txBuilder: Pick<TxBuilder, "slotAt" | "timeAt">,
  tipTimeMs: number,
  intervalMs: number,
  ttlMs = DEFAULT_RELEASE_TTL_MS,
): ReleaseValidityWindow {
  if (intervalMs <= 0 || ttlMs <= 0) {
    throw new Error("intervalMs and ttlMs must be positive");
  }
  const validFrom = slotStart(txBuilder, tipTimeMs);
  const periodEnd = (Math.floor(validFrom / intervalMs) + 1) * intervalMs;
  const periodLastSlotStart = txBuilder.timeAt(
    txBuilder.slotAt(periodEnd, "down"),
  );
  const validUntil = txBuilder.timeAt(
    txBuilder.slotAt(Math.min(validFrom + ttlMs, periodLastSlotStart), "down"),
  );
  if (validUntil <= validFrom) {
    throw new Error(
      `Current spending period ending at ${periodEnd} has insufficient remaining time from ${validFrom}`,
    );
  }
  return { validFrom, validUntil, periodEnd };
}

export function earliestRecoverySlotStart(
  txBuilder: Pick<TxBuilder, "slotAt" | "timeAt">,
  recoveryTimeMs: number,
): number {
  const slot = txBuilder.slotAt(recoveryTimeMs, "down");
  const startMs = txBuilder.timeAt(slot);
  return startMs > recoveryTimeMs ? startMs : txBuilder.timeAt(slot + 1);
}

export function computeRecoveryValidFrom(
  txBuilder: Pick<TxBuilder, "slotAt" | "timeAt">,
  tipTimeMs: number,
  recoveryTimeMs: number,
): number {
  const validFrom = slotStart(txBuilder, tipTimeMs);
  if (validFrom <= recoveryTimeMs) {
    throw new Error(
      `Chain time (${validFrom}) has not passed recoveryTime (${recoveryTimeMs})`,
    );
  }
  return validFrom;
}

function dedupeSigners(signers: Signer[]): Signer[] {
  return Array.from(new Set(signers));
}

function createTxBuilder(bundle: ProviderBundle): TxBuilder {
  return new TxBuilder({
    provider: bundle.provider,
    network: bundle.network,
  });
}

function pickLargestUtxo(utxos: UTxO[]): UTxO {
  if (utxos.length === 0) {
    throw new Error("Expected at least one UTxO");
  }
  return [...utxos].sort((a, b) => {
    const la = BigInt(
      a.output.amount.find((x) => x.unit === "lovelace")?.quantity ?? "0",
    );
    const lb = BigInt(
      b.output.amount.find((x) => x.unit === "lovelace")?.quantity ?? "0",
    );
    return lb > la ? 1 : lb < la ? -1 : 0;
  })[0];
}

function isMeshUtxo(value: unknown): value is UTxO {
  return (
    typeof value === "object" &&
    value !== null &&
    "input" in value &&
    "output" in value
  );
}

async function resolvePayerUtxos(
  payer: TreasuryPayer,
  provider: IFetcher,
): Promise<UTxO[]> {
  if (typeof payer.getUtxos === "function") {
    const raw = await payer.getUtxos();
    const parsed = raw.filter(isMeshUtxo);
    if (parsed.length > 0) return parsed;
  }
  const address = await payer.getChangeAddress();
  return provider.fetchAddressUTxOs(address);
}

export async function createTreasury(
  opts: CreateTreasuryOptions,
): Promise<CreateTreasuryResult> {
  const txBuilder = createTxBuilder(opts);
  const pollOpts = {
    timeoutMs: opts.confirmTimeoutMs,
    pollIntervalMs: opts.pollIntervalMs,
  };

  const initialUtxos = await resolvePayerUtxos(opts.payer, opts.provider);
  const settingsSeedUtxo = pickLargestUtxo(initialUtxos);
  const placeholderWalletSeed =
    initialUtxos.find(
      (u) =>
        u.input.txHash !== settingsSeedUtxo.input.txHash ||
        u.input.outputIndex !== settingsSeedUtxo.input.outputIndex,
    ) ?? settingsSeedUtxo;

  const tempDerived = deriveTreasuryScripts(
    {
      settingsSeedUtxo: settingsSeedUtxo.input,
      walletSeedUtxo: placeholderWalletSeed.input,
      admin: opts.admin,
      locker: opts.locker,
      proposeAuth: opts.proposeAuth,
      applyAuth: opts.applyAuth,
      applyDelayMs: opts.applyDelayMs,
      intervalMs: opts.intervalMs,
      maxPeriodSpend: opts.maxPeriodSpend,
      maxRelease: opts.maxRelease,
      minDurationMs: opts.minDurationMs,
      minGraceMs: opts.minGraceMs,
      walletTokenName: opts.walletTokenName,
      networkId: opts.networkId,
    },
    opts.blueprint,
  );

  const walletConfig: WalletConfig = {
    members: opts.members,
    threshold: opts.threshold,
  };

  const settingsLaunchBuilt = await txBuilder.build(
    launchTreasurySettingsParts({
      settingsScript: tempDerived.scripts.settings,
      seedUtxo: settingsSeedUtxo,
      walletConfig,
      admin: opts.admin,
      applyAuth: opts.applyAuth ?? opts.admin,
      networkId: tempDerived.networkId,
      minUtxoLovelace: opts.settingsMinLovelace,
    }),
    { payer: opts.payer },
  );
  await settingsLaunchBuilt.sign({ signers: [opts.payer], partial: false });
  await settingsLaunchBuilt.submit();
  const settingsOutputs = await waitForTxConfirmation(
    opts.provider,
    settingsLaunchBuilt.txHash,
    pollOpts,
  );
  const settingsUtxo = settingsOutputs.find(
    (u) => u.output.address === tempDerived.addresses.settingsAddress,
  );
  if (!settingsUtxo) {
    throw new Error("Settings UTxO not found in confirmed launch outputs");
  }

  let postLaunchUtxos = (
    await resolvePayerUtxos(opts.payer, opts.provider)
  ).filter(
    (u) =>
      u.input.txHash !== settingsSeedUtxo.input.txHash ||
      u.input.outputIndex !== settingsSeedUtxo.input.outputIndex,
  );
  if (postLaunchUtxos.length === 0) {
    postLaunchUtxos = settingsOutputs.filter(
      (u) => u.output.address !== tempDerived.addresses.settingsAddress,
    );
  }
  const walletSeedUtxo = pickLargestUtxo(postLaunchUtxos);
  const derived = deriveTreasuryScripts(
    {
      settingsSeedUtxo: settingsSeedUtxo.input,
      walletSeedUtxo: walletSeedUtxo.input,
      admin: opts.admin,
      locker: opts.locker,
      proposeAuth: opts.proposeAuth,
      applyAuth: opts.applyAuth,
      applyDelayMs: opts.applyDelayMs,
      intervalMs: opts.intervalMs,
      maxPeriodSpend: opts.maxPeriodSpend,
      maxRelease: opts.maxRelease,
      minDurationMs: opts.minDurationMs,
      minGraceMs: opts.minGraceMs,
      walletTokenName: opts.walletTokenName,
      networkId: opts.networkId,
    },
    opts.blueprint,
  );

  const walletMintBuilt = await txBuilder.build(
    mintTreasuryWalletParts({
      walletScript: derived.scripts.wallet,
      periodLimitScript: derived.scripts.periodLimit,
      streamGuardScript: derived.scripts.streamGuard,
      seedUtxo: walletSeedUtxo,
      initialDatum: derived.initialWalletDatum,
      admin: opts.admin,
      walletTokenName: derived.walletTokenName,
      networkId: derived.networkId,
      initialWalletLovelace: opts.walletMinLovelace,
    }),
    { payer: opts.payer },
  );
  await walletMintBuilt.sign({
    signers: dedupeSigners([opts.payer, opts.adminWallet]),
    partial: false,
  });
  await walletMintBuilt.submit();
  const mintOutputs = await waitForTxConfirmation(
    opts.provider,
    walletMintBuilt.txHash,
    pollOpts,
  );
  const mintedWalletUtxo = mintOutputs.find(
    (u) => u.output.address === derived.addresses.walletAddress,
  );
  if (!mintedWalletUtxo) {
    throw new Error("Smart wallet UTxO not found in confirmed mint outputs");
  }

  let treasury: TreasuryState = {
    ...derived,
    admin: opts.admin,
    locker: opts.locker,
    walletConfig,
    intervalMs: opts.intervalMs,
    maxPeriodSpend: opts.maxPeriodSpend,
    maxRelease: opts.maxRelease,
    minDurationMs: opts.minDurationMs,
    minGraceMs: opts.minGraceMs,
    settingsUtxo,
    walletUtxo: mintedWalletUtxo,
    walletDatum: derived.initialWalletDatum,
    periodState: derived.initialPeriodState,
  };

  let depositBuilt: BuiltTx | undefined;
  if (opts.initialDepositLovelace && opts.initialDepositLovelace > 0n) {
    const depositRes = await depositToTreasury({
      provider: opts.provider,
      network: opts.network,
      confirmTimeoutMs: opts.confirmTimeoutMs,
      pollIntervalMs: opts.pollIntervalMs,
      payer: opts.payer,
      treasury,
      amountLovelace: opts.initialDepositLovelace,
    });
    treasury = depositRes.treasury;
    depositBuilt = depositRes.built;
  }

  return {
    treasury,
    builtTxs: {
      settingsLaunch: settingsLaunchBuilt,
      walletMint: walletMintBuilt,
      deposit: depositBuilt,
    },
  };
}

export async function publishReferenceScripts<K extends string>(
  opts: PublishReferenceScriptsOptions<K>,
): Promise<PublishReferenceScriptsResult<K>> {
  const txBuilder = createTxBuilder(opts);
  const pollOpts = {
    timeoutMs: opts.confirmTimeoutMs,
    pollIntervalMs: opts.pollIntervalMs,
  };
  const referenceAddress =
    opts.destinationAddress ??
    unspendableReferenceAddress(opts.networkId ?? 0);
  const batches = chunkReferenceScripts(
    opts.entries,
    opts.maxScriptBytesPerTx,
  );
  const referenceUtxos = {} as Record<K, UTxO>;
  const txHashes: string[] = [];
  const builtTxs: BuiltTx[] = [];

  for (const batch of batches) {
    const built = await txBuilder.build(
      publishReferenceScriptsParts({
        entries: batch,
        destinationAddress: referenceAddress,
      }),
      { payer: opts.payer },
    );
    await built.sign({ signers: [opts.payer], partial: false });
    await built.submit();

    const outputs = await waitForTxConfirmation(
      opts.provider,
      built.txHash,
      pollOpts,
    );
    const addressOutputs = outputs.filter(
      (u) => u.output.address === referenceAddress,
    );

    batch.forEach((entry, idx) => {
      const expectedHash = resolveScriptHash(
        entry.script.code,
        entry.script.version,
      );
      const matched =
        addressOutputs.find((u) => u.output.scriptHash === expectedHash) ??
        addressOutputs.find((u) => u.input.outputIndex === idx) ??
        addressOutputs[idx];
      if (!matched) {
        throw new Error(
          `Reference script output for "${entry.key}" (${expectedHash}) not found in tx ${built.txHash}`,
        );
      }
      referenceUtxos[entry.key] = matched;
    });

    txHashes.push(built.txHash);
    builtTxs.push(built);
  }

  return { referenceAddress, referenceUtxos, txHashes, builtTxs };
}

export async function publishTreasuryReferenceScripts(
  opts: ProviderBundle & {
    payer: TreasuryPayer;
    treasury: Pick<TreasuryState, "scripts" | "networkId">;
    destinationAddress?: string;
    maxScriptBytesPerTx?: number;
  },
): Promise<PublishReferenceScriptsResult<TreasuryScriptRole>> {
  const entries: Array<ReferenceScriptEntry<TreasuryScriptRole>> = [
    { key: "settings", script: opts.treasury.scripts.settings },
    { key: "wallet", script: opts.treasury.scripts.wallet },
    { key: "vesting", script: opts.treasury.scripts.vesting },
    { key: "periodLimit", script: opts.treasury.scripts.periodLimit },
    { key: "streamGuard", script: opts.treasury.scripts.streamGuard },
  ];
  return publishReferenceScripts({
    provider: opts.provider,
    network: opts.network,
    confirmTimeoutMs: opts.confirmTimeoutMs,
    pollIntervalMs: opts.pollIntervalMs,
    payer: opts.payer,
    entries,
    destinationAddress: opts.destinationAddress,
    networkId: opts.treasury.networkId,
    maxScriptBytesPerTx: opts.maxScriptBytesPerTx,
  });
}

export async function depositToTreasury(
  opts: DepositTreasuryOptions,
): Promise<{ treasury: TreasuryState; txHash: string; built: BuiltTx }> {
  const txBuilder = createTxBuilder(opts);
  const pollOpts = {
    timeoutMs: opts.confirmTimeoutMs,
    pollIntervalMs: opts.pollIntervalMs,
  };

  const built = await txBuilder.build(
    depositTreasuryParts({
      walletScript: opts.treasury.scripts.wallet,
      walletUtxo: opts.treasury.walletUtxo,
      currentDatum: opts.treasury.walletDatum,
      depositLovelace: opts.amountLovelace,
    }),
    { payer: opts.payer },
  );
  await built.sign({ signers: [opts.payer], partial: false });
  await built.submit();

  const outputs = await waitForTxConfirmation(
    opts.provider,
    built.txHash,
    pollOpts,
  );
  const nextWalletUtxo = outputs.find(
    (u) => u.output.address === opts.treasury.addresses.walletAddress,
  );
  if (!nextWalletUtxo) {
    throw new Error("Updated smart wallet UTxO not found after deposit");
  }

  return {
    treasury: {
      ...opts.treasury,
      walletUtxo: nextWalletUtxo,
    },
    txHash: built.txHash,
    built,
  };
}

async function resolveTreasuryReleaseWindow(opts: {
  provider: IFetcher;
  txBuilder: TxBuilder;
  intervalMs: number;
  ttlMs?: number;
  minRemainingInPeriodMs?: number;
  pollOpts: { timeoutMs?: number; pollIntervalMs?: number };
}): Promise<ReleaseValidityWindow> {
  const ttlMs = opts.ttlMs ?? DEFAULT_RELEASE_TTL_MS;
  const minRemaining =
    opts.minRemainingInPeriodMs ??
    Math.min(5_000, Math.floor(opts.intervalMs / 4));

  let tip = await getChainTip(opts.provider, opts.txBuilder);
  const candidateFrom = slotStart(opts.txBuilder, tip.timeMs);
  const candidatePeriodEnd =
    (Math.floor(candidateFrom / opts.intervalMs) + 1) * opts.intervalMs;
  if (candidatePeriodEnd - candidateFrom < minRemaining) {
    tip = await waitForChainTimeMs(
      opts.provider,
      candidatePeriodEnd,
      opts.txBuilder,
      opts.pollOpts,
    );
  }

  return computeReleaseValidityWindow(
    opts.txBuilder,
    tip.timeMs,
    opts.intervalMs,
    ttlMs,
  );
}

function matchVestingOutputsInOrder(
  txHash: string,
  vestingOutputs: UTxO[],
  vestingDatums: VestingDatum[],
): VestingStreamRecord[] {
  const sorted = [...vestingOutputs].sort(
    (a, b) => a.input.outputIndex - b.input.outputIndex,
  );
  const used = new Set<number>();

  return vestingDatums.map((datum) => {
    const expectedCbor = toPlutusData(vestingDatumToData(datum))
      .toCbor()
      .toString()
      .toLowerCase();

    let match = sorted.find(
      (u) =>
        !used.has(u.input.outputIndex) &&
        u.output.plutusData?.toLowerCase() === expectedCbor,
    );
    if (!match) {
      match = sorted.find((u) => !used.has(u.input.outputIndex));
    }
    if (!match) {
      throw new Error(
        `Missing confirmed linear vesting UTxO for stream starting at ${datum.startTime}`,
      );
    }
    used.add(match.input.outputIndex);
    return { txHash, vestingUtxo: match, datum };
  });
}

export async function releaseStream(
  opts: ReleaseStreamOptions,
): Promise<ReleaseStreamResult> {
  const txBuilder = createTxBuilder(opts);
  const pollOpts = {
    timeoutMs: opts.confirmTimeoutMs,
    pollIntervalMs: opts.pollIntervalMs,
  };
  const { validFrom, validUntil, periodEnd } =
    await resolveTreasuryReleaseWindow({
      provider: opts.provider,
      txBuilder,
      intervalMs: opts.treasury.intervalMs,
      ttlMs: opts.ttlMs,
      minRemainingInPeriodMs: opts.minRemainingInPeriodMs,
      pollOpts,
    });

  const { parts, vestingDatum, nextPeriodState, nextWalletDatum } =
    releaseStreamParts({
      treasury: opts.treasury,
      beneficiary: opts.beneficiary,
      amountLovelace: opts.amountLovelace,
      signerKeyHashes: opts.signerKeyHashes,
      validFrom,
      validUntil,
      periodEnd,
      startTime: opts.startTime,
      durationMs: opts.durationMs,
      graceMs: opts.graceMs,
      referenceScripts: opts.referenceScripts,
      accountingMetadata: opts.accountingMetadata,
      enforcePolicyChecks: opts.enforcePolicyChecks,
    });

  const built = await txBuilder.build(parts, { payer: opts.payer });
  await built.sign({
    signers: dedupeSigners([opts.payer, ...opts.coSignerWallets]),
    partial: false,
  });
  await built.submit();

  const outputs = await waitForTxConfirmation(
    opts.provider,
    built.txHash,
    pollOpts,
  );
  const nextWalletUtxo = outputs.find(
    (u) => u.output.address === opts.treasury.addresses.walletAddress,
  );
  if (!nextWalletUtxo) {
    throw new Error("Wallet continuation UTxO not found after release");
  }
  const vestingUtxo = outputs.find(
    (u) => u.output.address === opts.treasury.addresses.vestingAddress,
  );
  if (!vestingUtxo) {
    throw new Error("Linear vesting UTxO not found after release");
  }

  return {
    treasury: {
      ...opts.treasury,
      walletUtxo: nextWalletUtxo,
      walletDatum: nextWalletDatum,
      periodState: nextPeriodState,
    },
    stream: {
      txHash: built.txHash,
      vestingUtxo,
      datum: vestingDatum,
    },
    txHash: built.txHash,
    built,
    nextPeriodState,
    nextWalletDatum,
  };
}

export async function releaseBatch(
  opts: ReleaseBatchOptions,
): Promise<ReleaseBatchResult> {
  const txBuilder = createTxBuilder(opts);
  const pollOpts = {
    timeoutMs: opts.confirmTimeoutMs,
    pollIntervalMs: opts.pollIntervalMs,
  };
  const { validFrom, validUntil, periodEnd } =
    await resolveTreasuryReleaseWindow({
      provider: opts.provider,
      txBuilder,
      intervalMs: opts.treasury.intervalMs,
      ttlMs: opts.ttlMs,
      minRemainingInPeriodMs: opts.minRemainingInPeriodMs,
      pollOpts,
    });

  const {
    parts,
    vestingDatums,
    totalAmountLovelace,
    nextPeriodState,
    nextWalletDatum,
  } = releaseBatchParts({
    treasury: opts.treasury,
    streams: opts.streams,
    signerKeyHashes: opts.signerKeyHashes,
    validFrom,
    validUntil,
    periodEnd,
    minVestingLovelace: opts.minVestingLovelace,
    referenceScripts: opts.referenceScripts,
    accountingMetadata: opts.accountingMetadata,
    enforcePolicyChecks: opts.enforcePolicyChecks,
  });

  const built = await txBuilder.build(parts, { payer: opts.payer });
  await built.sign({
    signers: dedupeSigners([opts.payer, ...opts.coSignerWallets]),
    partial: false,
  });
  await built.submit();

  const outputs = await waitForTxConfirmation(
    opts.provider,
    built.txHash,
    pollOpts,
  );
  const nextWalletUtxo = outputs.find(
    (u) => u.output.address === opts.treasury.addresses.walletAddress,
  );
  if (!nextWalletUtxo) {
    throw new Error("Wallet continuation UTxO not found after batch release");
  }
  const vestingOutputs = outputs.filter(
    (u) => u.output.address === opts.treasury.addresses.vestingAddress,
  );
  if (vestingOutputs.length < vestingDatums.length) {
    throw new Error(
      `Expected ${vestingDatums.length} linear vesting UTxOs after batch release, found ${vestingOutputs.length}`,
    );
  }
  const streams = matchVestingOutputsInOrder(
    built.txHash,
    vestingOutputs,
    vestingDatums,
  );

  return {
    treasury: {
      ...opts.treasury,
      walletUtxo: nextWalletUtxo,
      walletDatum: nextWalletDatum,
      periodState: nextPeriodState,
    },
    streams,
    totalAmountLovelace,
    txHash: built.txHash,
    built,
    nextPeriodState,
    nextWalletDatum,
  };
}

export async function claimStream(
  opts: ClaimStreamOptions,
): Promise<ClaimStreamResult> {
  const txBuilder = createTxBuilder(opts);
  const pollOpts = {
    timeoutMs: opts.confirmTimeoutMs,
    pollIntervalMs: opts.pollIntervalMs,
  };
  const tip = await getChainTip(opts.provider, txBuilder);
  const validFrom = slotStart(txBuilder, opts.validFrom ?? tip.timeMs);

  const built = await txBuilder.build(
    claimStreamParts({
      vestingUtxo: opts.stream.vestingUtxo,
      datum: opts.stream.datum,
      validFrom,
      authorizer: opts.authorizer,
      minUtxoLovelace: opts.minUtxoLovelace,
      referenceScripts: opts.referenceScripts,
    }),
    { payer: opts.payer },
  );
  await built.sign({
    signers: dedupeSigners([opts.payer, opts.beneficiaryWallet]),
    partial: false,
  });
  await built.submit();

  const outputs = await waitForTxConfirmation(
    opts.provider,
    built.txHash,
    pollOpts,
  );
  const remainingUtxo = outputs.find(
    (u) => u.output.address === opts.stream.vestingUtxo.output.address,
  );

  return {
    txHash: built.txHash,
    built,
    remainingStream: remainingUtxo
      ? {
          txHash: built.txHash,
          vestingUtxo: remainingUtxo,
          datum: opts.stream.datum,
        }
      : null,
  };
}

export async function recoverStream(
  opts: RecoverStreamOptions,
): Promise<RecoverStreamResult> {
  const txBuilder = createTxBuilder(opts);
  const pollOpts = {
    timeoutMs: opts.confirmTimeoutMs,
    pollIntervalMs: opts.pollIntervalMs,
  };

  let tip = await getChainTip(opts.provider, txBuilder);
  const minValidMs = earliestRecoverySlotStart(
    txBuilder,
    opts.stream.datum.recoveryTime,
  );
  if (
    opts.waitForRecovery &&
    opts.validFrom === undefined &&
    tip.timeMs < minValidMs
  ) {
    tip = await waitForChainTimeMs(opts.provider, minValidMs, txBuilder, {
      timeoutMs: opts.waitTimeoutMs ?? 120_000,
      pollIntervalMs: opts.pollIntervalMs,
    });
  }

  const validFrom = computeRecoveryValidFrom(
    txBuilder,
    opts.validFrom ?? tip.timeMs,
    opts.stream.datum.recoveryTime,
  );

  const built = await txBuilder.build(
    recoverStreamParts({
      vestingUtxo: opts.stream.vestingUtxo,
      datum: opts.stream.datum,
      validFrom,
      authorizer: opts.authorizer,
      referenceScripts: opts.referenceScripts,
    }),
    { payer: opts.payer },
  );
  await built.sign({
    signers: dedupeSigners([opts.payer, opts.lockerWallet]),
    partial: false,
  });
  await built.submit();

  await waitForTxConfirmation(opts.provider, built.txHash, pollOpts);

  return {
    txHash: built.txHash,
    built,
  };
}
