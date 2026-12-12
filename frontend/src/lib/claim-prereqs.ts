import {
  type DeploymentManifest,
  formatAda,
  formatChainUtc,
  shortenHash,
  type StreamViewModel,
} from "./ourogrants-data.js";

/** Min lovelace floor required on continuing linear_vesting UTxOs. */
export const MIN_VESTING_CONTINUING_LOVELACE = 1_500_000n;

/**
 * Minimum withdrawable lovelace required before enabling Lace Claim
 * so fee + change UTxOs stay well above Cardano min-ADA.
 */
export const MIN_CLAIMABLE_LOVELACE = 1_000_000n;

export interface Cip30WalletApi {
  getNetworkId(): Promise<number>;
  getChangeAddress(): Promise<string>;
  getUsedAddresses(): Promise<string[]>;
  getUnusedAddresses?(): Promise<string[]>;
  getUtxos?(amount?: string, paginate?: unknown): Promise<string[] | undefined>;
  getCollateral?(params?: { amount?: string }): Promise<string[] | undefined>;
  experimental?: {
    getCollateral?(params?: { amount?: string }): Promise<string[] | undefined>;
  };
  signTx(tx: string, partialSign?: boolean): Promise<string>;
  submitTx?(tx: string): Promise<string>;
}

export interface Cip30ProviderDescriptor {
  name?: string;
  icon?: string;
  apiVersion?: string;
  enable(): Promise<Cip30WalletApi>;
  isEnabled?: () => Promise<boolean>;
}

export interface ConnectedWalletState {
  walletName: string;
  networkId: number;
  changeAddress: string;
  addresses: string[];
  paymentKeyHashes: string[];
  collateralCount: number;
  utxoCount: number;
  wrongTestnetDetected: boolean;
}

export interface PrerequisiteCheck {
  ok: boolean;
  label: string;
  detail: string;
}

export interface ClaimPrerequisitesResult {
  canClaim: boolean;
  withdrawableNowLovelace: bigint;
  continuingLovelace: bigint;
  checks: {
    networkPreprod: PrerequisiteCheck;
    beneficiaryMatch: PrerequisiteCheck;
    collateralExists: PrerequisiteCheck;
    claimableAboveMinimum: PrerequisiteCheck;
  };
}

export function getInstalledLaceProvider(): Cip30ProviderDescriptor | null {
  if (typeof window === "undefined") return null;
  const cardano = (
    window as unknown as {
      cardano?: Record<string, Cip30ProviderDescriptor | undefined> & {
        lace?: Cip30ProviderDescriptor;
      };
    }
  ).cardano;
  return cardano?.lace ?? null;
}

export function computeWithdrawableNow(
  stream: Pick<
    StreamViewModel,
    "datum" | "heldLovelace" | "requiredRemainderLovelace" | "claimableNowLovelace"
  >,
  chainTimeMs: number,
  minContinuingLovelace = MIN_VESTING_CONTINUING_LOVELACE,
): { withdrawableNowLovelace: bigint; continuingLovelace: bigint } {
  if (chainTimeMs <= stream.datum.startTime || stream.heldLovelace <= 0n) {
    return {
      withdrawableNowLovelace: 0n,
      continuingLovelace: stream.heldLovelace,
    };
  }
  if (
    chainTimeMs >= stream.datum.endTime ||
    stream.requiredRemainderLovelace === 0n
  ) {
    return {
      withdrawableNowLovelace: stream.heldLovelace,
      continuingLovelace: 0n,
    };
  }
  const continuingLovelace =
    stream.requiredRemainderLovelace < minContinuingLovelace
      ? minContinuingLovelace
      : stream.requiredRemainderLovelace;
  const withdrawableNowLovelace =
    stream.heldLovelace > continuingLovelace
      ? stream.heldLovelace - continuingLovelace
      : 0n;
  return { withdrawableNowLovelace, continuingLovelace };
}

