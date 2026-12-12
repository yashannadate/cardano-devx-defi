import { useCallback, useEffect, useState } from "react";

import {
  type Cip30WalletApi,
  type ConnectedWalletState,
  evaluateClaimPrerequisites,
  getInstalledLaceProvider,
} from "./lib/claim-prereqs.js";
import {
  type AccountingMetadata,
  cardanoscanAddressUrl,
  cardanoscanTxUrl,
  type DeploymentManifest,
  fetchReadOnlyDashboardState,
  formatAda,
  formatChainUtc,
  formatDurationMs,
  OUROGRANTS_ACCOUNTING_METADATA_LABEL,
  parseStreamHash,
  type ReadOnlyDashboardState,
  type ResolvedStreamResult,
  resolveStreamByRef,
  shortenHash,
  type StreamStatus,
  streamHashHref,
} from "./lib/ourogrants-data.js";

interface HealthResponse {
  ok: boolean;
  configured: boolean;
  network: string;
  providerMode: string;
  source: string | null;
  message: string | null;
}

interface DeploymentsListResponse {
  profiles: string[];
  defaultProfile: string;
}

function readInitialProfileParam(): string | null {
  if (typeof window === "undefined") return null;
  const param = new URLSearchParams(window.location.search).get("profile")?.trim();
  return param && /^[a-zA-Z0-9_-]+$/.test(param) ? param : null;
}

const POLL_INTERVAL_MS = 15_000;

