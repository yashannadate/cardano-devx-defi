import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { loadFrontendServerConfig, parseAllowlistedEnvText } from "./config.js";
import { createFrontendServer, sanitizeProxyPath } from "./proxy.js";

const tempDirs: string[] = [];

function makeTempRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "ourogrants-fe-"));
  tempDirs.push(dir);
  mkdirSync(join(dir, "frontend", "dist", "client"), { recursive: true });
  mkdirSync(join(dir, "off-chain"), { recursive: true });
  mkdirSync(join(dir, "deployments"), { recursive: true });
  writeFileSync(join(dir, "frontend", "dist", "client", "index.html"), "<html>ok</html>");
  writeFileSync(
    join(dir, "deployments", "preprod.json"),
    JSON.stringify({ network: "preprod", locker: { hash: "abcd" } }),
  );
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("frontend provider config and proxy", () => {
  it("ignores MNEMONIC and non-allowlisted keys when parsing env files", () => {
    const parsed = parseAllowlistedEnvText(`
CARDANO_NETWORK=preprod
MNEMONIC="word1 word2 word3 secret"
PRIVATE_SIGNING_KEY=deadbeef
BLOCKFROST_PROJECT_ID=preprodTestKey1234567890
`);
    expect(parsed).toEqual({
      CARDANO_NETWORK: "preprod",
      BLOCKFROST_PROJECT_ID: "preprodTestKey1234567890",
    });
    expect("MNEMONIC" in parsed).toBe(false);
    expect("PRIVATE_SIGNING_KEY" in parsed).toBe(false);
  });

  it("prioritizes process env > frontend/.env.local > off-chain/.env.local without mixing sources", () => {
    const repo = makeTempRepo();
    writeFileSync(join(repo, ".env"), "CARDANO_NETWORK=preprod\nINDEXER_URL=\n");
    writeFileSync(
      join(repo, "off-chain", ".env.local"),
      [
        "DEMETER_API_KEY=<customKeyOnlyInOffChain>",
        "BLOCKFROST_PREPROD_URL=<https://custom.offchain.example/api/v0>",
        'MNEMONIC="never read this mnemonic"',
      ].join("\n"),
    );

    // 1. Falls back cleanly to off-chain/.env.local when frontend/.env.local absent
    const fromOffChain = loadFrontendServerConfig({
      repoRoot: repo,
      processEnv: {},
    });
    expect(fromOffChain.network).toBe("preprod");
    expect(fromOffChain.upstream?.source).toBe("off-chain/.env.local");
    expect(fromOffChain.upstream?.baseUrl).toBe(
      "https://custom.offchain.example/api/v0",
    );
    expect(fromOffChain.upstream?.headers.project_id).toBe(
      "customKeyOnlyInOffChain",
    );

    // 2. frontend/.env.local BLOCKFROST_PROJECT_ID does NOT inherit off-chain's custom URL
    writeFileSync(
      join(repo, "frontend", ".env.local"),
      "BLOCKFROST_PROJECT_ID=preprodJudgeKey1234567890abcd\n",
    );
    const fromFrontend = loadFrontendServerConfig({
      repoRoot: repo,
      processEnv: {},
    });
    expect(fromFrontend.upstream?.source).toBe("frontend/.env.local");
    expect(fromFrontend.upstream?.baseUrl).toBe(
      "https://cardano-preprod.blockfrost.io/api/v0",
    );
    expect(fromFrontend.upstream?.headers.project_id).toBe(
      "preprodJudgeKey1234567890abcd",
    );

    // 3. process.env wins over both .env.local files
    const fromEnv = loadFrontendServerConfig({
      repoRoot: repo,
      processEnv: { DEMETER_API_KEY: "dmtr_override_123" },
    });
    expect(fromEnv.upstream?.source).toBe("environment");
    expect(fromEnv.upstream?.mode).toBe("demeter");
    expect(fromEnv.upstream?.baseUrl).toContain("dmtr_override_123");
  });

  it("rejects unsafe proxy paths", () => {
    expect(sanitizeProxyPath("/blocks/latest")).toBe("blocks/latest");
    expect(sanitizeProxyPath("../etc/passwd")).toBeNull();
    expect(sanitizeProxyPath("https://evil.com/blocks")).toBeNull();
    expect(sanitizeProxyPath("foo@evil.com")).toBeNull();
  });

  it("serves health, deployment manifest, and proxies GET/POST with server-side project_id", async () => {
    const repo = makeTempRepo();
    writeFileSync(
      join(repo, "frontend", ".env.local"),
      "BLOCKFROST_PROJECT_ID=preprodJudgeSecretKey123456\n",
    );
    const config = loadFrontendServerConfig({ repoRoot: repo, processEnv: {} });

    const seenCalls: Array<{
      url: string;
      method: string;
      projectId: string | null;
      contentType: string | null;
      bodyBytes: number;
    }> = [];

    const server = createFrontendServer({
      config: { ...config, port: 0 },
      clientDistDir: join(repo, "frontend", "dist", "client"),
      deploymentPath: join(repo, "deployments", "preprod.json"),
      fetchImpl: async (input, init) => {
        const headers = new Headers(init?.headers);
        const body = init?.body ? (init.body as Uint8Array) : new Uint8Array();
        seenCalls.push({
          url: String(input),
          method: init?.method ?? "GET",
          projectId: headers.get("project_id"),
          contentType: headers.get("Content-Type"),
          bodyBytes: body.byteLength,
        });
        return new Response(JSON.stringify({ height: 5517020, slot: 141320000 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });

    await new Promise<void>((resolveListen) =>
      server.listen(0, "127.0.0.1", () => resolveListen()),
    );
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;

    try {
      const healthRes = await fetch(`${base}/api/health`);
      const healthJson = (await healthRes.json()) as Record<string, unknown>;
      expect(healthJson).toEqual({
        ok: true,
        configured: true,
        network: "preprod",
        providerMode: "blockfrost",
        source: "frontend/.env.local",
        message: null,
      });
      expect(JSON.stringify(healthJson)).not.toContain("preprodJudgeSecretKey");

      const depRes = await fetch(`${base}/api/deployment`);
      expect(depRes.status).toBe(200);
      expect(await depRes.json()).toEqual({
        network: "preprod",
        locker: { hash: "abcd" },
      });

      const blockRes = await fetch(`${base}/api/blockfrost/blocks/latest`);
      expect(blockRes.status).toBe(200);
      expect(await blockRes.json()).toEqual({ height: 5517020, slot: 141320000 });

      const cborPayload = new Uint8Array([0x84, 0xa1, 0x00, 0x80]);
      const submitRes = await fetch(`${base}/api/blockfrost/tx/submit`, {
        method: "POST",
        headers: { "content-type": "application/cbor" },
        body: cborPayload,
      });
      expect(submitRes.status).toBe(200);

      expect(seenCalls).toHaveLength(2);
      expect(seenCalls[0]).toEqual({
        url: "https://cardano-preprod.blockfrost.io/api/v0/blocks/latest",
        method: "GET",
        projectId: "preprodJudgeSecretKey123456",
        contentType: null,
        bodyBytes: 0,
      });
      expect(seenCalls[1]).toEqual({
        url: "https://cardano-preprod.blockfrost.io/api/v0/tx/submit",
        method: "POST",
        projectId: "preprodJudgeSecretKey123456",
        contentType: "application/cbor",
        bodyBytes: 4,
      });
    } finally {
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
    }
  });
});
