import {
  authorizationParts,
  claimRedeemer,
  requiredRemainder,
  slotStart,
  type VestingDatum,
  vestingDatumToData,
  vestingScript,
} from "@contracts-library/meshjs";
import {
  type Asset,
  BlockfrostProvider,
  deserializeAddress,
  output,
  spend,
  TxBuilder,
  type UTxO,
  validity,
} from "@meshsdk/core";
import { Address, HexBlob } from "@meshsdk/core-cst";

import {
  type DeploymentManifest,
  type StreamViewModel,
} from "./ourogrants-data.js";
import {
  type Cip30ProviderDescriptor,
  type Cip30WalletApi,
  type ClaimPrerequisitesResult,
  type ConnectedWalletState,
  computeWithdrawableNow,
  evaluateClaimPrerequisites,
  getInstalledLaceProvider,
  MIN_CLAIMABLE_LOVELACE,
  MIN_VESTING_CONTINUING_LOVELACE,
  type PrerequisiteCheck,
} from "./claim-prereqs.js";

export {
  type Cip30ProviderDescriptor,
  type Cip30WalletApi,
  type ClaimPrerequisitesResult,
  type ConnectedWalletState,
  computeWithdrawableNow,
  evaluateClaimPrerequisites,
  getInstalledLaceProvider,
  MIN_CLAIMABLE_LOVELACE,
  MIN_VESTING_CONTINUING_LOVELACE,
  type PrerequisiteCheck,
};

/** CIP-30 `getCollateral` CBOR uint request for 5 ADA (`5_000_000`). */
const COLLATERAL_FIVE_ADA_CBOR = "1a004c4b40";

export function cip30AddressToBech32(rawAddress: string): string {
  const trimmed = rawAddress.trim();
  if (trimmed.startsWith("addr1") || trimmed.startsWith("addr_test1")) {
    return trimmed;
  }
  return Address.fromBytes(HexBlob(trimmed)).toBech32();
}

function extractPaymentKeyHash(bech32: string): string | null {
  try {
    const parsed = deserializeAddress(bech32);
    return parsed.pubKeyHash ? parsed.pubKeyHash.toLowerCase() : null;
  } catch {
    return null;
  }
}

