import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve, sep } from "node:path";

export type SupportedNetwork = "preprod" | "preview" | "mainnet";

export interface UpstreamProviderConfig {
  mode: "blockfrost" | "blockfrost-custom" | "demeter";
  source: string;
  baseUrl: string;
  headers: Record<string, string>;
}

const VALID_PROFILE_RE = /^[a-zA-Z0-9_-]+$/;

const ALLOWED_GET_PREFIXES = new Set([
  "addresses",
  "utxos",
  "blocks",
  "txs",
  "epochs",
  "scripts",
  "assets",
  "accounts",
]);

const ALLOWED_POST_PATHS = new Set([
  "tx/submit",
  "utils/txs/evaluate",
  "utils/txs/evaluate/utxos",
]);

function cleanEnvValue(value: string | undefined): string {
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

export function resolveVercelNetwork(): SupportedNetwork {
  const raw = cleanEnvValue(process.env.CARDANO_NETWORK);
  if (raw === "mainnet" || raw === "preview" || raw === "preprod") {
    return raw;
  }
  return "preprod";
}

/**
 * Resolves only public/allowlisted chain provider env vars on Vercel.
 * Signing keys (such as MNEMONIC) are never accessed or forwarded.
 */
export function resolveVercelUpstream(
  network: SupportedNetwork,
): UpstreamProviderConfig | null {
  const blockfrostProjectId = cleanEnvValue(process.env.BLOCKFROST_PROJECT_ID);
  const demeterKey = cleanEnvValue(process.env.DEMETER_API_KEY);
  const customUrl = (
    (network === "preprod"
      ? cleanEnvValue(process.env.BLOCKFROST_PREPROD_URL)
      : "") || cleanEnvValue(process.env.BLOCKFROST_URL)
  ).replace(/\/+$/, "");

  if (customUrl) {
    const apiKey = blockfrostProjectId || demeterKey;
    return {
      mode: "blockfrost-custom",
      source: "vercel-env",
      baseUrl: customUrl,
      headers: apiKey ? { project_id: apiKey } : {},
    };
  }

  if (blockfrostProjectId) {
    return {
      mode: "blockfrost",
      source: "vercel-env",
      baseUrl: `https://cardano-${network}.blockfrost.io/api/v0`,
      headers: { project_id: blockfrostProjectId },
    };
  }

  if (demeterKey) {
    if (/^(mainnet|preprod|preview)[A-Za-z0-9]{16,}$/.test(demeterKey)) {
      return {
        mode: "blockfrost",
        source: "vercel-env",
        baseUrl: `https://cardano-${network}.blockfrost.io/api/v0`,
        headers: { project_id: demeterKey },
      };
    }
    return {
      mode: "demeter",
      source: "vercel-env",
      baseUrl: `https://${demeterKey}.cardano-${network}.blockfrost-m1.demeter.run/api/v0`,
      headers: {},
    };
  }

  return null;
}

export function findDeploymentsDir(): string | null {
  const candidates = [
    resolve(process.cwd(), "deployments"),
    resolve(process.cwd(), "..", "deployments"),
  ];
  for (const dir of candidates) {
    if (existsSync(dir)) return dir;
  }
  return null;
}

export function listDeploymentProfiles(): string[] {
  const dir = findDeploymentsDir();
  if (!dir) return [];
  const names = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name.slice(0, -".json".length))
    .filter((name) => VALID_PROFILE_RE.test(name));
  return names.sort((a, b) => {
    if (a === "preprod") return -1;
    if (b === "preprod") return 1;
    return a.localeCompare(b);
  });
}

export function readDeploymentManifest(profileName: string): {
  ok: true;
  data: unknown;
} | {
  ok: false;
  status: number;
  error: string;
} {
  const trimmed = profileName.trim();
  if (!VALID_PROFILE_RE.test(trimmed)) {
    return {
      ok: false,
      status: 400,
      error: `Invalid deployment profile name "${profileName}".`,
    };
  }
  const dir = findDeploymentsDir();
  if (!dir) {
    return {
      ok: false,
      status: 404,
      error: "Deployments directory not found.",
    };
  }
  const baseDir = resolve(dir);
  const candidate = resolve(baseDir, `${trimmed}.json`);
  if (!candidate.startsWith(`${baseDir}${sep}`) || !existsSync(candidate)) {
    return {
      ok: false,
      status: 404,
      error: `Deployment manifest "${trimmed}" not found.`,
    };
  }
  return {
    ok: true,
    data: JSON.parse(readFileSync(candidate, "utf8")),
  };
}

export function validateProxyTarget(
  method: string,
  rawSubpath: string,
  rawSearch = "",
):
  | { ok: true; subpath: string }
  | { ok: false; status: number; error: string } {
  if (method !== "GET" && method !== "POST") {
    return {
      ok: false,
      status: 405,
      error: `Method ${method} not allowed on Blockfrost proxy`,
    };
  }

  const normalized = rawSubpath.replace(/^\/+/, "");
  if (
    !normalized ||
    normalized.includes("..") ||
    normalized.includes("\\") ||
    normalized.includes("@") ||
    /^[a-zA-Z]+:\/\//.test(normalized) ||
    /[\x00-\x1f\x7f]/.test(normalized)
  ) {
    return {
      ok: false,
      status: 400,
      error: "Invalid Blockfrost proxy path",
    };
  }

  const segments = normalized.split("/").filter(Boolean);
  if (segments.length === 0) {
    return {
      ok: false,
      status: 400,
      error: "Missing Blockfrost endpoint path",
    };
  }

  const normalizedPath = segments.join("/");
  if (method === "GET") {
    if (!ALLOWED_GET_PREFIXES.has(segments[0]!)) {
      return {
        ok: false,
        status: 403,
        error: `Endpoint GET /${segments[0]} is not allowlisted`,
      };
    }
  } else if (!ALLOWED_POST_PATHS.has(normalizedPath)) {
    return {
      ok: false,
      status: 403,
      error: `Endpoint POST /${normalizedPath} is not allowlisted`,
    };
  }

  const search = rawSearch && !rawSearch.startsWith("?") ? `?${rawSearch}` : rawSearch;
  return { ok: true, subpath: `${normalizedPath}${search}` };
}

export function jsonNoStore(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
