import { decodePlutusData, type PlutusData } from "./cbor.js";

export interface Credential {
  kind: "key" | "script";
  hash: string;
}

export interface DeploymentManifest {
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
  transactions: {
    settingsLaunch: string;
    walletMint: string;
    treasuryDeposit: string;
    publishRefScripts1: string;
    publishRefScripts2: string;
    release: string;
    claim: string;
  };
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
    seeds?: {
      settingsSeed: string;
      walletSeed: string;
    };
  };
}

export interface BlockfrostAssetAmount {
  unit: string;
  quantity: string;
}

export interface BlockfrostAddressUtxo {
  tx_hash: string;
  output_index: number;
  amount: BlockfrostAssetAmount[];
  inline_datum?: string | null;
  reference_script_hash?: string | null;
}

export interface BlockfrostLatestBlock {
  height: number;
  slot: number;
  epoch: number;
  hash: string;
  time: number;
}

export interface BlockfrostAddressTx {
  tx_hash: string;
  block_height: number;
  block_time: number;
  tx_index?: number;
}

export interface BlockfrostTxInfo {
  hash: string;
  block_height: number;
  block_time: number;
  fees?: string;
  valid_contract?: boolean;
}

export interface BlockfrostTxIo {
  address: string;
  output_index: number;
  tx_hash?: string;
  amount: BlockfrostAssetAmount[];
  inline_datum?: string | null;
  reference_script_hash?: string | null;
}

export interface BlockfrostTxUtxosResponse {
  hash: string;
  inputs: BlockfrostTxIo[];
  outputs: BlockfrostTxIo[];
}

export interface DecodedSettingsConfig {
  members: string[];
  threshold: number;
  hasPendingProposal: boolean;
}

export interface SpendingPeriodState {
  periodEndMs: number;
  accSpendLovelace: bigint;
}

export interface DecodedWalletDatum {
  spenderHashes: string[];
  depositorHashes: string[];
  periodState: SpendingPeriodState | null;
  streamGuardState: bigint | null;
}

export interface VestedAsset {
  policyId: string;
  assetName: string;
  total: bigint;
}

export interface DecodedVestingDatum {
  beneficiary: Credential;
  locker: Credential;
  vesting: VestedAsset[];
  startTime: number;
  endTime: number;
  recoveryTime: number;
}

export type StreamStatus =
  | "Scheduled"
  | "Vesting"
  | "Fully Vested"
  | "Recoverable";

export const OUROGRANTS_ACCOUNTING_METADATA_LABEL = "67400";

export interface AccountingMetadata {
  program?: string;
  category?: string;
  memo?: string;
  evidenceHash?: string;
}

export interface BlockfrostTxMetadataEntry {
  label: string;
  json_metadata: unknown;
}

export interface CategorySpendSummary {
  category: string;
  programs: string[];
  releasedLovelace: bigint;
  releaseCount: number;
  activeLockedLovelace: bigint;
  activeVestedLovelace: bigint;
  activeStreamCount: number;
}

export interface UpcomingUnlockDaySummary {
  dateUtc: string;
  streamCount: number;
  totalAmountLovelace: bigint;
}

export interface OperationsSummary {
  treasuryBalanceLovelace: bigint;
  openVerifiedStreamsLockedLovelace: bigint;
  totalWithdrawableNowLovelace: bigint;
  periodHeadroomLovelace: bigint;
  scheduledCount: number;
  vestingInProgressCount: number;
  fullyVestedCount: number;
  pastRecoveryCount: number;
  unverifiedExcludedCount: number;
  upcomingUnlocksByDate: UpcomingUnlockDaySummary[];
  categorySpend: CategorySpendSummary[];
}

export interface StreamViewModel {
  txHash: string;
  outputIndex: number;
  outRef: string;
  datum: DecodedVestingDatum;
  totalAdaLovelace: bigint;
  heldLovelace: bigint;
  vestedLovelace: bigint;
  requiredRemainderLovelace: bigint;
  claimableNowLovelace: bigint;
  vestedPercent: number;
  status: StreamStatus;
  verified: boolean;
  accountingMetadata?: AccountingMetadata | null;
}

export interface VerifiedStreamTotals {
  verifiedCount: number;
  unverifiedCount: number;
  verifiedLockedLovelace: bigint;
  verifiedVestedLovelace: bigint;
  verifiedClaimableLovelace: bigint;
}

export interface PeriodUsageView {
  intervalMs: number;
  maxSpendLovelace: bigint;
  activePeriodStartMs: number;
  activePeriodEndMs: number;
  activeSpentLovelace: bigint;
  activeRemainingLovelace: bigint;
  utilizationPercent: number;
  storedPeriodEndMs: number | null;
  storedAccSpendLovelace: bigint;
  rolledOverSinceLastSpend: boolean;
}

export interface ActivityEvent {
  txHash: string;
  blockHeight: number;
  blockTimeMs: number;
  kind:
    | "Settings Launch"
    | "Wallet Mint & Withdraw-0"
    | "Treasury Deposit"
    | "Publish Ref Scripts"
    | "Release Stream"
    | "Claim Stream"
    | "Recover Stream"
    | "Treasury Event";
  summary: string;
  lovelaceDelta?: string;
  releasedLovelace?: bigint;
  streamRef?: string;
  validContract?: boolean;
  verified: boolean;
  accountingMetadata?: AccountingMetadata | null;
}

export interface ReadOnlyDashboardState {
  chainTip: {
    height: number;
    slot: number;
    epoch: number;
    hash: string;
    timeMs: number;
  };
  treasury: {
    utxoRef: string | null;
    lovelace: bigint;
    hasWalletNft: boolean;
    otherAssets: BlockfrostAssetAmount[];
    walletDatum: DecodedWalletDatum | null;
    settingsConfig: DecodedSettingsConfig | null;
  };
  periodUsage: PeriodUsageView;
  streams: StreamViewModel[];
  streamTotals: VerifiedStreamTotals;
  categoryBreakdown: CategorySpendSummary[];
  operationsSummary: OperationsSummary;
  ignoredVestingUtxoCount: number;
  activity: ActivityEvent[];
}

function expectConstr(data: PlutusData, expectedIndex?: number): PlutusData[] {
  if (data.kind !== "constr") {
    throw new Error(`Expected Plutus Constr, got ${data.kind}`);
  }
  if (expectedIndex !== undefined && data.index !== expectedIndex) {
    throw new Error(
      `Expected Constr ${expectedIndex}, got Constr ${data.index}`,
    );
  }
  return data.fields;
}

