import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { loadFrontendServerConfig } from "./src/server/config.js";
import { createFrontendServer } from "./src/server/proxy.js";

const frontendDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(frontendDir, "..");
const allowNonLoopback = process.argv.includes("--allow-public-host");

let config;
try {
  config = loadFrontendServerConfig({ repoRoot, allowNonLoopback });
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
const server = createFrontendServer({
  config,
  clientDistDir: resolve(frontendDir, "dist", "client"),
  deploymentPath: resolve(repoRoot, "deployments", "preprod.json"),
});

server.listen(config.port, config.host, () => {
  const modeLabel = config.upstream
    ? `${config.upstream.mode} (via ${config.upstream.source})`
    : "unconfigured (add BLOCKFROST_PROJECT_ID or DEMETER_API_KEY to frontend/.env.local)";
  console.log(`OuroGrants frontend listening on http://${config.host}:${config.port}`);
  console.log(`  network:  ${config.network}`);
  console.log(`  provider: ${modeLabel}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
