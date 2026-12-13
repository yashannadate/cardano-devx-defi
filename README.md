# OuroGrants (`cardano-devx-defi`)

**Team OuroLabs** — Yash Annadate

OuroGrants is a Cardano grant-treasury and linear-vesting protocol built on **ContractsLibrary v0.2.0**. A multisig treasury smart wallet can disburse ADA exclusively into scheduled `linear_vesting` streams enforced on-chain by a custom Plutus V3 validator, **`stream_guard`**, accompanied by an off-chain TypeScript SDK/CLI and a Preprod dashboard with `#stream=` claim links.

---

## Overview

DAO and ecosystem treasuries often rely on unrestricted multisig wallets where a compromised quorum can sweep funds in a single payment. OuroGrants locks treasury funds inside a composed `smart_wallet` governed by an immutable on-chain spending rule:

> **Treasury money can only leave as a vesting stream.**

Every spending transaction from the treasury smart wallet is checked by two withdraw-0 spender validators: a periodic budget cap (`lovelace_spending_period_limit`) and our custom validator (`stream_guard`), which verifies that every lovelace leaving the smart wallet lands in a properly parameterized, ADA-only `linear_vesting` stream with a non-backdated start time, minimum vesting duration, minimum recovery grace period, and the protocol's recovery `locker`.

---

## How It Works

OuroGrants composes four reference validators from **ContractsLibrary v0.2.0** with one custom validator (`on-chain/validators/stream_guard.ak`). Full protocol invariants and transaction structures are documented in [`spec/ourogrants.md`](spec/ourogrants.md).

1. **`settings` (ContractsLibrary v0.2.0)**  
   A one-shot NFT UTxO carrying `WalletConfig { members, threshold }`. Read as a reference input by `smart_wallet` on every disbursement so signer membership can be updated under governance without redeploying the treasury address.
2. **`smart_wallet` (ContractsLibrary v0.2.0)**  
   Holds the treasury ADA and identifying `WALLET` NFT. Requires M-of-N signatures matching `SettingsDatum.current`, requires every registered spender script in `WalletDatum.spenders` to execute via withdraw-0 on `Spend`, preserves non-ADA wallet assets, and maintains the `WALLET` NFT in the wallet continuation UTxO.
3. **`lovelace_spending_period_limit` (ContractsLibrary v0.2.0)**  
   Stateful withdraw-0 spender tracking `SpendingPeriodState { period, acc_spend }` inside the wallet datum. Requires finite transaction validity bounds inside a single time interval and caps cumulative ADA outflows per period (`25 ADA / 1 hour` in the Preprod deployment).
4. **`stream_guard` (new — `on-chain/validators/stream_guard.ak`)**  
   Stateless (`Data = 0`) withdraw-0 spender enforcing **treasury money can only leave as a vesting stream**:
   - The `smart_wallet` UTxO is the sole script input in the transaction (preventing recycled-UTxO double satisfaction).
   - Exactly one continuing `smart_wallet` output preserves the wallet address, carries the `WALLET` NFT, keeps non-ADA assets unchanged, and carries no reference script.
   - Single-transaction release cap (`paid_out <= max_release`, `10 ADA` on Preprod) and full outflow accounting (`paid_out <= total_vesting_ada`).
   - Every output at `linear_vesting` holds only ADA, carries no staking credential or reference script, includes an inline `VestingDatum` whose `vesting` list contains a single ADA entry equal to held lovelace, and sets `locker` to the configured recovery credential.
   - Transaction validity upper bound `u` is finite, with `start_time >= u`, `end_time - start_time >= min_duration`, and `recovery_time - end_time >= min_grace`.
5. **`linear_vesting` (ContractsLibrary v0.2.0)**  
   Holds released ADA streams behind inline `VestingDatum`. Beneficiaries linearly claim vested ADA from `start_time` through `end_time` (returning any unvested remainder + Cardano min-ADA floor to the script until `end_time`), and the configured `locker` can reclaim unclaimed funds strictly after `recovery_time`.

---

## Deployed Preprod Table

All deployed addresses, hashes, published reference-script UTxOs, parameters, and demo transaction hashes are recorded in [`deployments/preprod.json`](deployments/preprod.json) (`network: preprod`, `networkId: 0`).

### Script Addresses

