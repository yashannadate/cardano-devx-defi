import { useEffect } from "react";
import type { ConnectedWalletState } from "../lib/claim-prereqs";
import { shortenHash } from "../lib/ourogrants-data";
import {
  IconCheck,
  IconCheckCircle,
  IconCopy,
  IconRefresh,
  IconWallet,
  IconX,
  IconXCircle,
} from "./Icons";

interface LaceWalletModalProps {
  open: boolean;
  wallet: ConnectedWalletState | null;
  walletError: string | null;
  walletConnecting: boolean;
  copiedKey: string | null;
  onClose: () => void;
  onConnect: () => void;
  onRefresh: () => void;
  onDisconnect: () => void;
  onCopyAddress: (addr: string) => void;
  onGoToClaim: () => void;
}

export function LaceWalletModal({
  open,
  wallet,
  walletError,
  walletConnecting,
  copiedKey,
  onClose,
  onConnect,
  onRefresh,
  onDisconnect,
  onCopyAddress,
  onGoToClaim,
}: LaceWalletModalProps) {
  useEffect(() => {
    if (!open || typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  if (!open) return null;

  return (
    <div
      className="og-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="og-lace-dialog-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="og-modal-card og-spotlight-card">
        <div className="og-modal-header">
          <div className="og-modal-title-group">
            <span className="og-kicker-lavender">Lace Wallet · CIP-30</span>
            <h2 id="og-lace-dialog-title" className="og-modal-title">
              {wallet ? "Lace Wallet Connected" : "Connect Lace Wallet"}
            </h2>
          </div>
          <button
            type="button"
            className="og-icon-circle-btn"
            aria-label="Close wallet dialog"
            onClick={onClose}
          >
            <IconX size={16} />
          </button>
        </div>

        <p className="og-modal-subcopy">
          OuroGrants connects exclusively with Lace in your browser so recipients can verify
          prerequisites and claim vested ADA directly. Signing keys never leave your wallet.
        </p>

        {walletError ? (
          <div className="og-alert og-alert-danger" role="alert">
            {walletError}
          </div>
        ) : null}

        {!wallet ? (
          <div className="og-wallet-connect-box">
            <div className="og-wallet-row-pill">
              <div className="og-wallet-id">
                <span className="og-wallet-icon-pill">
                  <IconWallet size={18} />
                </span>
                <div>
                  <div className="og-wallet-name">Lace</div>
                  <div className="og-wallet-meta">Official Cardano browser wallet</div>
                </div>
              </div>
              <span className="og-pill og-pill-mint">Only supported wallet</span>
            </div>

            <div className="og-modal-actions" style={{ marginTop: 14 }}>
              <button
                type="button"
                className="og-btn og-btn-primary"
                disabled={walletConnecting}
                onClick={onConnect}
              >
                <IconWallet size={16} />
                <span>{walletConnecting ? "Connecting..." : "Connect Wallet"}</span>
              </button>
              <button type="button" className="og-btn og-btn-ghost" onClick={onClose}>
                Continue browsing
              </button>
            </div>
          </div>
        ) : (
          <div className="og-wallet-connected-box">
            <div className="og-wallet-stat-grid">
              <div className="og-recessed-tile">
                <div className="og-tile-label">Status</div>
                <div className="og-tile-value og-text-emerald">
                  <span className="og-live-dot" aria-hidden="true" />
                  <span>Connected</span>
                </div>
              </div>
              <div className="og-recessed-tile">
                <div className="og-tile-label">UTxOs Ready</div>
                <div className="og-tile-value og-mono og-tabular">
                  {wallet.utxoCount} UTxO(s)
                </div>
              </div>
              <div className="og-recessed-tile">
                <div className="og-tile-label">Address</div>
                <div className="og-tile-value og-mono">
                  {shortenHash(wallet.changeAddress, 12, 8)}
                </div>
              </div>
              <div className="og-recessed-tile">
                <div className="og-tile-label">Collateral</div>
                <div className="og-tile-value">
                  {wallet.collateralCount > 0 ? (
                    <span className="og-pill og-pill-mint">
                      <IconCheckCircle size={13} />
                      <span>Ready</span>
                    </span>
                  ) : (
                    <span className="og-pill og-pill-rose">
                      <IconXCircle size={13} />
                      <span>Needed</span>
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="og-modal-actions" style={{ marginTop: 14 }}>
              <button
                type="button"
                className="og-btn og-btn-primary"
                onClick={() => {
                  onClose();
                  onGoToClaim();
                }}
              >
                <IconWallet size={16} />
                <span>Open Claim</span>
              </button>
              <button
                type="button"
                className="og-btn og-btn-secondary"
                onClick={() => onCopyAddress(wallet.changeAddress)}
              >
                {copiedKey === `wallet:${wallet.changeAddress}` ? (
                  <IconCheck size={15} />
                ) : (
                  <IconCopy size={15} />
                )}
                <span>
                  {copiedKey === `wallet:${wallet.changeAddress}` ? "Copied" : "Copy Address"}
                </span>
              </button>
              <button
                type="button"
                className="og-btn og-btn-secondary"
                disabled={walletConnecting}
                onClick={onRefresh}
              >
                <IconRefresh size={15} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                className="og-btn og-btn-danger-ghost"
                onClick={onDisconnect}
              >
                <span>Disconnect</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