function expectBytes(data: PlutusData): string {
  if (data.kind !== "bytes") {
    throw new Error(`Expected Plutus Bytes, got ${data.kind}`);
  }
  return data.hex.toLowerCase();
}

function expectInt(data: PlutusData): bigint {
  if (data.kind !== "int") {
    throw new Error(`Expected Plutus Int, got ${data.kind}`);
  }
  return data.value;
}

function expectList(data: PlutusData): PlutusData[] {
  if (data.kind !== "list") {
    throw new Error(`Expected Plutus List, got ${data.kind}`);
  }
  return data.items;
}

export function decodeCredential(data: PlutusData): Credential {
  if (data.kind !== "constr" || (data.index !== 0 && data.index !== 1)) {
    throw new Error("Invalid Credential constructor");
  }
  if (data.fields.length !== 1) {
    throw new Error("Expected 1 field in Credential");
  }
  return {
    kind: data.index === 0 ? "key" : "script",
    hash: expectBytes(data.fields[0]!),
  };
}

export function decodeSettingsDatum(hex: string): DecodedSettingsConfig {
  const root = decodePlutusData(hex);
  const fields = expectConstr(root, 0);
  if (fields.length < 3) {
    throw new Error("SettingsDatum must have 3 fields");
  }
  const configFields = expectConstr(fields[0]!, 0);
  const members = expectList(configFields[0]!).map(expectBytes);
  const threshold = Number(expectInt(configFields[1]!));
  const nextField = expectConstr(fields[1]!);
  const hasPendingProposal = fields[1]!.kind === "constr" && fields[1]!.index === 0 && nextField.length > 0;
  return { members, threshold, hasPendingProposal };
}

export function decodeWalletDatum(
  hex: string,
  periodLimitHash: string,
  streamGuardHash?: string,
): DecodedWalletDatum {
  const root = decodePlutusData(hex);
  const fields = expectConstr(root, 0);
  if (fields.length < 2) {
    throw new Error("WalletDatum must have 2 fields");
  }
  if (fields[0]!.kind !== "map" || fields[1]!.kind !== "map") {
    throw new Error("WalletDatum spenders and depositors must be Plutus Maps");
  }

  const normalizedPeriodHash = periodLimitHash.toLowerCase();
  const normalizedGuardHash = streamGuardHash?.toLowerCase();
  const spenderHashes: string[] = [];
  let periodState: SpendingPeriodState | null = null;
  let streamGuardState: bigint | null = null;

  for (const entry of fields[0]!.entries) {
    const hash = expectBytes(entry.key);
    spenderHashes.push(hash);
    if (hash === normalizedPeriodHash && entry.value.kind === "constr") {
      const stateFields = expectConstr(entry.value, 0);
      if (stateFields.length >= 2) {
        periodState = {
          periodEndMs: Number(expectInt(stateFields[0]!)),
          accSpendLovelace: expectInt(stateFields[1]!),
        };
      }
    }
    if (normalizedGuardHash && hash === normalizedGuardHash && entry.value.kind === "int") {
      streamGuardState = entry.value.value;
    }
  }

  const depositorHashes = fields[1]!.entries.map((entry) => expectBytes(entry.key));

  return {
    spenderHashes,
    depositorHashes,
    periodState,
    streamGuardState,
  };
}

export function decodeVestingDatum(hex: string): DecodedVestingDatum {
  const root = decodePlutusData(hex);
  const fields = expectConstr(root, 0);
  if (fields.length !== 6) {
    throw new Error(`Expected 6 VestingDatum fields, got ${fields.length}`);
  }

  const beneficiary = decodeCredential(fields[0]!);
  const locker = decodeCredential(fields[1]!);
  const rawVesting = expectList(fields[2]!);
  const vesting: VestedAsset[] = rawVesting.map((item) => {
    const assetFields = expectConstr(item, 0);
    if (assetFields.length !== 3) {
      throw new Error("VestedAsset must have 3 fields");
    }
    return {
      policyId: expectBytes(assetFields[0]!),
      assetName: expectBytes(assetFields[1]!),
      total: expectInt(assetFields[2]!),
    };
  });

  const startTime = Number(expectInt(fields[3]!));
  const endTime = Number(expectInt(fields[4]!));
  const recoveryTime = Number(expectInt(fields[5]!));

  return { beneficiary, locker, vesting, startTime, endTime, recoveryTime };
}

/**
 * Exact BigInt floor linear vesting schedule mirroring `vested_quantity` in
 * `contracts_library/vesting/linear.ak`. Always evaluated against chain time.
 */
export function computeVestedQuantity(
  total: bigint,
  startTime: number,
  endTime: number,
  chainTimeMs: number,
): bigint {
  if (total <= 0n || endTime <= startTime) return 0n;
  if (chainTimeMs <= startTime) return 0n;
  if (chainTimeMs >= endTime) return total;
  const elapsed = BigInt(chainTimeMs - startTime);
  const duration = BigInt(endTime - startTime);
  return (total * elapsed) / duration;
}

export function lovelaceFromAmount(amount: BlockfrostAssetAmount[]): bigint {
  const ada = amount.find((a) => a.unit === "lovelace");
  return ada ? BigInt(ada.quantity) : 0n;
}

export function didTxSpendTreasuryNft(
  txUtxos: BlockfrostTxUtxosResponse,
  manifest: DeploymentManifest,
): boolean {
  return txUtxos.inputs.some(
    (input) =>
      input.address === manifest.scriptAddresses.wallet &&
      input.amount.some(
        (a) => a.unit === manifest.walletNftUnit && a.quantity === "1",
      ),
  );
}

