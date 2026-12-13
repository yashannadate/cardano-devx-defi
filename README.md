# OuroGrants (`cardano-devx-defi`)

**Autonomous grant treasury and linear ADA vesting on Cardano**, built by **Team OuroLabs** (Yash Annadate) on **ContractsLibrary v0.2.0** and scaffolded with `cardano-init`.

- **NFT-gated treasury wallet**: Funds sit inside a composed `smart_wallet` protected by M-of-N (`2-of-3`) approvals and a unique `WALLET` NFT.
- **Unbreakable disbursement invariant**: **Treasury money can only leave as a vesting stream.** A custom Plutus V3 withdraw-0 validator ([`stream_guard`](on-chain/validators/stream_guard.ak)) rejects any treasury spend whose outputs do not match properly configured, ADA-only `linear_vesting` streams.
- **Rolling period budget caps**: Every spend is jointly enforced by `lovelace_spending_period_limit` (`25 ADA / 1 hour` on Preprod) and `stream_guard`'s per-transaction ceiling (`10 ADA` on Preprod).
- **Direct recipient claiming**: Shareable `#stream=<txhash>#<index>` links verify stream UTxO provenance against the treasury `WALLET` NFT, show live slot-synced accrual, and let recipients claim directly in Chrome with Lace (`CIP-30`).
- **Preprod testnet software**: All on-chain, off-chain, and frontend suites are **unit-tested and self-reviewed, not independently audited**. Do not use with real funds.

---

## Screenshots

Click any thumbnail or view link to inspect the full-resolution capture from the live Preprod dashboard (`http://127.0.0.1:4173`).

| View | Summary | Screenshot |
|---|---|---|
| **Home** | Protocol overview, live Preprod metrics, execution module tabs, architecture cards, FAQ, and Lace wallet status (`Streams are ADA only in this version.`) | [Open full-size PNG](docs/screenshots/01-home.png) |
| **Overview** | Verified treasury balance, active streaming rate, rolling period cap gauge, `stream_guard` rules, operations rollup, and `Create Stream` SDK/CLI release planner | [Open full-size PNG](docs/screenshots/02-overview.png) |
| **Streams** | `WALLET` NFT provenance verification, live chain-time withdrawable ADA ticker, category filters, copy/claim links, and treasury settlement timeline | [Open full-size PNG](docs/screenshots/03-streams.png) |
| **Contracts** | Validator inventory, shortened script IDs, reference script out-refs with Explorer links, collapsed raw `Advanced details`, and off-chain SDK/CLI builders | [Open full-size PNG](docs/screenshots/04-contracts.png) |
| **Claim** | `#stream=` lookup, Treasury → Stream UTxO → Recipient flow diagram, live claimable balance, 4 Lace CIP-30 prerequisite checks, and browser Claim submission | [Open full-size PNG](docs/screenshots/05-claim.png) |

<details open>
<summary>Click any screenshot to view full resolution</summary>

#### 1. Home (`docs/screenshots/01-home.png`)
[![OuroGrants Home](docs/screenshots/01-home.png)](docs/screenshots/01-home.png)

#### 2. Treasury Overview (`docs/screenshots/02-overview.png`)
[![OuroGrants Overview](docs/screenshots/02-overview.png)](docs/screenshots/02-overview.png)

#### 3. Streams & Accounting (`docs/screenshots/03-streams.png`)
[![OuroGrants Streams](docs/screenshots/03-streams.png)](docs/screenshots/03-streams.png)

#### 4. Contracts & Off-Chain Builders (`docs/screenshots/04-contracts.png`)
[![OuroGrants Contracts](docs/screenshots/04-contracts.png)](docs/screenshots/04-contracts.png)

#### 5. Claim Funds (`docs/screenshots/05-claim.png`)
[![OuroGrants Claim](docs/screenshots/05-claim.png)](docs/screenshots/05-claim.png)

</details>

---

## Contents