export function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [availableProfiles, setAvailableProfiles] = useState<string[]>([]);
  const [explicitProfile, setExplicitProfile] = useState<string | null>(
    readInitialProfileParam,
  );
  const [defaultProfile, setDefaultProfile] = useState<string>("preprod");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<StreamStatus | "all">("all");
  const [manifest, setManifest] = useState<DeploymentManifest | null>(null);
  const [dashboard, setDashboard] = useState<ReadOnlyDashboardState | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedText, setCopiedText] = useState<string | null>(null);

  const [urlHash, setUrlHash] = useState(() =>
    typeof window !== "undefined" ? window.location.hash : "",
  );
  const [selectedResolution, setSelectedResolution] =
    useState<ResolvedStreamResult | null>(null);
  const [resolvingSelected, setResolvingSelected] = useState(false);

  const [laceApi, setLaceApi] = useState<Cip30WalletApi | null>(null);
  const [walletState, setWalletState] = useState<ConnectedWalletState | null>(
    null,
  );
  const [walletBusy, setWalletBusy] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);

  const [claiming, setClaiming] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [claimTxHash, setClaimTxHash] = useState<string | null>(null);

  const selectedStreamRef = parseStreamHash(urlHash);
  const hasMalformedStreamHash =
    urlHash.startsWith("#stream=") && !selectedStreamRef;

  const activeProfile = explicitProfile ?? defaultProfile;

  const loadAll = useCallback(async (isBackground = false) => {
    if (isBackground) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    try {
      const deploymentUrl = explicitProfile
        ? `/api/deployment?profile=${encodeURIComponent(explicitProfile)}`
        : "/api/deployment";
      const [healthRes, profilesRes, depRes] = await Promise.all([
        fetch("/api/health"),
        fetch("/api/deployments"),
        fetch(deploymentUrl),
      ]);
      const healthJson = (await healthRes.json()) as HealthResponse;
      setHealth(healthJson);

      if (profilesRes.ok) {
        const profilesJson =
          (await profilesRes.json()) as DeploymentsListResponse;
        if (Array.isArray(profilesJson.profiles)) {
          setAvailableProfiles(profilesJson.profiles);
        }
        if (profilesJson.defaultProfile) {
          setDefaultProfile(profilesJson.defaultProfile);
        }
      }

      if (!depRes.ok) {
        const profileLabel = explicitProfile ?? "preprod";
        throw new Error(
          `Deployment manifest missing (${depRes.status}). Ensure deployments/${profileLabel}.json exists.`,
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
  }, [explicitProfile]);

  useEffect(() => {
    void loadAll(false);
    const timer = window.setInterval(() => {
      void loadAll(true);
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [loadAll]);

  useEffect(() => {
    const onHashChange = () => {
      setUrlHash(window.location.hash);
      setClaimError(null);
      setClaimTxHash(null);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    if (!selectedStreamRef || !manifest || !health?.configured) {
      setSelectedResolution(null);
      setResolvingSelected(false);
      return;
    }
    let cancelled = false;
    setResolvingSelected(true);
    resolveStreamByRef(selectedStreamRef, manifest, dashboard)
      .then((res) => {
        if (!cancelled) setSelectedResolution(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setSelectedResolution({
            kind: "not-found",
            reason:
              err instanceof Error ? err.message : "Failed to inspect stream",
          });
        }
      })
      .finally(() => {
        if (!cancelled) setResolvingSelected(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    selectedStreamRef?.outRef,
    manifest,
    dashboard,
    health?.configured,
  ]);

  async function refreshWalletInspection(api: Cip30WalletApi) {
    setWalletError(null);
    setWalletBusy(true);
    try {
      const { inspectCip30Wallet } = await import("./lib/claim-stream.js");
      const state = await inspectCip30Wallet(api, {
        walletName: "Lace",
        checkAddressOnPreprod: async (bech32Address) => {
          const res = await fetch(
            `/api/blockfrost/addresses/${encodeURIComponent(bech32Address)}/utxos?count=1`,
          );
          if (!res.ok) return false;
          const rows = (await res.json()) as unknown[];
          return Array.isArray(rows) && rows.length > 0;
        },
      });
      setWalletState(state);
    } catch (err) {
      setWalletState(null);
      setWalletError(
        err instanceof Error
          ? err.message
          : "Failed to inspect Lace CIP-30 wallet",
      );
    } finally {
      setWalletBusy(false);
    }
  }

  async function handleConnectLace() {
    setWalletError(null);
    setClaimError(null);
    const descriptor = getInstalledLaceProvider();
    if (!descriptor) {
      setWalletError(
        "Lace browser wallet (window.cardano.lace) was not detected. Install Lace or switch to a browser profile with Lace enabled.",
      );
      return;
    }
    setWalletBusy(true);
    try {
      const api = await descriptor.enable();
      setLaceApi(api);
      await refreshWalletInspection(api);
    } catch (err) {
      setLaceApi(null);
      setWalletState(null);
      setWalletError(
        err instanceof Error
          ? err.message
          : "Failed to connect Lace CIP-30 wallet",
      );
    } finally {
      setWalletBusy(false);
    }
  }

  function handleDisconnectWallet() {
    setLaceApi(null);
    setWalletState(null);
    setWalletError(null);
    setClaimError(null);
  }

  function openStreamHash(href: string) {
    window.location.hash = href;
    setUrlHash(window.location.hash);
  }

  function clearStreamHash() {
    if (window.location.hash) {
      window.location.hash = "";
    }
    setUrlHash("");
    setSelectedResolution(null);
    setClaimError(null);
    setClaimTxHash(null);
  }

  async function handleClaimWithLace() {
    if (
      !manifest ||
      !laceApi ||
      !selectedResolution ||
      selectedResolution.kind !== "unspent"
    ) {
      return;
    }
    setClaimError(null);
    setClaimTxHash(null);
    setClaiming(true);
    try {
      const proxyBaseUrl = new URL(
        "/api/blockfrost",
        window.location.origin,
      ).toString();
      const { claimStreamWithLace } = await import("./lib/claim-stream.js");
      const result = await claimStreamWithLace({
        manifest,
        stream: selectedResolution.stream,
        cip30Api: laceApi,
        proxyBaseUrl,
      });
      setClaimTxHash(result.txHash);
      await refreshWalletInspection(laceApi);
      await loadAll(true);
    } catch (err) {
      setClaimError(
        err instanceof Error ? err.message : "Lace claim transaction failed",
      );
    } finally {
      setClaiming(false);
    }
  }

  function handleProfileChange(nextProfile: string) {
    const cleaned = nextProfile.trim();
    if (!cleaned || cleaned === activeProfile) return;
    setDashboard(null);
    setSelectedResolution(null);
    setCategoryFilter("all");
    setStatusFilter("all");
    setError(null);
    setExplicitProfile(cleaned);
    if (typeof window !== "undefined") {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set("profile", cleaned);
      window.history.replaceState(null, "", nextUrl.toString());
    }
  }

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

  const profileChoices = Array.from(
    new Set([...availableProfiles, activeProfile].filter(Boolean)),
  );
  const filteredStreams = dashboard
    ? dashboard.streams.filter((s) => {
        const catOk =
          categoryFilter === "all" ||
          (s.accountingMetadata?.category ?? "Uncategorized") ===
            categoryFilter;
        const statusOk =
          statusFilter === "all" || s.status === statusFilter;
        return catOk && statusOk;
      })
    : [];

  function scrollToElement(id: string) {
    if (typeof document !== "undefined") {
      document
        .getElementById(id)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function handleSelectStatusFromRollup(status: StreamStatus) {
    setStatusFilter((prev) => (prev === status ? "all" : status));
    scrollToElement("active-streams-section");
  }
  const filteredActivity = dashboard
    ? categoryFilter === "all"
      ? dashboard.activity
      : dashboard.activity.filter(
          (e) =>
            (e.accountingMetadata?.category ?? "Uncategorized") ===
            categoryFilter,
        )
    : [];

  function renderAccountingMetaTags(
    meta: AccountingMetadata | null | undefined,
    showFullMemo = false,
  ) {
    if (!meta) return null;
    return (
      <div className="meta-row">
        {meta.category && (
          <span className="pill meta-category">Category: {meta.category}</span>
        )}
        {meta.program && (
          <span className="pill meta-program">Program: {meta.program}</span>
        )}
        {meta.memo && (
          <span className="small muted">
            Memo:{" "}
            {showFullMemo || meta.memo.length <= 72
              ? meta.memo
              : `${meta.memo.slice(0, 72)}…`}
          </span>
        )}
        {meta.evidenceHash && (
          <span className="small muted mono" title={meta.evidenceHash}>
            Evidence: {showFullMemo ? meta.evidenceHash : shortenHash(meta.evidenceHash, 10, 8)}
          </span>
        )}
      </div>
    );
  }

  return (
    <main className="page">
      <header className="hero">
        <div>
          <p className="eyebrow">OuroGrants • OuroLabs Treasury &amp; Vesting</p>
          <h1>Autonomous Grant Treasury Dashboard</h1>
        </div>
        <div className="hero-actions">
          <label className="profile-select-wrap">
            <span className="small muted">Profile</span>
            <select
              className="profile-select"
              aria-label="Deployment profile"
              value={activeProfile}
              onChange={(e) => handleProfileChange(e.target.value)}
              disabled={loading || refreshing}
            >
              {profileChoices.map((profile) => (
                <option key={profile} value={profile}>
                  deployments/{profile}.json
                </option>
              ))}
            </select>
          </label>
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

      {hasMalformedStreamHash && (
        <section className="card error-box">
          <div>
            <strong>Invalid Stream Link:</strong> Expected{" "}
            <code>#stream=&lt;64-hex-txhash&gt;#&lt;index&gt;</code>.
          </div>
          <button
            type="button"
            className="btn-secondary"
            onClick={clearStreamHash}
          >
            Back to Full Dashboard
          </button>
        </section>
      )}

      {/* Single-Stream Claim View (#stream=<txhash>#<index>) */}
      {selectedStreamRef && (
        <section className="card section-spacer single-stream-view">
          <div className="section-header">
            <div>
              <p className="eyebrow">Single Stream Claim View</p>
              <h2 className="mono">{shortenHash(selectedStreamRef.txHash, 14, 10)}#{selectedStreamRef.outputIndex}</h2>
            </div>
            <div className="hero-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() =>
                  void handleCopy(
                    "claim-link",
                    `${window.location.origin}/${streamHashHref(selectedStreamRef.txHash, selectedStreamRef.outputIndex)}`,
                  )
                }
              >
                {copiedText === "claim-link" ? "Link Copied" : "Copy Claim Link"}
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={clearStreamHash}
              >
                ← Back to Overview
              </button>
            </div>
          </div>

          {!health?.configured ? (
            <div className="empty-state">
              Configure a Preprod provider key in{" "}
              <code>frontend/.env.local</code> to inspect and claim this stream.
            </div>
          ) : resolvingSelected && !selectedResolution ? (
            <p className="muted">Inspecting stream UTxO on Preprod...</p>
          ) : selectedResolution?.kind === "not-found" ? (
            <div className="error-box">
              <div>
                <strong>Stream Not Found / Rejected:</strong>{" "}
                {selectedResolution.reason}
              </div>
            </div>
          ) : selectedResolution ? (
            (() => {
              const stream = selectedResolution.stream;
              const isUnspent = selectedResolution.kind === "unspent";
              const chainTimeMs = dashboard?.chainTip.timeMs ?? Date.now();
              const prereqs = evaluateClaimPrerequisites({
                stream,
                isUnspent,
                walletState,
                chainTimeMs,
              });
              const checkList = [
                prereqs.checks.networkPreprod,
                prereqs.checks.beneficiaryMatch,
                prereqs.checks.collateralExists,
                prereqs.checks.claimableAboveMinimum,
              ];

              return (
                <>
                  {selectedResolution.kind === "spent" && (
                    <div className="warn-box section-spacer">
                      <strong>Stream Already Spent:</strong>{" "}
                      {selectedResolution.reason}{" "}
                      <a
                        href={cardanoscanTxUrl(network, stream.txHash)}
                        target="_blank"
                        rel="noreferrer"
                        className="link"
                      >
                        View creation tx on Cardanoscan ↗
                      </a>
                    </div>
                  )}

                  {!stream.verified && (
                    <p className="unverified-note small">
                      Unverified stream: the transaction that created this UTxO
                      did not spend the treasury wallet UTxO carrying the WALLET
                      NFT.
                    </p>
                  )}

                  <div
                    className={`stream-card ${stream.verified ? "" : "stream-unverified"}`}
                  >
                    <div className="stream-top">
                      <div>
                        <a
                          href={cardanoscanTxUrl(network, stream.txHash)}
                          target="_blank"
                          rel="noreferrer"
                          className="mono link"
                        >
                          {stream.outRef} ↗
                        </a>
                        <div className="small muted">
                          Beneficiary ({stream.datum.beneficiary.kind}):{" "}
                          <span className="mono">
                            {stream.datum.beneficiary.hash}
                          </span>
                        </div>
                        <div className="small muted">
                          Recovery Locker ({stream.datum.locker.kind}):{" "}
                          <span className="mono">{stream.datum.locker.hash}</span>
                        </div>
                      </div>
                      <div className="badge-group">
                        <span
                          className={`status-pill ${stream.verified ? "status-verified" : "status-unverified"}`}
                        >
                          {stream.verified ? "Verified" : "Unverified"}
                        </span>
                        <span
                          className={`status-pill ${isUnspent ? `status-${stream.status.toLowerCase().replace(/\s+/g, "-")}` : "status-spent"}`}
                        >
                          {isUnspent ? stream.status : "Already Spent"}
                        </span>
                      </div>
                    </div>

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
                        <span className="muted small">Withdrawable Now</span>
                        <div>
                          <strong>
                            {isUnspent
                              ? formatAda(prereqs.withdrawableNowLovelace)
                              : "0.00 ADA (spent)"}
                          </strong>
                        </div>
                      </div>
                      <div>
                        <span className="muted small">
                          {isUnspent ? "Locked in UTxO" : "Historical Lock Amount"}
                        </span>
                        <div>{formatAda(stream.heldLovelace)}</div>
                      </div>
                    </div>

                    <div className="stream-schedule small muted">
                      <span>Start: {formatChainUtc(stream.datum.startTime)}</span>
                      <span>End: {formatChainUtc(stream.datum.endTime)}</span>
                      <span>
                        Recovery: {formatChainUtc(stream.datum.recoveryTime)}
                      </span>
                    </div>
                    {renderAccountingMetaTags(stream.accountingMetadata, true)}
                  </div>

                  {/* Lace CIP-30 Preprod Claim Box */}
                  <div className="claim-box">
                    <div className="section-header">
                      <div>
                        <h3>Beneficiary Claim (Lace CIP-30 · Preprod)</h3>
                        <p className="muted small">
                          Uses published vesting reference script{" "}
                          <span className="mono">
                            {manifest
                              ? `${shortenHash(manifest.referenceScripts.vesting.txHash, 10, 6)}#${manifest.referenceScripts.vesting.outputIndex}`
                              : "—"}
                          </span>
                          . Signing stays inside Lace — mnemonics and private
                          keys never touch the server.
                        </p>
                      </div>
                      <div className="hero-actions">
                        {laceApi ? (
                          <>
                            <button
                              type="button"
                              className="btn-secondary"
                              onClick={() =>
                                void refreshWalletInspection(laceApi)
                              }
                              disabled={walletBusy || claiming}
                            >
                              {walletBusy ? "Checking..." : "Refresh Lace"}
                            </button>
                            <button
                              type="button"
                              className="btn-secondary"
                              onClick={handleDisconnectWallet}
                              disabled={claiming}
                            >
                              Disconnect
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => void handleConnectLace()}
                            disabled={walletBusy}
                          >
                            {walletBusy
                              ? "Connecting Lace..."
                              : "Connect Lace (Preprod)"}
                          </button>
                        )}
                      </div>
                    </div>

                    {walletError && (
                      <div className="error-box small-gap">
                        <strong>Lace Connection Error:</strong> {walletError}
                      </div>
                    )}

                    <ul className="check-list">
                      {checkList.map((chk) => (
                        <li
                          key={chk.label}
                          className={`check-item ${chk.ok ? "check-ok" : "check-fail"}`}
                        >
                          <span className="check-badge">
                            {chk.ok ? "PASS" : "FAIL"}
                          </span>
                          <div>
                            <strong>{chk.label}</strong>
                            <div className="small muted">{chk.detail}</div>
                          </div>
                        </li>
                      ))}
                    </ul>

                    {claimError && (
                      <div className="error-box small-gap">
                        <strong>Claim Failed:</strong> {claimError}
                      </div>
                    )}

                    {claimTxHash && (
                      <div className="success-box small-gap">
                        <strong>Claim Transaction Submitted:</strong>{" "}
                        <a
                          href={cardanoscanTxUrl(network, claimTxHash)}
                          target="_blank"
                          rel="noreferrer"
                          className="mono link"
                        >
                          {claimTxHash} ↗
                        </a>
                      </div>
                    )}

                    <div className="claim-actions">
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={!prereqs.canClaim || claiming || !laceApi}
                        onClick={() => void handleClaimWithLace()}
                      >
                        {claiming
                          ? "Building & Signing in Lace..."
                          : `Claim ${formatAda(prereqs.withdrawableNowLovelace)} with Lace`}
                      </button>
                    </div>
                  </div>
                </>
              );
            })()
          ) : null}
        </section>
      )}

      {!selectedStreamRef && (
        <>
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

      {/* Operations Rollup (Read-only) */}
      <section className="card section-spacer">
        <div className="section-header">
          <div>
            <h2>Operations Rollup</h2>
            <p className="muted small">
              Read-only summary derived strictly from verified Preprod treasury
              chain data and active window headroom (excluding unverified UTxOs).
            </p>
          </div>
          <div className="pill-row">
            {statusFilter !== "all" && (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setStatusFilter("all")}
              >
                Status: {statusFilter} ×
              </button>
            )}
            <button
              type="button"
              className="btn-secondary"
              onClick={() => scrollToElement("active-streams-section")}
            >
              Jump to Streams ↓
            </button>
          </div>
        </div>

        {loading && !dashboard ? (
          <p className="muted">Computing operations rollup from chain state...</p>
        ) : !health?.configured ? (
          <div className="empty-state">
            Configure a Preprod provider key in <code>frontend/.env.local</code>{" "}
            to compute read-only treasury operations rollups.
          </div>
        ) : error && !dashboard ? (
          <div className="empty-state">
            Operations rollup unavailable until chain queries succeed.
          </div>
        ) : dashboard ? (
          <>
            <div className="rollup-metrics-grid">
              <div className="rollup-metric-tile">
                <span className="muted small">Treasury ADA Balance</span>
                <div className="rollup-metric-value">
                  {formatAda(dashboard.operationsSummary.treasuryBalanceLovelace)}
                </div>
              </div>
              <div className="rollup-metric-tile">
                <span className="muted small">Open Verified Streams Locked</span>
                <div className="rollup-metric-value">
                  {formatAda(
                    dashboard.operationsSummary.openVerifiedStreamsLockedLovelace,
                  )}
                </div>
              </div>
              <div className="rollup-metric-tile">
                <span className="muted small">Claimable Right Now (Verified)</span>
                <div className="rollup-metric-value">
                  {formatAda(
                    dashboard.operationsSummary.totalWithdrawableNowLovelace,
                  )}
                </div>
              </div>
              <div className="rollup-metric-tile">
                <span className="muted small">Current-Period Headroom</span>
                <div className="rollup-metric-value">
                  {formatAda(dashboard.operationsSummary.periodHeadroomLovelace)}
                </div>
              </div>
            </div>

            <div className="rollup-subgrid">
              <div className="rollup-panel">
                <div className="section-header">
                  <h3>Open Verified Stream Statuses</h3>
                  {dashboard.operationsSummary.unverifiedExcludedCount > 0 && (
                    <span className="pill pill-unverified">
                      {dashboard.operationsSummary.unverifiedExcludedCount}{" "}
                      unverified excluded
                    </span>
                  )}
                </div>
                <div className="status-count-grid">
                  {(
                    [
                      [
                        "Vesting",
                        "Vesting in progress",
                        dashboard.operationsSummary.vestingInProgressCount,
                      ],
                      [
                        "Fully Vested",
                        "Fully vested",
                        dashboard.operationsSummary.fullyVestedCount,
                      ],
                      [
                        "Recoverable",
                        "Past recovery",
                        dashboard.operationsSummary.pastRecoveryCount,
                      ],
                      [
                        "Scheduled",
                        "Scheduled",
                        dashboard.operationsSummary.scheduledCount,
                      ],
                    ] as const
                  ).map(([statusKey, label, count]) => (
                    <button
                      key={statusKey}
                      type="button"
                      className={`status-count-btn ${statusFilter === statusKey ? "active" : ""}`}
                      onClick={() => handleSelectStatusFromRollup(statusKey)}
                    >
                      <span className="small muted">{label}</span>
                      <span className="status-count-num">{count}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="rollup-panel">
                <div className="section-header">
                  <h3>Upcoming Unlocks (UTC Date)</h3>
                  <span className="small muted">Remaining unvested milestones</span>
                </div>
                {dashboard.operationsSummary.upcomingUnlocksByDate.length === 0 ? (
                  <div className="empty-state">
                    No remaining unvested UTC unlock milestones across open
                    verified streams.
                  </div>
                ) : (
                  <div className="category-table-wrap">
                    <table className="category-table">
                      <thead>
                        <tr>
                          <th>UTC Date</th>
                          <th>Streams</th>
                          <th>Unlocking ADA</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dashboard.operationsSummary.upcomingUnlocksByDate.map(
                          (day) => (
                            <tr key={day.dateUtc}>
                              <td className="mono">{day.dateUtc}</td>
                              <td>{day.streamCount}</td>
                              <td>
                                <strong>{formatAda(day.totalAmountLovelace)}</strong>
                              </td>
                            </tr>
                          ),
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            {dashboard.operationsSummary.categorySpend.length > 0 && (
              <div className="rollup-category-strip">
                <span className="small muted">Verified category rollup:</span>
                {dashboard.operationsSummary.categorySpend.map((cat) => (
                  <button
                    key={cat.category}
                    type="button"
                    className={`category-filter-btn ${categoryFilter === cat.category ? "active" : ""}`}
                    onClick={() => {
                      setCategoryFilter((prev) =>
                        prev === cat.category ? "all" : cat.category,
                      );
                      scrollToElement("active-streams-section");
                    }}
                  >
                    {cat.category} ({formatAda(cat.releasedLovelace)})
                  </button>
                ))}
                <button
                  type="button"
                  className="btn-copy"
                  onClick={() => scrollToElement("programs-categories-section")}
                >
                  Full Category Table ↓
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="empty-state">No treasury rollup state loaded yet.</div>
        )}
      </section>

      {/* Programs & Categories (Public Accounting Visibility) */}
      <section id="programs-categories-section" className="card section-spacer">
        <div className="section-header">
          <div>
            <h2>Programs &amp; Categories (Public Accounting Visibility)</h2>
            <p className="muted small">
              Aggregated from optional transaction metadata label{" "}
              <code>{OUROGRANTS_ACCOUNTING_METADATA_LABEL}</code> across{" "}
              <strong>verified</strong> treasury releases (WALLET NFT provenance).
              Metadata is strictly public accounting visibility and is never
              enforced on-chain; treasury limits are enforced by{" "}
              <code>lovelace_spending_period_limit</code> and the unit-tested,
              self-reviewed <code>stream_guard</code> validator.
            </p>
          </div>
          <div className="pill-row">
            {dashboard && (
              <span className="pill">
                {dashboard.categoryBreakdown.length} category bucket(s)
              </span>
            )}
            {categoryFilter !== "all" && (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setCategoryFilter("all")}
              >
                Show All ({categoryFilter}) ×
              </button>
            )}
          </div>
        </div>

        {loading && !dashboard ? (
          <p className="muted">Aggregating transaction accounting metadata...</p>
        ) : !health?.configured ? (
          <div className="empty-state">
            Configure a Preprod provider key in <code>frontend/.env.local</code>{" "}
            to inspect category &amp; program spend breakdowns.
          </div>
        ) : !dashboard || dashboard.categoryBreakdown.length === 0 ? (
          <div className="empty-state">
            No verified treasury releases recorded yet for accounting
            categorization.
          </div>
        ) : (
          <div className="category-table-wrap">
            <table className="category-table">
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Programs</th>
                  <th>Verified Releases</th>
                  <th>Active Locked</th>
                  <th>Active Vested</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.categoryBreakdown.map((row) => {
                  const isSelected = categoryFilter === row.category;
                  return (
                    <tr
                      key={row.category}
                      className={isSelected ? "category-row-active" : ""}
                    >
                      <td>
                        <button
                          type="button"
                          className={`category-filter-btn ${isSelected ? "active" : ""}`}
                          onClick={() =>
                            setCategoryFilter((prev) =>
                              prev === row.category ? "all" : row.category,
                            )
                          }
                        >
                          {row.category}
                        </button>
                      </td>
                      <td className="small">
                        {row.programs.length > 0 ? (
                          <div className="pill-row">
                            {row.programs.map((prog) => (
                              <span key={prog} className="pill meta-program">
                                {prog}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        <strong>{formatAda(row.releasedLovelace)}</strong>{" "}
                        <span className="muted small">
                          ({row.releaseCount} tx)
                        </span>
                      </td>
                      <td>
                        {formatAda(row.activeLockedLovelace)}{" "}
                        <span className="muted small">
                          ({row.activeStreamCount})
                        </span>
                      </td>
                      <td>{formatAda(row.activeVestedLovelace)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Active Vesting Streams & Live Chain-Time Ticker */}
      <section id="active-streams-section" className="card section-spacer">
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
              {(categoryFilter !== "all" || statusFilter !== "all") && (
                <button
                  type="button"
                  className="btn-copy"
                  onClick={() => {
                    setCategoryFilter("all");
                    setStatusFilter("all");
                  }}
                >
                  Clear filters ×
                </button>
              )}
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
        ) : dashboard && filteredStreams.length === 0 ? (
          <div className="empty-state">
            {categoryFilter !== "all" || statusFilter !== "all" ? (
              <>
                <strong>
                  No active streams matching filter
                  {categoryFilter !== "all" ? ` category "${categoryFilter}"` : ""}
                  {statusFilter !== "all" ? ` status "${statusFilter}"` : ""}.
                </strong>{" "}
                <button
                  type="button"
                  className="btn-copy"
                  onClick={() => {
                    setCategoryFilter("all");
                    setStatusFilter("all");
                  }}
                >
                  Clear filters
                </button>
              </>
            ) : (
              <>
                <strong>No active streams currently locked</strong> for locker{" "}
                <span className="mono">
                  {manifest ? shortenHash(manifest.locker.hash, 10, 6) : ""}
                </span>
                . Previously settled streams are listed in the Activity Timeline
                below.
              </>
            )}
          </div>
        ) : dashboard ? (
          <div className="stream-list">
            {filteredStreams.map((stream) => (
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
                  {renderAccountingMetaTags(stream.accountingMetadata, false)}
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
                  <span className="stream-link-actions">
                    <a
                      href={streamHashHref(stream.txHash, stream.outputIndex)}
                      className="link"
                      onClick={() =>
                        openStreamHash(
                          streamHashHref(stream.txHash, stream.outputIndex),
                        )
                      }
                    >
                      Open Claim View →
                    </a>
                    <button
                      type="button"
                      className="btn-copy"
                      onClick={() =>
                        void handleCopy(
                          stream.outRef,
                          `${window.location.origin}/${streamHashHref(stream.txHash, stream.outputIndex)}`,
                        )
                      }
                    >
                      {copiedText === stream.outRef ? "Copied" : "Copy Link"}
                    </button>
                  </span>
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
        ) : !dashboard || filteredActivity.length === 0 ? (
          <div className="empty-state">
            {categoryFilter !== "all"
              ? `No chain activity recorded for category “${categoryFilter}”.`
              : "No chain activity available yet."}
          </div>
        ) : (
          <div className="timeline">
            {filteredActivity.map((event) => (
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
                    {renderAccountingMetaTags(event.accountingMetadata, false)}
                    {event.streamRef && (
                    <div className="small muted mono">
                      Stream UTxO:{" "}
                      <a
                        href={`#stream=${event.streamRef}`}
                        className="link"
                        onClick={() => openStreamHash(`#stream=${event.streamRef}`)}
                      >
                        {shortenHash(event.streamRef, 12, 8)}
                      </a>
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
          <h2>
            Deployed Addresses &amp; Reference Scripts (deployments/{activeProfile}.json · {network})
          </h2>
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
        </>
      )}
    </main>
  );
}
