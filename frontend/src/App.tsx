import { type FormEvent, useCallback, useEffect, useState } from "react";

import {
  AdaStreamCoin,
  HeroStreamWave,
  IconArrowLeft,
  IconCheck,
  IconChevronDown,
  IconCopy,
  IconExternal,
  IconRefresh,
  IconShield,
  IconWallet,
  OuroGrantsMark,
  StreamFlowConnector,
  TokenBadgeSvg,
} from "./components/Icons.js";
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
import {
  buildClaimLinkUrl,
  CLI_RELEASE_TEMPLATE,
  filterDashboardActivity,
  filterDashboardStreams,
  formatCountdownMs,
  formatLaceNavbarStatus,
  inferTokenSymbol,
  normalizeProfileParam,
  OFFCHAIN_SDK_BUILDERS,
  parseStreamRefInput,
} from "./lib/ui-helpers.js";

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
  return normalizeProfileParam(
    new URLSearchParams(window.location.search).get("profile"),
  );
}

const POLL_INTERVAL_MS = 15_000;

const HOW_IT_WORKS_STEPS = [
  {
    step: "01",
    title: "Configure smart wallet",
    body: "Launch on-chain settings and deposit ADA into smart_wallet custody where quorum changes apply without migrating funds.",
  },
  {
    step: "02",
    title: "Enforce stream_guard",
    body: "Every withdrawal invokes withdraw-0 stream_guard and lovelace_spending_period_limit so ADA leaves only into valid vesting scripts.",
  },
  {
    step: "03",
    title: "Accrue by the second",
    body: "Released grants unlock linearly between start and end timestamps, tracked against chain tip time across Preprod blocks.",
  },
  {
    step: "04",
    title: "Claim or recover",
    body: "Recipients claim unlocked ADA anytime in Lace using the published reference script; unvested remainders recover after grace.",
  },
] as const;

const SECURITY_RULES = [
  "Single script input: smart_wallet must be the sole script input spent in a release transaction.",
  "Per-release cap: wallet ADA outflow cannot exceed stream_guard max_release or the rolling period limit.",
  "Strict destination lock: every vesting output holds ADA only with the configured locker and a linear VestingDatum.",
  "Chain-time bounds: finite validity upper bound checks start_time, min_duration, and min_grace on-chain.",
] as const;

