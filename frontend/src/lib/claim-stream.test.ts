import { vestingDatumToData, vestingScript } from "@contracts-library/meshjs";
import {
  type BlockfrostProvider,
  DEFAULT_PROTOCOL_PARAMETERS,
  DEFAULT_V3_COST_MODEL_LIST,
  deserializeAddress,
  MeshWallet,
  resolvePlutusScriptAddress,
  resolveScriptHash,
  type UTxO,
} from "@meshsdk/core";
import {
  Address,
  Serialization,
  toPlutusData,
  toScriptRef,
  toTxUnspentOutput,
} from "@meshsdk/core-cst";
import { describe, expect, it } from "vitest";

import {
  type Cip30WalletApi,
  claimStreamWithLace,
  computeWithdrawableNow,
  type ConnectedWalletState,
  evaluateClaimPrerequisites,
  MIN_CLAIMABLE_LOVELACE,
} from "./claim-stream.js";
import {
  computeStreamMetrics,
  decodeVestingDatum,
  type DeploymentManifest,
} from "./ourogrants-data.js";

const PREPROD_VESTING_DATUM_HEX =
  "d8799fd8799f581cc5ad8d114fb97a3abbdce90251957d0b61709441bada19fefde4cd99ffd8799f581ce17e69ff281a734f5f99791c5b674c9f497321e0c19ac658450260cfff9fd8799f40401a004c4b40ffff1b000001a265b10e001b000001a265b2e2c01b000001a265b3cd20ff";

const MANIFEST: DeploymentManifest = {
  network: "preprod",
  networkId: 0,
  walletTokenName: "57414c4c4554",
  walletNftUnit:
    "ab83023009d25a1f790d0eb44d3eaea66f92097bdd1064a2b1bae3bc57414c4c4554",
  locker: {
    kind: "key",
    hash: "e17e69ff281a734f5f99791c5b674c9f497321e0c19ac658450260cf",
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
    settingsLaunch: "c7".repeat(32),
    walletMint: "63".repeat(32),
    treasuryDeposit: "89".repeat(32),
    publishRefScripts1: "5d".repeat(32),
    publishRefScripts2: "44".repeat(32),
    release: "d3".repeat(32),
    claim: "5c".repeat(32),
  },
  parameters: {
    periodLimit: { intervalMs: 3_600_000, maxSpendLovelace: "25000000" },
    streamGuard: {
      maxReleaseLovelace: "10000000",
      minDurationMs: 60_000,
      minGraceMs: 60_000,
    },
    walletConfig: { threshold: 2, members: [] },
  },
};

function makeStream(chainTimeMs: number) {
  const datum = decodeVestingDatum(PREPROD_VESTING_DATUM_HEX);
  return computeStreamMetrics(
    {
      tx_hash: "a".repeat(64),
      output_index: 0,
      amount: [{ unit: "lovelace", quantity: "5000000" }],
    },
    datum,
    chainTimeMs,
    true,
  );
}

