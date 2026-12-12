import { useCallback, useEffect, useState } from "react";

import {
  cardanoscanAddressUrl,
  cardanoscanTxUrl,
  type DeploymentManifest,
  fetchReadOnlyDashboardState,
  formatAda,
  formatChainUtc,
  formatDurationMs,
  type ReadOnlyDashboardState,
  shortenHash,
} from "./lib/ourogrants-data.js";

interface HealthResponse {
  ok: boolean;
  configured: boolean;
  network: string;
  providerMode: string;
  source: string | null;
  message: string | null;
}

const POLL_INTERVAL_MS = 15_000;

export function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [manifest, setManifest] = useState<DeploymentManifest | null>(null);
  const [dashboard, setDashboard] = useState<ReadOnlyDashboardState | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedText, setCopiedText] = useState<string | null>(null);

  const loadAll = useCallback(async (isBackground = false) => {
    if (isBackground) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    try {
      const [healthRes, depRes] = await Promise.all([
        fetch("/api/health"),
        fetch("/api/deployment"),
      ]);
      const healthJson = (await healthRes.json()) as HealthResponse;
      setHealth(healthJson);

      if (!depRes.ok) {
        throw new Error(
          `Deployment manifest missing (${depRes.status}). Ensure deployments/preprod.json exists.`,
        );
      }
      const depJson = (await depRes.json()) as DeploymentManifest;
      setManifest(depJson);

      if (!healthJson.configured) {
        setError(null);
        return;
      }

      const state = await fetchReadOnlyDashboardState(depJson);
      setDashboard(state);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load chain data",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadAll(false);
    const timer = window.setInterval(() => {
      void loadAll(true);
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [loadAll]);

  async function handleCopy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedText(label);
      window.setTimeout(() => setCopiedText(null), 1500);
    } catch {
      // Ignore clipboard unavailability
    }
  }

  const network = manifest?.network ?? health?.network ?? "preprod";
  const members =
    dashboard?.treasury.settingsConfig?.members ??
    manifest?.parameters.walletConfig.members ??
    [];
  const threshold =
    dashboard?.treasury.settingsConfig?.threshold ??
    manifest?.parameters.walletConfig.threshold ??
    2;

  return (
    <main className="page">
      <header className="hero">
        <div>
          <p className="eyebrow">OuroGrants • OuroLabs Treasury &amp; Vesting</p>
          <h1>Autonomous Grant Treasury Dashboard</h1>
        </div>
        <div className="hero-actions">
          <span className={`badge ${health?.configured ? "ok" : "warn"}`}>
            {health
              ? `${network} • ${health.providerMode}`
              : "connecting..."}
          </span>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void loadAll(true)}
            disabled={loading || refreshing}
          >
            {refreshing ? "Refreshing..." : "Refresh Chain"}
          </button>
        </div>
      </header>

      <section className="chain-bar card">
        <div className="chain-bar-left">
          <span className="pill">Chain Clock (blocks/latest)</span>
          <strong>
            {dashboard
              ? formatChainUtc(dashboard.chainTip.timeMs)
              : loading
                ? "Syncing chain tip..."
                : "Unavailable"}
          </strong>
        </div>
        <div className="chain-bar-meta">
          <span>
            Block: <strong>{dashboard?.chainTip.height ?? "—"}</strong>
          </span>
          <span>
            Slot: <strong>{dashboard?.chainTip.slot ?? "—"}</strong>
          </span>
          <span>
            Epoch: <strong>{dashboard?.chainTip.epoch ?? "—"}</strong>
          </span>
          <span className="muted">Auto-poll 15s (never browser clock)</span>
        </div>
      </section>

      {health && !health.configured && health.message && (
        <section className="card warn-box">
          <strong>Provider Key Required:</strong> {health.message}
        </section>
      )}

      {error && (
        <section className="card error-box">
          <div>
            <strong>Chain Query Error:</strong> {error}
          </div>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void loadAll(false)}
          >
            Retry
          </button>
        </section>
      )}

      {/* Top KPI Cards */}
      <section className="kpi-grid">
        <article className="card">
          <h2>Treasury Balance</h2>
          <div className="kpi-value">
            {dashboard
              ? formatAda(dashboard.treasury.lovelace)
              : loading
                ? "Loading..."
                : "—"}
          </div>
          <dl className="compact-dl">
            <dt>Smart Wallet UTxO</dt>
            <dd className="mono">
              {dashboard?.treasury.utxoRef
                ? shortenHash(dashboard.treasury.utxoRef, 12, 8)
                : "Not found on chain"}
            </dd>
            <dt>WALLET NFT</dt>
            <dd>
              {dashboard
                ? dashboard.treasury.hasWalletNft
                  ? "Verified (qty 1)"
                  : "Missing NFT"
                : "—"}
            </dd>
            <dt>Non-ADA Assets</dt>
            <dd>
              {dashboard
                ? dashboard.treasury.otherAssets.length === 0
                  ? "ADA only"
                  : `${dashboard.treasury.otherAssets.length} token(s)`
                : "—"}
            </dd>
          </dl>
        </article>

        <article className="card">
          <h2>Period Usage</h2>
          <div className="kpi-value">
            {dashboard
              ? `${formatAda(dashboard.periodUsage.activeSpentLovelace)} / ${formatAda(dashboard.periodUsage.maxSpendLovelace, 0)}`
              : loading
                ? "Loading..."
                : manifest
                  ? `0.00 / ${formatAda(BigInt(manifest.parameters.periodLimit.maxSpendLovelace), 0)}`
                  : "—"}
          </div>
          <div className="progress-track" aria-label="Period budget usage">
            <div
              className="progress-fill"
              style={{
                width: `${dashboard?.periodUsage.utilizationPercent ?? 0}%`,
              }}
            />
          </div>
          <dl className="compact-dl">
            <dt>Remaining This Window</dt>
            <dd>
              {dashboard
                ? formatAda(dashboard.periodUsage.activeRemainingLovelace)
                : "—"}
            </dd>
            <dt>Active Window ({formatDurationMs(manifest?.parameters.periodLimit.intervalMs ?? 3_600_000)})</dt>
            <dd className="small">
              {dashboard
                ? `${formatChainUtc(dashboard.periodUsage.activePeriodStartMs)} → ${formatChainUtc(dashboard.periodUsage.activePeriodEndMs)}`
                : "—"}
            </dd>
            <dt>On-Chain Period Datum</dt>
            <dd className="small">
              {dashboard?.periodUsage.storedPeriodEndMs
                ? dashboard.periodUsage.rolledOverSinceLastSpend
                  ? `Rolled over (prev spent ${formatAda(dashboard.periodUsage.storedAccSpendLovelace)})`
                  : `Active (${formatAda(dashboard.periodUsage.storedAccSpendLovelace)} recorded)`
                : "No spend recorded yet"}
            </dd>
          </dl>
        </article>

        <article className="card">
          <h2>Guard &amp; Multisig Parameters</h2>
          <dl className="compact-dl">
            <dt>Max Release / Stream (stream_guard)</dt>
            <dd>
              {manifest
                ? formatAda(BigInt(manifest.parameters.streamGuard.maxReleaseLovelace))
                : "—"}
            </dd>
            <dt>Min Vesting Duration / Min Grace</dt>
            <dd>
              {manifest
                ? `${formatDurationMs(manifest.parameters.streamGuard.minDurationMs)} duration · ${formatDurationMs(manifest.parameters.streamGuard.minGraceMs)} grace`
                : "—"}
            </dd>
            <dt>Period Cap (lovelace_spending_period_limit)</dt>
            <dd>
              {manifest
                ? `${formatAda(BigInt(manifest.parameters.periodLimit.maxSpendLovelace))} per ${formatDurationMs(manifest.parameters.periodLimit.intervalMs)}`
                : "—"}
            </dd>
            <dt>Smart Wallet Threshold</dt>
            <dd>
              {threshold} of {members.length} signers
            </dd>
            <dt>Configured Locker</dt>
            <dd className="mono">
              {manifest ? shortenHash(manifest.locker.hash, 12, 8) : "—"}
            </dd>
          </dl>
        </article>
      </section>

      {/* Active Vesting Streams & Live Chain-Time Ticker */}
      <section className="card section-spacer">
        <div className="section-header">
          <div>
            <h2>Active Vesting Streams (Live Chain-Time Ticker)</h2>
            <p className="muted small">
              UTxOs at{" "}
              <span className="mono">
                {manifest ? shortenHash(manifest.scriptAddresses.vesting, 14, 8) : "vesting"}
              </span>{" "}
              whose inline <code>VestingDatum.locker</code> matches{" "}
              <span className="mono">
                {manifest ? shortenHash(manifest.locker.hash, 10, 6) : "manifest"}
              </span>
              {dashboard && dashboard.ignoredVestingUtxoCount > 0
                ? ` (${dashboard.ignoredVestingUtxoCount} unrelated shared-contract UTxO(s) filtered out)`
                : ""}
              .
            </p>
          </div>
          {dashboard && (
            <div className="pill-row">
              <span className="pill">
                {dashboard.streamTotals.verifiedCount} verified ·{" "}
                {formatAda(dashboard.streamTotals.verifiedLockedLovelace)} locked ·{" "}
                {formatAda(dashboard.streamTotals.verifiedVestedLovelace)} vested
              </span>
              {dashboard.streamTotals.unverifiedCount > 0 && (
                <span className="pill pill-unverified">
                  {dashboard.streamTotals.unverifiedCount} unverified (excluded from totals)
                </span>
              )}
            </div>
          )}
        </div>

        {loading && !dashboard ? (
          <p className="muted">Querying linear_vesting UTxOs from Preprod...</p>
        ) : !health?.configured ? (
          <div className="empty-state">
            Configure a Preprod provider key in <code>frontend/.env.local</code>{" "}
            to query active vesting streams.
          </div>
        ) : dashboard && dashboard.streams.length === 0 ? (
          <div className="empty-state">
            <strong>No active streams currently locked</strong> for locker{" "}
            <span className="mono">
              {manifest ? shortenHash(manifest.locker.hash, 10, 6) : ""}
            </span>
            . Previously settled streams are listed in the Activity Timeline
            below.
          </div>
        ) : dashboard ? (
          <div className="stream-list">
            {dashboard.streams.map((stream) => (
              <div
                className={`stream-card ${stream.verified ? "" : "stream-unverified"}`}
                key={stream.outRef}
              >
                <div className="stream-top">
                  <div>
                    <a
                      href={cardanoscanTxUrl(network, stream.txHash)}
                      target="_blank"
                      rel="noreferrer"
                      className="mono link"
                    >
                      {shortenHash(stream.txHash, 12, 8)}#{stream.outputIndex}
                    </a>
                    <div className="small muted">
                      Beneficiary:{" "}
                      <span className="mono">
                        {shortenHash(stream.datum.beneficiary.hash, 12, 8)}
                      </span>
                    </div>
                  </div>
                  <div className="badge-group">
                    <span
                      className={`status-pill ${stream.verified ? "status-verified" : "status-unverified"}`}
                    >
                      {stream.verified ? "Verified" : "Unverified"}
                    </span>
                    <span
                      className={`status-pill status-${stream.status.toLowerCase().replace(/\s+/g, "-")}`}
                    >
                      {stream.status}
                    </span>
                  </div>
                </div>

                {!stream.verified && (
                  <p className="unverified-note small">
                    Unverified stream: the transaction that created this UTxO did
                    not spend the treasury wallet UTxO carrying the WALLET NFT
                    (excluded from verified totals).
                  </p>
                )}

                <div className="progress-track">
                  <div
                    className="progress-fill ok-fill"
                    style={{ width: `${stream.vestedPercent}%` }}
                  />
                </div>

                <div className="stream-metrics">
                  <div>
                    <span className="muted small">Vested (at chain tip)</span>
                    <div>
                      <strong>{formatAda(stream.vestedLovelace)}</strong> /{" "}
                      {formatAda(stream.totalAdaLovelace)} ({stream.vestedPercent}%)
                    </div>
                  </div>
                  <div>
                    <span className="muted small">Claimable Now</span>
                    <div>
                      <strong>{formatAda(stream.claimableNowLovelace)}</strong>
                    </div>
                  </div>
                  <div>
                    <span className="muted small">Locked in UTxO</span>
                    <div>{formatAda(stream.heldLovelace)}</div>
                  </div>
                </div>

                <div className="stream-schedule small muted">
                  <span>Start: {formatChainUtc(stream.datum.startTime)}</span>
                  <span>End: {formatChainUtc(stream.datum.endTime)}</span>
                  <span>Recovery: {formatChainUtc(stream.datum.recoveryTime)}</span>
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {/* Activity Timeline */}
      <section className="card section-spacer">
        <div className="section-header">
          <div>
            <h2>Activity Timeline</h2>
            <p className="muted small">
              Chronological on-chain events across the deployed treasury,
              settings, reference scripts, and matching vesting streams.
            </p>
          </div>
          {dashboard && (
            <span className="pill">{dashboard.activity.length} event(s)</span>
          )}
        </div>

        {loading && !dashboard ? (
          <p className="muted">Loading Preprod transaction history...</p>
        ) : !dashboard || dashboard.activity.length === 0 ? (
          <div className="empty-state">
            No chain activity available yet.
          </div>
        ) : (
          <div className="timeline">
            {dashboard.activity.map((event) => (
              <div
                className={`timeline-item ${event.verified ? "" : "timeline-unverified"}`}
                key={event.txHash}
              >
                <div className="timeline-left">
                  <div className="badge-group">
                    <span className="event-kind">{event.kind}</span>
                    <span
                      className={`status-pill ${event.verified ? "status-verified" : "status-unverified"}`}
                    >
                      {event.verified ? "Verified" : "Unverified"}
                    </span>
                  </div>
                  <div className="small muted">
                    Block #{event.blockHeight} · {formatChainUtc(event.blockTimeMs)}
                  </div>
                </div>
                <div className="timeline-center">
                  <div>{event.summary}</div>
                  {event.streamRef && (
                    <div className="small muted mono">
                      Stream UTxO: {shortenHash(event.streamRef, 12, 8)}
                    </div>
                  )}
                </div>
                <div className="timeline-right">
                  {event.lovelaceDelta && (
                    <span className="delta">{event.lovelaceDelta}</span>
                  )}
                  <a
                    href={cardanoscanTxUrl(network, event.txHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="mono link small"
                  >
                    {shortenHash(event.txHash, 10, 6)} ↗
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Deployed Addresses & Reference Scripts */}
      {manifest && (
        <section className="card section-spacer">
          <h2>Deployed Preprod Addresses &amp; Reference Scripts</h2>
          <div className="deployed-grid">
            <div>
              <h3>Script Addresses</h3>
              <dl className="compact-dl">
                {(
                  [
                    ["Treasury (smart_wallet)", manifest.scriptAddresses.wallet],
                    ["Settings", manifest.scriptAddresses.settings],
                    ["Linear Vesting", manifest.scriptAddresses.vesting],
                    [
                      "Reference Script Store",
                      manifest.scriptAddresses.referenceScriptStore,
                    ],
                  ] as const
                ).map(([label, addr]) => (
                  <div key={label} className="kv-row">
                    <dt>{label}</dt>
                    <dd className="address-row">
                      <a
                        href={cardanoscanAddressUrl(network, addr)}
                        target="_blank"
                        rel="noreferrer"
                        className="mono link"
                      >
                        {addr}
                      </a>
                      <button
                        type="button"
                        className="btn-copy"
                        onClick={() => void handleCopy(label, addr)}
                      >
                        {copiedText === label ? "Copied" : "Copy"}
                      </button>
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            <div>
              <h3>Policy IDs &amp; Script Hashes</h3>
              <dl className="compact-dl">
                {(
                  [
                    ["smart_wallet Policy ID", manifest.policyIds.smartWallet],
                    ["WALLET NFT Unit", manifest.walletNftUnit],
                    ["settings Policy ID", manifest.policyIds.settings],
                    ["linear_vesting Hash", manifest.scriptHashes.vesting],
                    ["period_limit Hash", manifest.scriptHashes.periodLimit],
                    ["stream_guard Hash", manifest.scriptHashes.streamGuard],
                  ] as const
                ).map(([label, val]) => (
                  <div key={label} className="kv-row">
                    <dt>{label}</dt>
                    <dd className="mono">{val}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>

          <h3 className="ref-heading">Published Reference Script Out-Refs</h3>
          <div className="ref-list">
            {Object.entries(manifest.referenceScripts).map(([role, ref]) => (
              <div className="ref-item" key={role}>
                <span className="pill">{role}</span>
                <a
                  href={cardanoscanTxUrl(network, ref.txHash)}
                  target="_blank"
                  rel="noreferrer"
                  className="mono link small"
                >
                  {shortenHash(ref.txHash, 12, 8)}#{ref.outputIndex} ↗
                </a>
                <span className="mono small muted">
                  hash {shortenHash(ref.scriptHash, 10, 6)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
