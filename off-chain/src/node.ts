import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import {
  BlockfrostProvider,
  customNetwork,
  MeshWallet,
  NetworkInput,
  YaciProvider,
} from "@meshsdk/core";

import { GiftCardContract } from "./contract.js";

// Node-only helpers: reading configuration from the environment and wiring up a
// provider + wallet. Importing this in a browser bundle would pull in `node:fs`
// (via dotenv); frontends import the package root ("." → ./contract), which
// already carries the bundled blueprint, and build their own BrowserWallet.

const NETWORK_IDS = { preview: 0, preprod: 0, mainnet: 1 } as const;
export type Network = keyof typeof NETWORK_IDS;

// Demeter's Blockfrost-compatible API, authenticated by the key in the hostname.
const demeterUrl = (network: Network, apiKey: string) =>
  `https://${apiKey}.cardano-${network}.blockfrost-m1.demeter.run/api/v0`;

// How this project reaches the chain. The choice is driven entirely by the
// shared ../.env, which is the cardano-init interface contract's connection
// seam — this code never names the tool that wrote it:
//
//   • INDEXER_URL set → a local devnet is up (e.g. Yaci DevKit). Use a
//     YaciProvider against its Blockfrost-compatible API; no API key is
//     needed, and the devnet's faucet (YACI_ADMIN_URL) can fund wallets.
//   • INDEXER_URL absent → Demeter's Blockfrost-compatible API, which needs
//     DEMETER_API_KEY.
export type ChainProvider = BlockfrostProvider | YaciProvider;

export type ProviderConfig =
  | { kind: "yaci"; url: string; adminUrl?: string }
  | { kind: "blockfrost"; url: string; apiKey?: string; network?: Network };