describe("Item 3 CIP-30 claim checks and Preprod reference-script builder", () => {
  const beneficiaryHash =
    "c5ad8d114fb97a3abbdce90251957d0b61709441bada19fefde4cd99";
  const baseWallet: ConnectedWalletState = {
    walletName: "Lace",
    networkId: 0,
    changeAddress:
      "addr_test1qrz6mrg3f7uh5w4mmn5sy5v4059kzuy5gxad5x07lhjvmxfmn7e4mhv2xcc7fvjzmfenjzpwzkqqh0aveum9zt9shyjqw5lpx6",
    addresses: [
      "addr_test1qrz6mrg3f7uh5w4mmn5sy5v4059kzuy5gxad5x07lhjvmxfmn7e4mhv2xcc7fvjzmfenjzpwzkqqh0aveum9zt9shyjqw5lpx6",
    ],
    paymentKeyHashes: [beneficiaryHash],
    collateralCount: 1,
    utxoCount: 2,
    wrongTestnetDetected: false,
  };

  it("enforces network, beneficiary match, collateral, and minimum claimable checks before enabling Claim", () => {
    const fullyVestedTime = 1_797_002_552_000;
    const readyStream = makeStream(fullyVestedTime);

    const okRes = evaluateClaimPrerequisites({
      stream: readyStream,
      isUnspent: true,
      walletState: baseWallet,
      chainTimeMs: fullyVestedTime,
    });
    expect(okRes.canClaim).toBe(true);
    expect(okRes.withdrawableNowLovelace).toBe(5_000_000n);

    // 1. Mainnet wallet rejected
    const mainnetRes = evaluateClaimPrerequisites({
      stream: readyStream,
      isUnspent: true,
      walletState: {
        ...baseWallet,
        networkId: 1,
        changeAddress: "addr1q9examplemainnet",
      },
      chainTimeMs: fullyVestedTime,
    });
    expect(mainnetRes.canClaim).toBe(false);
    expect(mainnetRes.checks.networkPreprod.ok).toBe(false);
    expect(mainnetRes.checks.networkPreprod.detail).toMatch(/Mainnet/i);

    // 1b. Wrong testnet (Preview vs Preprod) flagged cleanly
    const previewRes = evaluateClaimPrerequisites({
      stream: readyStream,
      isUnspent: true,
      walletState: { ...baseWallet, wrongTestnetDetected: true },
      chainTimeMs: fullyVestedTime,
    });
    expect(previewRes.canClaim).toBe(false);
    expect(previewRes.checks.networkPreprod.detail).toMatch(/Preview/i);

    // 2. Wrong beneficiary rejected
    const wrongBeneficiary = evaluateClaimPrerequisites({
      stream: readyStream,
      isUnspent: true,
      walletState: {
        ...baseWallet,
        paymentKeyHashes: ["11".repeat(28)],
      },
      chainTimeMs: fullyVestedTime,
    });
    expect(wrongBeneficiary.canClaim).toBe(false);
    expect(wrongBeneficiary.checks.beneficiaryMatch.ok).toBe(false);

    // 3. Missing collateral rejected
    const noCollateral = evaluateClaimPrerequisites({
      stream: readyStream,
      isUnspent: true,
      walletState: { ...baseWallet, collateralCount: 0 },
      chainTimeMs: fullyVestedTime,
    });
    expect(noCollateral.canClaim).toBe(false);
    expect(noCollateral.checks.collateralExists.ok).toBe(false);
    expect(noCollateral.checks.collateralExists.detail).toMatch(/Collateral/i);

    // 4. Below minimum claimable rejected (before start & small partial above 1.5 ADA floor)
    const preStart = makeStream(1_797_002_400_000);
    const preStartRes = evaluateClaimPrerequisites({
      stream: preStart,
      isUnspent: true,
      walletState: baseWallet,
      chainTimeMs: 1_797_002_400_000,
    });
    expect(preStartRes.canClaim).toBe(false);
    expect(preStartRes.checks.claimableAboveMinimum.ok).toBe(false);

    // Only 500_000 lovelace vested -> below MIN_CLAIMABLE_LOVELACE (1_000_000)
    const tinyTime = 1_797_002_432_000 + 12_000;
    const tinyStream = makeStream(tinyTime);
    const tinyRes = evaluateClaimPrerequisites({
      stream: tinyStream,
      isUnspent: true,
      walletState: baseWallet,
      chainTimeMs: tinyTime,
    });
    expect(tinyRes.canClaim).toBe(false);
    expect(tinyRes.checks.claimableAboveMinimum.ok).toBe(false);
    expect(tinyStream.claimableNowLovelace).toBeLessThan(MIN_CLAIMABLE_LOVELACE);
  });

  it("accounts for 1.5 ADA continuing UTxO floor during partial claims", () => {
    // 5 ADA stream where 4 ADA is vested (< endTime): continuing min-UTxO floor = 1.5 ADA => 3.5 ADA withdrawable
    const partialLate = 1_797_002_432_000 + 96_000; // 80% through 120s duration
    const stream = makeStream(partialLate);
    const { withdrawableNowLovelace, continuingLovelace } =
      computeWithdrawableNow(stream, partialLate);
    expect(continuingLovelace).toBe(1_500_000n);
    expect(withdrawableNowLovelace).toBe(3_500_000n);
  });

  it("builds and signs a real Preprod Plutus V3 claim tx using the published vesting reference script and CIP-30 wallet interface", async () => {
    const wallet = new MeshWallet({
      networkId: 0,
      key: {
        type: "mnemonic",
        words: [
          "test", "test", "test", "test", "test", "test", "test", "test",
          "test", "test", "test", "test", "test", "test", "test", "test",
          "test", "test", "test", "test", "test", "test", "test", "sauce",
        ],
      },
    });
    await wallet.init();
    const walletAddr = await wallet.getChangeAddress();
    const { pubKeyHash } = deserializeAddress(walletAddr);
    const vScript = vestingScript();
    const vHash = resolveScriptHash(vScript.code, vScript.version);
    const vAddr = resolvePlutusScriptAddress(vScript, 0);

    const streamTxHash = "c".repeat(64);
    const walletUtxoHash = "d".repeat(64);
    const colUtxoHash = "e".repeat(64);

    // Preprod chain time just after stream end (full claim)
    const startTime = 1_797_002_432_000;
    const endTime = 1_797_002_552_000;
    const recoveryTime = 1_797_002_612_000;

    const datumObj = {
      beneficiary: { kind: "key" as const, hash: pubKeyHash },
      locker: MANIFEST.locker,
      vesting: [{ policyId: "", assetName: "", total: 5_000_000n }],
      startTime,
      endTime,
      recoveryTime,
    };

    const datumCborHex = toPlutusData(vestingDatumToData(datumObj))
      .toCbor()
      .toString();
    const decodedCheck = decodeVestingDatum(datumCborHex);
    expect(decodedCheck.beneficiary.hash).toBe(pubKeyHash);

    const streamView = computeStreamMetrics(
      {
        tx_hash: streamTxHash,
        output_index: 0,
        amount: [{ unit: "lovelace", quantity: "5000000" }],
      },
      decodedCheck,
      endTime + 5_000,
      true,
    );

    const vestingUtxo: UTxO = {
      input: { txHash: streamTxHash, outputIndex: 0 },
      output: {
        address: vAddr,
        amount: [{ unit: "lovelace", quantity: "5000000" }],
        plutusData: datumCborHex,
      },
    };
    const refUtxo: UTxO = {
      input: {
        txHash: MANIFEST.referenceScripts.vesting.txHash,
        outputIndex: 2,
      },
      output: {
        address: MANIFEST.scriptAddresses.referenceScriptStore,
        amount: [{ unit: "lovelace", quantity: "12000000" }],
        scriptHash: vHash,
        scriptRef: toScriptRef(vScript).toCbor().toString(),
      },
    };

    const walletPayUtxo: UTxO = {
      input: { txHash: walletUtxoHash, outputIndex: 0 },
      output: {
        address: walletAddr,
        amount: [{ unit: "lovelace", quantity: "10000000" }],
      },
    };
    const walletColUtxo: UTxO = {
      input: { txHash: colUtxoHash, outputIndex: 1 },
      output: {
        address: walletAddr,
        amount: [{ unit: "lovelace", quantity: "5000000" }],
      },
    };

    const utxoToHex = (u: UTxO) => toTxUnspentOutput(u).toCbor().toString();

    let submittedCbor = "";
    const fakeProvider = {
      fetchUTxOs: async (hash: string, idx?: number) => {
        if (hash === streamTxHash && idx === 0) return [vestingUtxo];
        if (hash === MANIFEST.referenceScripts.vesting.txHash && idx === 2) {
          return [refUtxo];
        }
        return [];
      },
      fetchLatestBlock: async () => ({
        slot: String(142_669_200), // after endTime (1797002552000 -> ~142669200 in preprod)
        time: 1_797_002_600,
      }),
      fetchProtocolParameters: async () => ({
        ...DEFAULT_PROTOCOL_PARAMETERS,
        epoch: 180,
      }),
      fetchCostModels: async () => [[], [], DEFAULT_V3_COST_MODEL_LIST],
      evaluateTx: async () => [
        { tag: "SPEND", index: 0, budget: { mem: 100_000, steps: 35_000_000 } },
      ],
      submitTx: async (txHex: string) => {
        submittedCbor = txHex;
        return Serialization.Transaction.fromCbor(
          Serialization.TxCBOR(txHex),
        ).getId();
      },
      get: async (path: string) => {
        if (path.startsWith("addresses/")) {
          return [{ tx_hash: streamTxHash, output_index: 0 }];
        }
        return [];
      },
    } as unknown as BlockfrostProvider;

    const fakeCip30: Cip30WalletApi = {
      getNetworkId: async () => 0,
      getChangeAddress: async () =>
        Address.fromBech32(walletAddr).toBytes().toString(),
      getUsedAddresses: async () => [
        Address.fromBech32(walletAddr).toBytes().toString(),
      ],
      getUtxos: async () => [utxoToHex(walletPayUtxo), utxoToHex(walletColUtxo)],
      getCollateral: async () => [utxoToHex(walletColUtxo)],
      signTx: async (txHex: string, partial = true) => {
        const signed = await wallet.signTx(txHex, partial, false);
        return signed;
      },
    };

    const res = await claimStreamWithLace({
      manifest: {
        ...MANIFEST,
        scriptAddresses: { ...MANIFEST.scriptAddresses, vesting: vAddr },
        scriptHashes: { ...MANIFEST.scriptHashes, vesting: vHash },
      },
      stream: streamView,
      cip30Api: fakeCip30,
      proxyBaseUrl: "http://127.0.0.1:4173/api/blockfrost",
      providerOverride: fakeProvider,
    });

    expect(res.txHash).toMatch(/^[0-9a-f]{64}$/);
    expect(res.remainderLovelace).toBe(0n);
    expect(submittedCbor.length).toBeGreaterThan(200);

    // Inspect decoded transaction CBOR to prove published reference script & signer are used
    const decodedTx = Serialization.Transaction.fromCbor(
      Serialization.TxCBOR(submittedCbor),
    );
    const refInputs = decodedTx.body().referenceInputs()?.values() ?? [];
    expect(
      refInputs.some(
        (ri) =>
          ri.transactionId() === MANIFEST.referenceScripts.vesting.txHash &&
          Number(ri.index()) === 2,
      ),
    ).toBe(true);
    const reqSigners = decodedTx.body().requiredSigners()?.values() ?? [];
    expect(reqSigners.some((s) => s.toCore() === pubKeyHash)).toBe(true);
    expect(decodedTx.witnessSet().vkeys()?.size()).toBeGreaterThanOrEqual(1);
  });
});
