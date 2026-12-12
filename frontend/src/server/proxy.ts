import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { basename, dirname, extname, resolve, sep } from "node:path";

import { type FrontendServerConfig } from "./config.js";

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
};

export type FetchLike = (
  input: string | URL,
  init?: RequestInit,
) => Promise<Response>;

export interface FrontendServerOptions {
  config: FrontendServerConfig;
  clientDistDir: string;
  deploymentPath: string;
  deploymentsDir?: string;
  fetchImpl?: FetchLike;
}

const VALID_DEPLOYMENT_PROFILE_RE = /^[a-zA-Z0-9_-]+$/;

export function listDeploymentProfiles(deploymentsDir: string): string[] {
  if (!existsSync(deploymentsDir)) {
    return [];
  }
  const names = readdirSync(deploymentsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name.slice(0, -".json".length))
    .filter((name) => VALID_DEPLOYMENT_PROFILE_RE.test(name));
  return names.sort((a, b) => {
    if (a === "preprod") return -1;
    if (b === "preprod") return 1;
    return a.localeCompare(b);
  });
}

export function resolveDeploymentProfileFile(deploymentsDir: string, profileName: string): string {
  const trimmed = profileName.trim();
  if (!VALID_DEPLOYMENT_PROFILE_RE.test(trimmed)) {
    throw new Error(
      `Invalid deployment profile name "${profileName}". Use only letters, numbers, hyphens, and underscores.`,
    );
  }
  const baseDir = resolve(deploymentsDir);
  const candidate = resolve(baseDir, `${trimmed}.json`);
  if (!candidate.startsWith(`${baseDir}${sep}`)) {
    throw new Error(`Deployment profile "${profileName}" resolves outside deployments directory.`);
  }
  return candidate;
}

function sendJson(
  res: ServerResponse,
  status: number,
  payload: unknown,
): void {
  const body = Buffer.from(JSON.stringify(payload));
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.byteLength,
    "Cache-Control": "no-store",
  });
  res.end(body);
}

