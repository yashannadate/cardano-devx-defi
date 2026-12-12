import { useEffect, useState } from "react";

interface HealthResponse {
  ok: boolean;
  configured: boolean;
  network: string;
  providerMode: string;
  source: string | null;
  message: string | null;
}

interface DeploymentManifest {
  network: string;
  scriptAddresses: {
    settings: string;
    wallet: string;
    vesting: string;
    referenceScriptStore: string;
  };
  policyIds: {
    settings: string;
    smartWallet: string;
  };
  walletNftUnit: string;
}

interface LatestBlock {
  height?: number;
  slot?: number;
  epoch?: number;
  hash?: string;
  time?: number;
}

export function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [deployment, setDeployment] = useState<DeploymentManifest | null>(null);
  const [latestBlock, setLatestBlock] = useState<LatestBlock | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const [healthRes, depRes] = await Promise.all([
          fetch("/api/health"),
          fetch("/api/deployment"),
        ]);
        const healthJson = (await healthRes.json()) as HealthResponse;
        if (active) setHealth(healthJson);

        if (depRes.ok) {
          const depJson = (await depRes.json()) as DeploymentManifest;
          if (active) setDeployment(depJson);
        }

        if (healthJson.configured) {
          const blockRes = await fetch("/api/blockfrost/blocks/latest");
          if (!blockRes.ok) {
            throw new Error(`Chain proxy returned HTTP ${blockRes.status}`);
          }
          const blockJson = (await blockRes.json()) as LatestBlock;
          if (active) setLatestBlock(blockJson);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load status");
        }
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="page">
      <header className="hero">
        <div>
          <p className="eyebrow">OuroGrants • OuroLabs</p>
          <h1>Cardano Preprod Treasury &amp; Vesting</h1>
        </div>
        <span className={`badge ${health?.configured ? "ok" : "warn"}`}>
          {health
            ? `${health.network} • ${health.providerMode}`
            : "connecting..."}
        </span>
      </header>

      {error && <section className="card error-box">{error}</section>}
      {health && !health.configured && health.message && (
        <section className="card warn-box">{health.message}</section>
      )}

      <section className="grid">
        <article className="card">
          <h2>Chain Proxy Status</h2>
          <dl>
            <dt>Network</dt>
            <dd>{health?.network ?? "—"}</dd>
            <dt>Config Source</dt>
            <dd>{health?.source ?? "none"}</dd>
            <dt>Latest Block Height</dt>
            <dd>{latestBlock?.height ?? "—"}</dd>
            <dt>Latest Slot</dt>
            <dd>{latestBlock?.slot ?? "—"}</dd>
            <dt>Epoch</dt>
            <dd>{latestBlock?.epoch ?? "—"}</dd>
          </dl>
        </article>

        <article className="card">
          <h2>Deployed Preprod Manifest</h2>
          <dl>
            <dt>Treasury (Smart Wallet)</dt>
            <dd className="mono">{deployment?.scriptAddresses.wallet ?? "—"}</dd>
            <dt>Settings</dt>
            <dd className="mono">{deployment?.scriptAddresses.settings ?? "—"}</dd>
            <dt>Linear Vesting</dt>
            <dd className="mono">{deployment?.scriptAddresses.vesting ?? "—"}</dd>
            <dt>Reference Store</dt>
            <dd className="mono">
              {deployment?.scriptAddresses.referenceScriptStore ?? "—"}
            </dd>
          </dl>
        </article>
      </section>
    </main>
  );
}