export function computeStreamMetrics(
  utxo: Pick<BlockfrostAddressUtxo, "tx_hash" | "output_index" | "amount">,
  datum: DecodedVestingDatum,
  chainTimeMs: number,
  verified = false,
): StreamViewModel {
  const adaEntry = datum.vesting.find(
    (v) => v.policyId === "" && v.assetName === "",
  );
  const totalAdaLovelace = adaEntry?.total ?? 0n;
  const heldLovelace = lovelaceFromAmount(utxo.amount);
  const vestedLovelace = computeVestedQuantity(
    totalAdaLovelace,
    datum.startTime,
    datum.endTime,
    chainTimeMs,
  );
  const requiredRemainderLovelace =
    totalAdaLovelace > vestedLovelace ? totalAdaLovelace - vestedLovelace : 0n;

  let claimableNowLovelace = 0n;
  if (chainTimeMs >= datum.endTime) {
    claimableNowLovelace = heldLovelace;
  } else if (heldLovelace > requiredRemainderLovelace) {
    claimableNowLovelace = heldLovelace - requiredRemainderLovelace;
  }

  let status: StreamStatus = "Scheduled";
  if (chainTimeMs > datum.recoveryTime) {
    status = "Recoverable";
  } else if (chainTimeMs >= datum.endTime) {
    status = "Fully Vested";
  } else if (chainTimeMs > datum.startTime) {
    status = "Vesting";
  }

  const vestedPercent =
    totalAdaLovelace > 0n
      ? Number((vestedLovelace * 10_000n) / totalAdaLovelace) / 100
      : 0;

  return {
    txHash: utxo.tx_hash,
    outputIndex: utxo.output_index,
    outRef: `${utxo.tx_hash}#${utxo.output_index}`,
    datum,
    totalAdaLovelace,
    heldLovelace,
    vestedLovelace,
    requiredRemainderLovelace,
    claimableNowLovelace,
    vestedPercent,
    status,
    verified,
  };
}

export function computeVerifiedStreamTotals(
  streams: StreamViewModel[],
): VerifiedStreamTotals {
  let verifiedCount = 0;
  let unverifiedCount = 0;
  let verifiedLockedLovelace = 0n;
  let verifiedVestedLovelace = 0n;
  let verifiedClaimableLovelace = 0n;

  for (const s of streams) {
    if (s.verified) {
      verifiedCount += 1;
      verifiedLockedLovelace += s.heldLovelace;
      verifiedVestedLovelace += s.vestedLovelace;
      verifiedClaimableLovelace += s.claimableNowLovelace;
    } else {
      unverifiedCount += 1;
    }
  }

  return {
    verifiedCount,
    unverifiedCount,
    verifiedLockedLovelace,
    verifiedVestedLovelace,
    verifiedClaimableLovelace,
  };
}

export function computeOperationsSummary(params: {
  treasuryBalanceLovelace: bigint;
  periodUsage: PeriodUsageView;
  streams: StreamViewModel[];
  categoryBreakdown: CategorySpendSummary[];
  chainTimeMs: number;
}): OperationsSummary {
  let openVerifiedStreamsLockedLovelace = 0n;
  let totalWithdrawableNowLovelace = 0n;
  let scheduledCount = 0;
  let vestingInProgressCount = 0;
  let fullyVestedCount = 0;
  let pastRecoveryCount = 0;
  let unverifiedExcludedCount = 0;

  const unlockBuckets = new Map<
    string,
    { streamCount: number; totalAmountLovelace: bigint }
  >();

  for (const stream of params.streams) {
    if (!stream.verified) {
      unverifiedExcludedCount += 1;
      continue;
    }

    openVerifiedStreamsLockedLovelace += stream.heldLovelace;
    totalWithdrawableNowLovelace += stream.claimableNowLovelace;

    if (stream.status === "Scheduled") {
      scheduledCount += 1;
    } else if (stream.status === "Vesting") {
      vestingInProgressCount += 1;
    } else if (stream.status === "Fully Vested") {
      fullyVestedCount += 1;
    } else if (stream.status === "Recoverable") {
      pastRecoveryCount += 1;
    }

    if (
      params.chainTimeMs < stream.datum.endTime &&
      stream.heldLovelace > stream.claimableNowLovelace &&
      Number.isFinite(stream.datum.endTime)
    ) {
      const remainingToUnlock =
        stream.heldLovelace - stream.claimableNowLovelace;
      const dateUtc = new Date(stream.datum.endTime)
        .toISOString()
        .slice(0, 10);
      const existing = unlockBuckets.get(dateUtc);
      if (existing) {
        existing.streamCount += 1;
        existing.totalAmountLovelace += remainingToUnlock;
      } else {
        unlockBuckets.set(dateUtc, {
          streamCount: 1,
          totalAmountLovelace: remainingToUnlock,
        });
      }
    }
  }

  const rawHeadroom =
    params.periodUsage.maxSpendLovelace - params.periodUsage.activeSpentLovelace;
  const periodHeadroomLovelace = rawHeadroom > 0n ? rawHeadroom : 0n;

  const upcomingUnlocksByDate: UpcomingUnlockDaySummary[] = Array.from(
    unlockBuckets.entries(),
  )
    .map(([dateUtc, data]) => ({
      dateUtc,
      streamCount: data.streamCount,
      totalAmountLovelace: data.totalAmountLovelace,
    }))
    .sort((a, b) => a.dateUtc.localeCompare(b.dateUtc));

  return {
    treasuryBalanceLovelace: params.treasuryBalanceLovelace,
    openVerifiedStreamsLockedLovelace,
    totalWithdrawableNowLovelace,
    periodHeadroomLovelace,
    scheduledCount,
    vestingInProgressCount,
    fullyVestedCount,
    pastRecoveryCount,
    unverifiedExcludedCount,
    upcomingUnlocksByDate,
    categorySpend: params.categoryBreakdown,
  };
}

function decodeOptionalMetadataText(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : undefined;
  }
  if (Array.isArray(value) && value.every((part) => typeof part === "string")) {
    const joined = value.join("").trim();
    return joined ? joined : undefined;
  }
  return undefined;
}

/**
 * Parses public accounting metadata from Blockfrost `/txs/{hash}/metadata` entries.
 * Metadata is strictly off-chain accounting visibility and is never enforced on-chain.
 */
export function extractAccountingMetadata(
  entries: BlockfrostTxMetadataEntry[] | null | undefined,
): AccountingMetadata | null {
  if (!Array.isArray(entries)) {
    return null;
  }
  const match = entries.find(
    (entry) => String(entry?.label ?? "") === OUROGRANTS_ACCOUNTING_METADATA_LABEL,
  );
  if (
    !match ||
    typeof match.json_metadata !== "object" ||
    match.json_metadata === null ||
    Array.isArray(match.json_metadata)
  ) {
    return null;
  }

  const record = match.json_metadata as Record<string, unknown>;
  const program = decodeOptionalMetadataText(record.program);
  const category = decodeOptionalMetadataText(record.category);
  const memo = decodeOptionalMetadataText(record.memo);
  const evidenceHash = decodeOptionalMetadataText(
    record.evidenceHash ?? record.evidence_hash,
  );

  if (!program && !category && !memo && !evidenceHash) {
    return null;
  }

  return {
    ...(program ? { program } : {}),
    ...(category ? { category } : {}),
    ...(memo ? { memo } : {}),
    ...(evidenceHash ? { evidenceHash } : {}),
  };
}