export function cleanEnvValue(value: string | undefined): string {
  const trimmed = (value ?? "").trim();
  if (
    (trimmed.startsWith("<") && trimmed.endsWith(">")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function resolveBlockfrostUrlAndKey(network: Network): {
  url: string;
  apiKey: string;
} | null {
  const blockfrostProjectId = cleanEnvValue(process.env.BLOCKFROST_PROJECT_ID);
  const demeterKey = cleanEnvValue(process.env.DEMETER_API_KEY);
  const apiKey = blockfrostProjectId || demeterKey;

  const customUrl = (
    (network === "preprod"
      ? cleanEnvValue(process.env.BLOCKFROST_PREPROD_URL)
      : "") || cleanEnvValue(process.env.BLOCKFROST_URL)
  ).replace(/\/+$/, "");

  if (customUrl) {
    return { url: customUrl, apiKey };
  }
  if (!apiKey) return null;

  if (/^(mainnet|preprod|preview)[A-Za-z0-9]{16,}$/.test(apiKey)) {
    return {
      url: `https://cardano-${network}.blockfrost.io/api/v0`,
      apiKey,
    };
  }
  return { url: demeterUrl(network, apiKey), apiKey: "" };
}

export type GiftCardEnv = {
  network: Network;
  networkId: 0 | 1;
  provider: ProviderConfig;
  mnemonic: string[];
};

export type EnvResult =
  | { ok: true; env: GiftCardEnv }
  | { ok: false; missing: string[] };

/**
 * Load configuration from the environment. Reads the given dotenv files (the
 * shared `../.env` for CARDANO_NETWORK + the infrastructure connection details,
 * and the gitignored `.env.local` for secrets) without overriding anything
 * already set in `process.env`.
 *
 * Connecting to a local devnet (INDEXER_URL set): requires MNEMONIC.
 * Connecting to Demeter (INDEXER_URL absent): requires DEMETER_API_KEY and
 * MNEMONIC. CARDANO_NETWORK is optional (preview | preprod | mainnet;
 * default preview).
 */
export interface ProviderEnvState {
  network: Network;
  networkId: 0 | 1;
  provider?: ProviderConfig;
  mnemonic?: string[];
  missingProvider: string[];
  hasMnemonic: boolean;
}

export function inspectEnv(
  envFiles = ["../.env", ".env.local", ".env"],
): ProviderEnvState {
  for (const path of envFiles) {
    if (existsSync(path)) loadDotenv({ path, override: false });
  }

  const networkRaw = (cleanEnvValue(process.env.CARDANO_NETWORK) ||
    "preview") as Network;
  const networkValid = networkRaw in NETWORK_IDS;
  const network: Network = networkValid ? networkRaw : "preview";
  const mnemonicRaw = cleanEnvValue(process.env.MNEMONIC);
  const indexerUrl = cleanEnvValue(process.env.INDEXER_URL);

  const missingProvider: string[] = [];
  if (!networkValid) {
    missingProvider.push("CARDANO_NETWORK (one of preview|preprod|mainnet)");
  }

  let provider: ProviderConfig | undefined;
  if (indexerUrl) {
    const adminUrl = cleanEnvValue(process.env.YACI_ADMIN_URL);
    provider = { kind: "yaci", url: indexerUrl, adminUrl: adminUrl || undefined };
  } else {
    const bf = resolveBlockfrostUrlAndKey(network);
    if (!bf) {
      missingProvider.push(
        "DEMETER_API_KEY or BLOCKFROST_PROJECT_ID (or start a local devnet: INDEXER_URL)",
      );
    } else {
      provider = {
        kind: "blockfrost",
        url: bf.url,
        apiKey: bf.apiKey || undefined,
        network,
      };
    }
  }

  return {
    network,
    networkId: NETWORK_IDS[network],
    provider,
    mnemonic: mnemonicRaw ? mnemonicRaw.split(/\s+/) : undefined,
    missingProvider,
    hasMnemonic: Boolean(mnemonicRaw),
  };
}

export function loadEnv(
  envFiles = ["../.env", ".env.local", ".env"],
): EnvResult {
  const state = inspectEnv(envFiles);
  const missing = [...state.missingProvider];
  if (!state.hasMnemonic || !state.mnemonic) missing.push("MNEMONIC");
  if (missing.length > 0 || !state.provider || !state.mnemonic) {
    return { ok: false, missing };
  }

  return {
    ok: true,
    env: {
      network: state.network,
      networkId: state.networkId,
      provider: state.provider,
      mnemonic: state.mnemonic,
    },
  };
}

/** Construct the chain provider described by the resolved environment. */
export function createProvider(config: ProviderConfig): ChainProvider {
  if (config.kind === "yaci") {
    // Two-arg form wires up the faucet/topup admin API when available.
    return config.adminUrl
      ? new YaciProvider(config.url, config.adminUrl)
      : new YaciProvider(config.url);
  }
  // A URL (not a project id) selects Mesh's custom-endpoint mode; apply
  // optional project_id header and explicit network tag when configured.
  const provider = new BlockfrostProvider(config.url);
  const bf = provider as unknown as {
    _axiosInstance?: {
      defaults?: { headers?: { common?: Record<string, string> } };
    };
    _network?: string;
  };
  if (config.apiKey && bf._axiosInstance?.defaults?.headers) {
    bf._axiosInstance.defaults.headers.common = {
      ...bf._axiosInstance.defaults.headers.common,
      project_id: config.apiKey,
    };
  }
  if (config.network) {
    bf._network = config.network;
  }
  return provider;
}

/**
 * The network to build for. A public network is known by name. A local
 * devnet is described as a `customNetwork` with its own slot clock (it
 * restarts with a new genesis): its slot length and epoch length from the
 * indexer's `/genesis` when it serves one (else 1 s slots), and its start from
 * the latest block's time and slot.
 */
export async function resolveNetwork(
  env: GiftCardEnv,
  provider: ChainProvider,
): Promise<NetworkInput> {
  if (env.provider.kind !== "yaci") return env.network;

  let slotLengthMs = 1000;
  let epochLength = 432000;
  let magic: number | undefined;
  try {
    const genesis = await provider.get("genesis");
    if (Number(genesis?.slot_length) > 0) slotLengthMs = Number(genesis.slot_length) * 1000;
    if (Number(genesis?.epoch_length) > 0) epochLength = Number(genesis.epoch_length);
    if (Number.isSafeInteger(genesis?.network_magic)) magic = genesis.network_magic;
  } catch {
    // No genesis endpoint (Yaci Store): keep the devnet default of 1 s slots.
  }
  const block = await provider.get("blocks/latest");
  const slot = Number(block?.slot);
  const time = Number(block?.time);
  if (!Number.isFinite(slot) || !Number.isFinite(time)) {
    throw new Error("The devnet returned no latest block to derive its slot timing");
  }
  return customNetwork({
    name: "devnet",
    magic,
    systemStart: time * 1000 - slot * slotLengthMs,
    slotLengthMs,
    epochLength,
  });
}

/**
 * Wire up a provider (Yaci devnet or Demeter, per the environment), a
 * mnemonic-backed MeshWallet, and a GiftCardContract. The contract uses the
 * blueprint bundled at build time. The wallet is initialized and ready to use.
 * Backend convenience; a frontend passes its CIP-30 wallet API and constructs
 * GiftCardContract directly.
 */
export async function createGiftCardContractFromEnv(options: {
  env: GiftCardEnv;
}): Promise<{
  contract: GiftCardContract;
  wallet: MeshWallet;
  provider: ChainProvider;
}> {
  const { env } = options;
  // The wallet and the contract share this one provider object on purpose:
  // MeshWallet reads its UTxOs through the provider's shared cache (kept for
  // 10 s), and each transaction's submit() clears that cache, so the next
  // build sees the UTxOs the last one spent as gone.
  const provider = createProvider(env.provider);
  const wallet = new MeshWallet({
    networkId: env.networkId,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words: env.mnemonic },
  });
  await wallet.init();

  const contract = new GiftCardContract({
    provider,
    network: await resolveNetwork(env, provider),
    wallet,
  });

  return { contract, wallet, provider };
}
/**
 * On a local Yaci devnet, fund an address from the built-in faucet so a fresh
 * wallet has something to spend. No-op on Demeter (use a pre-funded wallet
 * there). Requires YACI_ADMIN_URL to have been published to ../.env by the
 * devnet's `just dev`.
 *
 * `ada` is the amount in **ADA** (Yaci's topup unit), not lovelace.
 */
export async function topupOnDevnet(
  provider: ChainProvider,
  address: string,
  ada: string,
): Promise<boolean> {
  if (provider instanceof YaciProvider) {
    await provider.addressTopup(address, ada);
    return true;
  }
  return false;
}
