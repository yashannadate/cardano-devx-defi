import { MotionConfig } from "framer-motion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { HomeHeroVisual } from "./components/HomeHeroVisual";
import {
  AdaStreamCoin,
  ClaimFlowDiagramSvg,
  FooterWordmarkSvg,
  HeroStreamWave,
  IconArrowLeft,
  IconArrowRight,
  IconCheck,
  IconCheckCircle,
  IconChevronDown,
  IconClock,
  IconCopy,
  IconExternal,
  IconFileCode,
  IconFilter,
  IconGrid,
  IconHome,
  IconMenu,
  IconPlus,
  IconRefresh,
  IconShield,
  IconWallet,
  IconWaves,
  IconX,
  IconXCircle,
  IsometricCoinClockSvg,
  IsometricShieldSvg,
  IsometricVaultSvg,
  OuroGrantsMark,
  TokenBadgeSvg,
} from "./components/Icons";
import { LaceWalletModal } from "./components/LaceWalletModal";
import {
  type Cip30WalletApi,
  type ConnectedWalletState,
  evaluateClaimPrerequisites,
  getInstalledLaceProvider,
} from "./lib/claim-prereqs";
import {
  type CategorySpendSummary,
  cardanoscanTxUrl,
  computeCategorySpendSummary,
  computeOperationsSummary,
  type DeploymentManifest,
  fetchReadOnlyDashboardState,
  formatAda,
  formatChainUtc,
  formatDurationMs,
  OUROGRANTS_ACCOUNTING_METADATA_LABEL,
  parseStreamHash,
  type ReadOnlyDashboardState,
  resolveStreamByRef,
  shortenHash,
  streamHashHref,
  type StreamRef,
  type StreamStatus,
  type StreamViewModel,
} from "./lib/ourogrants-data";
import {
  advanceStreamForChainTime,
  buildClaimLinkUrl,
  EXECUTION_MODULES,
  type ExecutionModuleKey,
  filterDashboardActivity,
  filterDashboardStreams,
  formatCliReleaseCommand,
  formatCountdownMs,
  formatLaceButtonText,
  OFFCHAIN_SDK_BUILDERS,
  type PageView,
  parseStreamRefInput,
  PRESET_CATEGORY_CHIPS,
  resolvePageViewFromHash,
  sanitizeUserMessage,
} from "./lib/ui-helpers";

const AUTO_REFRESH_MS = 15_000;

function streamStatusPillClass(status: StreamStatus): string {
  switch (status) {
    case "Fully Vested":
      return "og-pill og-pill-mint";
    case "Vesting":
      return "og-pill og-pill-sky";
    case "Scheduled":
      return "og-pill og-pill-amber";
    case "Recoverable":
      return "og-pill og-pill-rose";
  }
}

function refOutRefStr(ref: { txHash: string; outputIndex: number } | undefined): string | null {
  return ref ? `${ref.txHash}#${ref.outputIndex}` : null;
}