export function computeCategorySpendSummary(
  streams: StreamViewModel[],
  activity: ActivityEvent[],
): CategorySpendSummary[] {
  const buckets = new Map<
    string,
    {
      programs: Set<string>;
      releasedLovelace: bigint;
      releaseCount: number;
      activeLockedLovelace: bigint;
      activeVestedLovelace: bigint;
      activeStreamCount: number;
    }
  >();

  const ensureBucket = (rawCategory?: string) => {
    const key = rawCategory?.trim() || "Uncategorized";
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        programs: new Set<string>(),
        releasedLovelace: 0n,
        releaseCount: 0,
        activeLockedLovelace: 0n,
        activeVestedLovelace: 0n,
        activeStreamCount: 0,
      };
      buckets.set(key, bucket);
    }
    return bucket;
  };

  for (const event of activity) {
    if (!event.verified || event.kind !== "Release Stream") continue;
    const bucket = ensureBucket(event.accountingMetadata?.category);
    if (event.accountingMetadata?.program) {
      bucket.programs.add(event.accountingMetadata.program);
    }
    bucket.releaseCount += 1;
    bucket.releasedLovelace += event.releasedLovelace ?? 0n;
  }

  for (const stream of streams) {
    if (!stream.verified) continue;
    const bucket = ensureBucket(stream.accountingMetadata?.category);
    if (stream.accountingMetadata?.program) {
      bucket.programs.add(stream.accountingMetadata.program);
    }
    bucket.activeStreamCount += 1;
    bucket.activeLockedLovelace += stream.heldLovelace;
    bucket.activeVestedLovelace += stream.vestedLovelace;
  }

  return Array.from(buckets.entries())
    .map(([category, data]) => ({
      category,
      programs: Array.from(data.programs).sort((a, b) => a.localeCompare(b)),
      releasedLovelace: data.releasedLovelace,
      releaseCount: data.releaseCount,
      activeLockedLovelace: data.activeLockedLovelace,
      activeVestedLovelace: data.activeVestedLovelace,
      activeStreamCount: data.activeStreamCount,
    }))
    .sort((a, b) => {
      if (b.releasedLovelace !== a.releasedLovelace) {
        return b.releasedLovelace > a.releasedLovelace ? 1 : -1;
      }
      if (b.activeLockedLovelace !== a.activeLockedLovelace) {
        return b.activeLockedLovelace > a.activeLockedLovelace ? 1 : -1;
      }
      if (a.category === "Uncategorized" && b.category !== "Uncategorized") return 1;
      if (b.category === "Uncategorized" && a.category !== "Uncategorized") return -1;
      return a.category.localeCompare(b.category);
    });
}

export function filterStreamsByLocker(
  vestingUtxos: BlockfrostAddressUtxo[],
  locker: Credential,
  chainTimeMs: number,
  verifiedCreationTxHashes?: Set<string>,
  metadataByTxHash?: Map<string, AccountingMetadata | null>,
): { streams: StreamViewModel[]; ignoredCount: number } {
  const targetHash = locker.hash.toLowerCase();
  const streams: StreamViewModel[] = [];
  let ignoredCount = 0;

  for (const utxo of vestingUtxos) {
    if (!utxo.inline_datum) {
      ignoredCount += 1;
      continue;
    }
    try {
      const datum = decodeVestingDatum(utxo.inline_datum);
      if (
        datum.locker.kind !== locker.kind ||
        datum.locker.hash.toLowerCase() !== targetHash
      ) {
        ignoredCount += 1;
        continue;
      }
      const verified = Boolean(verifiedCreationTxHashes?.has(utxo.tx_hash));
      const metrics = computeStreamMetrics(utxo, datum, chainTimeMs, verified);
      const accountingMetadata = metadataByTxHash?.get(utxo.tx_hash) ?? null;
      streams.push(
        accountingMetadata ? { ...metrics, accountingMetadata } : metrics,
      );
    } catch {
      ignoredCount += 1;
    }
  }

  streams.sort((a, b) => {
    if (a.verified !== b.verified) return a.verified ? -1 : 1;
    return b.datum.startTime - a.datum.startTime;
  });
  return { streams, ignoredCount };
}

export function computePeriodUsage(
  walletDatum: DecodedWalletDatum | null,
  intervalMs: number,
  maxSpendLovelace: bigint,
  chainTimeMs: number,
): PeriodUsageView {
  const activePeriodEndMs = (Math.floor(chainTimeMs / intervalMs) + 1) * intervalMs;
  const activePeriodStartMs = activePeriodEndMs - intervalMs;
  const stored = walletDatum?.periodState ?? null;
  const periodIsCurrent =
    stored !== null && stored.periodEndMs === activePeriodEndMs;
  const activeSpentLovelace = periodIsCurrent ? stored.accSpendLovelace : 0n;
  const activeRemainingLovelace =
    maxSpendLovelace > activeSpentLovelace
      ? maxSpendLovelace - activeSpentLovelace
      : 0n;
  const utilizationPercent =
    maxSpendLovelace > 0n
      ? Math.min(
          100,
          Number((activeSpentLovelace * 10_000n) / maxSpendLovelace) / 100,
        )
      : 0;

  return {
    intervalMs,
    maxSpendLovelace,
    activePeriodStartMs,
    activePeriodEndMs,
    activeSpentLovelace,
    activeRemainingLovelace,
    utilizationPercent,
    storedPeriodEndMs: stored?.periodEndMs ?? null,
    storedAccSpendLovelace: stored?.accSpendLovelace ?? 0n,
    rolledOverSinceLastSpend:
      stored !== null && stored.periodEndMs > 0 && !periodIsCurrent,
  };
}

