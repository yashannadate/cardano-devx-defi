import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const ALLOWED_ENV_KEYS = new Set([
  "CARDANO_NETWORK",
  "BLOCKFROST_PROJECT_ID",
  "DEMETER_API_KEY",
  "BLOCKFROST_PREPROD_URL",
  "BLOCKFROST_URL",
  "INDEXER_URL",
  "PORT",
  "HOST",
]);

export type SupportedNetwork = "preprod" | "preview" | "mainnet";
export type ProviderMode =
  | "blockfrost"
  | "blockfrost-custom"
  | "demeter"
  | "yaci"
  | "unconfigured";

export interface UpstreamProviderConfig {
  mode: Exclude<ProviderMode, "unconfigured">;
  source: string;
  baseUrl: string;
  headers: Record<string, string>;
}

export interface FrontendServerConfig {
  network: SupportedNetwork;
  port: number;
  host: string;
  upstream: UpstreamProviderConfig | null;
  missingMessage?: string;
}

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

/**
 * Parses an env file collecting ONLY allowlisted provider/server keys.
 * Signing keys such as MNEMONIC are explicitly ignored and never stored.
 */
export function parseAllowlistedEnvText(
  content: string,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (!match) continue;
    const key = match[1];
    if (!ALLOWED_ENV_KEYS.has(key)) continue;
    const cleaned = cleanEnvValue(match[2]);
    if (cleaned) result[key] = cleaned;
  }
  return result;
}

function readAllowlistedEnvFile(filePath: string): Record<string, string> {
  if (!existsSync(filePath)) return {};
  return parseAllowlistedEnvText(readFileSync(filePath, "utf8"));
}

function readAllowlistedProcessEnv(
  env: NodeJS.ProcessEnv,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key of ALLOWED_ENV_KEYS) {
    const cleaned = cleanEnvValue(env[key]);
    if (cleaned) result[key] = cleaned;
  }
  return result;
}

function parseNetwork(raw: string | undefined): SupportedNetwork {
  if (raw === "mainnet" || raw === "preview" || raw === "preprod") {
    return raw;
  }
  return "preprod";
}

function resolveFromSingleSource(
  vars: Record<string, string>,
  source: string,
  network: SupportedNetwork,
): UpstreamProviderConfig | null {
  const blockfrostProjectId = vars.BLOCKFROST_PROJECT_ID ?? "";
  const demeterKey = vars.DEMETER_API_KEY ?? "";
  const customUrl = (
    (network === "preprod" ? vars.BLOCKFROST_PREPROD_URL : "") ||
    vars.BLOCKFROST_URL ||
    ""
  ).replace(/\/+$/, "");
  const indexerUrl = (vars.INDEXER_URL ?? "").replace(/\/+$/, "");

  if (customUrl) {
    const apiKey = blockfrostProjectId || demeterKey;
    return {
      mode: "blockfrost-custom",
      source,
      baseUrl: customUrl,
      headers: apiKey ? { project_id: apiKey } : {},
    };
  }

  if (blockfrostProjectId) {
    return {
      mode: "blockfrost",
      source,
      baseUrl: `https://cardano-${network}.blockfrost.io/api/v0`,
      headers: { project_id: blockfrostProjectId },
    };
  }

  if (demeterKey) {
    if (/^(mainnet|preprod|preview)[A-Za-z0-9]{16,}$/.test(demeterKey)) {
      return {
        mode: "blockfrost",
        source,
        baseUrl: `https://cardano-${network}.blockfrost.io/api/v0`,
        headers: { project_id: demeterKey },
      };
    }
    return {
      mode: "demeter",
      source,
      baseUrl: `https://${demeterKey}.cardano-${network}.blockfrost-m1.demeter.run/api/v0`,
      headers: {},
    };
  }

  if (indexerUrl) {
    return {
      mode: "yaci",
      source,
      baseUrl: indexerUrl,
      headers: {},
    };
  }

  return null;
}

export interface LoadFrontendConfigOptions {
  repoRoot: string;
  processEnv?: NodeJS.ProcessEnv;
  allowNonLoopback?: boolean;
}

export function validateBindHost(
  host: string,
  allowNonLoopback = false,
): string {
  const isLoopback =
    host === "127.0.0.1" || host === "localhost" || host === "::1";
  if ((host === "0.0.0.0" || host === "::" || !isLoopback) && !allowNonLoopback) {
    throw new Error(
      `Refusing to bind frontend server to "${host}". HOST defaults to 127.0.0.1; pass --allow-public-host to allow non-loopback binding.`,
    );
  }
  return host;
}

export function loadFrontendServerConfig(
  opts: LoadFrontendConfigOptions,
): FrontendServerConfig {
  const procVars = readAllowlistedProcessEnv(opts.processEnv ?? process.env);
  const frontendEnvLocal = readAllowlistedEnvFile(
    resolve(opts.repoRoot, "frontend", ".env.local"),
  );
  const offChainEnvLocal = readAllowlistedEnvFile(
    resolve(opts.repoRoot, "off-chain", ".env.local"),
  );
  const rootEnv = readAllowlistedEnvFile(resolve(opts.repoRoot, ".env"));

  const network = parseNetwork(
    procVars.CARDANO_NETWORK ||
      frontendEnvLocal.CARDANO_NETWORK ||
      rootEnv.CARDANO_NETWORK ||
      offChainEnvLocal.CARDANO_NETWORK,
  );

  const portRaw = Number(
    procVars.PORT || frontendEnvLocal.PORT || "4173",
  );
  const port = Number.isInteger(portRaw) && portRaw >= 0 && portRaw <= 65535
    ? portRaw
    : 4173;
  const rawHost = procVars.HOST || frontendEnvLocal.HOST || "127.0.0.1";
  const host = validateBindHost(rawHost, opts.allowNonLoopback ?? false);

  const candidateSources: Array<{ name: string; vars: Record<string, string> }> = [
    { name: "environment", vars: procVars },
    { name: "frontend/.env.local", vars: frontendEnvLocal },
    { name: "off-chain/.env.local", vars: offChainEnvLocal },
    { name: ".env", vars: rootEnv },
  ];

  let upstream: UpstreamProviderConfig | null = null;
  for (const candidate of candidateSources) {
    upstream = resolveFromSingleSource(
      candidate.vars,
      candidate.name,
      network,
    );
    if (upstream) break;
  }

  return {
    network,
    port,
    host,
    upstream,
    missingMessage: upstream
      ? undefined
      : "No Preprod provider key configured. Set BLOCKFROST_PROJECT_ID or DEMETER_API_KEY in frontend/.env.local (or off-chain/.env.local).",
  };
}
