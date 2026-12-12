import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { serializePlutusScript } from "@meshsdk/core";
import { afterEach, describe, expect, it } from "vitest";

import {
  decodeLiveSettingsConfigFromUtxo,
  decodeLiveWalletDatumFromUtxo,
  loadDeploymentProfileManifest,
  loadPreprodManifest,
  parseAdaToLovelace,
  parseDurationMinutesToMs,
  parseReleaseCliArgs,
  RELEASE_CLI_GRACE_MS,
  resolveDeploymentProfilePath,
  validatePreprodBeneficiaryAddress,
} from "./release.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

const KEY_ADDR =
  "addr_test1qrz6mrg3f7uh5w4mmn5sy5v4059kzuy5gxad5x07lhjvmxfmn7e4mhv2xcc7fvjzmfenjzpwzkqqh0aveum9zt9shyjqw5lpx6";
const SCRIPT_ADDR =
  "addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq";
const MAINNET_KEY_ADDR =
  "addr1vyx9q9j4lzv2x86e0xwz553g4g5q2q6c30z26v9v4j23l7q9y2xkw";

describe("just release CLI validation and manifest state helpers", () => {
  it("parses valid Preprod key beneficiary, ADA decimals, duration, and --yes flag", () => {
    const parsed = parseReleaseCliArgs([KEY_ADDR, "5.25", "30", "--yes"]);
    expect(parsed.beneficiaryAddress).toBe(KEY_ADDR);
    expect(parsed.amountLovelace).toBe(5_250_000n);
    expect(parsed.durationMs).toBe(30 * 60_000);
    expect(parsed.yes).toBe(true);
    expect(RELEASE_CLI_GRACE_MS).toBe(60 * 60_000);

    const noYes = parseReleaseCliArgs([KEY_ADDR, "2", "5"]);
    expect(noYes.yes).toBe(false);
    expect(parseAdaToLovelace("0.5")).toBe(500_000n);
    expect(parseDurationMinutesToMs("1.5")).toBe(90_000);
  });

  it("refuses script-address beneficiaries and non-preprod addresses", () => {
    expect(() => validatePreprodBeneficiaryAddress(SCRIPT_ADDR)).toThrow(
      /script-address beneficiary/i,
    );

    // Base script-payment address with stake key credential must also be refused
    const baseScriptAddr = serializePlutusScript(
      { code: "46010000220001", version: "V3" },
      "72b10ab9e240edb7b6f5e031d724c713e6b91319a8739a9f86cad5b0",
      0,
    ).address;
    expect(() => validatePreprodBeneficiaryAddress(baseScriptAddr)).toThrow(
      /script-address beneficiary/i,
    );

    expect(() => validatePreprodBeneficiaryAddress(MAINNET_KEY_ADDR)).toThrow(
      /addr_test1/i,
    );
    expect(() =>
      parseReleaseCliArgs([SCRIPT_ADDR, "5", "10", "--yes"]),
    ).toThrow(/script-address beneficiary/i);
  });

  it("refuses invalid amounts, durations, and non-preprod manifests", () => {
    expect(() => parseAdaToLovelace("0")).toThrow(/positive/);
    expect(() => parseAdaToLovelace("-5")).toThrow(/Invalid ADA/);
    expect(() => parseAdaToLovelace("1.1234567")).toThrow(/6 decimal/);
    expect(() => parseDurationMinutesToMs("0")).toThrow(/positive/);

    const dir = mkdtempSync(join(tmpdir(), "og-rel-"));
    tempDirs.push(dir);
    const badManifest = join(dir, "preview.json");
    writeFileSync(
      badManifest,
      JSON.stringify({ network: "preview", networkId: 0 }),
    );
    expect(() => loadPreprodManifest(badManifest)).toThrow(/expected preprod/i);
  });

  it("decodes live Preprod SettingsDatum and WalletDatum CBOR from chain UTxOs", () => {
    const settingsHex =
      "d8799fd8799f9f581ce17e69ff281a734f5f99791c5b674c9f497321e0c19ac658450260cf581c5354249ffa84a4d501a8cd66fa7b721ba450775f068e08b9c51c91e6581c59fd23290a24bf06cdc63c9181133747661419d73d75ed2a4701f0ebff02ffd87a80d87a80ff";
    const walletHex =
      "d8799fa2581c592127e94e495624a47f1ecca30cb689c5b1a92a3b75342b6236d969d8799f1b000001a265d530001a004c4b40ff581c97f91384bfbcebb39893c61ced0b5f20bb0a27f67723abad8ddd354200a0ff";

    const manifest = loadPreprodManifest(
      resolve("..", "deployments", "preprod.json"),
    );
    const config = decodeLiveSettingsConfigFromUtxo({
      input: { txHash: "a".repeat(64), outputIndex: 0 },
      output: {
        address: manifest.scriptAddresses.settings,
        amount: [{ unit: "lovelace", quantity: "2000000" }],
        plutusData: settingsHex,
      },
    });
    expect(config).toEqual(manifest.parameters.walletConfig);

    const { periodState, walletDatum } = decodeLiveWalletDatumFromUtxo(
      {
        input: { txHash: "b".repeat(64), outputIndex: 1 },
        output: {
          address: manifest.scriptAddresses.wallet,
          amount: [{ unit: "lovelace", quantity: "12000000" }],
          plutusData: walletHex,
        },
      },
      manifest.scriptHashes.periodLimit,
      manifest.scriptHashes.streamGuard,
    );
    expect(periodState).toEqual({
      period: 1_797_004_800_000,
      accSpend: 5_000_000,
    });
    expect(walletDatum.spenders.map((s) => s.scriptHash)).toEqual([
      manifest.scriptHashes.periodLimit,
      manifest.scriptHashes.streamGuard,
    ]);
  });

  it("parses optional --profile and public accounting metadata CLI flags", () => {
    const parsed = parseReleaseCliArgs([
      KEY_ADDR,
      "10",
      "120",
      "--profile",
      "staging-demo",
      "--program=Ecosystem Grants 2026",
      "--category",
      "Developer Tooling",
      "--memo",
      "Milestone 1 delivery",
      "--evidence-hash=sha256:abc123",
      "--yes",
    ]);

    expect(parsed.profile).toBe("staging-demo");
    expect(parsed.yes).toBe(true);
    expect(parsed.accountingMetadata).toEqual({
      program: "Ecosystem Grants 2026",
      category: "Developer Tooling",
      memo: "Milestone 1 delivery",
      evidenceHash: "sha256:abc123",
    });

    const plain = parseReleaseCliArgs([KEY_ADDR, "5", "60"]);
    expect(plain.profile).toBeUndefined();
    expect(plain.accountingMetadata).toBeUndefined();
  });

  it("loads named deployment profile manifests and rejects path traversal names", () => {
    const dir = mkdtempSync(join(tmpdir(), "og-prof-"));
    tempDirs.push(dir);
    const validManifest = JSON.parse(
      JSON.stringify(loadPreprodManifest(resolve("..", "deployments", "preprod.json"))),
    );
    writeFileSync(join(dir, "preprod.json"), JSON.stringify(validManifest));
    writeFileSync(
      join(dir, "grants-pilot.json"),
      JSON.stringify({ ...validManifest, profile: "grants-pilot" }),
    );

    expect(resolveDeploymentProfilePath(dir, "grants-pilot")).toBe(
      resolve(dir, "grants-pilot.json"),
    );
    const loaded = loadDeploymentProfileManifest(dir, "grants-pilot");
    expect(loaded.network).toBe("preprod");

    expect(() => resolveDeploymentProfilePath(dir, "../secrets")).toThrow(
      /invalid deployment profile/i,
    );
    expect(() => resolveDeploymentProfilePath(dir, "a/b")).toThrow(
      /invalid deployment profile/i,
    );
    expect(() => parseReleaseCliArgs([KEY_ADDR, "5", "60", "--profile", "../bad"])).toThrow(
      /invalid deployment profile/i,
    );
  });
});