export function formatAda(lovelace: bigint, fractionDigits = 2): string {
  const neg = lovelace < 0n ? "-" : "";
  const abs = lovelace < 0n ? -lovelace : lovelace;
  const whole = abs / 1_000_000n;
  const frac = (abs % 1_000_000n).toString().padStart(6, "0");
  const trimmedFrac = frac.slice(0, fractionDigits);
  return `${neg}${whole.toLocaleString("en-US")}${fractionDigits > 0 ? `.${trimmedFrac}` : ""} tADA`;
}

export function formatDurationMs(ms: number): string {
  if (ms % 3_600_000 === 0) return `${ms / 3_600_000}h`;
  if (ms % 60_000 === 0) return `${ms / 60_000}m`;
  if (ms % 1_000 === 0) return `${ms / 1_000}s`;
  return `${ms}ms`;
}

export function formatChainUtc(timeMs: number): string {
  if (!Number.isFinite(timeMs) || timeMs <= 0) return "—";
  return new Date(timeMs).toISOString().replace("T", " ").replace(".000Z", " UTC");
}

export function shortenHash(hash: string, prefix = 8, suffix = 6): string {
  if (hash.length <= prefix + suffix + 3) return hash;
  return `${hash.slice(0, prefix)}…${hash.slice(-suffix)}`;
}

export function cardanoscanTxUrl(network: string, txHash: string): string {
  const host =
    network === "mainnet"
      ? "https://cardanoscan.io"
      : `https://${network}.cardanoscan.io`;
  return `${host}/transaction/${txHash}`;
}

export function cardanoscanAddressUrl(network: string, address: string): string {
  const host =
    network === "mainnet"
      ? "https://cardanoscan.io"
      : `https://${network}.cardanoscan.io`;
  return `${host}/address/${address}`;
}

async function fetchJson<T>(url: string, allow404 = false): Promise<T | null> {
  const res = await fetch(url);
  if (allow404 && res.status === 404) return null;
  if (!res.ok) {
    let detail = "";
    try {
      const body = (await res.json()) as { error?: string; message?: string };
      detail = body.message || body.error || "";
    } catch {
      // Ignore non-JSON body
    }
    throw new Error(
      `Proxy request failed (${res.status}) for ${url}${detail ? `: ${detail}` : ""}`,
    );
  }
  return (await res.json()) as T;
}

const txInfoCache = new Map<string, BlockfrostTxInfo>();
const txUtxosCache = new Map<string, BlockfrostTxUtxosResponse>();
const txMetadataCache = new Map<string, AccountingMetadata | null>();

async function getTxMetadataCached(
  txHash: string,
): Promise<AccountingMetadata | null> {
  if (txMetadataCache.has(txHash)) {
    return txMetadataCache.get(txHash) ?? null;
  }
  try {
    const entries = await fetchJson<BlockfrostTxMetadataEntry[]>(
      `/api/blockfrost/txs/${txHash}/metadata`,
      true,
    );
    const parsed = extractAccountingMetadata(entries);
    txMetadataCache.set(txHash, parsed);
    return parsed;
  } catch {
    return null;
  }
}

async function getTxCached(
  txHash: string,
): Promise<{
  info: BlockfrostTxInfo;
  utxos: BlockfrostTxUtxosResponse;
  accountingMetadata: AccountingMetadata | null;
}> {
  let info = txInfoCache.get(txHash);
  let utxos = txUtxosCache.get(txHash);
  const needMetadata = !txMetadataCache.has(txHash);
  if (!info || !utxos || needMetadata) {
    const [fetchedInfo, fetchedUtxos, fetchedMetadata] = await Promise.all([
      info ?? fetchJson<BlockfrostTxInfo>(`/api/blockfrost/txs/${txHash}`),
      utxos ??
        fetchJson<BlockfrostTxUtxosResponse>(
          `/api/blockfrost/txs/${txHash}/utxos`,
        ),
      needMetadata
        ? getTxMetadataCached(txHash)
        : Promise.resolve(txMetadataCache.get(txHash) ?? null),
    ]);
    if (!fetchedInfo || !fetchedUtxos) {
      throw new Error(`Missing tx data for ${txHash}`);
    }
    info = fetchedInfo;
    utxos = fetchedUtxos;
    txInfoCache.set(txHash, info);
    txUtxosCache.set(txHash, utxos);
    return { info, utxos, accountingMetadata: fetchedMetadata };
  }
  return {
    info,
    utxos,
    accountingMetadata: txMetadataCache.get(txHash) ?? null,
  };
}