const FAQ_ITEMS = [
  {
    q: "How does OuroGrants ensure treasury ADA can only leave as a stream?",
    a: "The treasury smart_wallet enforces a withdraw-0 script check (stream_guard) alongside lovelace_spending_period_limit. Any direct payout to an arbitrary wallet fails validator execution; funds can exit only as valid linear_vesting UTxOs.",
  },
  {
    q: "What are the trust boundaries and audit status?",
    a: "stream_guard is unit-tested and self-reviewed — it is not independently audited. Additionally, the smart wallet admin retains permission to reconfigure or pause wallet settings, and the configured locker can recover unvested funds after recovery_time.",
  },
  {
    q: "How do verified vs. unverified streams differ?",
    a: "Anyone can send ADA to the shared linear_vesting address. OuroGrants marks a stream Verified only when its creation transaction spent the treasury wallet UTxO carrying the WALLET NFT; unverified UTxOs are isolated and excluded from treasury totals.",
  },
  {
    q: "How do recipients claim vested funds without touching treasury keys?",
    a: "Recipients open their shareable #stream=<txhash>#<index> link, connect Lace on Cardano Preprod, verify the four on-chain prerequisites, and sign the claim transaction in-browser using the published vesting reference script.",
  },
  {
    q: "Does Label 67400 metadata enforce spending budgets on-chain?",
    a: "No. Label 67400 metadata attaches optional program, category, memo, and evidenceHash fields strictly for public accounting visibility. Spending caps and release rules remain enforced exclusively by Plutus V3 validators.",
  },
] as const;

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
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  const [urlHash, setUrlHash] = useState(() =>
    typeof window !== "undefined" ? window.location.hash : "",
  );
  const [manualClaimView, setManualClaimView] = useState(false);
  const [streamLookupInput, setStreamLookupInput] = useState("");
  const [streamLookupError, setStreamLookupError] = useState<string | null>(null);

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
  const isClaimViewOpen = Boolean(
    selectedStreamRef || hasMalformedStreamHash || manualClaimView,
  );

  const activeProfile = explicitProfile ?? defaultProfile;

  const loadAll = useCallback(
    async (isBackground = false) => {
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
    },
    [explicitProfile],
  );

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
      setStreamLookupError(null);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    if (selectedStreamRef) {
      setStreamLookupInput(selectedStreamRef.outRef);
    }
  }, [selectedStreamRef?.outRef]);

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
    setManualClaimView(true);
    setStreamLookupError(null);
  }

  function clearStreamHash() {
    if (window.location.hash) {
      window.location.hash = "";
    }
    setUrlHash("");
    setManualClaimView(false);
    setSelectedResolution(null);
    setStreamLookupError(null);
    setClaimError(null);
    setClaimTxHash(null);
  }

  function toggleClaimViewFromNavbar() {
    if (isClaimViewOpen) {
      clearStreamHash();
      return;
    }
    setManualClaimView(true);
    setStreamLookupError(null);
    const fallbackOutRef =
      dashboard?.streams[0]?.outRef ??
      (manifest?.transactions.release
        ? `${manifest.transactions.release}#0`
        : "");
    if (!selectedStreamRef && fallbackOutRef) {
      setStreamLookupInput(fallbackOutRef);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function navigateToSection(sectionId: string) {
    if (isClaimViewOpen) {
      clearStreamHash();
      window.setTimeout(() => {
        document
          .getElementById(sectionId)
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 40);
      return;
    }
    document
      .getElementById(sectionId)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function handleStreamLookupSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = parseStreamRefInput(streamLookupInput);
    if (!parsed) {
      setStreamLookupError(
        "Enter a valid stream reference formatted as <64-hex-txhash>#<index>.",
      );
      return;
    }
    setStreamLookupError(null);
    openStreamHash(streamHashHref(parsed.txHash, parsed.outputIndex));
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
    const cleaned = normalizeProfileParam(nextProfile);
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

  async function handleCopy(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      setCopiedKey(null);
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
    ? filterDashboardStreams(dashboard.streams, {
        category: categoryFilter,
        status: statusFilter,
      })
    : [];
  const filteredActivity = dashboard
    ? filterDashboardActivity(dashboard.activity, categoryFilter)
    : [];

  const laceBadge = formatLaceNavbarStatus(walletState);
  const periodRemainingMs = dashboard
    ? Math.max(
        0,
        dashboard.periodUsage.activePeriodEndMs - dashboard.chainTip.timeMs,
      )
    : 0;

  function handleSelectStatusFromRollup(status: StreamStatus) {
    setStatusFilter((prev) => (prev === status ? "all" : status));
    document
      .getElementById("active-streams-section")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderCopyButton(key: string, value: string, idleLabel: string) {
    const isCopied = copiedKey === key;
    return (
      <button
        type="button"
        className="btn-copy"
        onClick={() => void handleCopy(key, value)}
      >
        {isCopied ? <IconCheck size={14} /> : <IconCopy size={14} />}
        <span>{isCopied ? "Copied" : idleLabel}</span>
      </button>
    );
  }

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
            Evidence:{" "}
            {showFullMemo
              ? meta.evidenceHash
              : shortenHash(meta.evidenceHash, 10, 8)}
          </span>
        )}
      </div>
    );
  }

  const quickStreamChoices =
    dashboard && dashboard.streams.length > 0
      ? dashboard.streams.map((s) => ({
          outRef: s.outRef,
          label: `${shortenHash(s.txHash, 8, 6)}#${s.outputIndex} (${s.status})`,
        }))
      : manifest?.transactions.release
        ? [
            {
              outRef: `${manifest.transactions.release}#0`,
              label: `Manifest Release (${shortenHash(manifest.transactions.release, 8, 6)}#0)`,
            },
          ]
        : [];

  return (
    <>
      {/* Sticky Top Pill Navigation */}
      <header className="navbar">
        <div className="navbar-inner">
          <a
            href="#hero-section"
            className="brand-lockup"
            onClick={(e) => {
              e.preventDefault();
              navigateToSection("hero-section");
            }}
          >
            <OuroGrantsMark />
            <div>
              <div className="brand-title">OuroGrants</div>
              <div className="brand-sub">Cardano Treasury Streams</div>
            </div>
          </a>

          <nav className="pill-tab-bar" aria-label="Primary sections">
            <a
              href="#how-it-works-section"
              className="pill-tab"
              onClick={(e) => {
                e.preventDefault();
                navigateToSection("how-it-works-section");
              }}
            >
              How it works
            </a>
            <a
              href="#overview-section"
              className="pill-tab"
              onClick={(e) => {
                e.preventDefault();
                navigateToSection("overview-section");
              }}
            >
              Overview
            </a>
            <a
              href="#programs-categories-section"
              className="pill-tab"
              onClick={(e) => {
                e.preventDefault();
                navigateToSection("programs-categories-section");
              }}
            >
              Accounting
            </a>
            <a
              href="#streams-contracts-section"
              className="pill-tab"
              onClick={(e) => {
                e.preventDefault();
                navigateToSection("streams-contracts-section");
              }}
            >
              Streams
            </a>
            <a
              href="#security-section"
              className="pill-tab"
              onClick={(e) => {
                e.preventDefault();
                navigateToSection("security-section");
              }}
            >
              Security
            </a>
            <a
              href="#deployed-contracts-section"
              className="pill-tab"
              onClick={(e) => {
                e.preventDefault();
                navigateToSection("deployed-contracts-section");
              }}
            >
              Contracts
            </a>
            <a
              href="#faq-section"
              className="pill-tab"
              onClick={(e) => {
                e.preventDefault();
                navigateToSection("faq-section");
              }}
            >
              FAQ
            </a>
            <button
              type="button"
              className={`pill-tab ${isClaimViewOpen ? "active" : ""}`}
              onClick={toggleClaimViewFromNavbar}
            >
              <IconWallet size={14} />
              <span>Claim View (#stream=...)</span>
            </button>
          </nav>

          <div className="nav-controls">
            <label className="profile-select-wrap">
              <span className="small muted">Profile</span>
              <select
                className="profile-select"
                aria-label="Switch Deployment Profile"
                value={activeProfile}
                onChange={(e) => handleProfileChange(e.target.value)}
                disabled={loading || refreshing}
              >
                {profileChoices.map((profile) => (
                  <option key={profile} value={profile}>
                    {profile}
                  </option>
                ))}
              </select>
            </label>

            <span className={`badge ${health?.configured ? "ok" : "warn"}`}>
              {health
                ? `${network} · ${health.providerMode}`
                : "Proxy connecting..."}
            </span>

            <button
              type="button"
              className={`pill ${laceBadge.tone === "ok" ? "badge ok" : laceBadge.tone === "error" ? "badge err" : ""}`}
              onClick={() => {
                if (!isClaimViewOpen) {
                  toggleClaimViewFromNavbar();
                } else if (!laceApi) {
                  void handleConnectLace();
                }
              }}
              title="Inspect or connect Lace Preprod CIP-30 wallet in Claim View"
            >
              <IconWallet size={14} />
              <span>{laceBadge.label}</span>
            </button>

            <button
              type="button"
              className="btn-pill-primary"
              onClick={() => navigateToSection("overview-section")}
            >
              Open dashboard
            </button>
          </div>
        </div>
      </header>

      <main className="page-shell">
        {health && !health.configured && health.message && (
          <section className="warn-box">
            <div>
              <strong>Provider Key Required:</strong> {health.message}
            </div>
          </section>
        )}

        {error && (
          <section className="error-box">
            <div>
              <strong>Chain Query Error:</strong> {error}
            </div>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void loadAll(false)}
            >
              <IconRefresh size={15} />
              <span>Retry</span>
            </button>
          </section>
        )}

        {/* Single-Stream Claim View (#stream=<txhash>#<index>) */}
        {isClaimViewOpen && (
          <section
            id="claim-view-section"
            className="band band-dark bg-grid-dark"
            key={selectedStreamRef?.outRef ?? (hasMalformedStreamHash ? "malformed" : "lookup")}
          >
            <div className="section-header">
              <div>
                <p className="eyebrow">Single Stream Beneficiary Claim</p>
                <h1 className={selectedStreamRef ? "mono" : ""}>
                  {selectedStreamRef
                    ? `${shortenHash(selectedStreamRef.txHash, 14, 10)}#${selectedStreamRef.outputIndex}`
                    : "Load a Vesting Stream (#stream=<txhash>#<index>)"}
                </h1>
              </div>
              <div className="hero-actions">
                {selectedStreamRef &&
                  renderCopyButton(
                    "claim-ref-top",
                    selectedStreamRef.outRef,
                    "Copy Stream Ref",
                  )}
                {selectedStreamRef &&
                  renderCopyButton(
                    "claim-link-top",
                    buildClaimLinkUrl(
                      typeof window !== "undefined" ? window.location.origin : "",
                      selectedStreamRef.txHash,
                      selectedStreamRef.outputIndex,
                    ),
                    "Copy Claim Link",
                  )}
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={clearStreamHash}
                >
                  <IconArrowLeft size={15} />
                  <span>Back to Overview</span>
                </button>
              </div>
            </div>

            <form className="lookup-form" onSubmit={handleStreamLookupSubmit}>
              <input
                type="text"
                className="text-input"
                aria-label="Stream UTxO out-ref"
                placeholder="Paste <64-hex-txhash>#<index> or #stream=<txhash>#<index>"
                value={streamLookupInput}
                onChange={(e) => {
                  setStreamLookupInput(e.target.value);
                  setStreamLookupError(null);
                }}
              />
              <button type="submit" className="btn-primary">
                Load Stream
              </button>
              {quickStreamChoices.slice(0, 3).map((item) => (
                <button
                  key={item.outRef}
                  type="button"
                  className="btn-secondary"
                  onClick={() => openStreamHash(`#stream=${item.outRef}`)}
                >
                  {item.label}
                </button>
              ))}
            </form>

            {streamLookupError && (
              <div className="error-box small-gap">{streamLookupError}</div>
            )}

            {hasMalformedStreamHash && (
              <div className="error-box small-gap">
                <div>
                  <strong>Invalid Stream Link:</strong> Expected{" "}
                  <code>#stream=&lt;64-hex-txhash&gt;#&lt;index&gt;</code>.
                </div>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={clearStreamHash}
                >
                  Back to Overview
                </button>
              </div>
            )}

            {selectedStreamRef && !health?.configured && (
              <div className="empty-state small-gap">
                Configure a Preprod provider key in{" "}
                <code>frontend/.env.local</code> to inspect and claim this
                stream.
              </div>
            )}

            {selectedStreamRef &&
              health?.configured &&
              resolvingSelected &&
              !selectedResolution && (
                <p className="muted">
                  Inspecting stream UTxO on {network}...
                </p>
              )}

            {selectedStreamRef &&
              health?.configured &&
              selectedResolution?.kind === "not-found" && (
                <div className="error-box small-gap">
                  <div>
                    <strong>Stream Not Found / Rejected:</strong>{" "}
                    {selectedResolution.reason}
                  </div>
                </div>
              )}

            {selectedStreamRef &&
              health?.configured &&
              selectedResolution &&
              selectedResolution.kind !== "not-found" &&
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
                    <div className="claim-flow-header">
                      <div>
                        <p className="eyebrow">Treasury Sender (smart_wallet)</p>
                        <div className="mono small">
                          {manifest
                            ? shortenHash(manifest.scriptAddresses.wallet, 14, 10)
                            : "—"}
                        </div>
                        <div className="muted small mono">
                          Locker: {shortenHash(stream.datum.locker.hash, 12, 8)}
                        </div>
                      </div>

                      <div className="claim-flow-connector">
                        <StreamFlowConnector />
                        <span
                          className={`status-pill ${stream.verified ? "status-verified" : "status-unverified"}`}
                        >
                          {stream.verified ? "Verified Origin" : "Unverified"}
                        </span>
                      </div>

                      <div>
                        <p className="eyebrow">
                          Recipient ({stream.datum.beneficiary.kind})
                        </p>
                        <div className="mono small">
                          {shortenHash(stream.datum.beneficiary.hash, 14, 10)}
                        </div>
                        <div className="muted small">
                          {isUnspent ? stream.status : "Already Spent"}
                        </div>
                      </div>
                    </div>

                    {selectedResolution.kind === "spent" && (
                      <div className="warn-box small-gap">
                        <div>
                          <strong>Stream Already Spent:</strong>{" "}
                          {selectedResolution.reason}
                        </div>
                        <a
                          href={cardanoscanTxUrl(network, stream.txHash)}
                          target="_blank"
                          rel="noreferrer"
                          className="link"
                        >
                          <span>View creation tx</span>
                          <IconExternal size={14} />
                        </a>
                      </div>
                    )}

                    {!stream.verified && (
                      <p className="unverified-note small">
                        Unverified stream: the transaction that created this
                        UTxO did not spend the treasury wallet UTxO carrying the
                        WALLET NFT.
                      </p>
                    )}

                    <div
                      className={`stream-card small-gap ${stream.verified ? "" : "stream-unverified"}`}
                    >
                      <div className="stream-top">
                        <div>
                          <a
                            href={cardanoscanTxUrl(network, stream.txHash)}
                            target="_blank"
                            rel="noreferrer"
                            className="mono link"
                          >
                            <span>{stream.outRef}</span>
                            <IconExternal size={14} />
                          </a>
                          <div className="small muted">
                            Beneficiary ({stream.datum.beneficiary.kind}):{" "}
                            <span className="mono">
                              {stream.datum.beneficiary.hash}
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
                          <div className="inline-token-amount">
                            <TokenBadgeSvg symbol="tADA" />
                            <strong>{formatAda(stream.vestedLovelace)}</strong>
                            <span className="muted small">
                              / {formatAda(stream.totalAdaLovelace)} ({stream.vestedPercent}%)
                            </span>
                          </div>
                        </div>
                        <div>
                          <span className="muted small">Withdrawable Now</span>
                          <div className="inline-token-amount">
                            <TokenBadgeSvg symbol="tADA" />
                            <strong>
                              {isUnspent
                                ? formatAda(prereqs.withdrawableNowLovelace)
                                : "0.00 tADA (spent)"}
                            </strong>
                          </div>
                        </div>
                        <div>
                          <span className="muted small">
                            {isUnspent ? "Locked in UTxO" : "Historical Lock Amount"}
                          </span>
                          <div className="inline-token-amount">
                            <TokenBadgeSvg symbol="tADA" />
                            <span>{formatAda(stream.heldLovelace)}</span>
                          </div>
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

                    <div className="claim-box">
                      <div className="section-header">
                        <div>
                          <h3>Beneficiary Claim (Lace CIP-30 · Preprod)</h3>
                          <p className="muted small">
                            Uses published vesting reference script{" "}
                            <code>
                              {manifest
                                ? `${shortenHash(manifest.referenceScripts.vesting.txHash, 10, 6)}#${manifest.referenceScripts.vesting.outputIndex}`
                                : "—"}
                            </code>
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
                                <IconRefresh size={15} />
                                <span>
                                  {walletBusy
                                    ? "Checking..."
                                    : "Refresh Lace Checks"}
                                </span>
                              </button>
                              <button
                                type="button"
                                className="btn-secondary"
                                onClick={handleDisconnectWallet}
                                disabled={claiming}
                              >
                                Disconnect Lace
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="btn-secondary"
                              onClick={() => void handleConnectLace()}
                              disabled={walletBusy}
                            >
                              <IconWallet size={15} />
                              <span>
                                {walletBusy
                                  ? "Connecting Lace..."
                                  : "Connect Lace (Preprod)"}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>

                      {walletError && (
                        <div className="error-box small-gap">
                          <div>
                            <strong>Lace Connection Error:</strong> {walletError}
                          </div>
                        </div>
                      )}

                      {walletState && (
                        <div className="chain-meta-strip small-gap">
                          <div className="chain-meta-cell">
                            <span className="eyebrow">Connected Address</span>
                            <span className="mono small">
                              {shortenHash(walletState.changeAddress, 16, 12)}
                            </span>
                          </div>
                          <div className="chain-meta-cell">
                            <span className="eyebrow">Wallet UTxOs / Collateral</span>
                            <span className="tabular-nums small">
                              {walletState.utxoCount} UTxO(s) ·{" "}
                              {walletState.collateralCount} collateral
                            </span>
                          </div>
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
                          <div>
                            <strong>Claim Failed:</strong> {claimError}
                          </div>
                        </div>
                      )}

                      {claimTxHash && (
                        <div className="success-box small-gap">
                          <div>
                            <strong>Claim Transaction Submitted:</strong>{" "}
                            <span className="mono">{claimTxHash}</span>
                          </div>
                          <div className="hero-actions">
                            {renderCopyButton(
                              "claim-tx-hash",
                              claimTxHash,
                              "Copy Tx Hash",
                            )}
                            <a
                              href={cardanoscanTxUrl(network, claimTxHash)}
                              target="_blank"
                              rel="noreferrer"
                              className="link"
                            >
                              <span>Cardanoscan</span>
                              <IconExternal size={14} />
                            </a>
                          </div>
                        </div>
                      )}

                      <div className="claim-actions">
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={!prereqs.canClaim || claiming || !laceApi}
                          onClick={() => void handleClaimWithLace()}
                        >
                          <IconWallet size={16} />
                          <span>
                            {claiming
                              ? "Building & Signing in Lace..."
                              : `Claim ${formatAda(prereqs.withdrawableNowLovelace)} with Lace`}
                          </span>
                        </button>
                      </div>
                    </div>
                  </>
                );
              })()}
          </section>
        )}

        {/* Alternating Rounded Sections */}
        {!isClaimViewOpen && (
          <>
            {/* 1. DARK BAND: Hero */}
            <section
              id="hero-section"
              className="band band-dark bg-grid-dark hero-band"
            >
              <div className="hero-glow">
                <p className="eyebrow">
                  Cardano {network} · Autonomous Grant &amp; Payroll Treasury
                </p>
                <h1 className="hero-headline">
                  Treasury money that can only leave as a stream
                </h1>
                <p className="hero-lead">
                  OuroGrants pairs a Plutus V3 smart wallet and rolling period
                  budget with a custom <code>stream_guard</code> withdrawal
                  validator—so treasury ADA can only move into verifiable{" "}
                  <code>linear_vesting</code> schedules.
                </p>

                <div className="hero-cta-row">
                  <button
                    type="button"
                    className="btn-pill-primary"
                    onClick={() => navigateToSection("overview-section")}
                  >
                    Open dashboard
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => navigateToSection("how-it-works-section")}
                  >
                    How it works
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={toggleClaimViewFromNavbar}
                  >
                    <IconWallet size={15} />
                    <span>Claim View (#stream=...)</span>
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => void loadAll(true)}
                    disabled={loading || refreshing}
                  >
                    <IconRefresh size={15} />
                    <span>
                      {refreshing ? "Refreshing..." : "Refresh Chain State"}
                    </span>
                  </button>
                </div>

                <div className="hero-meta-bar">
                  <div className="pill-row">
                    <span className="pill">
                      <IconShield size={14} />
                      <span>stream_guard: unit-tested &amp; self-reviewed</span>
                    </span>
                    <span className="pill">
                      <span>Profile: {activeProfile}.json</span>
                    </span>
                  </div>
                  <span className="pill tabular-nums">
                    Auto-poll 15s
                    {dashboard
                      ? ` · Window rem ${formatCountdownMs(periodRemainingMs)}`
                      : ""}
                  </span>
                </div>
              </div>

              <div className="hero-wave-footer">
                <HeroStreamWave />
              </div>
            </section>

            {/* 2. OFF-WHITE BAND: How It Works in Four Steps */}
            <section
              id="how-it-works-section"
              className="band band-light bg-grid-light"
            >
              <div className="section-header">
                <div className="section-heading-stack">
                  <p className="eyebrow">How It Works</p>
                  <h2>Four enforced steps from custody to claim</h2>
                  <p className="secondary">
                    Composed from <code>ContractsLibrary v0.2.0</code> plus the{" "}
                    <code>stream_guard</code> Aiken withdrawal validator.
                  </p>
                </div>
              </div>

              <div className="steps-grid">
                {HOW_IT_WORKS_STEPS.map((item) => (
                  <article className="step-card" key={item.step}>
                    <span className="step-badge">{item.step}</span>
                    <h3>{item.title}</h3>
                    <p>{item.body}</p>
                  </article>
                ))}
              </div>
            </section>

            {/* 3. DARK BAND: Live Preprod Numbers (hide unavailable metrics) */}
            <section
              id="live-numbers-section"
              className="band band-dark bg-grid-dark"
            >
              <div className="section-header">
                <div className="section-heading-stack">
                  <p className="eyebrow">Live Preprod Numbers</p>
                  <h2>On-chain treasury telemetry</h2>
                  <p className="secondary">
                    Read live through the local Blockfrost proxy from{" "}
                    <code>deployments/{activeProfile}.json</code>; unverified
                    shared-address UTxOs are excluded.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => void loadAll(true)}
                  disabled={loading || refreshing}
                >
                  <IconRefresh size={15} />
                  <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
                </button>
              </div>

              {loading && !dashboard ? (
                <p className="muted">Loading live Preprod metrics...</p>
              ) : !health?.configured ? (
                <div className="empty-state">
                  Configure a Preprod provider key in{" "}
                  <code>frontend/.env.local</code> to load live Preprod numbers.
                </div>
              ) : !dashboard ? (
                <div className="empty-state">
                  Live Preprod metrics are currently unavailable.
                </div>
              ) : (
                <div className="stats-grid">
                  <article className="stat-card">
                    <span className="eyebrow">Treasury Balance</span>
                    <div className="stat-number">
                      {formatAda(dashboard.treasury.lovelace)}
                    </div>
                    <p className="small muted" style={{ margin: "0.4rem 0 0" }}>
                      {dashboard.treasury.hasWalletNft
                        ? "WALLET NFT verified"
                        : "WALLET NFT missing"}
                    </p>
                  </article>

                  <article className="stat-card">
                    <span className="eyebrow">Open Verified Locked</span>
                    <div className="stat-number">
                      {formatAda(
                        dashboard.operationsSummary
                          .openVerifiedStreamsLockedLovelace,
                      )}
                    </div>
                    <p className="small muted" style={{ margin: "0.4rem 0 0" }}>
                      {dashboard.streamTotals.verifiedCount} verified stream(s)
                    </p>
                  </article>

                  <article className="stat-card">
                    <span className="eyebrow">Claimable Right Now</span>
                    <div className="stat-number">
                      {formatAda(
                        dashboard.operationsSummary.totalWithdrawableNowLovelace,
                      )}
                    </div>
                    <p className="small muted" style={{ margin: "0.4rem 0 0" }}>
                      Accrued at Block #{dashboard.chainTip.height}
                    </p>
                  </article>

                  <article className="stat-card">
                    <span className="eyebrow">Period Headroom</span>
                    <div className="stat-number">
                      {formatAda(
                        dashboard.operationsSummary.periodHeadroomLovelace,
                      )}
                    </div>
                    <p className="small muted" style={{ margin: "0.4rem 0 0" }}>
                      {dashboard.periodUsage.utilizationPercent}% of cap used
                    </p>
                  </article>
                </div>
              )}
            </section>

            {/* 4. OFF-WHITE BAND: Treasury Vault, Period Cap & Operations Rollup */}
            <section id="overview-section" className="band band-light">
              <div className="section-header">
                <div className="section-heading-stack">
                  <p className="eyebrow">
                    OuroLabs · Cardano {network} · {activeProfile}.json
                  </p>
                  <h2>Autonomous Grant Treasury</h2>
                </div>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => void loadAll(true)}
                  disabled={loading || refreshing}
                >
                  <IconRefresh size={15} />
                  <span>
                    {refreshing ? "Refreshing..." : "Refresh Chain State"}
                  </span>
                </button>
              </div>

              <div className="hero-split">
                <article className="light-card">
                  <div className="section-header">
                    <div>
                      <p className="eyebrow">Treasury Vault Balance</p>
                      <h3>Smart Wallet Treasury</h3>
                    </div>
                    <span
                      className={`badge ${
                        dashboard
                          ? dashboard.treasury.hasWalletNft
                            ? "ok"
                            : "err"
                          : ""
                      }`}
                    >
                      {dashboard
                        ? dashboard.treasury.hasWalletNft
                          ? "WALLET NFT Verified"
                          : "WALLET NFT Missing"
                        : "Checking NFT..."}
                    </span>
                  </div>

                  <div className="treasury-hero-balance">
                    <AdaStreamCoin />
                    <div className="display-figure">
                      {dashboard
                        ? formatAda(dashboard.treasury.lovelace)
                        : loading
                          ? "Syncing..."
                          : "—"}
                    </div>
                    <TokenBadgeSvg symbol="tADA" />
                  </div>

                  {dashboard && dashboard.treasury.otherAssets.length > 0 && (
                    <div className="pill-row">
                      {dashboard.treasury.otherAssets.map((asset) => (
                        <span key={asset.unit} className="pill tabular-nums">
                          <TokenBadgeSvg symbol={inferTokenSymbol(asset.unit)} />
                          <span>
                            {asset.quantity} {inferTokenSymbol(asset.unit)}
                          </span>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="chain-meta-strip small-gap">
                    <div className="chain-meta-cell">
                      <span className="eyebrow">Chain Clock (blocks/latest)</span>
                      <strong>
                        {dashboard
                          ? formatChainUtc(dashboard.chainTip.timeMs)
                          : loading
                            ? "Syncing chain tip..."
                            : "Unavailable"}
                      </strong>
                      <span className="muted small tabular-nums">
                        Block #{dashboard?.chainTip.height ?? "—"} · Slot{" "}
                        {dashboard?.chainTip.slot ?? "—"} · Epoch{" "}
                        {dashboard?.chainTip.epoch ?? "—"}
                      </span>
                    </div>

                    <div className="chain-meta-cell">
                      <span className="eyebrow">Smart Wallet UTxO</span>
                      <span className="mono small">
                        {dashboard?.treasury.utxoRef
                          ? shortenHash(dashboard.treasury.utxoRef, 12, 8)
                          : "Not found on chain"}
                      </span>
                      <div className="pill-row">
                        {dashboard?.treasury.utxoRef &&
                          renderCopyButton(
                            "hero-wallet-utxo",
                            dashboard.treasury.utxoRef,
                            "Copy UTxO Ref",
                          )}
                        {manifest &&
                          renderCopyButton(
                            "hero-wallet-addr",
                            manifest.scriptAddresses.wallet,
                            "Copy Address",
                          )}
                      </div>
                    </div>
                  </div>
                </article>

                <article className="dark-card">
                  <div className="section-header">
                    <div>
                      <p className="eyebrow">Spending Controls</p>
                      <h3>Rolling Period Cap</h3>
                    </div>
                    <span className="pill tabular-nums">
                      {dashboard
                        ? `${dashboard.periodUsage.utilizationPercent}% used`
                        : "—"}
                    </span>
                  </div>

                  <div className="rollup-metric-value">
                    {dashboard
                      ? `${formatAda(dashboard.periodUsage.activeSpentLovelace)} / ${formatAda(dashboard.periodUsage.maxSpendLovelace, 0)}`
                      : manifest
                        ? `0.00 tADA / ${formatAda(BigInt(manifest.parameters.periodLimit.maxSpendLovelace), 0)}`
                        : "—"}
                  </div>
                  <div className="small muted tabular-nums">
                    Remaining headroom:{" "}
                    <strong>
                      {dashboard
                        ? formatAda(dashboard.periodUsage.activeRemainingLovelace)
                        : "—"}
                    </strong>{" "}
                    · Window{" "}
                    {formatDurationMs(
                      manifest?.parameters.periodLimit.intervalMs ?? 3_600_000,
                    )}
                  </div>

                  <div className="progress-track" aria-label="Period budget usage">
                    <div
                      className="progress-fill"
                      style={{
                        width: `${dashboard?.periodUsage.utilizationPercent ?? 0}%`,
                      }}
                    />
                  </div>

                  <div
                    style={{
                      borderTop: "1px solid rgba(255,255,255,0.10)",
                      marginTop: "0.95rem",
                      paddingTop: "0.95rem",
                    }}
                  >
                    <h3
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "0.45rem",
                      }}
                    >
                      <IconShield size={16} />
                      <span>stream_guard Policy Rules</span>
                    </h3>
                    <dl className="compact-dl">
                      <dt>Max Release / Stream</dt>
                      <dd>
                        {manifest
                          ? formatAda(
                              BigInt(
                                manifest.parameters.streamGuard
                                  .maxReleaseLovelace,
                              ),
                            )
                          : "—"}
                      </dd>
                      <dt>Min Duration / Min Grace</dt>
                      <dd>
                        {manifest
                          ? `${formatDurationMs(manifest.parameters.streamGuard.minDurationMs)} · ${formatDurationMs(manifest.parameters.streamGuard.minGraceMs)}`
                          : "—"}
                      </dd>
                      <dt>Multisig Threshold</dt>
                      <dd>
                        {threshold} of {members.length} signers
                      </dd>
                      <dt>Configured Locker</dt>
                      <dd className="address-row">
                        <span className="mono">
                          {manifest ? shortenHash(manifest.locker.hash, 10, 8) : "—"}
                        </span>
                      </dd>
                    </dl>
                    <p className="muted small" style={{ marginBottom: 0, marginTop: "0.75rem" }}>
                      Validator disclosure: <code>stream_guard</code> is
                      unit-tested and self-reviewed (not independently audited).
                    </p>
                  </div>
                </article>
              </div>

              {/* Operations & Treasury Rollup */}
              <div id="rollup-section" className="section-spacer">
                <div className="section-header">
                  <div>
                    <p className="eyebrow">Treasury Accounting</p>
                    <h3>Operations &amp; Treasury Rollup</h3>
                    <p className="secondary small" style={{ margin: "0.35rem 0 0" }}>
                      Read-only aggregation computed strictly from verified
                      Preprod treasury chain data (<code>WALLET</code> NFT
                      provenance), excluding unverified UTxOs.
                    </p>
                  </div>
                  <div className="pill-row">
                    {statusFilter !== "all" && (
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => setStatusFilter("all")}
                      >
                        Clear Status ({statusFilter}) ×
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => navigateToSection("active-streams-section")}
                    >
                      Jump to Streams ↓
                    </button>
                  </div>
                </div>

                {loading && !dashboard ? (
                  <p className="muted">
                    Computing operations rollup from chain state...
                  </p>
                ) : !health?.configured ? (
                  <div className="empty-state">
                    Configure a Preprod provider key in{" "}
                    <code>frontend/.env.local</code> to compute operations
                    rollups.
                  </div>
                ) : error && !dashboard ? (
                  <div className="empty-state">
                    Operations rollup unavailable until chain queries succeed.
                  </div>
                ) : dashboard ? (
                  <>
                    <div className="rollup-metrics-grid">
                      <div className="rollup-metric-tile">
                        <span className="eyebrow">Treasury ADA Balance</span>
                        <div className="rollup-metric-value inline-token-amount">
                          <TokenBadgeSvg symbol="tADA" />
                          <span>
                            {formatAda(
                              dashboard.operationsSummary
                                .treasuryBalanceLovelace,
                            )}
                          </span>
                        </div>
                      </div>

                      <div className="rollup-metric-tile">
                        <span className="eyebrow">Open Verified Locked</span>
                        <div className="rollup-metric-value inline-token-amount">
                          <TokenBadgeSvg symbol="tADA" />
                          <span>
                            {formatAda(
                              dashboard.operationsSummary
                                .openVerifiedStreamsLockedLovelace,
                            )}
                          </span>
                        </div>
                      </div>

                      <div className="rollup-metric-tile">
                        <span className="eyebrow">Claimable Right Now</span>
                        <div className="rollup-metric-value inline-token-amount">
                          <TokenBadgeSvg symbol="tADA" />
                          <span>
                            {formatAda(
                              dashboard.operationsSummary
                                .totalWithdrawableNowLovelace,
                            )}
                          </span>
                        </div>
                      </div>

                      <div className="rollup-metric-tile">
                        <span className="eyebrow">Period Headroom</span>
                        <div className="rollup-metric-value inline-token-amount">
                          <TokenBadgeSvg symbol="tADA" />
                          <span>
                            {formatAda(
                              dashboard.operationsSummary.periodHeadroomLovelace,
                            )}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="rollup-subgrid">
                      <div className="rollup-panel">
                        <div className="section-header">
                          <h3>Open Verified Stream Statuses</h3>
                          {dashboard.operationsSummary.unverifiedExcludedCount >
                            0 && (
                            <span className="pill status-unverified">
                              {
                                dashboard.operationsSummary
                                  .unverifiedExcludedCount
                              }{" "}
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
                                dashboard.operationsSummary
                                  .vestingInProgressCount,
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
                              onClick={() =>
                                handleSelectStatusFromRollup(statusKey)
                              }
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
                          <span className="small muted">
                            Remaining unvested milestones
                          </span>
                        </div>
                        {dashboard.operationsSummary.upcomingUnlocksByDate
                          .length === 0 ? (
                          <div className="empty-state">
                            No remaining unvested UTC unlock milestones across
                            open verified streams.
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
                                        <span className="inline-token-amount">
                                          <TokenBadgeSvg symbol="tADA" />
                                          <strong>
                                            {formatAda(day.totalAmountLovelace)}
                                          </strong>
                                        </span>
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
                  </>
                ) : (
                  <div className="empty-state">
                    No treasury rollup state loaded yet.
                  </div>
                )}
              </div>
            </section>

            {/* 5. DARK BAND: Programs & Categories (Label 67400 Public Accounting) */}
            <section
              id="programs-categories-section"
              className="band band-dark"
            >
              <div className="section-header">
                <div className="section-heading-stack">
                  <p className="eyebrow">Public Accounting Visibility</p>
                  <h2>
                    Programs &amp; Categories (Label{" "}
                    {OUROGRANTS_ACCOUNTING_METADATA_LABEL} Public Accounting)
                  </h2>
                  <p className="secondary small">
                    Aggregated from optional transaction metadata label{" "}
                    <code>{OUROGRANTS_ACCOUNTING_METADATA_LABEL}</code> across{" "}
                    <strong>verified</strong> treasury releases only (
                    <code>WALLET</code> NFT provenance). Label 67400 metadata is
                    strictly public accounting visibility and is never enforced
                    on-chain; spending rules remain enforced by{" "}
                    <code>lovelace_spending_period_limit</code> and the
                    unit-tested, self-reviewed <code>stream_guard</code>{" "}
                    validator.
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
                      Clear Filter ({categoryFilter}) ×
                    </button>
                  )}
                </div>
              </div>

              {loading && !dashboard ? (
                <p className="muted">
                  Aggregating transaction accounting metadata...
                </p>
              ) : !health?.configured ? (
                <div className="empty-state">
                  Configure a Preprod provider key in{" "}
                  <code>frontend/.env.local</code> to inspect category &amp;
                  program spend breakdowns.
                </div>
              ) : !dashboard || dashboard.categoryBreakdown.length === 0 ? (
                <div className="empty-state">
                  No verified treasury releases recorded yet for accounting
                  categorization.
                </div>
              ) : (
                <div className="dark-card category-table-wrap">
                  <table className="category-table">
                    <thead>
                      <tr>
                        <th>Category</th>
                        <th>Programs</th>
                        <th>Verified Releases</th>
                        <th>Active Locked</th>
                        <th>Active Vested</th>
                        <th>Action</th>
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
                              <span className="pill meta-category">
                                {row.category}
                              </span>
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
                              <span className="inline-token-amount">
                                <TokenBadgeSvg symbol="tADA" />
                                <strong>{formatAda(row.releasedLovelace)}</strong>
                              </span>{" "}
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
                                {isSelected ? "Clear Filter" : "Filter Category"}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* 6. OFF-WHITE BAND: Active Streams & Activity Timeline */}
            <section id="streams-contracts-section" className="band band-light">
              <div id="active-streams-section">
                <div className="section-header">
                  <div className="section-heading-stack">
                    <p className="eyebrow">Linear Vesting UTxOs</p>
                    <h2>Active Vesting Streams (Live Chain-Time Ticker)</h2>
                    <p className="secondary small">
                      UTxOs at{" "}
                      <code>
                        {manifest
                          ? shortenHash(manifest.scriptAddresses.vesting, 14, 8)
                          : "vesting"}
                      </code>{" "}
                      whose inline <code>VestingDatum.locker</code> matches{" "}
                      <code>
                        {manifest
                          ? shortenHash(manifest.locker.hash, 10, 6)
                          : "manifest"}
                      </code>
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
                          className="btn-secondary"
                          onClick={() => {
                            setCategoryFilter("all");
                            setStatusFilter("all");
                          }}
                        >
                          Clear Filter ×
                        </button>
                      )}
                      <span className="pill">
                        {dashboard.streamTotals.verifiedCount} verified ·{" "}
                        {formatAda(
                          dashboard.streamTotals.verifiedLockedLovelace,
                        )}{" "}
                        locked
                      </span>
                      {dashboard.streamTotals.unverifiedCount > 0 && (
                        <span className="pill status-unverified">
                          {dashboard.streamTotals.unverifiedCount} unverified
                          (excluded)
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {loading && !dashboard ? (
                  <p className="muted">
                    Querying linear_vesting UTxOs from {network}...
                  </p>
                ) : !health?.configured ? (
                  <div className="empty-state">
                    Configure a Preprod provider key in{" "}
                    <code>frontend/.env.local</code> to query active vesting
                    streams.
                  </div>
                ) : dashboard && filteredStreams.length === 0 ? (
                  <div className="empty-state">
                    {categoryFilter !== "all" || statusFilter !== "all" ? (
                      <>
                        <span>
                          <strong>No active streams matching filter</strong>
                          {categoryFilter !== "all"
                            ? ` category "${categoryFilter}"`
                            : ""}
                          {statusFilter !== "all"
                            ? ` status "${statusFilter}"`
                            : ""}
                          .
                        </span>
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => {
                            setCategoryFilter("all");
                            setStatusFilter("all");
                          }}
                        >
                          Clear Filter
                        </button>
                      </>
                    ) : (
                      <span>
                        <strong>No active streams currently locked</strong> for
                        locker{" "}
                        <code>
                          {manifest
                            ? shortenHash(manifest.locker.hash, 10, 6)
                            : ""}
                        </code>
                        . Settled streams appear in Activity Timeline below.
                      </span>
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
                              <span>
                                {shortenHash(stream.txHash, 12, 8)}#
                                {stream.outputIndex}
                              </span>
                              <IconExternal size={14} />
                            </a>
                            <div className="address-row small muted">
                              <span>
                                Beneficiary:{" "}
                                <span className="mono">
                                  {shortenHash(
                                    stream.datum.beneficiary.hash,
                                    12,
                                    8,
                                  )}
                                </span>
                              </span>
                              {renderCopyButton(
                                `beneficiary-${stream.outRef}`,
                                stream.datum.beneficiary.hash,
                                "Copy Beneficiary",
                              )}
                            </div>
                            {renderAccountingMetaTags(
                              stream.accountingMetadata,
                              false,
                            )}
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
                            Unverified stream: the transaction that created this
                            UTxO did not spend the treasury wallet UTxO carrying
                            the WALLET NFT (excluded from verified totals).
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
                            <span className="muted small">
                              Vested (at chain tip)
                            </span>
                            <div className="inline-token-amount">
                              <TokenBadgeSvg symbol="tADA" />
                              <strong>{formatAda(stream.vestedLovelace)}</strong>
                              <span className="muted small">
                                / {formatAda(stream.totalAdaLovelace)} (
                                {stream.vestedPercent}%)
                              </span>
                            </div>
                          </div>
                          <div>
                            <span className="muted small">Claimable Now</span>
                            <div className="inline-token-amount">
                              <TokenBadgeSvg symbol="tADA" />
                              <strong>
                                {formatAda(stream.claimableNowLovelace)}
                              </strong>
                            </div>
                          </div>
                          <div>
                            <span className="muted small">Locked in UTxO</span>
                            <div className="inline-token-amount">
                              <TokenBadgeSvg symbol="tADA" />
                              <span>{formatAda(stream.heldLovelace)}</span>
                            </div>
                          </div>
                        </div>

                        <div className="stream-schedule small muted">
                          <span>
                            Start: {formatChainUtc(stream.datum.startTime)}
                          </span>
                          <span>End: {formatChainUtc(stream.datum.endTime)}</span>
                          <span>
                            Recovery:{" "}
                            {formatChainUtc(stream.datum.recoveryTime)}
                          </span>
                          <span className="stream-link-actions">
                            {renderCopyButton(
                              `ref-${stream.outRef}`,
                              stream.outRef,
                              "Copy Stream Ref",
                            )}
                            {renderCopyButton(
                              `link-${stream.outRef}`,
                              buildClaimLinkUrl(
                                typeof window !== "undefined"
                                  ? window.location.origin
                                  : "",
                                stream.txHash,
                                stream.outputIndex,
                              ),
                              "Copy Claim Link",
                            )}
                            <a
                              href={streamHashHref(
                                stream.txHash,
                                stream.outputIndex,
                              )}
                              className="btn-secondary"
                              onClick={(e) => {
                                e.preventDefault();
                                openStreamHash(
                                  streamHashHref(
                                    stream.txHash,
                                    stream.outputIndex,
                                  ),
                                );
                              }}
                            >
                              Open Claim View →
                            </a>
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>

              {/* Activity Timeline */}
              <div className="section-spacer">
                <div className="section-header">
                  <div>
                    <p className="eyebrow">On-Chain History</p>
                    <h3>Activity Timeline</h3>
                    <p className="secondary small" style={{ margin: "0.35rem 0 0" }}>
                      Chronological on-chain events across settings,
                      smart_wallet, reference scripts, and locker-matched
                      vesting streams.
                    </p>
                  </div>
                  {dashboard && (
                    <span className="pill">
                      {filteredActivity.length} event(s)
                    </span>
                  )}
                </div>

                {loading && !dashboard ? (
                  <p className="muted">
                    Loading {network} transaction history...
                  </p>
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
                        className="timeline-item"
                        key={event.txHash}
                      >
                        <div>
                          <div className="badge-group">
                            <span className="event-kind">{event.kind}</span>
                            <span
                              className={`status-pill ${event.verified ? "status-verified" : "status-unverified"}`}
                            >
                              {event.verified ? "Verified" : "Unverified"}
                            </span>
                          </div>
                          <div className="small muted tabular-nums">
                            Block #{event.blockHeight} ·{" "}
                            {formatChainUtc(event.blockTimeMs)}
                          </div>
                        </div>

                        <div>
                          <div>{event.summary}</div>
                          {renderAccountingMetaTags(
                            event.accountingMetadata,
                            false,
                          )}
                          {event.streamRef && (
                            <div className="small muted mono">
                              Stream UTxO:{" "}
                              <a
                                href={`#stream=${event.streamRef}`}
                                className="link"
                                onClick={(e) => {
                                  e.preventDefault();
                                  openStreamHash(`#stream=${event.streamRef}`);
                                }}
                              >
                                {shortenHash(event.streamRef, 12, 8)}
                              </a>
                            </div>
                          )}
                        </div>

                        <div className="timeline-right">
                          {event.lovelaceDelta && (
                            <span className="delta inline-token-amount">
                              <TokenBadgeSvg symbol="tADA" />
                              <span>{event.lovelaceDelta}</span>
                            </span>
                          )}
                          <div className="pill-row">
                            {renderCopyButton(
                              `tx-${event.txHash}`,
                              event.txHash,
                              "Copy Tx",
                            )}
                            <a
                              href={cardanoscanTxUrl(network, event.txHash)}
                              target="_blank"
                              rel="noreferrer"
                              className="mono link small"
                            >
                              <span>{shortenHash(event.txHash, 8, 6)}</span>
                              <IconExternal size={13} />
                            </a>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* 7. DARK BAND: Security Rules & Trust Statement */}
            <section
              id="security-section"
              className="band band-dark bg-grid-dark"
            >
              <div className="section-header">
                <div className="section-heading-stack">
                  <p className="eyebrow">Security Rules</p>
                  <h2>On-chain invariants and honest trust limits</h2>
                </div>
              </div>

              <div className="security-grid">
                <article className="dark-card">
                  <span className="eyebrow">Validator Enforcements</span>
                  <h3>What stream_guard checks on every withdrawal</h3>
                  <ul className="rule-list">
                    {SECURITY_RULES.map((rule, idx) => (
                      <li key={rule}>
                        <span className="rule-num">0{idx + 1}</span>
                        <span>{rule}</span>
                      </li>
                    ))}
                  </ul>
                </article>

                <article className="dark-card">
                  <span className="eyebrow">Trust Statement</span>
                  <h3>Explicit governance &amp; review posture</h3>
                  <ul className="rule-list">
                    <li>
                      <span className="rule-num">A</span>
                      <span>
                        <strong>Not independently audited:</strong>{" "}
                        <code>stream_guard</code> is unit-tested and
                        self-reviewed, not audited by an external security firm.
                      </span>
                    </li>
                    <li>
                      <span className="rule-num">B</span>
                      <span>
                        <strong>Admin can reconfigure:</strong> the smart wallet
                        admin can update signers, pause status, or settings
                        UTxO parameters without moving vault funds.
                      </span>
                    </li>
                    <li>
                      <span className="rule-num">C</span>
                      <span>
                        <strong>Locker recovery window:</strong> unclaimed funds
                        may be recovered to the configured locker once{" "}
                        <code>recovery_time</code> passes.
                      </span>
                    </li>
                  </ul>
                </article>
              </div>
            </section>

            {/* 8. OFF-WHITE BAND: Deployed Contracts & Off-Chain Builders */}
            <section
              id="deployed-contracts-section"
              className="band band-light"
            >
              {manifest && (
                <div>
                  <div className="section-header">
                    <div className="section-heading-stack">
                      <p className="eyebrow">
                        Manifest: deployments/{activeProfile}.json · {network}
                      </p>
                      <h2>Deployed Script Addresses &amp; Reference Scripts</h2>
                    </div>
                  </div>

                  <div className="deployed-grid">
                    <div className="light-card">
                      <h3>Script &amp; Treasury Addresses</h3>
                      <dl className="compact-dl">
                        {(
                          [
                            ["smart_wallet (treasury)", manifest.scriptAddresses.wallet],
                            ["settings", manifest.scriptAddresses.settings],
                            ["linear_vesting", manifest.scriptAddresses.vesting],
                            [
                              "reference_script_store",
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
                                <span>{shortenHash(addr, 16, 12)}</span>
                                <IconExternal size={13} />
                              </a>
                              {renderCopyButton(
                                `addr-${label}`,
                                addr,
                                "Copy Address",
                              )}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>

                    <div className="light-card">
                      <h3>Policy IDs &amp; Script Hashes</h3>
                      <dl className="compact-dl">
                        {(
                          [
                            ["settings", manifest.policyIds.settings],
                            ["smart_wallet", manifest.policyIds.smartWallet],
                            ["WALLET NFT Unit", manifest.walletNftUnit],
                            ["linear_vesting", manifest.scriptHashes.vesting],
                            [
                              "lovelace_spending_period_limit",
                              manifest.scriptHashes.periodLimit,
                            ],
                            ["stream_guard", manifest.scriptHashes.streamGuard],
                          ] as const
                        ).map(([label, val]) => (
                          <div key={label} className="kv-row">
                            <dt>{label}</dt>
                            <dd className="address-row">
                              <span className="mono">
                                {shortenHash(val, 14, 10)}
                              </span>
                              {renderCopyButton(`hash-${label}`, val, "Copy")}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  </div>

                  <h3 className="ref-heading">
                    Published Reference Script Out-Refs
                  </h3>
                  <div className="ref-list">
                    {Object.entries(manifest.referenceScripts).map(
                      ([role, ref]) => {
                        const outRef = `${ref.txHash}#${ref.outputIndex}`;
                        return (
                          <div className="ref-item" key={role}>
                            <span className="pill">{role}</span>
                            <a
                              href={cardanoscanTxUrl(network, ref.txHash)}
                              target="_blank"
                              rel="noreferrer"
                              className="mono link small"
                            >
                              <span>
                                {shortenHash(ref.txHash, 10, 6)}#
                                {ref.outputIndex}
                              </span>
                              <IconExternal size={13} />
                            </a>
                            <span className="mono small muted">
                              {shortenHash(ref.scriptHash, 8, 6)}
                            </span>
                            {renderCopyButton(
                              `refscript-${role}`,
                              outRef,
                              "Copy OutRef",
                            )}
                          </div>
                        );
                      },
                    )}
                  </div>
                </div>
              )}

              <div id="cli-reference-section" className="section-spacer">
                <div className="section-header">
                  <div className="section-heading-stack">
                    <p className="eyebrow">Operator &amp; SDK Reference</p>
                    <h3>Off-Chain CLI &amp; Builder Conventions</h3>
                    <p className="secondary small">
                      Treasury release, batch, and recovery signing remains
                      exclusively in CLI / multisig wallets (
                      <code>off-chain/.env.local</code>) and never enters the
                      browser UI or local proxy. Batch spec helpers and label{" "}
                      {OUROGRANTS_ACCOUNTING_METADATA_LABEL} metadata are
                      off-chain conventions for public accounting visibility, not
                      on-chain enforcement.
                    </p>
                  </div>
                </div>

                <div className="cli-grid">
                  {OFFCHAIN_SDK_BUILDERS.map((entry) => (
                    <div key={entry.symbol} className="cli-tile">
                      <div className="badge-group">
                        <code>{entry.symbol}</code>
                        <span className="small muted">{entry.kind}</span>
                      </div>
                      <p className="small secondary">{entry.note}</p>
                    </div>
                  ))}
                </div>

                <div className="cli-cmd-bar">
                  <code className="small">{CLI_RELEASE_TEMPLATE}</code>
                  {renderCopyButton(
                    "cli-release-cmd",
                    CLI_RELEASE_TEMPLATE,
                    "Copy Command",
                  )}
                </div>
              </div>
            </section>

            {/* 9. DARK BAND: FAQ Accordion */}
            <section id="faq-section" className="band band-dark">
              <div className="section-header">
                <div className="section-heading-stack">
                  <p className="eyebrow">FAQ</p>
                  <h2>Common questions about OuroGrants</h2>
                </div>
              </div>

              <div className="faq-list">
                {FAQ_ITEMS.map((item, idx) => {
                  const isOpen = openFaqIndex === idx;
                  const panelId = `faq-panel-${idx}`;
                  return (
                    <div
                      key={item.q}
                      className="faq-item"
                      data-open={isOpen ? "true" : "false"}
                    >
                      <button
                        type="button"
                        className="faq-trigger"
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        onClick={() =>
                          setOpenFaqIndex((prev) => (prev === idx ? null : idx))
                        }
                      >
                        <span>{item.q}</span>
                        <IconChevronDown size={18} className="faq-chevron" />
                      </button>
                      {isOpen && (
                        <div id={panelId} className="faq-panel">
                          {item.a}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}

        {/* 10. FOOTER BAND: Huge faint OUROGRANTS wordmark */}
        <footer className="band band-dark bg-grid-dark footer-band">
          <div className="footer-top">
            <div className="brand-lockup" style={{ pointerEvents: "none" }}>
              <OuroGrantsMark />
              <div>
                <div className="brand-title">OuroGrants</div>
                <div className="small muted">
                  Cardano {network} · Team OuroLabs ·{" "}
                  <code>stream_guard</code> unit-tested &amp; self-reviewed (not
                  independently audited)
                </div>
              </div>
            </div>

            <div className="footer-links">
              <button
                type="button"
                className="btn-pill-primary"
                onClick={() => navigateToSection("overview-section")}
              >
                Open dashboard
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => navigateToSection("security-section")}
              >
                Security rules
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => navigateToSection("deployed-contracts-section")}
              >
                Contracts
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => navigateToSection("faq-section")}
              >
                FAQ
              </button>
            </div>
          </div>

          <div className="footer-wordmark-wrap" aria-hidden="true">
            <span className="footer-wordmark">OUROGRANTS</span>
          </div>
        </footer>
      </main>
    </>
  );
}