| Role | Address / Identifier |
|---|---|
| `settings` | `addr_test1wq5ayc8ka6h78clrp808nezpmxhwd89hd0gamfmrwpzns4gmm0tn3` |
| `smart_wallet` (treasury) | `addr_test1wz4cxq3sp8f958mep58tgnf746nxlysf00w3qe9zkxaw80quqcjfl` |
| `linear_vesting` | `addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq` |
| `reference_script_store` | `addr_test1wpfdc02rkmfyvh5kzzwwwk4kr2l9a8qa3g7feehl3ga022qez7f2d` |
| Configured `locker` (key) | `addr_test1qrshu60l9qd8xn6ln9u3ckm8fj05juepurqe43jcg5pxpnmjky9tncjqakmmda0qx8tjf3cnu6u3xxdgwwdflpk26kcqaxk4h8` (`e17e69ff281a734f5f99791c5b674c9f497321e0c19ac658450260cf`) |

### Policy IDs & Script Hashes

| Artifact | Value |
|---|---|
| `settings` policy ID / hash | `29d260f6eeafe3e3e309de79e441d9aee69cb76bd1dda76370453855` |
| `smart_wallet` policy ID / hash | `ab83023009d25a1f790d0eb44d3eaea66f92097bdd1064a2b1bae3bc` |
| `WALLET` NFT unit (`ab83...57414c4c4554`) | `ab83023009d25a1f790d0eb44d3eaea66f92097bdd1064a2b1bae3bc57414c4c4554` |
| `linear_vesting` script hash | `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` |
| `lovelace_spending_period_limit` script hash | `592127e94e495624a47f1ecca30cb689c5b1a92a3b75342b6236d969` |
| `stream_guard` script hash | `97f91384bfbcebb39893c61ced0b5f20bb0a27f67723abad8ddd3542` |

### Published Reference-Script Out-Refs

| Script Role | Out-Ref (`txHash#outputIndex`) | Script Hash |
|---|---|---|
| `settings` | `5df3069a09affe4d4ecc3b2a10ae76339132494c483df40207dfe60ed88533c4#0` | `29d260f6eeafe3e3e309de79e441d9aee69cb76bd1dda76370453855` |
| `wallet` | `5df3069a09affe4d4ecc3b2a10ae76339132494c483df40207dfe60ed88533c4#1` | `ab83023009d25a1f790d0eb44d3eaea66f92097bdd1064a2b1bae3bc` |
| `vesting` | `5df3069a09affe4d4ecc3b2a10ae76339132494c483df40207dfe60ed88533c4#2` | `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` |
| `periodLimit` | `446b31dc1695c9958920f824b5115c8ceae0101088a3783409cc7ffcc99f57f4#0` | `592127e94e495624a47f1ecca30cb689c5b1a92a3b75342b6236d969` |
| `streamGuard` | `446b31dc1695c9958920f824b5115c8ceae0101088a3783409cc7ffcc99f57f4#1` | `97f91384bfbcebb39893c61ced0b5f20bb0a27f67723abad8ddd3542` |

### Preprod Transaction Hashes

| Step | Transaction Hash |
|---|---|
| `settingsLaunch` | `c74d008569c10c05c3c80b26664937b75407a2fc65ccdb3edac7fb2557ec23c3` |
| `walletMint` (mint + withdraw-0 registration) | `637db4b878a007cdc14b009cf60c4517f629b1e1934765434e81a05f2c4de95a` |
| `treasuryDeposit` | `898cd104b028dbd92ed464e361ccd07090cf136fddbd06f4b480bf6324d5ce72` |
| `publishRefScripts1` (`settings`, `wallet`, `vesting`) | `5df3069a09affe4d4ecc3b2a10ae76339132494c483df40207dfe60ed88533c4` |
| `publishRefScripts2` (`periodLimit`, `streamGuard`) | `446b31dc1695c9958920f824b5115c8ceae0101088a3783409cc7ffcc99f57f4` |
| `release` (5 ADA demo release) | `d3e7ea09376bc37a2b14017c18ee3a220d3656b828070d2a8b29874deee7213a` |
| `claim` (full 5 ADA demo claim) | `5cc2dee76effdc7443af3353bcaeffa57809a79b519ce732062c5776791837f7` |

**Active Preprod Parameters (`deployments/preprod.json`):** `2-of-3` multisig (`threshold: 2`), period interval `3,600,000 ms` (1 h), max period spend `25,000,000` lovelace (25 ADA), `max_release = 10,000,000` lovelace (10 ADA), `min_duration = 60,000 ms`, `min_grace = 60,000 ms`.