- [Live Preprod Deployment](#live-preprod-deployment)
- [On-Chain Transactions (Preprod Smoke Run)](#on-chain-transactions-preprod-smoke-run)
- [Architecture](#architecture)
- [How It Works & Validators](#how-it-works--validators)
- [Also Built (SDK and Devnet Scope)](#also-built-sdk-and-devnet-scope)
- [Repository Layout](#repository-layout)
- [Getting Started](#getting-started)
- [Testing](#testing)
- [Creating a Stream Release (`just release`)](#creating-a-stream-release-just-release)
- [Configuration](#configuration)
- [Security & Trust Notes](#security--trust-notes)
- [Attributions](#attributions)

---

## Live Preprod Deployment

All deployed script addresses, policy IDs, published reference-script UTxOs, parameters, and verification transactions are stored in [`deployments/preprod.json`](deployments/preprod.json) (`network: preprod`, `networkId: 0`).

| Role / Artifact | Value & Cardanoscan Explorer Link |
|---|---|
| **`settings` address** | [`addr_test1wq5ayc8ka6h78clrp808nezpmxhwd89hd0gamfmrwpzns4gmm0tn3`](https://preprod.cardanoscan.io/address/addr_test1wq5ayc8ka6h78clrp808nezpmxhwd89hd0gamfmrwpzns4gmm0tn3) |
| **`smart_wallet` (treasury) address** | [`addr_test1wz4cxq3sp8f958mep58tgnf746nxlysf00w3qe9zkxaw80quqcjfl`](https://preprod.cardanoscan.io/address/addr_test1wz4cxq3sp8f958mep58tgnf746nxlysf00w3qe9zkxaw80quqcjfl) |
| **`linear_vesting` address** | [`addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq`](https://preprod.cardanoscan.io/address/addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq) |
| **`reference_script_store` address** | [`addr_test1wpfdc02rkmfyvh5kzzwwwk4kr2l9a8qa3g7feehl3ga022qez7f2d`](https://preprod.cardanoscan.io/address/addr_test1wpfdc02rkmfyvh5kzzwwwk4kr2l9a8qa3g7feehl3ga022qez7f2d) |
| **Configured `locker` (key)** | [`addr_test1qrshu60l9qd8xn6ln9u3ckm8fj05juepurqe43jcg5pxpnmjky9tncjqakmmda0qx8tjf3cnu6u3xxdgwwdflpk26kcqaxk4h8`](https://preprod.cardanoscan.io/address/addr_test1qrshu60l9qd8xn6ln9u3ckm8fj05juepurqe43jcg5pxpnmjky9tncjqakmmda0qx8tjf3cnu6u3xxdgwwdflpk26kcqaxk4h8) (`e17e69ff281a734f5f99791c5b674c9f497321e0c19ac658450260cf`) |
| **`settings` policy ID / hash** | `29d260f6eeafe3e3e309de79e441d9aee69cb76bd1dda76370453855` |
| **`smart_wallet` policy ID / hash** | `ab83023009d25a1f790d0eb44d3eaea66f92097bdd1064a2b1bae3bc` |
| **`WALLET` NFT unit** | `ab83023009d25a1f790d0eb44d3eaea66f92097bdd1064a2b1bae3bc57414c4c4554` |
| **`linear_vesting` script hash** | `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` |
| **`lovelace_spending_period_limit` hash** | `592127e94e495624a47f1ecca30cb689c5b1a92a3b75342b6236d969` |
| **`stream_guard` script hash** | `97f91384bfbcebb39893c61ced0b5f20bb0a27f67723abad8ddd3542` |

### Published Reference-Script Out-Refs

| Script Role | Out-Ref (`txHash#outputIndex`) | Script Hash |
|---|---|---|
| `settings` | [`5df3069a09affe4d4ecc3b2a10ae76339132494c483df40207dfe60ed88533c4#0`](https://preprod.cardanoscan.io/transaction/5df3069a09affe4d4ecc3b2a10ae76339132494c483df40207dfe60ed88533c4) | `29d260f6eeafe3e3e309de79e441d9aee69cb76bd1dda76370453855` |
| `wallet` | [`5df3069a09affe4d4ecc3b2a10ae76339132494c483df40207dfe60ed88533c4#1`](https://preprod.cardanoscan.io/transaction/5df3069a09affe4d4ecc3b2a10ae76339132494c483df40207dfe60ed88533c4) | `ab83023009d25a1f790d0eb44d3eaea66f92097bdd1064a2b1bae3bc` |
| `vesting` | [`5df3069a09affe4d4ecc3b2a10ae76339132494c483df40207dfe60ed88533c4#2`](https://preprod.cardanoscan.io/transaction/5df3069a09affe4d4ecc3b2a10ae76339132494c483df40207dfe60ed88533c4) | `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` |
| `periodLimit` | [`446b31dc1695c9958920f824b5115c8ceae0101088a3783409cc7ffcc99f57f4#0`](https://preprod.cardanoscan.io/transaction/446b31dc1695c9958920f824b5115c8ceae0101088a3783409cc7ffcc99f57f4) | `592127e94e495624a47f1ecca30cb689c5b1a92a3b75342b6236d969` |
| `streamGuard` | [`446b31dc1695c9958920f824b5115c8ceae0101088a3783409cc7ffcc99f57f4#1`](https://preprod.cardanoscan.io/transaction/446b31dc1695c9958920f824b5115c8ceae0101088a3783409cc7ffcc99f57f4) | `97f91384bfbcebb39893c61ced0b5f20bb0a27f67723abad8ddd3542` |

**Active Preprod Parameters (`deployments/preprod.json`):** `2-of-3` multisig (`threshold: 2`), period interval `3,600,000 ms` (1 h), max period spend `25,000,000` lovelace (25 ADA), `max_release = 10,000,000` lovelace (10 ADA), `min_duration = 60,000 ms`, `min_grace = 60,000 ms`.

---

## On-Chain Transactions (Preprod Smoke Run)

Every deployment and end-to-end lifecycle step below executed on Cardano Preprod during deployment (`off-chain/src/deploy.ts`):

| Step | What it proves | Preprod Transaction |
|---|---|---|
| `settingsLaunch` | One-shot `settings` NFT minted with `2-of-3` signer config | [`c74d0085…`](https://preprod.cardanoscan.io/transaction/c74d008569c10c05c3c80b26664937b75407a2fc65ccdb3edac7fb2557ec23c3) |
| `walletMint` | `smart_wallet` NFT minted + `periodLimit` & `streamGuard` withdraw-0 stake credentials registered | [`637db4b8…`](https://preprod.cardanoscan.io/transaction/637db4b878a007cdc14b009cf60c4517f629b1e1934765434e81a05f2c4de95a) |
| `treasuryDeposit` | Initial ADA deposit locked in `smart_wallet` | [`898cd104…`](https://preprod.cardanoscan.io/transaction/898cd104b028dbd92ed464e361ccd07090cf136fddbd06f4b480bf6324d5ce72) |
| `publishRefScripts1` | Published `settings`, `smart_wallet`, and `linear_vesting` reference scripts | [`5df3069a…`](https://preprod.cardanoscan.io/transaction/5df3069a09affe4d4ecc3b2a10ae76339132494c483df40207dfe60ed88533c4) |
| `publishRefScripts2` | Published `lovelace_spending_period_limit` and `stream_guard` reference scripts | [`446b31dc…`](https://preprod.cardanoscan.io/transaction/446b31dc1695c9958920f824b5115c8ceae0101088a3783409cc7ffcc99f57f4) |
| `release` | 5 ADA released from `smart_wallet` into a verified `linear_vesting` stream | [`d3e7ea09…`](https://preprod.cardanoscan.io/transaction/d3e7ea09376bc37a2b14017c18ee3a220d3656b828070d2a8b29874deee7213a) |
| `claim` | Beneficiary claimed the full 5 ADA vested stream | [`5cc2dee7…`](https://preprod.cardanoscan.io/transaction/5cc2dee76effdc7443af3353bcaeffa57809a79b519ce732062c5776791837f7) |

---

## Architecture

OuroGrants composes independent components generated by `cardano-init` with **no direct imports across directories** — they integrate only through the generated CIP-57 blueprint (`blueprint/plutus.json`) and root `.env` / public manifest (`deployments/preprod.json`).

| Component | Stack | What it does |
|---|---|---|
| [`on-chain/`](on-chain) | Aiken v1.1.24, Plutus V3, stdlib v4, `contracts-library` v0.2.0 | Custom withdraw-0 validator [`stream_guard.ak`](on-chain/validators/stream_guard.ak) and compiled blueprint output (`blueprint/plutus.json`) |
| [`off-chain/`](off-chain) | TypeScript, MeshJS 2.0.1, `@contracts-library/meshjs` | Treasury create/release/claim/recover SDK ([`src/ourogrants.ts`](off-chain/src/ourogrants.ts)), Preprod deployer ([`src/deploy.ts`](off-chain/src/deploy.ts)), `just release` CLI ([`src/release.ts`](off-chain/src/release.ts)), and unit/devnet tests |
| [`frontend/`](frontend) | React 18, Vite 5, Framer Motion, MeshJS 2.0.1 | Read-only treasury dashboard, `#stream=` claim view (`window.cardano.lace` CIP-30), and allowlisted local Blockfrost/Demeter proxy (`127.0.0.1:4173`) |
| [`devnet/`](devnet) | Yaci DevKit (`0.12.x`), TypeScript | Ephemeral and persistent local Cardano devnet harness for integration tests |
| [`spec/`](spec) | Markdown | Protocol invariants and transaction specifications ([`spec/ourogrants.md`](spec/ourogrants.md)) |

---

## How It Works & Validators

OuroGrants composes four reference validators from **ContractsLibrary v0.2.0** with one custom validator (`on-chain/validators/stream_guard.ak`). Full protocol invariants and transaction structures are documented in [`spec/ourogrants.md`](spec/ourogrants.md).

1. **`settings` (ContractsLibrary v0.2.0)**: One-shot NFT UTxO carrying `WalletConfig { members, threshold }`, read as a reference input on every treasury disbursement so signers can update under governance without changing the treasury address.
2. **`smart_wallet` (ContractsLibrary v0.2.0)**: Holds the treasury ADA and `WALLET` NFT, checks M-of-N signatures, executes every registered withdraw-0 spender on `Spend`, keeps non-ADA wallet assets untouched, and preserves the `WALLET` NFT on the continuing UTxO.
3. **`lovelace_spending_period_limit` (ContractsLibrary v0.2.0)**: Stateful withdraw-0 spender tracking `SpendingPeriodState { period, acc_spend }` inside `WalletDatum`, bounding outflows to `25 ADA / 1 hour` on Preprod.
4. **`stream_guard` (new — [`on-chain/validators/stream_guard.ak`](on-chain/validators/stream_guard.ak))**: Stateless (`Data = 0`) withdraw-0 spender enforcing **treasury money can only leave as a vesting stream**:
   - The `smart_wallet` UTxO is the sole script input in the transaction (blocking recycled-UTxO double satisfaction).
   - Exactly one continuing `smart_wallet` output keeps the wallet address, `WALLET` NFT, non-ADA assets unchanged, and `None` reference script.
   - Single-transaction release cap (`paid_out <= max_release`, `10 ADA` on Preprod) and full outflow accounting (`paid_out <= total_vesting_ada`).
   - Every output at `linear_vesting` is ADA-only, has no staking credential or reference script, carries an inline `VestingDatum` with a single ADA vesting entry matching held lovelace, and fixes `locker` to the configured recovery key.
   - Finite validity upper bound `u`, with `start_time >= u`, `end_time - start_time >= min_duration`, and `recovery_time - end_time >= min_grace`.
5. **`linear_vesting` (ContractsLibrary v0.2.0)**: Releases accrued ADA linearly between `start_time` and `end_time` to the beneficiary (preserving unvested remainder + Cardano min-ADA floor until `end_time`), and lets `locker` reclaim unclaimed ADA strictly after `recovery_time`.

---

## Also Built (SDK and Devnet Scope)

The following capabilities exist in `off-chain/`, `spec/ourogrants.md`, and the read-only UI rollups, verified against Yaci DevKit and unit suites rather than deployed as separate Preprod flows:

- **Batch releases (`off-chain/src/ourogrants.ts`, `spec/ourogrants.md`)**: `releaseBatch`, `payrollRunSpecs`, and `milestoneTrancheSpecs` construct atomic multi-output release transactions (`MAX_BATCH_STREAMS = 10`) verified on Yaci DevKit; multi-stream releases remain SDK/CLI workflows and are not interactive browser signing flows.
- **Public accounting labels (`metadata 67400`)**: Release transactions can attach optional CIP-20/transaction metadata under label `67400` (`program`, `category`, `memo`, `evidenceHash`). This provides **public accounting visibility only, not on-chain enforcement** (`stream_guard` does not read transaction metadata).

---

## Repository Layout

```text
cardano-devx-defi/
├── Justfile                         # Top-level build / test / clean / frontend orchestration
├── .env                             # Shared non-secret runtime seam (CARDANO_NETWORK=preprod + devnet keys)
├── AGENTS.md / CLAUDE.md            # Interface-contract guidance
├── blueprint/plutus.json            # CIP-57 blueprint written by on-chain build
├── deployments/preprod.json         # Public Preprod addresses, hashes, ref-scripts, tx hashes
├── docs/screenshots/                # Full-page UI screenshots (01-home.png .. 05-claim.png)
├── spec/ourogrants.md               # Protocol specification & invariants
├── on-chain/                        # Aiken v1.1.24 validators (stream_guard + ContractsLibrary)
├── off-chain/                       # MeshJS library, deploy, release CLI, unit + Yaci E2E tests
├── frontend/                        # Vite React dashboard, Lace #stream= claim view, local proxy
└── devnet/                          # Yaci DevKit integration harness
```

---

## Getting Started

### Prerequisites

- [Aiken](https://aiken-lang.org) `v1.1.24`
- [`just`](https://just.systems)
- Node.js `>=22` and `npm`
- Optional for live local devnet integration tests (`CARDANO_INIT_REQUIRE_DEVNET=1`): `@bloxbean/yaci-devkit` (`0.12.x`), Java, and Docker

### Build & Run Tests

```bash
# 1. Build Aiken blueprint, bundle blueprint & compile off-chain TS, and build the frontend client
just build

# 2. Run unit tests across on-chain, off-chain, and frontend
just test

# 3. Run full suite including Yaci DevKit on-chain end-to-end tests
CARDANO_INIT_REQUIRE_DEVNET=1 just test
```

### Run the Preprod Frontend (`just frontend`)

The frontend serves the compiled Vite React app alongside a local HTTP proxy bound to `127.0.0.1:4173` that allowlists read-only chain queries and transaction evaluation/submission without ever sending API keys or mnemonics to the browser:

1. Copy [`frontend/.env.example`](frontend/.env.example) to gitignored `frontend/.env.local`:
   ```bash
   cp frontend/.env.example frontend/.env.local
   ```
2. Add your Preprod `BLOCKFROST_PROJECT_ID` or `DEMETER_API_KEY` inside `frontend/.env.local`. Never place `MNEMONIC` or signing keys in `frontend/.env.local`. (When omitted in `frontend/.env.local`, the proxy reads provider keys only from `off-chain/.env.local`.)
3. Start the app with one command:
   ```bash
   just frontend
   ```
4. Open `http://127.0.0.1:4173`. Direct claim links use `#stream=<txhash>#<index>`, verifying `WALLET` NFT provenance, network `0` (`addr_test1...`), beneficiary key match, 5 ADA collateral presence, and minimum withdrawable ADA (`1.00 ADA` floor after the `1.50 ADA` continuing remainder) before signing via `window.cardano.lace`.

> Read-only Preprod queries (`WALLET` NFT provenance, UTxO decoding, live schedule math) and browser Plutus V3 transaction construction are verified in automated Vitest tests and live Preprod proxy reads; interactive Chrome-extension Lace signing on an active unspent Preprod stream has not been executed live in Chrome yet.

---

## Testing

| Suite | Scope | Command |
|---|---|---|
| On-chain (Aiken) | `36` unit tests (`31` `stream_guard` + `5` `giftcard`) | `just test-on-chain` (or `cd on-chain && aiken check`) |
| Off-chain + Yaci E2E | `17` tests (`5` files: SDK units, CLI release tests, GiftCard devnet, full OuroGrants lifecycle & rejections, batch metrics up to `N=10`) | `CARDANO_INIT_REQUIRE_DEVNET=1 just -f off-chain/Justfile test` |
| Frontend (Vitest) | `21` tests (`4` files: UI helpers/filters, dashboard rollups & spoofed-stream exclusion, restricted proxy tests, Preprod reference-script CIP-30 claim tx construction) | `just test-frontend` |
| Everything | Runs all component builds and suites together | `CARDANO_INIT_REQUIRE_DEVNET=1 just test` |

---

## Creating a Stream Release (`just release`)

Authorized multisig operators can release a new linear vesting stream on Preprod via CLI:

1. Configure `off-chain/.env.local` from [`off-chain/.env.example`](off-chain/.env.example) with your Preprod provider key and 24-word `MNEMONIC`, keeping root `.env` at `CARDANO_NETWORK=preprod` and blank `INDEXER_URL`.
2. Run:
   ```bash
   cd off-chain
   just release <beneficiary_addr> <ada> <duration_minutes> [--yes]
   ```
3. `just release` rejects non-`preprod` configs, active local `INDEXER_URL` devnets, mainnet addresses, and script beneficiaries; reconstructs live `settings`, `smart_wallet`, and published reference scripts from [`deployments/preprod.json`](deployments/preprod.json); sets recovery grace to `60` minutes; confirms via `stderr` unless `--yes` is set; and outputs `txHash` and `streamOutRef`.

---

## Configuration

Only public network selection is tracked in `.env`; provider keys and mnemonics belong strictly in gitignored `*.env.local` files.

| File | Variables | Purpose |
|---|---|---|
| [`.env`](.env) | `CARDANO_NETWORK`, `INDEXER_URL`, `OGMIOS_URL`, ... | Shared runtime seam (`preprod` by default; Yaci DevKit populates local endpoints during `dev`) |
| [`off-chain/.env.example`](off-chain/.env.example) | `BLOCKFROST_PROJECT_ID` / `DEMETER_API_KEY`, `MNEMONIC` | Preprod provider credentials & deployer/multisig mnemonic for `deploy` / `just release` (`off-chain/.env.local`) |
| [`frontend/.env.example`](frontend/.env.example) | `BLOCKFROST_PROJECT_ID` / `DEMETER_API_KEY`, `HOST`, `PORT` | Server-side read/submit proxy configuration (`frontend/.env.local`; never accepts `MNEMONIC`) |

---

## Security & Trust Notes

- **Unit-tested and self-reviewed, not independently audited**: Smart contracts, off-chain SDK/CLI builders, and proxy/CIP-30 claim tests are verified by automated suites, with no external security audit performed.
- **`smart_wallet` `admin` privilege**: Under ContractsLibrary `smart_wallet`, the `admin` credential can propose or execute `UpdatePermissions` (changing/removing spenders) or `Close`; guarantees hold while `stream_guard` and `lovelace_spending_period_limit` remain registered.
- **Demo signer derivation**: The three Preprod multisig signers (`threshold: 2` of `3`) in [`deployments/preprod.json`](deployments/preprod.json) are derived from accounts `0`, `1`, and `2` of one throwaway deployer mnemonic in `off-chain/.env.local`.
- **Locker recovery privilege**: Account `0` is configured as `stream_guard.locker`, allowing reclaim of unclaimed stream ADA strictly after `recovery_time`.
- **ADA-only enforcement**: `stream_guard` enforces zero non-ADA assets (`assets.without_lovelace`) on all `linear_vesting` outputs while keeping any non-ADA assets in `smart_wallet` unchanged on the wallet continuation UTxO.

---

## Attributions

- **[ContractsLibrary v0.2.0](https://github.com/input-output-hk/contracts-library)** (`input-output-hk/contracts-library-aiken` and `@contracts-library/meshjs`): Reference `settings`, `smart_wallet`, `lovelace_spending_period_limit`, `linear_vesting`, and withdraw-0 primitives consumed untouched as dependencies.
- **[cardano-init](https://github.com/input-output-hk/cardano-init)**: Project scaffold, `Justfile` composition, `.env` seam, and baseline `giftcard` example.
- **[Yaci DevKit](https://devkit.yaci.xyz)**: Ephemeral local Cardano node and Blockfrost-compatible indexer used by `devnet/` and off-chain E2E suites.
- **[MeshJS](https://meshjs.dev)** (`@meshsdk/core`, `@meshsdk/core-cst`): Off-chain and browser transaction building, datum encoding, and CIP-30 wallet signing.
- **Built for Cardano DevX Hackathon (Team OuroLabs — Yash Annadate)**: [`on-chain/validators/stream_guard.ak`](on-chain/validators/stream_guard.ak), [`spec/ourogrants.md`](spec/ourogrants.md), [`off-chain/src/`](off-chain/src), [`deployments/preprod.json`](deployments/preprod.json), and [`frontend/`](frontend/).