export function classifyProtocolTransaction(
  txHash: string,
  info: BlockfrostTxInfo,
  utxos: BlockfrostTxUtxosResponse,
  manifest: DeploymentManifest,
  verifiedStreamOriginTxHashes?: Set<string>,
  metadataByTxHash?: Map<string, AccountingMetadata | null>,
): ActivityEvent | null {
  const walletAddr = manifest.scriptAddresses.wallet;
  const settingsAddr = manifest.scriptAddresses.settings;
  const vestingAddr = manifest.scriptAddresses.vesting;
  const refAddr = manifest.scriptAddresses.referenceScriptStore;
  const lockerHash = manifest.locker.hash.toLowerCase();
  const hasWalletNft = (io: BlockfrostTxIo) =>
    io.address === walletAddr &&
    io.amount.some(
      (a) => a.unit === manifest.walletNftUnit && a.quantity === "1",
    );
  const settingsNftUnit = `${manifest.policyIds.settings}73657474696e6773`;
  const hasSettingsNft = (io: BlockfrostTxIo) =>
    io.address === settingsAddr &&
    io.amount.some((a) => a.unit === settingsNftUnit && a.quantity === "1");

  const spentWalletNft = didTxSpendTreasuryNft(utxos, manifest);
  const walletNftIn = utxos.inputs.find(hasWalletNft);
  const walletNftOut = utxos.outputs.find(hasWalletNft);
  const settingsIn = utxos.inputs.find(hasSettingsNft);
  const settingsOut = utxos.outputs.find(hasSettingsNft);
  const refOuts = utxos.outputs.filter(
    (o) => o.address === refAddr && Boolean(o.reference_script_hash),
  );

  const matchingVestingOuts = utxos.outputs.filter((o) => {
    if (o.address !== vestingAddr || !o.inline_datum) return false;
    try {
      const d = decodeVestingDatum(o.inline_datum);
      return (
        d.locker.kind === manifest.locker.kind &&
        d.locker.hash.toLowerCase() === lockerHash
      );
    } catch {
      return false;
    }
  });

  const matchingVestingIns = utxos.inputs.filter((i) => {
    if (i.address !== vestingAddr || !i.inline_datum) return false;
    try {
      const d = decodeVestingDatum(i.inline_datum);
      return (
        d.locker.kind === manifest.locker.kind &&
        d.locker.hash.toLowerCase() === lockerHash
      );
    } catch {
      return false;
    }
  });

  const blockTimeMs = (info.block_time ?? 0) * 1000;

  if (!settingsIn && settingsOut) {
    return {
      txHash,
      blockHeight: info.block_height,
      blockTimeMs,
      kind: "Settings Launch",
      summary: `Launched 2-of-${manifest.parameters.walletConfig.members.length} settings NFT`,
      validContract: info.valid_contract,
      verified: true,
    };
  }

  if (!walletNftIn && walletNftOut) {
    return {
      txHash,
      blockHeight: info.block_height,
      blockTimeMs,
      kind: "Wallet Mint & Withdraw-0",
      summary:
        "Minted treasury smart wallet NFT and registered period_limit + stream_guard stake credentials",
      lovelaceDelta: `+${formatAda(lovelaceFromAmount(walletNftOut.amount))}`,
      validContract: info.valid_contract,
      verified: true,
    };
  }

  if (refOuts.length > 0) {
    return {
      txHash,
      blockHeight: info.block_height,
      blockTimeMs,
      kind: "Publish Ref Scripts",
      summary: `Published ${refOuts.length} Plutus V3 reference script UTxO(s)`,
      validContract: info.valid_contract,
      verified: true,
    };
  }

  if (spentWalletNft && walletNftIn && walletNftOut) {
    const inAda = lovelaceFromAmount(walletNftIn.amount);
    const outAda = lovelaceFromAmount(walletNftOut.amount);
    const diff = outAda - inAda;
    if (matchingVestingOuts.length > 0) {
      const releasedAda = matchingVestingOuts.reduce(
        (sum, o) => sum + lovelaceFromAmount(o.amount),
        0n,
      );
      const first = matchingVestingOuts[0]!;
      const accountingMetadata = metadataByTxHash?.get(txHash) ?? null;
      return {
        txHash,
        blockHeight: info.block_height,
        blockTimeMs,
        kind: "Release Stream",
        summary:
          matchingVestingOuts.length > 1
            ? `Released ${formatAda(releasedAda)} across ${matchingVestingOuts.length} linear vesting streams`
            : `Released ${formatAda(releasedAda)} into linear vesting stream`,
        lovelaceDelta: `-${formatAda(-diff)}`,
        releasedLovelace: releasedAda,
        streamRef: `${txHash}#${first.output_index}`,
        validContract: info.valid_contract,
        verified: true,
        ...(accountingMetadata ? { accountingMetadata } : {}),
      };
    }
    if (diff > 0n) {
      return {
        txHash,
        blockHeight: info.block_height,
        blockTimeMs,
        kind: "Treasury Deposit",
        summary: `Deposited ${formatAda(diff)} into smart wallet treasury`,
        lovelaceDelta: `+${formatAda(diff)}`,
        validContract: info.valid_contract,
        verified: true,
      };
    }
    return {
      txHash,
      blockHeight: info.block_height,
      blockTimeMs,
      kind: "Treasury Event",
      summary: "Smart wallet UTxO state update",
      validContract: info.valid_contract,
      verified: true,
    };
  }

  if (matchingVestingIns.length > 0) {
    const spentIn = matchingVestingIns[0]!;
    const inAda = lovelaceFromAmount(spentIn.amount);
    const contAda = matchingVestingOuts.reduce(
      (sum, o) => sum + lovelaceFromAmount(o.amount),
      0n,
    );
    const withdrawn = inAda > contAda ? inAda - contAda : inAda;
    const decoded = decodeVestingDatum(spentIn.inline_datum!);
    const isRecover =
      matchingVestingOuts.length === 0 && blockTimeMs > decoded.recoveryTime;
    const parentVerified = spentIn.tx_hash
      ? Boolean(verifiedStreamOriginTxHashes?.has(spentIn.tx_hash))
      : false;
    const accountingMetadata =
      (spentIn.tx_hash ? metadataByTxHash?.get(spentIn.tx_hash) : null) ??
      metadataByTxHash?.get(txHash) ??
      null;

    return {
      txHash,
      blockHeight: info.block_height,
      blockTimeMs,
      kind: isRecover ? "Recover Stream" : "Claim Stream",
      summary: isRecover
        ? `Recovered ${formatAda(withdrawn)} back to locker after recovery_time`
        : matchingVestingOuts.length > 0
          ? `Partially claimed ${formatAda(withdrawn)} (${formatAda(contAda)} continuing)`
          : `Fully claimed ${formatAda(withdrawn)} from linear vesting`,
      lovelaceDelta: parentVerified ? formatAda(withdrawn) : undefined,
      streamRef: `${spentIn.tx_hash ?? txHash}#${spentIn.output_index}`,
      validContract: info.valid_contract,
      verified: parentVerified,
      ...(accountingMetadata ? { accountingMetadata } : {}),
    };
  }

  // Unverified stream output with matching locker created without spending WALLET NFT
  if (matchingVestingOuts.length > 0) {
    const first = matchingVestingOuts[0]!;
    const accountingMetadata = metadataByTxHash?.get(txHash) ?? null;
    return {
      txHash,
      blockHeight: info.block_height,
      blockTimeMs,
      kind: "Release Stream",
      summary:
        "Unverified stream lock matching locker (creation tx did not spend WALLET NFT)",
      streamRef: `${txHash}#${first.output_index}`,
      validContract: info.valid_contract,
      verified: false,
      ...(accountingMetadata ? { accountingMetadata } : {}),
    };
  }

  // Fallback for explicit manifest claim/release txs
  if (
    txHash === manifest.transactions.claim ||
    txHash === manifest.transactions.release
  ) {
    return {
      txHash,
      blockHeight: info.block_height,
      blockTimeMs,
      kind:
        txHash === manifest.transactions.claim
          ? "Claim Stream"
          : "Release Stream",
      summary:
        txHash === manifest.transactions.claim
          ? "Claimed linear vesting stream"
          : "Released linear vesting stream",
      validContract: info.valid_contract,
      verified: true,
    };
  }

  return null;
}