---

## Repository Layout

```
cardano-devx-defi/
├── Justfile                    # Top-level build / test / clean / frontend orchestration
├── .env                        # Shared runtime seam (CARDANO_NETWORK=preprod + devnet vars)
├── blueprint/                  # CIP-57 Plutus blueprint generated by on-chain build
├── spec/ourogrants.md          # Protocol specification and security invariants
├── deployments/preprod.json    # Public Preprod deployment manifest (no secrets)
├── on-chain/                   # Aiken v1.1.24 Plutus V3 validators (stream_guard + ContractsLibrary)
├── off-chain/                  # MeshJS TypeScript library, deploy, Yaci integration tests, just release CLI
├── devnet/                     # Yaci DevKit ephemeral & persistent local devnet harness
└── frontend/                   # Vite/React Preprod dashboard, #stream= claim view, and restricted proxy
```

---

## Run It

### Prerequisites

- [Aiken](https://aiken-lang.org) `v1.1.24`
- [`just`](https://just.systems)
- Node.js `>=22` and `npm`
- For local devnet E2E tests (`CARDANO_INIT_REQUIRE_DEVNET=1`): `@bloxbean/yaci-devkit` (`0.12.x`) and its Java/Docker runtime dependencies

### Build & Test

```bash
# Build Aiken blueprint, bundle blueprint & compile off-chain TS, and build the frontend client
just build

# Run unit tests across on-chain, off-chain, and frontend (skips devnet integration if no devnet runs)
just test

# Run full suite including Yaci DevKit end-to-end integration tests
CARDANO_INIT_REQUIRE_DEVNET=1 just test
```

### Frontend & Provider Key Setup (`just frontend`)

The frontend serves the Vite React app alongside a local HTTP server bound by default to `127.0.0.1:4173` that proxies allowlisted Preprod chain queries without exposing your API key or accepting signing secrets:

1. Copy [`frontend/.env.example`](frontend/.env.example) to `frontend/.env.local` (gitignored):
   ```bash
   cp frontend/.env.example frontend/.env.local
   ```
2. Set either `BLOCKFROST_PROJECT_ID` (Cardano Preprod key) or `DEMETER_API_KEY` in `frontend/.env.local`. Never place `MNEMONIC` or any private key in `frontend/.env.local`. (If `frontend/.env.local` omits provider keys, the proxy falls back to reading provider keys only from `off-chain/.env.local`.)
3. Start the dashboard:
   ```bash
   just frontend
   ```
4. Open `http://127.0.0.1:4173`. Direct claim links use the hash route `#stream=<txhash>#<index>`, which opens that single stream view, checks Lace CIP-30 Preprod readiness (network `0` / `addr_test1`, beneficiary key match, collateral UTxO present, and withdrawable amount above the `1.00 ADA` minimum after the `1.50 ADA` partial-continuing floor), and signs client-side in Lace.

> Note: The `#stream=` view has been verified end-to-end against live Preprod data in read-only mode (`blocks/latest`, UTxO inspection, `WALLET` NFT provenance) and in Vitest tx-construction tests, while live Chrome-extension Lace signing on an active unspent Preprod stream has not yet been executed interactively in a browser. If Lace is unavailable or any check fails, the claim button stays disabled and the page remains safely read-only.

---

## How to Create a Release with `just release`

Authorized treasury operators can release a new grant stream on Preprod from `off-chain/`:

1. Configure `off-chain/.env.local` (from [`off-chain/.env.example`](off-chain/.env.example)) with your Preprod provider key (`BLOCKFROST_PROJECT_ID` or `DEMETER_API_KEY`) and the 24-word `MNEMONIC` holding the multisig keys, while root `.env` has `CARDANO_NETWORK=preprod` and a blank `INDEXER_URL`.
2. Run from `off-chain/` (or pass `-f off-chain/Justfile` from the root):
   ```bash
   cd off-chain
   just release <beneficiary_addr> <ada> <duration_minutes> [--yes]
   ```
3. `just release`:
   - Refuses any non-`preprod` environment, active local `INDEXER_URL` devnet, mainnet address, or script-address beneficiary.
   - Reconstructs live `settings`, `smart_wallet` (`SpendingPeriodState`), and published reference script UTxOs from [`deployments/preprod.json`](deployments/preprod.json) and Preprod chain state.
   - Fixes recovery grace to `60` minutes (`end_time + 60m`), prompts interactively on `stderr` unless `--yes` is passed, submits the multi-signed release tx, and prints only `txHash` and `streamOutRef` (`<txhash>#<index>`) to `stdout`.

---

## Attributions

- **[ContractsLibrary v0.2.0](https://github.com/input-output-hk/contracts-library)** (`input-output-hk/contracts-library-aiken` and `@contracts-library/meshjs`): Provides `settings`, `smart_wallet`, `lovelace_spending_period_limit`, `linear_vesting`, and authorization/withdraw-0 primitives. Consumed untouched as dependencies without forking library validators.
- **[cardano-init](https://github.com/input-output-hk/cardano-init)**: Project scaffold, `Justfile` composition, `.env` seam, and the baseline `giftcard` example (`on-chain/validators/giftcard.ak` and `off-chain/src/contract.ts`).
- **[Yaci DevKit](https://devkit.yaci.xyz)**: Ephemeral local Cardano node and Blockfrost-compatible indexer used in `devnet/` and off-chain integration tests.
- **[MeshJS](https://meshjs.dev)** (`@meshsdk/core`, `@meshsdk/core-cst`): Off-chain and browser transaction building, datum serialization, and CIP-30 wallet integration.
- **Built for Cardano DevX Hackathon (OuroLabs)**: `on-chain/validators/stream_guard.ak`, `spec/ourogrants.md`, `off-chain/src/ourogrants.ts` / `deploy.ts` / `release.ts`, `deployments/preprod.json`, and `frontend/`.

---

## Security & Trust Statement

- **Unit-tested and self-reviewed, not independently audited**: On-chain rules are verified with Aiken checks (`stream_guard`), off-chain builders/rejections are verified against Yaci DevKit and Vitest suites, and the frontend proxy/claim logic is unit-tested, but no third-party security audit has been performed.
- **`smart_wallet` `admin` privilege**: By `smart_wallet` design, the wallet `admin` credential can propose/execute `UpdatePermissions` (changing or removing attached spenders) or `Close` the wallet; protocol guarantees against rogue disbursements hold only while `stream_guard` and `lovelace_spending_period_limit` remain registered.
- **Single throwaway mnemonic for Preprod demo signers**: All three multisig signer credentials in `deployments/preprod.json` (`threshold = 2` of `3`) are derived from account indices `0`, `1`, and `2` of a single throwaway mnemonic in `off-chain/.env.local`.
- **Recovery `locker` key & recovery window**: Account `0` of that throwaway mnemonic is configured as `stream_guard.locker`; it is both one of the multisig signers and the recovery credential able to reclaim unclaimed ADA from any stream strictly after `recovery_time`.
- **`stream_guard` is ADA-only**: Both the treasury outflow check (`paid_out <= total_vesting_ada`) and every created `linear_vesting` output strictly enforce ADA-only payouts (`assets.without_lovelace` zero) while locking non-ADA wallet assets unchanged on the wallet continuation UTxO.

---

## Also built (SDK and devnet tests only, not deployed to Preprod, not in the UI)

- **Batch releases (`off-chain/src/ourogrants.ts`, `spec/ourogrants.md`)**: `releaseBatch`, `payrollRunSpecs`, and `milestoneTrancheSpecs` build atomic multi-output release transactions verified in Yaci DevKit tests, not used in a Preprod batch deployment or interactive browser release builder.
- **Public accounting labels (`metadata 67400`)**: Optional release metadata under transaction label `67400` (`program`, `category`, `memo`, `evidenceHash`) provides public accounting visibility only and is **not on-chain enforcement** (`stream_guard` does not validate transaction metadata).

---

## Roadmap (not built)

The following items are **not built** in this submission:

- Separate key custody across independent DAO operators (eliminating shared throwaway mnemonic account derivation).
- Governance timelocks / `settings` parameter changes and `smart_wallet` `admin` renunciation tooling.
- Multi-asset / native-token grant streams (`stream_guard` currently rejects non-ADA payouts).
- Browser UI flows for treasury top-ups and post-`recovery_time` locker recovery.
- Automated headless browser E2E testing with a live CIP-30 Lace wallet extension signing partial and full claims on Preprod.