async function readRequestBody(
  req: IncomingMessage,
  maxBytes = 1024 * 1024,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > maxBytes) {
      throw new Error("Request body exceeds limit");
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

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

export type ProxyValidationResult =
  | { ok: true; subpath: string }
  | { ok: false; status: number; error: string };

export function sanitizeProxyPath(rawSubpath: string): string | null {
  const normalized = rawSubpath.replace(/^\/+/, "");
  if (!normalized) return null;
  if (
    normalized.includes("..") ||
    normalized.includes("\\") ||
    normalized.includes("@") ||
    /^[a-zA-Z]+:\/\//.test(normalized) ||
    /[\x00-\x1f\x7f]/.test(normalized)
  ) {
    return null;
  }
  return normalized;
}

export function validateProxyTarget(
  method: string,
  rawSubpath: string,
  rawSearch = "",
): ProxyValidationResult {
  if (method !== "GET" && method !== "POST") {
    return {
      ok: false,
      status: 405,
      error: `Method ${method} not allowed on Blockfrost proxy`,
    };
  }

  const cleanPath = sanitizeProxyPath(rawSubpath);
  const cleanSearch = rawSearch ? sanitizeProxyPath("?" + rawSearch.replace(/^\?/, "")) : "";
  if (!cleanPath || (rawSearch && !cleanSearch)) {
    return { ok: false, status: 400, error: "Invalid proxy path" };
  }

  const normalizedPath = cleanPath.replace(/\/+$/, "");
  if (method === "GET") {
    const firstSegment = normalizedPath.split("/")[0] ?? "";
    if (!ALLOWED_GET_PREFIXES.has(firstSegment)) {
      return {
        ok: false,
        status: 403,
        error: `GET path "${normalizedPath}" is not allowlisted`,
      };
    }
    return { ok: true, subpath: normalizedPath + rawSearch };
  }

  if (rawSearch || !ALLOWED_POST_PATHS.has(normalizedPath)) {
    return {
      ok: false,
      status: 403,
      error: `POST path "${normalizedPath}" is not allowlisted`,
    };
  }
  return { ok: true, subpath: normalizedPath };
}

function resolveStaticAsset(
  distDir: string,
  pathname: string,
): string | null {
  const baseDir = resolve(distDir);
  if (!existsSync(baseDir)) return null;

  const cleanRel = decodeURIComponent(pathname).replace(/^\/+/, "");
  const target = cleanRel ? resolve(baseDir, cleanRel) : resolve(baseDir, "index.html");
  if (target !== baseDir && !target.startsWith(baseDir + sep)) {
    return null;
  }
  if (existsSync(target) && statSync(target).isFile()) {
    return target;
  }
  const indexHtml = resolve(baseDir, "index.html");
  if (!extname(cleanRel) && existsSync(indexHtml) && statSync(indexHtml).isFile()) {
    return indexHtml;
  }
  return null;
}

export function createFrontendServer(opts: FrontendServerOptions): Server {
  const fetchImpl = opts.fetchImpl ?? fetch;

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const method = (req.method ?? "GET").toUpperCase();

      if (url.pathname === "/api/health" && method === "GET") {
        sendJson(res, 200, {
          ok: Boolean(opts.config.upstream),
          configured: Boolean(opts.config.upstream),
          network: opts.config.network,
          providerMode: opts.config.upstream?.mode ?? "unconfigured",
          source: opts.config.upstream?.source ?? null,
          message: opts.config.missingMessage ?? null,
        });
        return;
      }

      if (url.pathname === "/api/deployments" && method === "GET") {
        const deploymentsDir = opts.deploymentsDir ?? dirname(opts.deploymentPath);
        const profiles = listDeploymentProfiles(deploymentsDir);
        const defaultName = existsSync(opts.deploymentPath)
          ? basename(opts.deploymentPath, ".json")
          : (profiles.includes("preprod") ? "preprod" : (profiles[0] ?? "preprod"));
        sendJson(res, 200, {
          profiles,
          defaultProfile: VALID_DEPLOYMENT_PROFILE_RE.test(defaultName) ? defaultName : "preprod",
        });
        return;
      }

      if (url.pathname === "/api/deployment" && method === "GET") {
        const deploymentsDir = opts.deploymentsDir ?? dirname(opts.deploymentPath);
        const requestedProfile = url.searchParams.get("profile");
        let targetPath = opts.deploymentPath;
        let displayPath = "deployments/preprod.json";
        if (requestedProfile !== null) {
          try {
            targetPath = resolveDeploymentProfileFile(deploymentsDir, requestedProfile);
            displayPath = `deployments/${requestedProfile.trim()}.json`;
          } catch (err) {
            sendJson(res, 400, {
              error: err instanceof Error ? err.message : String(err),
            });
            return;
          }
        }
        if (!existsSync(targetPath)) {
          sendJson(res, 404, {
            error: "Deployment manifest not found",
            path: displayPath,
          });
          return;
        }
        const manifest = JSON.parse(readFileSync(targetPath, "utf8"));
        sendJson(res, 200, manifest);
        return;
      }

      if (url.pathname === "/api/blockfrost" || url.pathname.startsWith("/api/blockfrost/")) {
        const validation = validateProxyTarget(
          method,
          url.pathname.slice("/api/blockfrost".length),
          url.search,
        );
        if (!validation.ok) {
          sendJson(res, validation.status, { error: validation.error });
          return;
        }
        if (!opts.config.upstream) {
          sendJson(res, 503, {
            error: "Provider not configured",
            message: opts.config.missingMessage,
          });
          return;
        }

        const targetUrl = `${opts.config.upstream.baseUrl}/${validation.subpath}`;
        const forwardHeaders: Record<string, string> = {
          ...opts.config.upstream.headers,
        };
        const contentType = req.headers["content-type"];
        if (typeof contentType === "string" && contentType.trim()) {
          forwardHeaders["Content-Type"] = contentType;
        } else if (method === "POST") {
          forwardHeaders["Content-Type"] = "application/json";
        }

        const bodyBuffer =
          method === "POST" ? await readRequestBody(req) : undefined;

        let upstreamRes: Response;
        try {
          upstreamRes = await fetchImpl(targetUrl, {
            method,
            headers: forwardHeaders,
            body: bodyBuffer ? new Uint8Array(bodyBuffer) : undefined,
            signal: AbortSignal.timeout(30_000),
          });
        } catch (err) {
          const name = err instanceof Error ? err.name : "FetchError";
          sendJson(res, 502, {
            error: "Upstream provider request failed",
            detail: name,
          });
          return;
        }

        const responseBuf = Buffer.from(await upstreamRes.arrayBuffer());
        const responseContentType =
          upstreamRes.headers.get("content-type") ?? "application/json; charset=utf-8";
        res.writeHead(upstreamRes.status, {
          "Content-Type": responseContentType,
          "Content-Length": responseBuf.byteLength,
          "Cache-Control": "no-store",
        });
        res.end(responseBuf);
        return;
      }

      if (url.pathname.startsWith("/api/")) {
        sendJson(res, 404, { error: "API route not found" });
        return;
      }

      if (method !== "GET" && method !== "HEAD") {
        sendJson(res, 405, { error: `Method ${method} not allowed` });
        return;
      }

      const filePath = resolveStaticAsset(opts.clientDistDir, url.pathname);
      if (!filePath) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Frontend client bundle not found. Run `npm run build` in frontend/.");
        return;
      }

      const content = readFileSync(filePath);
      const mime = MIME_TYPES[extname(filePath)] ?? "application/octet-stream";
      res.writeHead(200, {
        "Content-Type": mime,
        "Content-Length": content.byteLength,
      });
      res.end(method === "HEAD" ? undefined : content);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Internal server error";
      sendJson(res, 500, { error: msg });
    }
  });
}