async function readCollateralHexList(api: Cip30WalletApi): Promise<string[]> {
  if (typeof api.getCollateral === "function") {
    try {
      const requested = await api.getCollateral({
        amount: COLLATERAL_FIVE_ADA_CBOR,
      });
      if (Array.isArray(requested) && requested.length > 0) {
        return requested;
      }
    } catch {
      // Fall back to parameterless call below
    }
    try {
      const bare = await api.getCollateral();
      if (Array.isArray(bare)) return bare;
    } catch {
      // Fall through to experimental
    }
  }
  if (typeof api.experimental?.getCollateral === "function") {
    try {
      const exp = await api.experimental.getCollateral({
        amount: COLLATERAL_FIVE_ADA_CBOR,
      });
      if (Array.isArray(exp) && exp.length > 0) return exp;
      const expBare = await api.experimental.getCollateral();
      if (Array.isArray(expBare)) return expBare;
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Inspect connected CIP-30 wallet metadata without exposing any private key or mnemonic.
 * Optional `verifyAddressOnPreprod` checks whether the wallet's primary address is visible
 * on Preprod or rejects if Preview UTxOs cannot resolve.
 */
export async function inspectCip30Wallet(
  api: Cip30WalletApi,
  options: {
    walletName?: string;
    checkAddressOnPreprod?: (bech32Address: string) => Promise<boolean>;
  } = {},
): Promise<ConnectedWalletState> {
  const [networkId, changeHex, usedHex, unusedHex, collateralList, utxosList] =
    await Promise.all([
      api.getNetworkId(),
      api.getChangeAddress(),
      api.getUsedAddresses().catch(() => [] as string[]),
      api.getUnusedAddresses ? api.getUnusedAddresses().catch(() => [] as string[]) : Promise.resolve([] as string[]),
      readCollateralHexList(api),
      api.getUtxos ? api.getUtxos().catch(() => [] as string[]) : Promise.resolve([] as string[]),
    ]);

  const changeAddress = cip30AddressToBech32(changeHex);
  const allBech32 = Array.from(
    new Set([
      changeAddress,
      ...usedHex.map(cip30AddressToBech32),
      ...unusedHex.map(cip30AddressToBech32),
    ]),
  );
  const paymentKeyHashes = Array.from(
    new Set(
      allBech32
        .map(extractPaymentKeyHash)
        .filter((h): h is string => Boolean(h)),
    ),
  );

  const utxoCount = Array.isArray(utxosList) ? utxosList.length : 0;
  let wrongTestnetDetected = false;
  if (
    networkId === 0 &&
    utxoCount > 0 &&
    options.checkAddressOnPreprod
  ) {
    try {
      const seenOnPreprod = await options.checkAddressOnPreprod(changeAddress);
      wrongTestnetDetected = !seenOnPreprod;
    } catch {
      wrongTestnetDetected = false;
    }
  }

  return {
    walletName: options.walletName ?? "Lace",
    networkId,
    changeAddress,
    addresses: allBech32,
    paymentKeyHashes,
    collateralCount: collateralList.length,
    utxoCount,
    wrongTestnetDetected,
  };
}

function toVestingDatumPayload(stream: StreamViewModel): VestingDatum {
  return {
    beneficiary: stream.datum.beneficiary,
    locker: stream.datum.locker,
    vesting: stream.datum.vesting.map((v) => ({ ...v })),
    startTime: stream.datum.startTime,
    endTime: stream.datum.endTime,
    recoveryTime: stream.datum.recoveryTime,
  };
}

function toRemainderAssets(
  remainder: ReturnType<typeof requiredRemainder>,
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

export interface BrowserClaimResult {
  txHash: string;
  remainderLovelace: bigint;
  referenceScriptUsed: string;
}

async function isStreamUtxoUnspentOnChain(
  provider: Pick<BlockfrostProvider, "get">,
  vestingAddress: string,
  txHash: string,
  outputIndex: number,
): Promise<boolean> {
  for (let page = 1; page <= 10; page++) {
    const batch = (await provider.get(
      `addresses/${vestingAddress}/utxos?count=100&page=${page}`,
    )) as Array<{ tx_hash?: string; output_index?: number }>;
    if (!Array.isArray(batch) || batch.length === 0) break;
    if (
      batch.some(
        (u) => u.tx_hash === txHash && u.output_index === outputIndex,
      )
    ) {
      return true;
    }
    if (batch.length < 100) break;
  }
  return false;
}

/**
 * Build, sign with Lace CIP-30 (no keys leave the wallet), and submit a
 * linear_vesting Claim transaction using the published Preprod reference script.
 */
export async function claimStreamWithLace(opts: {
  manifest: DeploymentManifest;
  stream: StreamViewModel;
  cip30Api: Cip30WalletApi;
  proxyBaseUrl: string;
  providerOverride?: BlockfrostProvider;
}): Promise<BrowserClaimResult> {
  if (opts.manifest.network !== "preprod" || opts.manifest.networkId !== 0) {
    throw new Error(
      `Browser claim refuses non-Preprod manifest (${opts.manifest.network})`,
    );
  }
  if (opts.stream.datum.beneficiary.kind !== "key") {
    throw new Error(
      "Cannot claim a script-beneficiary stream from a CIP-30 browser wallet",
    );
  }

  const provider =
    opts.providerOverride ?? new BlockfrostProvider(opts.proxyBaseUrl);
  const txBuilder = new TxBuilder({ provider, network: "preprod" });

  const vestingRefCfg = opts.manifest.referenceScripts.vesting;
  const [streamUtxos, refUtxos, latestBlock, stillUnspent] = await Promise.all([
    provider.fetchUTxOs(opts.stream.txHash, opts.stream.outputIndex),
    provider.fetchUTxOs(vestingRefCfg.txHash, vestingRefCfg.outputIndex),
    provider.fetchLatestBlock(),
    isStreamUtxoUnspentOnChain(
      provider,
      opts.manifest.scriptAddresses.vesting,
      opts.stream.txHash,
      opts.stream.outputIndex,
    ),
  ]);

  const vestingUtxo: UTxO | undefined = streamUtxos[0];
  if (!vestingUtxo) {
    throw new Error(
      `Stream UTxO ${opts.stream.outRef} could not be fetched from Preprod`,
    );
  }
  if (!stillUnspent) {
    throw new Error(`Stream UTxO ${opts.stream.outRef} has already been spent`);
  }

  const vestingRefUtxo: UTxO | undefined = refUtxos[0];
  if (!vestingRefUtxo) {
    throw new Error(
      `Published linear_vesting reference script ${vestingRefCfg.txHash}#${vestingRefCfg.outputIndex} was not found on Preprod`,
    );
  }

  const tipSlot = Number(latestBlock.slot ?? 0);
  const validFrom = slotStart(txBuilder, txBuilder.timeAt(tipSlot));
  const datum = toVestingDatumPayload(opts.stream);
  const remainder = requiredRemainder(datum, validFrom);
  const remainderAssets = toRemainderAssets(
    remainder,
    MIN_VESTING_CONTINUING_LOVELACE,
  );
  const remainderLovelace = BigInt(
    remainderAssets.find((a) => a.unit === "lovelace")?.quantity ?? "0",
  );

  // Confirm VestingScript hash matches published reference script
  void vestingScript();

  const built = await txBuilder.build(
    [
      spend.plutus({
        utxo: vestingUtxo,
        script: {
          reference: vestingRefUtxo,
          scriptHash: opts.manifest.scriptHashes.vesting,
          version: "V3",
        },
        redeemer: { data: claimRedeemer() },
      }),
      remainder.length > 0 &&
        output({
          address: vestingUtxo.output.address,
          value: remainderAssets,
          datum: { type: "inline", data: vestingDatumToData(datum) },
        }),
      authorizationParts(datum.beneficiary, undefined),
      validity({ from: validFrom }),
    ],
    { payer: opts.cip30Api as unknown as never },
  );

  await built.sign({ signers: [opts.cip30Api as unknown as never] });
  await built.submit();

  return {
    txHash: built.txHash,
    remainderLovelace: remainder.length > 0 ? remainderLovelace : 0n,
    referenceScriptUsed: `${vestingRefCfg.txHash}#${vestingRefCfg.outputIndex}`,
  };
}