async function fetchAllAddressUtxos(
  address: string,
  maxPages = 10,
): Promise<BlockfrostAddressUtxo[]> {
  const all: BlockfrostAddressUtxo[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const batch = await fetchJson<BlockfrostAddressUtxo[]>(
      `/api/blockfrost/addresses/${address}/utxos?count=100&page=${page}`,
      true,
    );
    if (!batch || batch.length === 0) break;
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return all;
}

export async function fetchReadOnlyDashboardState(
  manifest: DeploymentManifest,
): Promise<ReadOnlyDashboardState> {
  const walletAddr = manifest.scriptAddresses.wallet;
  const settingsAddr = manifest.scriptAddresses.settings;
  const vestingAddr = manifest.scriptAddresses.vesting;

  const [
    latestBlock,
    walletUtxos,
    settingsUtxos,
    vestingUtxos,
    walletTxs,
    settingsTxs,
    vestingTxs,
  ] = await Promise.all([
    fetchJson<BlockfrostLatestBlock>("/api/blockfrost/blocks/latest"),
    fetchJson<BlockfrostAddressUtxo[]>(
      `/api/blockfrost/addresses/${walletAddr}/utxos`,
      true,
    ),
    fetchJson<BlockfrostAddressUtxo[]>(
      `/api/blockfrost/addresses/${settingsAddr}/utxos`,
      true,
    ),
    fetchAllAddressUtxos(vestingAddr),
    fetchJson<BlockfrostAddressTx[]>(
      `/api/blockfrost/addresses/${walletAddr}/transactions?count=20&order=desc`,
      true,
    ),
    fetchJson<BlockfrostAddressTx[]>(
      `/api/blockfrost/addresses/${settingsAddr}/transactions?count=10&order=desc`,
      true,
    ),
    fetchJson<BlockfrostAddressTx[]>(
      `/api/blockfrost/addresses/${vestingAddr}/transactions?count=20&order=desc`,
      true,
    ),
  ]);

  if (!latestBlock) {
    throw new Error("Could not read blocks/latest from proxy");
  }

  const chainTimeMs = Number(latestBlock.time) * 1000;

  const activeWalletUtxo =
    (walletUtxos ?? []).find((u) =>
      u.amount.some(
        (a) => a.unit === manifest.walletNftUnit && a.quantity === "1",
      ),
    ) ??
    walletUtxos?.[0] ??
    null;

  let walletDatum: DecodedWalletDatum | null = null;
  if (activeWalletUtxo?.inline_datum) {
    try {
      walletDatum = decodeWalletDatum(
        activeWalletUtxo.inline_datum,
        manifest.scriptHashes.periodLimit,
        manifest.scriptHashes.streamGuard,
      );
    } catch {
      walletDatum = null;
    }
  }

  const settingsUnitPrefix = manifest.policyIds.settings;
  const activeSettingsUtxo =
    (settingsUtxos ?? []).find((u) =>
      u.amount.some((a) => a.unit.startsWith(settingsUnitPrefix)),
    ) ??
    settingsUtxos?.[0] ??
    null;

  let settingsConfig: DecodedSettingsConfig | null = null;
  if (activeSettingsUtxo?.inline_datum) {
    try {
      settingsConfig = decodeSettingsDatum(activeSettingsUtxo.inline_datum);
    } catch {
      settingsConfig = null;
    }
  }

  const periodUsage = computePeriodUsage(
    walletDatum,
    manifest.parameters.periodLimit.intervalMs,
    BigInt(manifest.parameters.periodLimit.maxSpendLovelace),
    chainTimeMs,
  );

  // Scope candidate timeline tx hashes and pre-verify creation txs of any
  // locker-matching stream UTxOs (both active and recently spent).
  const candidateHashes = new Set<string>(Object.values(manifest.transactions));
  for (const t of walletTxs ?? []) candidateHashes.add(t.tx_hash);
  for (const t of settingsTxs ?? []) candidateHashes.add(t.tx_hash);
  for (const t of (vestingTxs ?? []).slice(0, 15)) candidateHashes.add(t.tx_hash);

  const lockerMatchedUtxos = (vestingUtxos ?? []).filter((u) => {
    if (!u.inline_datum) return false;
    try {
      const d = decodeVestingDatum(u.inline_datum);
      return (
        d.locker.kind === manifest.locker.kind &&
        d.locker.hash.toLowerCase() === manifest.locker.hash.toLowerCase()
      );
    } catch {
      return false;
    }
  });
  for (const u of lockerMatchedUtxos) candidateHashes.add(u.tx_hash);

  const txRecords = await Promise.all(
    Array.from(candidateHashes).map(async (hash) => {
      try {
        return { hash, ...(await getTxCached(hash)) };
      } catch {
        return null;
      }
    }),
  );

  const resolvedTxs = txRecords.filter(
    (
      r,
    ): r is {
      hash: string;
      info: BlockfrostTxInfo;
      utxos: BlockfrostTxUtxosResponse;
      accountingMetadata: AccountingMetadata | null;
    } => r !== null,
  );

  const verifiedOriginTxHashes = new Set<string>();
  const metadataByTxHash = new Map<string, AccountingMetadata | null>();
  const parentHashesToVerify = new Set<string>();
  for (const r of resolvedTxs) {
    metadataByTxHash.set(r.hash, r.accountingMetadata);
    if (didTxSpendTreasuryNft(r.utxos, manifest)) {
      verifiedOriginTxHashes.add(r.hash);
    }
    for (const inp of r.utxos.inputs) {
      if (inp.address === vestingAddr && inp.tx_hash && !verifiedOriginTxHashes.has(inp.tx_hash)) {
        parentHashesToVerify.add(inp.tx_hash);
      }
    }
  }

  if (parentHashesToVerify.size > 0) {
    await Promise.all(
      Array.from(parentHashesToVerify).map(async (pHash) => {
        try {
          const parent = await getTxCached(pHash);
          metadataByTxHash.set(pHash, parent.accountingMetadata);
          if (didTxSpendTreasuryNft(parent.utxos, manifest)) {
            verifiedOriginTxHashes.add(pHash);
          }
        } catch {
          // Ignore unavailable parent tx
        }
      }),
    );
  }

  const { streams, ignoredCount } = filterStreamsByLocker(
    vestingUtxos ?? [],
    manifest.locker,
    chainTimeMs,
    verifiedOriginTxHashes,
    metadataByTxHash,
  );
  const streamTotals = computeVerifiedStreamTotals(streams);

  const activity = resolvedTxs
    .map((r) =>
      classifyProtocolTransaction(
        r.hash,
        r.info,
        r.utxos,
        manifest,
        verifiedOriginTxHashes,
        metadataByTxHash,
      ),
    )
    .filter((e): e is ActivityEvent => e !== null)
    .sort((a, b) => b.blockHeight - a.blockHeight || b.blockTimeMs - a.blockTimeMs);
  const categoryBreakdown = computeCategorySpendSummary(streams, activity);
  const treasuryBalanceLovelace = activeWalletUtxo
    ? lovelaceFromAmount(activeWalletUtxo.amount)
    : 0n;
  const operationsSummary = computeOperationsSummary({
    treasuryBalanceLovelace,
    periodUsage,
    streams,
    categoryBreakdown,
    chainTimeMs,
  });

  const otherAssets = activeWalletUtxo
    ? activeWalletUtxo.amount.filter(
        (a) => a.unit !== "lovelace" && a.unit !== manifest.walletNftUnit,
      )
    : [];

  return {
    chainTip: {
      height: latestBlock.height,
      slot: latestBlock.slot,
      epoch: latestBlock.epoch,
      hash: latestBlock.hash,
      timeMs: chainTimeMs,
    },
    treasury: {
      utxoRef: activeWalletUtxo
        ? `${activeWalletUtxo.tx_hash}#${activeWalletUtxo.output_index}`
        : null,
      lovelace: treasuryBalanceLovelace,
      hasWalletNft: Boolean(
        activeWalletUtxo?.amount.some(
          (a) => a.unit === manifest.walletNftUnit && a.quantity === "1",
        ),
      ),
      otherAssets,
      walletDatum,
      settingsConfig,
    },
    periodUsage,
    streams,
    streamTotals,
    categoryBreakdown,
    operationsSummary,
    ignoredVestingUtxoCount: ignoredCount,
    activity,
  };
}

export interface StreamRef {
  txHash: string;
  outputIndex: number;
  outRef: string;
}

export function parseStreamHash(hash: string): StreamRef | null {
  const cleaned = hash.trim().replace(/^#/, "");
  if (!cleaned) return null;
  const match = /^stream=([0-9a-fA-F]{64})#(\d+)$/.exec(cleaned);
  if (!match) return null;
  const txHash = match[1]!.toLowerCase();
  const outputIndex = Number(match[2]!);
  if (!Number.isSafeInteger(outputIndex) || outputIndex < 0) return null;
  return {
    txHash,
    outputIndex,
    outRef: `${txHash}#${outputIndex}`,
  };
}

export function streamHashHref(txHash: string, outputIndex: number): string {
  return `#stream=${txHash.toLowerCase()}#${outputIndex}`;
}

export type ResolvedStreamResult =
  | { kind: "unspent"; stream: StreamViewModel }
  | { kind: "spent"; stream: StreamViewModel; reason: string }
  | { kind: "not-found"; reason: string };

export async function resolveStreamByRef(
  ref: StreamRef,
  manifest: DeploymentManifest,
  dashboard: ReadOnlyDashboardState | null,
): Promise<ResolvedStreamResult> {
  const activeMatch = dashboard?.streams.find((s) => s.outRef === ref.outRef);
  if (activeMatch) {
    return { kind: "unspent", stream: activeMatch };
  }

  let txUtxos: BlockfrostTxUtxosResponse | null = null;
  let accountingMetadata: AccountingMetadata | null = null;
  try {
    const [fetchedUtxos, fetchedMetadata] = await Promise.all([
      fetchJson<BlockfrostTxUtxosResponse>(
        `/api/blockfrost/txs/${ref.txHash}/utxos`,
      ),
      getTxMetadataCached(ref.txHash),
    ]);
    txUtxos = fetchedUtxos;
    accountingMetadata = fetchedMetadata;
  } catch (err) {
    return {
      kind: "not-found",
      reason: `Could not fetch transaction ${ref.txHash} from Preprod: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  if (!txUtxos) {
    return {
      kind: "not-found",
      reason: `Transaction ${ref.outRef} was not found on Preprod.`,
    };
  }

  const out = txUtxos.outputs.find((o) => o.output_index === ref.outputIndex);
  if (!out) {
    return {
      kind: "not-found",
      reason: `Transaction ${ref.txHash} has no output index #${ref.outputIndex}.`,
    };
  }

  if (out.address !== manifest.scriptAddresses.vesting || !out.inline_datum) {
    return {
      kind: "not-found",
      reason: `Output ${ref.outRef} is not a linear_vesting stream UTxO.`,
    };
  }

  let datum: DecodedVestingDatum;
  try {
    datum = decodeVestingDatum(out.inline_datum);
  } catch {
    return {
      kind: "not-found",
      reason: `Output ${ref.outRef} has invalid VestingDatum CBOR.`,
    };
  }

  if (
    datum.locker.kind !== manifest.locker.kind ||
    datum.locker.hash.toLowerCase() !== manifest.locker.hash.toLowerCase()
  ) {
    return {
      kind: "not-found",
      reason: `Output ${ref.outRef} belongs to a different locker (${datum.locker.hash.slice(0, 12)}...), not this treasury.`,
    };
  }

  const chainTimeMs = dashboard?.chainTip.timeMs ?? Date.now();
  const verified = didTxSpendTreasuryNft(txUtxos, manifest);
  const metrics = computeStreamMetrics(
    {
      tx_hash: ref.txHash,
      output_index: ref.outputIndex,
      amount: out.amount,
    },
    datum,
    chainTimeMs,
    verified,
  );
  const stream = accountingMetadata
    ? { ...metrics, accountingMetadata }
    : metrics;

  // Check whether this exact out-ref is currently unspent at linear_vesting.
  const allVestingUtxos = await fetchAllAddressUtxos(
    manifest.scriptAddresses.vesting,
  );
  const stillUnspent = allVestingUtxos.some(
    (u) => u.tx_hash === ref.txHash && u.output_index === ref.outputIndex,
  );
  if (stillUnspent) {
    return { kind: "unspent", stream };
  }

  return {
    kind: "spent",
    stream,
    reason:
      "This vesting stream UTxO has already been spent (claimed or recovered) and is no longer claimable.",
  };
}