export function App() {
  const [manifest, setManifest] = useState<DeploymentManifest | null>(null);
  const [dashboard, setDashboard] = useState<ReadOnlyDashboardState | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Navigation & mobile drawer
  const [activeView, setActiveView] = useState<PageView>(() => {
    if (typeof window === "undefined") return "home";
    return resolvePageViewFromHash(window.location.hash) ?? "home";
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

  // Home Execution Module tabs
  const [activeModuleKey, setActiveModuleKey] = useState<ExecutionModuleKey>("linear");

  // Overview "Create Stream" off-chain planner drawer
  const [createStreamOpen, setCreateStreamOpen] = useState<boolean>(false);
  const [plannerBeneficiary, setPlannerBeneficiary] = useState<string>("");
  const [plannerAmountAda, setPlannerAmountAda] = useState<string>("50");
  const [plannerDurationMin, setPlannerDurationMin] = useState<string>("120");
  const [plannerProgram, setPlannerProgram] = useState<string>("Core Grants");
  const [plannerCategory, setPlannerCategory] = useState<string>("Grants");

  // Streams & Accounting filters
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<StreamStatus | "all">("all");
  const [filterPanelOpen, setFilterPanelOpen] = useState<boolean>(false);

  // Live ticker synchronized to chain clock
  const [tickerOffsetMs, setTickerOffsetMs] = useState<number>(0);
  const syncedWallClockRef = useRef<number>(Date.now());

  // Claim flow state
  const [routeRef, setRouteRef] = useState<StreamRef | null>(() =>
    typeof window !== "undefined" ? parseStreamHash(window.location.hash) : null,
  );
  const [streamLookupInput, setStreamLookupInput] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    const parsed = parseStreamHash(window.location.hash);
    return parsed ? parsed.outRef : "";
  });
  const [streamLookupError, setStreamLookupError] = useState<string | null>(null);
  const [resolvedRouteStream, setResolvedRouteStream] = useState<StreamViewModel | null>(null);
  const [resolvedRouteUnspent, setResolvedRouteUnspent] = useState<boolean>(true);
  const [routeStreamLoading, setRouteStreamLoading] = useState<boolean>(false);
  const [routeStreamError, setRouteStreamError] = useState<string | null>(null);

  // Lace-only CIP-30 wallet (prompts fresh connection flow on launch)
  const [walletApi, setWalletApi] = useState<Cip30WalletApi | null>(null);
  const [wallet, setWallet] = useState<ConnectedWalletState | null>(null);
  const [walletConnecting, setWalletConnecting] = useState<boolean>(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [walletModalOpen, setWalletModalOpen] = useState<boolean>(true);
  const [claiming, setClaiming] = useState<boolean>(false);
  const [claimTxHash, setClaimTxHash] = useState<string | null>(null);
  const [claimError, setClaimError] = useState<string | null>(null);

  // Clipboard feedback
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const navigateTo = useCallback(
    (view: PageView) => {
      setActiveView(view);
      setMobileMenuOpen(false);
      if (typeof window !== "undefined") {
        if (view === "claim" && routeRef) {
          window.location.hash = streamHashHref(routeRef.txHash, routeRef.outputIndex);
        } else {
          window.location.hash = `#${view}`;
        }
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    },
    [routeRef],
  );

  const loadAll = useCallback(async (isBackgroundRefresh = false) => {
    if (isBackgroundRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setLoadError(null);

    try {
      const deployRes = await fetch("/api/deployment");
      if (!deployRes.ok) {
        throw new Error("Chain profile data is unavailable right now.");
      }
      const nextManifest = (await deployRes.json()) as DeploymentManifest;
      setManifest(nextManifest);

      const healthRes = await fetch("/api/health");
      const health = (await healthRes.json()) as { ok: boolean; configured: boolean };
      if (!health.configured) {
        setDashboard(null);
        setLoadError(
          "Live chain telemetry is currently offline. Connect a local provider to stream live state.",
        );
        return;
      }

      const state = await fetchReadOnlyDashboardState(nextManifest);
      setDashboard(state);
      syncedWallClockRef.current = Date.now();
      setTickerOffsetMs(0);
    } catch (err) {
      setLoadError(sanitizeUserMessage(err instanceof Error ? err.message : String(err)));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  // Auto-sync Lace wallet on startup if already connected/enabled in this browser session.
  useEffect(() => {
    let cancelled = false;
    const syncIfEnabled = async () => {
      try {
        const provider = getInstalledLaceProvider();
        if (!provider?.isEnabled) return;
        const enabled = await provider.isEnabled();
        if (!enabled || cancelled) return;
        const api = await provider.enable();
        const { inspectCip30Wallet } = await import("./lib/claim-stream");
        const inspected = await inspectCip30Wallet(api);
        if (cancelled) return;
        setWalletApi(api);
        setWallet(inspected);
        setWalletModalOpen(false);
      } catch {
        // Keep clean disconnected prompt if Lace is locked or unavailable.
      }
    };
    void syncIfEnabled();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const refreshId = window.setInterval(() => {
      void loadAll(true);
    }, AUTO_REFRESH_MS);
    return () => window.clearInterval(refreshId);
  }, [loadAll]);

  useEffect(() => {
    const tickId = window.setInterval(() => {
      setTickerOffsetMs(Date.now() - syncedWallClockRef.current);
    }, 1000);
    return () => window.clearInterval(tickId);
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseStreamHash(window.location.hash);
      setRouteRef(parsed);
      setClaimTxHash(null);
      setClaimError(null);
      setStreamLookupError(null);
      if (parsed) {
        setStreamLookupInput(parsed.outRef);
        setActiveView("claim");
      } else {
        const nextView = resolvePageViewFromHash(window.location.hash);
        if (nextView) {
          setActiveView(nextView);
        }
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const chainNowMs = (dashboard?.chainTip.timeMs ?? syncedWallClockRef.current) + tickerOffsetMs;

  useEffect(() => {
    if (!routeRef || !manifest) {
      setResolvedRouteStream(null);
      setResolvedRouteUnspent(true);
      setRouteStreamError(null);
      setRouteStreamLoading(false);
      return;
    }

    let cancelled = false;
    setRouteStreamLoading(true);
    setRouteStreamError(null);

    void resolveStreamByRef(routeRef, manifest, dashboard)
      .then((result) => {
        if (cancelled) return;
        if (result.kind === "not-found") {
          setResolvedRouteStream(null);
          setResolvedRouteUnspent(false);
          setRouteStreamError(sanitizeUserMessage(result.reason));
          return;
        }
        setResolvedRouteStream(result.stream);
        setResolvedRouteUnspent(result.kind === "unspent");
        if (result.kind === "spent") {
          setRouteStreamError(sanitizeUserMessage(result.reason));
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setResolvedRouteStream(null);
        setResolvedRouteUnspent(false);
        setRouteStreamError(sanitizeUserMessage(err instanceof Error ? err.message : String(err)));
      })
      .finally(() => {
        if (!cancelled) setRouteStreamLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [dashboard, manifest, routeRef]);

  const liveStreams: StreamViewModel[] = useMemo(() => {
    if (!dashboard) return [];
    return dashboard.streams.map((s) => advanceStreamForChainTime(s, chainNowMs));
  }, [chainNowMs, dashboard]);

  const activeClaimStream: StreamViewModel | null = useMemo(() => {
    if (resolvedRouteStream) {
      return advanceStreamForChainTime(resolvedRouteStream, chainNowMs);
    }
    if (!routeRef || !dashboard) return null;
    return liveStreams.find((s) => s.outRef === routeRef.outRef) ?? null;
  }, [chainNowMs, dashboard, liveStreams, resolvedRouteStream, routeRef]);

  const claimPrereqs = useMemo(() => {
    if (!activeClaimStream) return null;
    return evaluateClaimPrerequisites({
      stream: activeClaimStream,
      isUnspent: resolvedRouteUnspent,
      walletState: wallet,
      chainTimeMs: chainNowMs,
    });
  }, [activeClaimStream, chainNowMs, resolvedRouteUnspent, wallet]);

  const operationsSummary = useMemo(() => {
    if (!dashboard) return null;
    return computeOperationsSummary({
      treasuryBalanceLovelace: dashboard.treasury.lovelace,
      periodUsage: dashboard.periodUsage,
      streams: liveStreams,
      categoryBreakdown: dashboard.categoryBreakdown,
      chainTimeMs: chainNowMs,
    });
  }, [chainNowMs, dashboard, liveStreams]);

  const categorySummary: CategorySpendSummary[] = useMemo(() => {
    if (operationsSummary) return operationsSummary.categorySpend;
    return dashboard ? computeCategorySpendSummary(liveStreams, dashboard.activity) : [];
  }, [dashboard, liveStreams, operationsSummary]);

  const categoryFilterOptions = useMemo(() => {
    const names = new Set<string>(PRESET_CATEGORY_CHIPS);
    for (const item of categorySummary) {
      names.add(item.category);
    }
    return ["all", ...Array.from(names)];
  }, [categorySummary]);

  const filteredStreams = useMemo(
    () =>
      dashboard
        ? filterDashboardStreams(liveStreams, {
            category: categoryFilter,
            status: statusFilter,
          })
        : [],
    [categoryFilter, dashboard, liveStreams, statusFilter],
  );

  const filteredActivity = useMemo(
    () => (dashboard ? filterDashboardActivity(dashboard.activity, categoryFilter) : []),
    [categoryFilter, dashboard],
  );

  const activeModuleSpec = useMemo(
    () => EXECUTION_MODULES.find((item) => item.key === activeModuleKey) ?? EXECUTION_MODULES[0],
    [activeModuleKey],
  );

  const handleCopy = useCallback(async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 2000);
    } catch {
      // Clipboard blocked in non-secure context; ignore gracefully.
    }
  }, []);

  const handleConnectLace = useCallback(async () => {
    setWalletConnecting(true);
    setWalletError(null);
    setClaimError(null);
    try {
      const provider = getInstalledLaceProvider();
      if (!provider) {
        throw new Error(
          "Lace wallet extension was not found in this browser. Install or enable Lace and try again.",
        );
      }
      const api = await provider.enable();
      const { inspectCip30Wallet } = await import("./lib/claim-stream");
      const inspected = await inspectCip30Wallet(api);
      setWalletApi(api);
      setWallet(inspected);
      setWalletModalOpen(false);
    } catch (err) {
      setWalletApi(null);
      setWallet(null);
      setWalletError(sanitizeUserMessage(err instanceof Error ? err.message : String(err)));
    } finally {
      setWalletConnecting(false);
    }
  }, []);

  const handleDisconnectWallet = useCallback(() => {
    setWalletApi(null);
    setWallet(null);
    setWalletError(null);
    setClaimError(null);
    setClaimTxHash(null);
  }, []);

  const handleRefreshWallet = useCallback(async () => {
    if (!walletApi) return;
    setWalletConnecting(true);
    setWalletError(null);
    try {
      const { inspectCip30Wallet } = await import("./lib/claim-stream");
      const inspected = await inspectCip30Wallet(walletApi);
      setWallet(inspected);
    } catch (err) {
      setWalletError(sanitizeUserMessage(err instanceof Error ? err.message : String(err)));
    } finally {
      setWalletConnecting(false);
    }
  }, [walletApi]);

  const handleClaimWithLace = useCallback(async () => {
    if (!manifest || !activeClaimStream || !walletApi || typeof window === "undefined") return;
    setClaiming(true);
    setClaimError(null);
    setClaimTxHash(null);
    try {
      const { claimStreamWithLace } = await import("./lib/claim-stream");
      const result = await claimStreamWithLace({
        manifest,
        stream: activeClaimStream,
        cip30Api: walletApi,
        proxyBaseUrl: `${window.location.origin}/api/blockfrost`,
      });
      setClaimTxHash(result.txHash);
      window.setTimeout(() => {
        void loadAll(true);
      }, 4500);
    } catch (err) {
      setClaimError(sanitizeUserMessage(err instanceof Error ? err.message : String(err)));
    } finally {
      setClaiming(false);
    }
  }, [activeClaimStream, loadAll, manifest, walletApi]);

  const openStreamClaimView = useCallback((ref: StreamRef) => {
    setStreamLookupInput(ref.outRef);
    setStreamLookupError(null);
    setClaimError(null);
    setClaimTxHash(null);
    setRouteRef(ref);
    setActiveView("claim");
    if (typeof window !== "undefined") {
      window.location.hash = streamHashHref(ref.txHash, ref.outputIndex);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, []);

  const handleStreamLookupSubmit = useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const parsed = parseStreamRefInput(streamLookupInput);
      if (!parsed) {
        setStreamLookupError("Enter a valid stream reference (<64-char tx hash>#<index>).");
        return;
      }
      openStreamClaimView(parsed);
    },
    [openStreamClaimView, streamLookupInput],
  );

  const laceButtonState = formatLaceButtonText({
    connected: wallet !== null,
    wrongNetwork: wallet?.wrongTestnetDetected || (wallet !== null && wallet.networkId !== 0),
  });

  const periodUtilizationPct = dashboard?.periodUsage.utilizationPercent ?? 0;

  const plannerCommand = formatCliReleaseCommand({
    beneficiary: plannerBeneficiary,
    amountAda: plannerAmountAda,
    durationMinutes: plannerDurationMin,
    program: plannerProgram,
    category: plannerCategory,
  });

  const totalRatePerSec = useMemo(() => {
    if (!dashboard) return "0.000000";
    let perSecLovelace = 0;
    for (const stream of dashboard.streams) {
      if (!stream.verified) continue;
      const durationMs = stream.datum.endTime - stream.datum.startTime;
      if (durationMs <= 0) continue;
      if (chainNowMs >= stream.datum.startTime && chainNowMs < stream.datum.endTime) {
        perSecLovelace += Number(stream.totalAdaLovelace) / (durationMs / 1000);
      }
    }
    return (perSecLovelace / 1_000_000).toFixed(6);
  }, [chainNowMs, dashboard]);

  const contractRows = useMemo(() => {
    if (!manifest) return [];
    const items: Array<{
      name: string;
      status: string;
      pillClass: string;
      address: string;
      refOutRef: string | null;
      explorerTx: string | null;
    }> = [
      {
        name: "smart_wallet",
        status: "Treasury Escrow",
        pillClass: "og-pill og-pill-neutral",
        address: manifest.scriptAddresses.wallet,
        refOutRef: refOutRefStr(manifest.referenceScripts.wallet),
        explorerTx: manifest.transactions.walletMint ?? null,
      },
      {
        name: "linear_vesting",
        status: "Stream Validator",
        pillClass: "og-pill og-pill-neutral",
        address: manifest.scriptAddresses.vesting,
        refOutRef: refOutRefStr(manifest.referenceScripts.vesting),
        explorerTx: manifest.transactions.release ?? null,
      },
      {
        name: "stream_guard",
        status: "Unit-tested & Self-reviewed",
        pillClass: "og-pill og-pill-mint",
        address: manifest.scriptAddresses.referenceScriptStore,
        refOutRef: refOutRefStr(manifest.referenceScripts.streamGuard),
        explorerTx: manifest.transactions.publishRefScripts2 ?? null,
      },
      {
        name: "lovelace_spending_period_limit",
        status: "Rolling Cap Guard",
        pillClass: "og-pill og-pill-neutral",
        address: manifest.scriptAddresses.referenceScriptStore,
        refOutRef: refOutRefStr(manifest.referenceScripts.periodLimit),
        explorerTx: manifest.transactions.publishRefScripts2 ?? null,
      },
      {
        name: "settings",
        status: "Protocol Registry",
        pillClass: "og-pill og-pill-neutral",
        address: manifest.scriptAddresses.settings,
        refOutRef: refOutRefStr(manifest.referenceScripts.settings),
        explorerTx: manifest.transactions.settingsLaunch ?? null,
      },
    ];
    return items;
  }, [manifest]);

  return (
    <MotionConfig reducedMotion="user">
      <div className="og-app-shell">
      {/* Sticky Single-Row Pill Navbar */}
      <header className="og-navbar-wrap">
        <div className="og-navbar">
          <button
            type="button"
            className="og-brand"
            onClick={() => navigateTo("home")}
          >
            <OuroGrantsMark />
            <span className="og-brand-text">
              <span className="og-brand-name">OuroGrants</span>
              <span className="og-brand-sub">Cardano treasury</span>
            </span>
          </button>

          <nav className="og-nav-tabs" aria-label="Primary navigation">
            <button
              type="button"
              className={`og-nav-tab ${activeView === "home" ? "is-active" : ""}`}
              onClick={() => navigateTo("home")}
            >
              <IconHome size={15} className={activeView === "home" ? "og-text-emerald" : ""} />
              <span>Home</span>
            </button>
            <button
              type="button"
              className={`og-nav-tab ${activeView === "overview" ? "is-active" : ""}`}
              onClick={() => navigateTo("overview")}
            >
              <IconGrid size={15} className={activeView === "overview" ? "og-text-emerald" : ""} />
              <span>Overview</span>
            </button>
            <button
              type="button"
              className={`og-nav-tab ${activeView === "streams" ? "is-active" : ""}`}
              onClick={() => navigateTo("streams")}
            >
              <IconWaves size={15} className={activeView === "streams" ? "og-text-emerald" : ""} />
              <span>Streams</span>
            </button>
            <button
              type="button"
              className={`og-nav-tab ${activeView === "contracts" ? "is-active" : ""}`}
              onClick={() => navigateTo("contracts")}
            >
              <IconFileCode size={15} className={activeView === "contracts" ? "og-text-emerald" : ""} />
              <span>Contracts</span>
            </button>
            <button
              type="button"
              className={`og-nav-tab ${activeView === "claim" ? "is-active" : ""}`}
              onClick={() => navigateTo("claim")}
            >
              <IconWallet size={15} className={activeView === "claim" ? "og-text-emerald" : ""} />
              <span>Claim</span>
            </button>
          </nav>

          <div className="og-nav-right">
            <button
              type="button"
              className={`og-btn og-btn-wallet ${laceButtonState.isSynced ? "is-synced" : ""}`}
              onClick={() => setWalletModalOpen(true)}
            >
              {laceButtonState.isSynced ? <span className="og-live-dot" aria-hidden="true" /> : null}
              <IconWallet size={15} className="og-text-emerald" />
              <span>{laceButtonState.label}</span>
              {laceButtonState.isSynced && wallet ? (
                <span className="og-pill og-pill-mint" style={{ padding: "1px 7px" }}>
                  Connected
                </span>
              ) : null}
            </button>

            <button
              type="button"
              className="og-mobile-menu-btn"
              aria-label="Open navigation menu"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((v) => !v)}
            >
              {mobileMenuOpen ? <IconX size={18} /> : <IconMenu size={18} />}
            </button>
          </div>
        </div>

        {mobileMenuOpen ? (
          <nav className="og-mobile-drawer" aria-label="Mobile navigation">
            <button
              type="button"
              className={`og-mobile-nav-item ${activeView === "home" ? "is-active" : ""}`}
              onClick={() => navigateTo("home")}
            >
              <IconHome size={16} />
              <span>Home</span>
            </button>
            <button
              type="button"
              className={`og-mobile-nav-item ${activeView === "overview" ? "is-active" : ""}`}
              onClick={() => navigateTo("overview")}
            >
              <IconGrid size={16} />
              <span>Overview</span>
            </button>
            <button
              type="button"
              className={`og-mobile-nav-item ${activeView === "streams" ? "is-active" : ""}`}
              onClick={() => navigateTo("streams")}
            >
              <IconWaves size={16} />
              <span>Streams</span>
            </button>
            <button
              type="button"
              className={`og-mobile-nav-item ${activeView === "contracts" ? "is-active" : ""}`}
              onClick={() => navigateTo("contracts")}
            >
              <IconFileCode size={16} />
              <span>Contracts</span>
            </button>
            <button
              type="button"
              className={`og-mobile-nav-item ${activeView === "claim" ? "is-active" : ""}`}
              onClick={() => navigateTo("claim")}
            >
              <IconWallet size={16} />
              <span>Claim</span>
            </button>
          </nav>
        ) : null}
      </header>

      <main className="og-main">
        {/* ======================== VIEW 1: HOME ======================== */}
        {activeView === "home" ? (
          <div className="og-view-panel">
            <section className="og-hero-section">
              <div className="og-hero-grid">
                <div className="og-hero-copy">
                  <span className="og-kicker-lavender">Cardano treasury &amp; linear vesting</span>
                  <h1 className="og-hero-title">
                    Automated grant streams with verifiable rules.
                  </h1>
                  <p className="og-lead">
                    NFT-gated treasury spending, rolling period limits, and linear ADA vesting built
                    on Cardano. Recipients verify stream receipts and claim directly in the browser
                    with Lace.
                  </p>
                  <p className="og-mono og-text-muted" style={{ margin: 0, fontSize: 13 }}>
                    Streams are ADA only in this version.
                  </p>
                  <div className="og-hero-cta-row">
                    <button
                      type="button"
                      className="og-btn og-btn-lg og-btn-cta-light"
                      onClick={() => navigateTo("claim")}
                    >
                      <span>Open Claim</span>
                      <IconArrowRight size={16} />
                    </button>
                    <button
                      type="button"
                      className="og-btn og-btn-lg og-btn-secondary"
                      onClick={() => navigateTo("streams")}
                    >
                      <span>Explore Streams</span>
                    </button>
                  </div>

                  <div className="og-hero-status-strip og-tabular">
                    <span className="og-hero-status-item">
                      <span className="og-live-dot" aria-hidden="true" />
                      <span>
                        Live:{" "}
                        {dashboard ? `${formatAda(dashboard.treasury.lovelace)} ADA` : "treasury balance"}
                      </span>
                    </span>
                    <span>
                      {operationsSummary
                        ? `${operationsSummary.vestingInProgressCount + operationsSummary.fullyVestedCount} verified streams`
                        : "Live: verified streams"}
                    </span>
                    <span>ADA streams only</span>
                  </div>

                  {/* Home Lace Wallet Connected Status */}
                  <div className={`og-home-wallet-bar ${wallet ? "is-connected" : ""}`}>
                    <div className="og-row-gap">
                      {wallet ? (
                        <>
                          <span className="og-pill og-pill-mint">
                            <IconCheckCircle size={12} />
                            <span>Connected</span>
                          </span>
                          <span className="og-mono" style={{ fontSize: 12 }}>
                            Lace · {shortenHash(wallet.changeAddress, 10, 6)}
                          </span>
                          <span className="og-pill og-pill-neutral">
                            {wallet.collateralCount > 0 ? "Collateral Ready" : "Collateral Needed"}
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="og-pill og-pill-neutral">Lace Wallet</span>
                          <span className="og-text-muted" style={{ fontSize: 12 }}>
                            Connect Lace to claim vested streams
                          </span>
                        </>
                      )}
                    </div>

                    <button
                      type="button"
                      className={`og-btn og-btn-sm ${wallet ? "og-btn-secondary" : "og-btn-primary"}`}
                      onClick={() => setWalletModalOpen(true)}
                    >
                      <IconWallet size={14} />
                      <span>{laceButtonState.label}</span>
                    </button>
                  </div>
                </div>

                <HomeHeroVisual />
              </div>
            </section>

            {/* Execution Modules Tab Switcher + Pipe Lines + Spotlight Showcase */}
            <section className="og-section-band">
              <div className="og-section-heading-center">
                <span className="og-kicker-lavender">Execution modules</span>
                <h2 className="og-h2">One treasury, four deterministic workflows</h2>
              </div>

              <div className="og-tab-row" role="tablist" aria-label="Execution modules">
                {EXECUTION_MODULES.map((mod) => (
                  <button
                    key={mod.key}
                    type="button"
                    role="tab"
                    aria-selected={activeModuleKey === mod.key}
                    className={`og-module-tab ${activeModuleKey === mod.key ? "is-active" : ""}`}
                    onClick={() => setActiveModuleKey(mod.key)}
                  >
                    {mod.tabLabel}
                  </button>
                ))}
              </div>

              <div className="og-pipe-connector" aria-hidden="true">
                <svg width="320" height="44" viewBox="0 0 320 44" fill="none">
                  <path d="M 60,0 L 60,20 L 160,20 L 160,44" stroke="#232724" strokeWidth="1.5" />
                  <path d="M 260,0 L 260,20 L 160,20" stroke="#232724" strokeWidth="1.5" />
                  <circle cx="160" cy="20" r="3.5" fill="#68b777" />
                </svg>
              </div>

              <div className="og-card og-spotlight-card">
                <div className="og-showcase-grid">
                  <div className="og-stack-md">
                    <div className="og-row-gap">
                      <span
                        className={`og-pill ${
                          activeModuleSpec.badge === "Live" ? "og-pill-mint" : "og-pill-amber"
                        }`}
                      >
                        {activeModuleSpec.badge}
                      </span>
                      <span className="og-mono og-text-muted" style={{ fontSize: 12 }}>
                        {activeModuleSpec.eyebrow}
                      </span>
                    </div>
                    <h3 className="og-h2">{activeModuleSpec.title}</h3>
                    <p className="og-lead">{activeModuleSpec.description}</p>
                    <div>
                      <button
                        type="button"
                        className="og-btn og-btn-secondary"
                        onClick={() => navigateTo(activeModuleSpec.targetView)}
                      >
                        <span>{activeModuleSpec.ctaLabel}</span>
                        <IconArrowRight size={15} className="og-text-emerald" />
                      </button>
                    </div>
                  </div>

                  <div className="og-recessed-box">
                    <div className="og-stat-list">
                      <div className="og-stat-line">
                        <span>Status</span>
                        <span className="og-mono og-tabular og-text-emerald">
                          {dashboard
                            ? `${dashboard.streams.filter((s) => s.verified).length} verified streams`
                            : "Live chain sync"}
                        </span>
                      </div>
                      <div className="og-stat-line">
                        <span>Asset</span>
                        <span className="og-mono">ADA streams only</span>
                      </div>
                      <div className="og-stat-line">
                        <span>Policy</span>
                        <span className="og-mono">{activeModuleSpec.policyLabel}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Architecture 3 Isometric Cards */}
            <section className="og-section-band">
              <div className="og-stack-sm" style={{ marginBottom: 28 }}>
                <span className="og-kicker-lavender">Architecture</span>
                <h2 className="og-h2">Built for transparent Cardano treasuries</h2>
              </div>

              <div className="og-grid-3">
                <article className="og-card og-spotlight-card og-stack-md">
                  <div className="og-stack-md">
                    <IsometricVaultSvg />
                    <h3 className="og-h3">Smart Wallet Vault</h3>
                    <p className="og-text-secondary" style={{ margin: 0 }}>
                      NFT-verified escrow with rolling period spend limits and 2-of-3 approval for
                      treasury actions.
                    </p>
                  </div>
                  <span className="og-mono og-text-muted" style={{ fontSize: 12 }}>
                    Live · Smart wallet escrow
                  </span>
                </article>

                <article className="og-card og-spotlight-card og-stack-md">
                  <div className="og-stack-md">
                    <IsometricCoinClockSvg />
                    <h3 className="og-h3">Linear ADA Streams</h3>
                    <p className="og-text-secondary" style={{ margin: 0 }}>
                      Vested ADA accrues continuously by slot time and settles directly to the
                      recipient via Lace.
                    </p>
                  </div>
                  <span className="og-mono og-text-muted" style={{ fontSize: 12 }}>
                    Live · Linear vesting
                  </span>
                </article>

                <article className="og-card og-spotlight-card og-stack-md">
                  <div className="og-stack-md">
                    <IsometricShieldSvg />
                    <h3 className="og-h3">Guard &amp; Accounting</h3>
                    <p className="og-text-secondary" style={{ margin: 0 }}>
                      Unit-tested and self-reviewed stream guard rules paired with Label 67400
                      public accounting visibility.
                    </p>
                  </div>
                  <span className="og-mono og-text-muted" style={{ fontSize: 12 }}>
                    Roadmap · Multi-asset streams
                  </span>
                </article>
              </div>
            </section>

            {/* Light Metrics Band */}
            <section className="og-light-band">
              <div className="og-light-band-inner">
                <div className="og-row-between" style={{ marginBottom: 24 }}>
                  <div>
                    <span className="og-kicker-lavender" style={{ color: "#525854" }}>
                      On-chain telemetry
                    </span>
                    <h2 className="og-h2" style={{ color: "#0a0b0a" }}>
                      Verifiable Cardano state
                    </h2>
                  </div>
                  <span className="og-mono" style={{ fontSize: 12, color: "#525854" }}>
                    ADA streams · 2-of-3 approval
                  </span>
                </div>

                <div className="og-grid-4">
                  <div className="og-light-card">
                    <div className="og-light-kicker">Treasury Balance</div>
                    <div className="og-light-value og-tabular">
                      {dashboard ? `${formatAda(dashboard.treasury.lovelace)} ADA` : "Syncing..."}
                    </div>
                  </div>
                  <div className="og-light-card">
                    <div className="og-light-kicker">Verified Streams</div>
                    <div className="og-light-value og-tabular">
                      {operationsSummary
                        ? `${operationsSummary.vestingInProgressCount + operationsSummary.fullyVestedCount}`
                        : "0"}
                    </div>
                  </div>
                  <div className="og-light-card">
                    <div className="og-light-kicker">Period Headroom</div>
                    <div className="og-light-value og-tabular">
                      {operationsSummary
                        ? `${formatAda(operationsSummary.periodHeadroomLovelace)} ADA`
                        : "Syncing..."}
                    </div>
                  </div>
                  <div className="og-light-card">
                    <div className="og-light-kicker">Governance Rule</div>
                    <div className="og-light-value">2-of-3 approval</div>
                  </div>
                </div>
              </div>
            </section>

            {/* Trust & Transparency + FAQ */}
            <section className="og-section-band">
              <div className="og-grid-3" style={{ marginBottom: 48 }}>
                <div className="og-card og-stack-sm">
                  <span className="og-pill og-pill-mint" style={{ alignSelf: "flex-start" }}>
                    Security
                  </span>
                  <h3 className="og-h3">Unit-tested and self-reviewed</h3>
                  <p className="og-text-secondary" style={{ margin: 0 }}>
                    stream_guard rules are unit-tested and self-reviewed. Not independently reviewed
                    by an external firm.
                  </p>
                </div>

                <div className="og-card og-stack-sm">
                  <span className="og-pill og-pill-sky" style={{ alignSelf: "flex-start" }}>
                    Accounting
                  </span>
                  <h3 className="og-h3">Public metadata visibility</h3>
                  <p className="og-text-secondary" style={{ margin: 0 }}>
                    Label 67400 metadata provides public accounting visibility only, not on-chain
                    enforcement.
                  </p>
                </div>

                <div className="og-card og-stack-sm">
                  <span className="og-pill og-pill-lavender" style={{ alignSelf: "flex-start" }}>
                    Governance
                  </span>
                  <h3 className="og-h3">Multisig treasury admin</h3>
                  <p className="og-text-secondary" style={{ margin: 0 }}>
                    The wallet admin can reconfigure the treasury parameters, while verified stream
                    receipts remain protected.
                  </p>
                </div>
              </div>

              <div className="og-stack-sm" style={{ maxWidth: 880, margin: "0 auto" }}>
                <div style={{ marginBottom: 12 }}>
                  <span className="og-kicker-lavender">FAQ</span>
                  <h2 className="og-h2">Common questions</h2>
                </div>
                <div className="og-faq-list">
                  <details className="og-faq-item">
                    <summary className="og-faq-summary">
                      <span>Who can claim funds from a linear vesting stream?</span>
                      <IconChevronDown size={16} className="og-faq-chevron" />
                    </summary>
                    <p className="og-faq-body">
                      Only the beneficiary credential configured in the stream datum can sign and
                      withdraw vested ADA with Lace. After the recovery grace period passes, the
                      configured locker may recover remaining unclaimed funds.
                    </p>
                  </details>
                  <details className="og-faq-item">
                    <summary className="og-faq-summary">
                      <span>How does OuroGrants verify genuine treasury streams?</span>
                      <IconChevronDown size={16} className="og-faq-chevron" />
                    </summary>
                    <p className="og-faq-body">
                      Each stream is verified by tracing its creation transaction back to the
                      NFT-authenticated treasury wallet. Spoofed UTxOs sent directly from unrelated
                      wallets are excluded from totals.
                    </p>
                  </details>
                  <details className="og-faq-item">
                    <summary className="og-faq-summary">
                      <span>Where does treasury stream signing happen?</span>
                      <IconChevronDown size={16} className="og-faq-chevron" />
                    </summary>
                    <p className="og-faq-body">
                      Treasury releases require 2-of-3 approval via off-chain SDK and CLI workflows.
                      This browser app stays non-custodial and only signs recipient Lace claims.
                    </p>
                  </details>
                </div>
              </div>
            </section>
          </div>
        ) : null}

        {/* ======================== VIEW 2: OVERVIEW ======================== */}
        {activeView === "overview" ? (
          <div className="og-container og-view-panel og-stack-lg">
            <div className="og-page-header">
              <div>
                <span className="og-kicker-lavender">Treasury &amp; Policy</span>
                <h1 className="og-h1">Treasury Overview</h1>
              </div>

              <div className="og-page-actions">
                <span className="og-pill og-pill-neutral og-mono og-tabular">
                  <span className="og-live-dot" aria-hidden="true" />
                  <span>{formatChainUtc(chainNowMs)}</span>
                </span>
                <button
                  type="button"
                  className="og-btn og-btn-primary"
                  onClick={() => setCreateStreamOpen((v) => !v)}
                >
                  <IconPlus size={15} />
                  <span>Create Stream</span>
                </button>
                <button
                  type="button"
                  className="og-btn og-btn-secondary"
                  disabled={refreshing || loading}
                  onClick={() => void loadAll(true)}
                >
                  <IconRefresh size={15} />
                  <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
                </button>
              </div>
            </div>

            {loadError ? (
              <div className="og-alert og-alert-danger" role="alert">
                {loadError}
              </div>
            ) : null}

            {/* Interactive Create Stream (Off-chain SDK/CLI Release Planner) */}
            {createStreamOpen ? (
              <section className="og-card og-spotlight-card og-stack-md">
                <div className="og-row-between">
                  <div>
                    <span className="og-kicker-lavender">Off-chain builder · SDK and CLI</span>
                    <h2 className="og-h3" style={{ marginTop: 4 }}>
                      Create Stream (2-of-3 Multisig Release Planner)
                    </h2>
                  </div>
                  <button
                    type="button"
                    className="og-btn og-btn-sm og-btn-ghost"
                    onClick={() => setCreateStreamOpen(false)}
                  >
                    <IconX size={14} />
                    <span>Close</span>
                  </button>
                </div>
                <p className="og-text-secondary" style={{ margin: 0 }}>
                  Treasury releases are signed with 2-of-3 approval via SDK and CLI. Configure your
                  stream parameters below and copy the deterministic release command.
                </p>

                <div className="og-grid-4">
                  <div>
                    <label className="og-tile-label" htmlFor="planner-beneficiary">
                      Recipient Reference / Address
                    </label>
                    <input
                      id="planner-beneficiary"
                      type="text"
                      className="og-input og-mono"
                      placeholder="Recipient Bech32 address"
                      value={plannerBeneficiary}
                      onChange={(e) => setPlannerBeneficiary(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="og-tile-label" htmlFor="planner-ada">
                      Amount (ADA)
                    </label>
                    <input
                      id="planner-ada"
                      type="number"
                      min="2"
                      step="1"
                      className="og-input og-mono og-tabular"
                      value={plannerAmountAda}
                      onChange={(e) => setPlannerAmountAda(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="og-tile-label" htmlFor="planner-duration">
                      Duration (Minutes)
                    </label>
                    <input
                      id="planner-duration"
                      type="number"
                      min="1"
                      step="1"
                      className="og-input og-mono og-tabular"
                      value={plannerDurationMin}
                      onChange={(e) => setPlannerDurationMin(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="og-tile-label" htmlFor="planner-category">
                      Category (Label {OUROGRANTS_ACCOUNTING_METADATA_LABEL})
                    </label>
                    <input
                      id="planner-category"
                      type="text"
                      className="og-input"
                      value={plannerCategory}
                      onChange={(e) => setPlannerCategory(e.target.value)}
                    />
                  </div>
                </div>

                <div>
                  <label className="og-tile-label" htmlFor="planner-program">
                    Program Name
                  </label>
                  <input
                    id="planner-program"
                    type="text"
                    className="og-input"
                    value={plannerProgram}
                    onChange={(e) => setPlannerProgram(e.target.value)}
                  />
                </div>

                {manifest &&
                Number(plannerAmountAda || 0) * 1_000_000 >
                  Number(manifest.parameters.streamGuard.maxReleaseLovelace) ? (
                  <div className="og-alert og-alert-danger">
                    Amount exceeds stream_guard max release of{" "}
                    {formatAda(BigInt(manifest.parameters.streamGuard.maxReleaseLovelace))} ADA per
                    transaction.
                  </div>
                ) : null}

                {manifest &&
                Number(plannerDurationMin || 0) * 60_000 <
                  manifest.parameters.streamGuard.minDurationMs ? (
                  <div className="og-alert og-alert-danger">
                    Duration is below stream_guard minimum duration (
                    {formatDurationMs(manifest.parameters.streamGuard.minDurationMs)}).
                  </div>
                ) : null}

                <div className="og-recessed-box og-row-between">
                  <code className="og-mono" style={{ fontSize: 12, wordBreak: "break-all" }}>
                    {plannerCommand}
                  </code>
                  <button
                    type="button"
                    className="og-btn og-btn-sm og-btn-secondary"
                    onClick={() => void handleCopy("planner-cmd", plannerCommand)}
                  >
                    {copiedKey === "planner-cmd" ? <IconCheck size={14} /> : <IconCopy size={14} />}
                    <span>{copiedKey === "planner-cmd" ? "Copied" : "Copy Reference"}</span>
                  </button>
                </div>
              </section>
            ) : null}

            {/* Primary Treasury + Rolling Period Cap Cards */}
            <div className="og-grid-2">
              <section className="og-card og-spotlight-card og-stack-md">
                <div className="og-row-between">
                  <div className="og-row-gap">
                    <AdaStreamCoin />
                    <div>
                      <span className="og-tile-label">Vault Balance</span>
                      <div className="og-row-gap" style={{ marginTop: 2 }}>
                        <span className="og-pill og-pill-mint">WALLET NFT Verified</span>
                        <span className="og-pill og-pill-neutral">ADA only</span>
                      </div>
                    </div>
                  </div>
                  {manifest ? (
                    <button
                      type="button"
                      className="og-btn og-btn-sm og-btn-secondary"
                      onClick={() =>
                        void handleCopy("vault-addr", manifest.scriptAddresses.wallet)
                      }
                    >
                      {copiedKey === "vault-addr" ? <IconCheck size={14} /> : <IconCopy size={14} />}
                      <span>{copiedKey === "vault-addr" ? "Copied" : "Copy Address"}</span>
                    </button>
                  ) : null}
                </div>

                <div className="og-balance-figure og-tabular">
                  {dashboard ? `${formatAda(dashboard.treasury.lovelace)} ADA` : "— ADA"}
                </div>

                <div className="og-recessed-box og-grid-2">
                  <div>
                    <div className="og-tile-label">Active Streaming Rate</div>
                    <div className="og-tile-value og-mono og-tabular og-text-emerald">
                      +{totalRatePerSec} ADA/s
                    </div>
                  </div>
                  <div>
                    <div className="og-tile-label">Withdrawable Now</div>
                    <div className="og-tile-value og-mono og-tabular">
                      {operationsSummary
                        ? `${formatAda(operationsSummary.totalWithdrawableNowLovelace)} ADA`
                        : "—"}
                    </div>
                  </div>
                </div>
                <HeroStreamWave />
              </section>

              <section className="og-card og-stack-md">
                <div className="og-row-between">
                  <div>
                    <span className="og-tile-label">Rolling Period Cap</span>
                    <h2 className="og-h3" style={{ marginTop: 4 }}>
                      {dashboard
                        ? `${formatAda(dashboard.periodUsage.activeSpentLovelace)} / ${formatAda(dashboard.periodUsage.maxSpendLovelace)} ADA`
                        : "Syncing period usage..."}
                    </h2>
                  </div>
                  <span className="og-pill og-pill-sky">
                    {operationsSummary
                      ? `${formatAda(operationsSummary.periodHeadroomLovelace)} ADA headroom`
                      : "Period Limit"}
                  </span>
                </div>

                <div className="og-progress-track" aria-label="Period spend utilization">
                  <div
                    className="og-progress-fill"
                    style={{ width: `${Math.min(100, Math.max(2, periodUtilizationPct))}%` }}
                  />
                </div>

                <div className="og-recessed-box og-stack-sm">
                  <div className="og-row-gap">
                    <IconShield size={16} className="og-text-emerald" />
                    <strong style={{ fontSize: 13 }}>
                      stream_guard Policy Rules (unit-tested and self-reviewed)
                    </strong>
                  </div>
                  <div className="og-stat-list" style={{ marginTop: 6 }}>
                    <div className="og-stat-line">
                      <span>Max release per transaction</span>
                      <span className="og-mono og-tabular">
                        {manifest
                          ? `${formatAda(BigInt(manifest.parameters.streamGuard.maxReleaseLovelace))} ADA`
                          : "—"}
                      </span>
                    </div>
                    <div className="og-stat-line">
                      <span>Minimum stream duration</span>
                      <span className="og-mono og-tabular">
                        {manifest ? formatDurationMs(manifest.parameters.streamGuard.minDurationMs) : "—"}
                      </span>
                    </div>
                    <div className="og-stat-line">
                      <span>Minimum recovery grace</span>
                      <span className="og-mono og-tabular">
                        {manifest ? formatDurationMs(manifest.parameters.streamGuard.minGraceMs) : "—"}
                      </span>
                    </div>
                  </div>
                </div>
              </section>
            </div>

            {/* Operations Rollup Strip */}
            {operationsSummary ? (
              <section className="og-card og-stack-md">
                <div className="og-row-between">
                  <div>
                    <span className="og-kicker-lavender">Operations Rollup</span>
                    <h2 className="og-h3" style={{ marginTop: 4 }}>
                      Live verified treasury accounting
                    </h2>
                  </div>
                  <button
                    type="button"
                    className="og-btn og-btn-sm og-btn-secondary"
                    onClick={() => navigateTo("streams")}
                  >
                    <span>Explore Streams</span>
                    <IconArrowRight size={14} />
                  </button>
                </div>

                <div className="og-grid-4">
                  <div className="og-recessed-tile">
                    <div className="og-tile-label">Locked in Verified Streams</div>
                    <div className="og-tile-value og-mono og-tabular">
                      {formatAda(operationsSummary.openVerifiedStreamsLockedLovelace)} ADA
                    </div>
                  </div>
                  <div className="og-recessed-tile">
                    <div className="og-tile-label">Vesting In Progress</div>
                    <div className="og-tile-value og-mono og-tabular og-text-emerald">
                      {operationsSummary.vestingInProgressCount}
                    </div>
                  </div>
                  <div className="og-recessed-tile">
                    <div className="og-tile-label">Fully Vested Ready</div>
                    <div className="og-tile-value og-mono og-tabular">
                      {operationsSummary.fullyVestedCount}
                    </div>
                  </div>
                  <div className="og-recessed-tile">
                    <div className="og-tile-label">Unverified Excluded</div>
                    <div className="og-tile-value og-mono og-tabular">
                      {operationsSummary.unverifiedExcludedCount}
                    </div>
                  </div>
                </div>

                <div className="og-grid-2">
                  {/* Upcoming Unlocks */}
                  <div className="og-recessed-box og-stack-sm">
                    <div className="og-row-between">
                      <span className="og-tile-label">Upcoming UTC Unlock Schedule</span>
                      <IconClock size={14} className="og-text-muted" />
                    </div>
                    {operationsSummary.upcomingUnlocksByDate.length === 0 ? (
                      <p className="og-text-muted" style={{ margin: 0, fontSize: 13 }}>
                        No scheduled future unlock tranches remaining.
                      </p>
                    ) : (
                      <div className="og-stack-sm">
                        {operationsSummary.upcomingUnlocksByDate.slice(0, 4).map((bucket) => (
                          <div key={bucket.dateUtc} className="og-stat-line">
                            <span className="og-mono">{bucket.dateUtc}</span>
                            <span className="og-mono og-tabular">
                              {bucket.streamCount} stream(s) ·{" "}
                              {formatAda(bucket.totalAmountLovelace)} ADA
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Spending by Category */}
                  <div className="og-recessed-box og-stack-sm">
                    <div className="og-row-between">
                      <span className="og-tile-label">
                        Label {OUROGRANTS_ACCOUNTING_METADATA_LABEL} Public Accounting
                      </span>
                      <span className="og-pill og-pill-sky">Visibility only</span>
                    </div>
                    {categorySummary.length === 0 ? (
                      <p className="og-text-muted" style={{ margin: 0, fontSize: 13 }}>
                        No categorized stream releases recorded yet.
                      </p>
                    ) : (
                      <div className="og-stack-sm">
                        {categorySummary.slice(0, 4).map((cat) => (
                          <div key={cat.category} className="og-stat-line">
                            <span>{cat.category}</span>
                            <span className="og-mono og-tabular">
                              {cat.releaseCount} release(s) ·{" "}
                              {formatAda(cat.releasedLovelace)} ADA
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </section>
            ) : null}

            <div className="og-alert og-alert-info">
              stream_guard is <strong>unit-tested and self-reviewed</strong> (not independently
              reviewed by an external firm). Label {OUROGRANTS_ACCOUNTING_METADATA_LABEL} provides{" "}
              <strong>public accounting visibility, not on-chain enforcement</strong>, and the
              wallet admin can reconfigure the treasury parameters.
            </div>
          </div>
        ) : null}

        {/* ======================== VIEW 3: STREAMS ======================== */}
        {activeView === "streams" ? (
          <div className="og-container og-view-panel og-stack-lg">
            <div className="og-page-header">
              <div>
                <span className="og-kicker-lavender">
                  Label {OUROGRANTS_ACCOUNTING_METADATA_LABEL} · Public accounting visibility
                </span>
                <h1 className="og-h1">Streams &amp; Accounting</h1>
              </div>

              <div className="og-page-actions">
                <button
                  type="button"
                  className="og-btn og-btn-secondary"
                  onClick={() => setFilterPanelOpen((v) => !v)}
                >
                  <IconFilter size={15} />
                  <span>Filter</span>
                </button>
                <button
                  type="button"
                  className="og-btn og-btn-ghost"
                  onClick={() => {
                    setCategoryFilter("all");
                    setStatusFilter("all");
                  }}
                >
                  <span>Clear</span>
                </button>
                <button
                  type="button"
                  className="og-btn og-btn-secondary"
                  disabled={refreshing || loading}
                  onClick={() => void loadAll(true)}
                >
                  <IconRefresh size={15} />
                  <span>Refresh</span>
                </button>
              </div>
            </div>

            {loadError ? (
              <div className="og-alert og-alert-danger" role="alert">
                {loadError}
              </div>
            ) : null}

            {/* Category & Status Filters */}
            <section className="og-card og-stack-md">
              <div className="og-row-between">
                <div className="og-row-gap" role="group" aria-label="Category filter">
                  {categoryFilterOptions.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      className={`og-filter-pill ${categoryFilter === cat ? "is-active" : ""}`}
                      onClick={() => setCategoryFilter(cat)}
                    >
                      {cat === "all" ? "All" : cat}
                    </button>
                  ))}
                </div>
                <span className="og-mono og-text-muted og-tabular" style={{ fontSize: 12 }}>
                  {filteredStreams.length} stream(s) shown
                </span>
              </div>

              {filterPanelOpen ? (
                <div className="og-recessed-box og-row-between">
                  <span className="og-tile-label">Filter by vesting status</span>
                  <div className="og-row-gap">
                    {(
                      [
                        "all",
                        "Vesting",
                        "Fully Vested",
                        "Scheduled",
                        "Recoverable",
                      ] as const
                    ).map((st) => (
                      <button
                        key={st}
                        type="button"
                        className={`og-filter-pill ${statusFilter === st ? "is-active" : ""}`}
                        onClick={() => setStatusFilter(st)}
                      >
                        {st === "all" ? "All Statuses" : st}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Streams Table (Desktop) */}
              {filteredStreams.length === 0 ? (
                <div className="og-recessed-box" style={{ textAlign: "center", padding: 32 }}>
                  <p className="og-h3">No streams match this filter</p>
                  <p className="og-text-secondary" style={{ marginTop: 6 }}>
                    Adjust the category or status filter to view active vesting receipts.
                  </p>
                  <button
                    type="button"
                    className="og-btn og-btn-primary"
                    style={{ marginTop: 14 }}
                    onClick={() => {
                      setCategoryFilter("all");
                      setStatusFilter("all");
                    }}
                  >
                    <span>Clear</span>
                  </button>
                </div>
              ) : (
                <>
                  <div className="og-table-wrap">
                    <table className="og-table">
                      <thead>
                        <tr>
                          <th>Recipient</th>
                          <th>Provenance</th>
                          <th>Category</th>
                          <th>Total</th>
                          <th>Withdrawable Now</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredStreams.map((stream) => {
                          const refStr = stream.outRef;
                          const claimUrl = buildClaimLinkUrl(
                            typeof window !== "undefined" ? window.location.origin : "",
                            stream.txHash,
                            stream.outputIndex,
                          );
                          const recipientHash = stream.datum.beneficiary.hash;
                          return (
                            <tr key={refStr}>
                              <td>
                                <div className="og-row-gap">
                                  <TokenBadgeSvg symbol="tADA" />
                                  <div>
                                    <div className="og-mono" style={{ fontSize: 13 }}>
                                      {shortenHash(recipientHash, 10, 6)}
                                    </div>
                                    <div className="og-mono og-text-muted" style={{ fontSize: 11 }}>
                                      {shortenHash(refStr, 10, 6)}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td>
                                <div className="og-stack-sm" style={{ gap: 4 }}>
                                  {stream.verified ? (
                                    <span className="og-pill og-pill-mint">
                                      <IconCheckCircle size={12} />
                                      <span>Verified</span>
                                    </span>
                                  ) : (
                                    <span className="og-pill og-pill-rose">
                                      <IconXCircle size={12} />
                                      <span>Unverified</span>
                                    </span>
                                  )}
                                  <span className={streamStatusPillClass(stream.status)}>
                                    {stream.status}
                                  </span>
                                </div>
                              </td>
                              <td>
                                <span className="og-pill og-pill-neutral">
                                  {stream.accountingMetadata?.category ?? "Grants"}
                                </span>
                              </td>
                              <td className="og-mono og-tabular">
                                {formatAda(stream.totalAdaLovelace)} ADA
                              </td>
                              <td className="og-mono og-tabular og-text-emerald">
                                {formatAda(stream.claimableNowLovelace)} ADA
                              </td>
                              <td>
                                <div className="og-row-gap">
                                  <button
                                    type="button"
                                    className="og-btn og-btn-sm og-btn-secondary"
                                    onClick={() => void handleCopy(`addr:${refStr}`, recipientHash)}
                                  >
                                    <span>
                                      {copiedKey === `addr:${refStr}` ? "Copied" : "Copy Address"}
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    className="og-btn og-btn-sm og-btn-secondary"
                                    onClick={() => void handleCopy(`ref:${refStr}`, refStr)}
                                  >
                                    <span>
                                      {copiedKey === `ref:${refStr}` ? "Copied" : "Copy Reference"}
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    className="og-btn og-btn-sm og-btn-secondary"
                                    onClick={() => void handleCopy(`link:${refStr}`, claimUrl)}
                                  >
                                    <span>
                                      {copiedKey === `link:${refStr}` ? "Copied" : "Copy Link"}
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    className="og-btn og-btn-sm og-btn-primary"
                                    onClick={() =>
                                      openStreamClaimView({
                                        txHash: stream.txHash,
                                        outputIndex: stream.outputIndex,
                                        outRef: stream.outRef,
                                      })
                                    }
                                  >
                                    <span>Claim</span>
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile 360px Cards */}
                  <div className="og-mobile-cards">
                    {filteredStreams.map((stream) => {
                      const refStr = stream.outRef;
                      const claimUrl = buildClaimLinkUrl(
                        typeof window !== "undefined" ? window.location.origin : "",
                        stream.txHash,
                        stream.outputIndex,
                      );
                      const recipientHash = stream.datum.beneficiary.hash;
                      return (
                        <article key={refStr} className="og-stream-card">
                          <div className="og-row-between">
                            <div>
                              <div className="og-mono" style={{ fontSize: 13, fontWeight: 600 }}>
                                {shortenHash(recipientHash, 10, 6)}
                              </div>
                              <div className="og-mono og-text-muted" style={{ fontSize: 11 }}>
                                {shortenHash(refStr, 10, 5)}
                              </div>
                            </div>
                            {stream.verified ? (
                              <span className="og-pill og-pill-mint">Verified</span>
                            ) : (
                              <span className="og-pill og-pill-rose">Unverified</span>
                            )}
                          </div>

                          <div
                            className="og-row-between"
                            style={{ paddingTop: 6, borderTop: "1px solid var(--line-outline)" }}
                          >
                            <span className="og-pill og-pill-neutral">
                              {stream.accountingMetadata?.category ?? "Grants"}
                            </span>
                            <span className="og-mono og-tabular og-text-emerald" style={{ fontSize: 12 }}>
                              {formatAda(stream.claimableNowLovelace)} /{" "}
                              {formatAda(stream.totalAdaLovelace)} ADA
                            </span>
                          </div>

                          <div className="og-row-gap">
                            <button
                              type="button"
                              className="og-btn og-btn-sm og-btn-secondary"
                              onClick={() => void handleCopy(`m-addr:${refStr}`, recipientHash)}
                            >
                              <span>
                                {copiedKey === `m-addr:${refStr}` ? "Copied" : "Copy Address"}
                              </span>
                            </button>
                            <button
                              type="button"
                              className="og-btn og-btn-sm og-btn-secondary"
                              onClick={() => void handleCopy(`m-ref:${refStr}`, refStr)}
                            >
                              <span>
                                {copiedKey === `m-ref:${refStr}` ? "Copied" : "Copy Reference"}
                              </span>
                            </button>
                            <button
                              type="button"
                              className="og-btn og-btn-sm og-btn-secondary"
                              onClick={() => void handleCopy(`m-link:${refStr}`, claimUrl)}
                            >
                              <span>
                                {copiedKey === `m-link:${refStr}` ? "Copied" : "Copy Link"}
                              </span>
                            </button>
                            <button
                              type="button"
                              className="og-btn og-btn-sm og-btn-primary"
                              onClick={() =>
                                openStreamClaimView({
                                  txHash: stream.txHash,
                                  outputIndex: stream.outputIndex,
                                  outRef: stream.outRef,
                                })
                              }
                            >
                              <span>Claim</span>
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </>
              )}
            </section>

            {/* Verified Activity Timeline */}
            <section className="og-card og-stack-md">
              <div className="og-row-between">
                <div>
                  <span className="og-kicker-lavender">On-chain activity</span>
                  <h2 className="og-h3" style={{ marginTop: 4 }}>
                    Treasury release &amp; settlement timeline
                  </h2>
                </div>
                <span className="og-pill og-pill-neutral">ADA streams only</span>
              </div>
              {filteredActivity.length === 0 ? (
                <p className="og-text-muted" style={{ margin: 0 }}>
                  No verified treasury transactions match the current filter.
                </p>
              ) : (
                <div className="og-stack-sm">
                  {filteredActivity.slice(0, 8).map((ev) => (
                    <div key={ev.txHash} className="og-recessed-box og-row-between">
                      <div>
                        <div className="og-row-gap">
                          <strong style={{ fontSize: 13 }}>{ev.kind}</strong>
                          <span className="og-pill og-pill-mint">Verified</span>
                        </div>
                        <div className="og-text-secondary" style={{ fontSize: 13, marginTop: 4 }}>
                          {ev.summary}
                        </div>
                      </div>
                      <div className="og-row-gap">
                        <span className="og-mono og-text-muted" style={{ fontSize: 12 }}>
                          {formatChainUtc(ev.blockTimeMs)}
                        </span>
                        {manifest ? (
                          <a
                            href={cardanoscanTxUrl(manifest.network, ev.txHash)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="og-btn og-btn-sm og-btn-secondary"
                          >
                            <span>Explorer</span>
                            <IconExternal size={13} />
                          </a>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : null}

        {/* ======================== VIEW 4: CONTRACTS ======================== */}
        {activeView === "contracts" ? (
          <div className="og-container og-view-panel og-stack-lg">
            <div className="og-page-header">
              <div>
                <span className="og-kicker-lavender">Protocol Architecture</span>
                <h1 className="og-h1">Contracts &amp; Off-Chain Builders</h1>
              </div>

              <div className="og-page-actions">
                <button
                  type="button"
                  className="og-btn og-btn-secondary"
                  onClick={() => void loadAll(true)}
                >
                  <IconRefresh size={15} />
                  <span>Refresh</span>
                </button>
              </div>
            </div>

            {/* Deployed Script References (shortened by default; raw addresses inside collapsed Advanced details) */}
            <section className="og-card og-stack-md">
              <div className="og-row-between">
                <div>
                  <h2 className="og-h3">Validators &amp; Reference Scripts</h2>
                  <p className="og-text-secondary" style={{ margin: "4px 0 0", fontSize: 13 }}>
                    Shortened on-chain identifiers with direct reference copy and explorer verification.
                  </p>
                </div>
                <span className="og-pill og-pill-mint">Unit-tested &amp; Self-reviewed</span>
              </div>

              <div className="og-table-wrap">
                <table className="og-table">
                  <thead>
                    <tr>
                      <th>Validator</th>
                      <th>Role</th>
                      <th>Script ID</th>
                      <th>Reference Out-Ref</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {contractRows.map((row) => (
                      <tr key={row.name}>
                        <td className="og-mono" style={{ fontSize: 13, fontWeight: 600 }}>
                          {row.name}
                        </td>
                        <td>
                          <span className={row.pillClass}>{row.status}</span>
                        </td>
                        <td className="og-mono og-text-secondary" style={{ fontSize: 12 }}>
                          {shortenHash(row.address, 10, 6)}
                        </td>
                        <td className="og-mono og-text-muted" style={{ fontSize: 12 }}>
                          {row.refOutRef ? shortenHash(row.refOutRef, 10, 6) : "—"}
                        </td>
                        <td>
                          <div className="og-row-gap">
                            {row.refOutRef ? (
                              <button
                                type="button"
                                className="og-btn og-btn-sm og-btn-secondary"
                                onClick={() =>
                                  void handleCopy(`contract-ref:${row.name}`, row.refOutRef!)
                                }
                              >
                                <span>
                                  {copiedKey === `contract-ref:${row.name}`
                                    ? "Copied"
                                    : "Copy Reference"}
                                </span>
                              </button>
                            ) : null}
                            {row.explorerTx && manifest ? (
                              <a
                                href={cardanoscanTxUrl(manifest.network, row.explorerTx)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="og-btn og-btn-sm og-btn-secondary"
                              >
                                <span>Explorer</span>
                                <IconExternal size={13} />
                              </a>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile contract cards */}
              <div className="og-mobile-cards">
                {contractRows.map((row) => (
                  <article key={row.name} className="og-stream-card">
                    <div className="og-row-between">
                      <span className="og-mono" style={{ fontSize: 13, fontWeight: 600 }}>
                        {row.name}
                      </span>
                      <span className={row.pillClass}>{row.status}</span>
                    </div>
                    <div className="og-row-between og-mono og-text-muted" style={{ fontSize: 11 }}>
                      <span>{shortenHash(row.address, 10, 5)}</span>
                      <span>{row.refOutRef ? shortenHash(row.refOutRef, 8, 5) : "—"}</span>
                    </div>
                    <div className="og-row-gap">
                      {row.refOutRef ? (
                        <button
                          type="button"
                          className="og-btn og-btn-sm og-btn-secondary"
                          onClick={() => void handleCopy(`m-cref:${row.name}`, row.refOutRef!)}
                        >
                          <span>
                            {copiedKey === `m-cref:${row.name}` ? "Copied" : "Copy Reference"}
                          </span>
                        </button>
                      ) : null}
                      {row.explorerTx && manifest ? (
                        <a
                          href={cardanoscanTxUrl(manifest.network, row.explorerTx)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="og-btn og-btn-sm og-btn-secondary"
                        >
                          <span>Explorer</span>
                          <IconExternal size={13} />
                        </a>
                      ) : null}
                    </div>
                  </article>
                ))}
              </div>

              {manifest ? (
                <details className="og-advanced-details">
                  <summary>Advanced details (raw script addresses &amp; policy hashes)</summary>
                  <div className="og-stack-sm" style={{ marginTop: 12 }}>
                    <div className="og-stat-line">
                      <span>smart_wallet</span>
                      <code className="og-mono" style={{ fontSize: 11, wordBreak: "break-all" }}>
                        {manifest.scriptAddresses.wallet}
                      </code>
                    </div>
                    <div className="og-stat-line">
                      <span>linear_vesting</span>
                      <code className="og-mono" style={{ fontSize: 11, wordBreak: "break-all" }}>
                        {manifest.scriptAddresses.vesting}
                      </code>
                    </div>
                    <div className="og-stat-line">
                      <span>settings</span>
                      <code className="og-mono" style={{ fontSize: 11, wordBreak: "break-all" }}>
                        {manifest.scriptAddresses.settings}
                      </code>
                    </div>
                    <div className="og-stat-line">
                      <span>stream_guard hash</span>
                      <code className="og-mono" style={{ fontSize: 11, wordBreak: "break-all" }}>
                        {manifest.scriptHashes.streamGuard}
                      </code>
                    </div>
                  </div>
                </details>
              ) : null}
            </section>

            {/* Off-Chain SDK & CLI Builders */}
            <section className="og-card og-spotlight-card og-stack-md">
              <div className="og-row-between">
                <div>
                  <h2 className="og-h3">Off-chain builders</h2>
                  <p className="og-text-secondary" style={{ margin: "4px 0 0", fontSize: 13 }}>
                    Batch Payroll and Milestone Grants run via off-chain SDK and CLI conventions.
                    Treasury signing stays in CLI and 2-of-3 multisig.
                  </p>
                </div>
                <span className="og-pill og-pill-amber">SDK and CLI</span>
              </div>

              <div className="og-grid-2">
                {OFFCHAIN_SDK_BUILDERS.map((builder) => (
                  <div key={builder.symbol} className="og-recessed-tile">
                    <div className="og-row-between">
                      <code className="og-mono og-text-emerald" style={{ fontSize: 13 }}>
                        {builder.symbol}
                      </code>
                      <span className="og-pill og-pill-neutral">{builder.kind}</span>
                    </div>
                    <p className="og-text-secondary" style={{ margin: "8px 0 0", fontSize: 12 }}>
                      {builder.note}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* Trust & Governance */}
            <section className="og-card og-row-between">
              <div className="og-stack-sm" style={{ maxWidth: 680 }}>
                <h2 className="og-h3">Trust &amp; governance</h2>
                <p className="og-text-secondary" style={{ margin: 0 }}>
                  stream_guard is <strong>unit-tested and self-reviewed</strong> (not independently
                  reviewed by an external firm). Label {OUROGRANTS_ACCOUNTING_METADATA_LABEL}{" "}
                  metadata is{" "}
                  <strong>public accounting visibility, not on-chain enforcement</strong>. ADA
                  streams only, and <strong>the wallet admin can reconfigure the treasury</strong>.
                </p>
              </div>
              <button
                type="button"
                className="og-btn og-btn-primary"
                onClick={() => navigateTo("claim")}
              >
                <span>Claim</span>
                <IconArrowRight size={15} />
              </button>
            </section>
          </div>
        ) : null}

        {/* ======================== VIEW 5: CLAIM ======================== */}
        {activeView === "claim" ? (
          <div className="og-container-narrow og-view-panel og-stack-lg">
            <div className="og-page-header">
              <div>
                <span className="og-kicker-lavender">Recipient Withdrawal · Lace Only</span>
                <h1 className="og-h1">Claim Funds</h1>
              </div>

              <div className="og-page-actions">
                <button
                  type="button"
                  className="og-btn og-btn-secondary"
                  onClick={() => void loadAll(true)}
                >
                  <IconRefresh size={15} />
                  <span>Refresh</span>
                </button>
                <button
                  type="button"
                  className="og-btn og-btn-secondary"
                  onClick={() => navigateTo("streams")}
                >
                  <IconArrowLeft size={15} />
                  <span>Back</span>
                </button>
              </div>
            </div>

            <section className="og-card og-spotlight-card og-stack-md">
              <form onSubmit={handleStreamLookupSubmit} className="og-stack-sm">
                <label className="og-tile-label" htmlFor="stream-ref-input">
                  Stream Reference
                </label>
                <div className="og-row-gap">
                  <input
                    id="stream-ref-input"
                    type="text"
                    className="og-input og-mono"
                    style={{ flex: 1, minWidth: 220 }}
                    placeholder="Paste stream txHash#index"
                    value={streamLookupInput}
                    onChange={(e) => setStreamLookupInput(e.target.value)}
                  />
                  <button type="submit" className="og-btn og-btn-primary">
                    <span>Stream</span>
                  </button>
                  {routeRef ? (
                    <button
                      type="button"
                      className="og-btn og-btn-secondary"
                      onClick={() => void handleCopy("claim-ref", routeRef.outRef)}
                    >
                      <span>{copiedKey === "claim-ref" ? "Copied" : "Copy Reference"}</span>
                    </button>
                  ) : null}
                  {routeRef ? (
                    <button
                      type="button"
                      className="og-btn og-btn-secondary"
                      onClick={() =>
                        void handleCopy(
                          "claim-link",
                          buildClaimLinkUrl(
                            typeof window !== "undefined" ? window.location.origin : "",
                            routeRef.txHash,
                            routeRef.outputIndex,
                          ),
                        )
                      }
                    >
                      <span>{copiedKey === "claim-link" ? "Copied" : "Copy Link"}</span>
                    </button>
                  ) : null}
                </div>
                {streamLookupError ? (
                  <div className="og-alert og-alert-danger">{streamLookupError}</div>
                ) : null}
              </form>

              <div className="og-recessed-box">
                <ClaimFlowDiagramSvg />
              </div>

              {routeStreamLoading ? (
                <div className="og-alert og-alert-info">
                  Verifying stream receipt and live vesting schedule...
                </div>
              ) : null}

              {routeStreamError ? (
                <div className="og-alert og-alert-danger" role="alert">
                  {routeStreamError}
                </div>
              ) : null}

              {/* Claimable Balance */}
              <div className="og-recessed-box og-row-between">
                <div>
                  <div className="og-tile-label">Claimable Balance</div>
                  <div
                    className="og-balance-figure og-tabular og-text-emerald"
                    style={{ fontSize: 24 }}
                  >
                    {activeClaimStream
                      ? `${formatAda(activeClaimStream.claimableNowLovelace)} ADA`
                      : "Enter a stream reference above"}
                  </div>
                  {activeClaimStream ? (
                    <div
                      className="og-text-muted og-mono og-tabular"
                      style={{ fontSize: 12, marginTop: 4 }}
                    >
                      Remaining schedule:{" "}
                      {formatCountdownMs(activeClaimStream.datum.endTime - chainNowMs)}
                    </div>
                  ) : null}
                </div>
                <span className="og-pill og-pill-neutral">ADA streams only</span>
              </div>

              {/* 4 Prerequisite Checks */}
              {claimPrereqs ? (
                <div className="og-stack-sm">
                  <div className="og-tile-label">Prerequisites check</div>
                  <div className="og-grid-2">
                    {[
                      {
                        label: claimPrereqs.checks.networkPreprod.label,
                        ok: claimPrereqs.checks.networkPreprod.ok,
                        detail: sanitizeUserMessage(claimPrereqs.checks.networkPreprod.detail),
                      },
                      {
                        label: claimPrereqs.checks.beneficiaryMatch.label,
                        ok: claimPrereqs.checks.beneficiaryMatch.ok,
                        detail: sanitizeUserMessage(claimPrereqs.checks.beneficiaryMatch.detail),
                      },
                      {
                        label: claimPrereqs.checks.collateralExists.label,
                        ok: claimPrereqs.checks.collateralExists.ok,
                        detail: sanitizeUserMessage(claimPrereqs.checks.collateralExists.detail),
                      },
                      {
                        label: claimPrereqs.checks.claimableAboveMinimum.label,
                        ok: claimPrereqs.checks.claimableAboveMinimum.ok,
                        detail: sanitizeUserMessage(
                          claimPrereqs.checks.claimableAboveMinimum.detail,
                        ),
                      },
                    ].map((item) => (
                      <div key={item.label} className="og-recessed-tile og-stack-sm" style={{ gap: 6 }}>
                        <div className="og-row-between">
                          <span style={{ fontSize: 13, fontWeight: 600 }}>{item.label}</span>
                          <span className={`og-pill ${item.ok ? "og-pill-mint" : "og-pill-rose"}`}>
                            {item.ok ? "PASS" : "FAIL"}
                          </span>
                        </div>
                        <div className="og-text-muted" style={{ fontSize: 12 }}>
                          {item.detail}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="og-alert og-alert-info">
                  Select a stream from <strong>Streams</strong> or enter a stream reference above to
                  inspect Lace claim prerequisites.
                </div>
              )}

              {claimError ? (
                <div className="og-alert og-alert-danger" role="alert">
                  {claimError}
                </div>
              ) : null}

              {claimTxHash ? (
                <div className="og-alert og-alert-success og-row-between" role="status">
                  <div>
                    <strong>Claim transaction submitted.</strong>{" "}
                    <span className="og-mono">{shortenHash(claimTxHash, 12, 8)}</span>
                  </div>
                  {manifest ? (
                    <a
                      href={cardanoscanTxUrl(manifest.network, claimTxHash)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="og-btn og-btn-sm og-btn-secondary"
                    >
                      <span>Explorer</span>
                      <IconExternal size={13} />
                    </a>
                  ) : null}
                </div>
              ) : null}

              {/* Claim Action Bar */}
              <div className="og-row-between" style={{ paddingTop: 6 }}>
                <div className="og-row-gap">
                  <button
                    type="button"
                    className="og-btn og-btn-primary"
                    disabled={!claimPrereqs?.canClaim || claiming}
                    onClick={() => void handleClaimWithLace()}
                  >
                    <IconWallet size={16} />
                    <span>
                      {claiming
                        ? "Submitting with Lace..."
                        : activeClaimStream
                          ? `Claim ${formatAda(activeClaimStream.claimableNowLovelace)} ADA`
                          : "Claim"}
                    </span>
                  </button>

                  {!wallet ? (
                    <button
                      type="button"
                      className="og-btn og-btn-secondary"
                      disabled={walletConnecting}
                      onClick={() => void handleConnectLace()}
                    >
                      <IconWallet size={15} />
                      <span>{walletConnecting ? "Connecting..." : "Connect Wallet"}</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="og-btn og-btn-secondary"
                        disabled={walletConnecting}
                        onClick={() => void handleRefreshWallet()}
                      >
                        <IconRefresh size={15} />
                        <span>Refresh</span>
                      </button>
                      <button
                        type="button"
                        className="og-btn og-btn-danger-ghost"
                        onClick={handleDisconnectWallet}
                      >
                        <span>Disconnect</span>
                      </button>
                    </>
                  )}
                </div>

                {activeClaimStream && routeRef ? (
                  <button
                    type="button"
                    className="og-btn og-btn-ghost"
                    onClick={() =>
                      void handleCopy(
                        "claim-link-bottom",
                        buildClaimLinkUrl(
                          typeof window !== "undefined" ? window.location.origin : "",
                          routeRef.txHash,
                          routeRef.outputIndex,
                        ),
                      )
                    }
                  >
                    <span>{copiedKey === "claim-link-bottom" ? "Copied" : "Copy Link"}</span>
                  </button>
                ) : null}
              </div>
            </section>
          </div>
        ) : null}
      </main>

      {/* Lace-Only Wallet Modal */}
      <LaceWalletModal
        open={walletModalOpen}
        wallet={wallet}
        walletError={walletError}
        walletConnecting={walletConnecting}
        copiedKey={copiedKey}
        onClose={() => setWalletModalOpen(false)}
        onConnect={() => void handleConnectLace()}
        onRefresh={() => void handleRefreshWallet()}
        onDisconnect={handleDisconnectWallet}
        onCopyAddress={(addr) => void handleCopy(`wallet:${addr}`, addr)}
        onGoToClaim={() => navigateTo("claim")}
      />

      {/* Footer Shell */}
      <footer className="og-footer">
        <div className="og-footer-inner">
          <div className="og-footer-top">
            <div className="og-row-gap">
              <OuroGrantsMark />
              <span className="og-brand-name">OuroGrants</span>
              <span className="og-text-muted" style={{ fontSize: 12 }}>
                Cardano Treasury &amp; Linear Vesting
              </span>
            </div>
            <button
              type="button"
              className="og-btn og-btn-cta-light"
              onClick={() => navigateTo("overview")}
            >
              <span>Open Dashboard</span>
              <IconArrowRight size={15} />
            </button>
          </div>
          <div className="og-footer-wordmark">
            <FooterWordmarkSvg />
          </div>
        </div>
      </footer>
      </div>
    </MotionConfig>
  );
}

export default App;