export function evaluateClaimPrerequisites(opts: {
  stream: StreamViewModel;
  isUnspent: boolean;
  walletState: ConnectedWalletState | null;
  chainTimeMs: number;
  minClaimableLovelace?: bigint;
}): ClaimPrerequisitesResult {
  const minClaimable = opts.minClaimableLovelace ?? MIN_CLAIMABLE_LOVELACE;
  const { stream, isUnspent, walletState, chainTimeMs } = opts;

  const { withdrawableNowLovelace, continuingLovelace } = computeWithdrawableNow(
    stream,
    chainTimeMs,
  );

  let networkPreprod: PrerequisiteCheck;
  if (!walletState) {
    networkPreprod = {
      ok: false,
      label: "Wallet network is Preprod",
      detail: "Connect Lace (Preprod) to verify wallet network.",
    };
  } else if (
    walletState.networkId !== 0 ||
    !walletState.changeAddress.startsWith("addr_test1")
  ) {
    networkPreprod = {
      ok: false,
      label: "Wallet network is Preprod",
      detail: `Wallet is on Mainnet (networkId=${walletState.networkId}). Switch Lace to Preprod testnet.`,
    };
  } else if (walletState.wrongTestnetDetected) {
    networkPreprod = {
      ok: false,
      label: "Wallet network is Preprod",
      detail:
        "Wallet holds UTxOs that are absent on Preprod (you may be on Preview). Switch Lace to Preprod.",
    };
  } else {
    networkPreprod = {
      ok: true,
      label: "Wallet network is Preprod",
      detail:
        "Testnet networkId 0 (addr_test1...) confirmed; keep Lace set to Preprod.",
    };
  }

  let beneficiaryMatch: PrerequisiteCheck;
  if (stream.datum.beneficiary.kind !== "key") {
    beneficiaryMatch = {
      ok: false,
      label: "Address matches stream beneficiary",
      detail:
        "Beneficiary is a script credential; CIP-30 personal wallet claim is not supported.",
    };
  } else if (!walletState) {
    beneficiaryMatch = {
      ok: false,
      label: "Address matches stream beneficiary",
      detail: `Connect Lace key ${shortenHash(stream.datum.beneficiary.hash, 10, 6)} to match beneficiary.`,
    };
  } else {
    const expected = stream.datum.beneficiary.hash.toLowerCase();
    const matched = walletState.paymentKeyHashes.some((h) => h === expected);
    beneficiaryMatch = matched
      ? {
          ok: true,
          label: "Address matches stream beneficiary",
          detail: `Connected ${shortenHash(walletState.changeAddress, 14, 8)} controls key ${shortenHash(expected, 10, 6)}.`,
        }
      : {
          ok: false,
          label: "Address matches stream beneficiary",
          detail: `Connected wallet keys (${walletState.paymentKeyHashes.map((h) => shortenHash(h, 8, 6)).join(", ") || "none"}) do not match stream beneficiary ${shortenHash(expected, 10, 6)}.`,
        };
  }

  let collateralExists: PrerequisiteCheck;
  if (!walletState) {
    collateralExists = {
      ok: false,
      label: "Collateral UTxO exists",
      detail: "Connect Lace to verify a 5 ADA collateral UTxO is available.",
    };
  } else if (walletState.collateralCount === 0) {
    collateralExists = {
      ok: false,
      label: "Collateral UTxO exists",
      detail:
        "No collateral UTxO set in Lace. Enable 5 ADA pure-ADA collateral in Lace Settings -> Collateral.",
    };
  } else {
    collateralExists = {
      ok: true,
      label: "Collateral UTxO exists",
      detail: `${walletState.collateralCount} collateral UTxO(s) ready for Plutus V3 script execution.`,
    };
  }

  let claimableAboveMinimum: PrerequisiteCheck;
  if (!isUnspent) {
    claimableAboveMinimum = {
      ok: false,
      label: "Claimable amount above minimum",
      detail: "Stream UTxO is already spent and cannot be claimed again.",
    };
  } else if (chainTimeMs <= stream.datum.startTime) {
    claimableAboveMinimum = {
      ok: false,
      label: "Claimable amount above minimum",
      detail: `Vesting starts at ${formatChainUtc(stream.datum.startTime)}; 0.00 ADA claimable yet.`,
    };
  } else if (withdrawableNowLovelace < minClaimable) {
    const floorHint =
      continuingLovelace > 0n &&
      stream.requiredRemainderLovelace < MIN_VESTING_CONTINUING_LOVELACE
        ? ` (${formatAda(continuingLovelace)} min-UTxO must stay locked until ${formatChainUtc(stream.datum.endTime)})`
        : "";
    claimableAboveMinimum = {
      ok: false,
      label: "Claimable amount above minimum",
      detail: `Withdrawable now is ${formatAda(withdrawableNowLovelace)}, below the ${formatAda(minClaimable)} minimum${floorHint}.`,
    };
  } else {
    claimableAboveMinimum = {
      ok: true,
      label: "Claimable amount above minimum",
      detail: `${formatAda(withdrawableNowLovelace)} withdrawable now (${continuingLovelace > 0n ? `${formatAda(continuingLovelace)} continuing remainder` : "full claim"}).`,
    };
  }

  return {
    canClaim:
      isUnspent &&
      networkPreprod.ok &&
      beneficiaryMatch.ok &&
      collateralExists.ok &&
      claimableAboveMinimum.ok,
    withdrawableNowLovelace,
    continuingLovelace,
    checks: {
      networkPreprod,
      beneficiaryMatch,
      collateralExists,
      claimableAboveMinimum,
    },
  };
}

export type { DeploymentManifest };
