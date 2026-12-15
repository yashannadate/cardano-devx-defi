# OuroGrants 

**Autonomous grant treasury and linear ADA vesting on Cardano**, built by **Team OuroLabs** (Yash Annadate) on **ContractsLibrary v0.2.0** and scaffolded with [`cardano-init`](https://github.com/input-output-hk/cardano-init).

- **NFT-gated multisig treasury**: Treasury funds sit inside a ContractsLibrary `smart_wallet` controlled by M-of-N (`2-of-3`) signers and identified on-chain by a unique `WALLET` NFT.
- **Unbreakable disbursement rule**: **Treasury money can only leave as a vesting stream.** Our custom Plutus V3 withdraw-0 validator ([`stream_guard.ak`](on-chain/validators/stream_guard.ak)) enforces that every lovelace leaving `smart_wallet` is locked into an ADA-only [`linear_vesting`](deployments/preprod.json) UTxO with valid schedule bounds and recovery `locker`.
- **Dual spending safeguards**: Every disbursement simultaneously runs `lovelace_spending_period_limit` (`25 ADA / 1 hour` rolling budget cap on Preprod) and `stream_guard` (`10 ADA` single-tx release cap on Preprod) via Cardano withdraw-0 script execution.
- **Zero-secret web claim portal**: Shareable `#stream=<txhash>#<index>` links verify stream provenance from the `WALLET` NFT, tick live accrual from chain time, and sign claims directly in Chrome via `window.cardano.lace` (`CIP-30`).
- **Preprod testnet software**: All on-chain validators, off-chain SDK/CLI flows, and frontend checks are **unit-tested and self-reviewed, not independently audited**. Do not use with real funds.

---

## Live App & Demo Video

- **Live Web App (Vercel)**: [https://ourogrants.vercel.app](https://ourogrants.vercel.app) *(serves the UI, public Preprod manifest, and serverless `/api/*` proxy; live chain telemetry requires `BLOCKFROST_PROJECT_ID` or `DEMETER_API_KEY` set in Vercel Environment Variables, or running `just frontend` locally)*
- **Demo Video**: [Watch on Google Drive](https://drive.google.com/drive/folders/1f19SBGRS770Fe3yxFy8OuwVw_yBdjMIl?usp=sharing)
- **Pitch Deck (PDF)**: [`pitch/OuroGrants-Pitch.pdf`](pitch/OuroGrants-Pitch.pdf)

---

## Screenshots

Click any thumbnail or view link below to inspect the full-resolution UI capture from `http://127.0.0.1:4173`.

| View | Summary | Screenshot |
|---|---|---|
| **Home** | Protocol overview, live Preprod metrics band, execution module tabs, architecture cards, FAQ, and Lace wallet status (`Streams are ADA only in this version.`) | [Open full-size PNG](docs/screenshots/01-home.png) |
| **Overview** | Verified vault balance, streaming rate, rolling period cap gauge, `stream_guard` policy parameters, operations rollup, and `Create Stream` SDK/CLI planner | [Open full-size PNG](docs/screenshots/02-overview.png) |
| **Streams** | `WALLET` NFT provenance badge, live chain-time withdrawable ADA ticker, Label `67400` category filters, `Copy Reference` / `Copy Link` / `Claim`, and activity timeline | [Open full-size PNG](docs/screenshots/03-streams.png) |
| **Contracts** | Validator inventory, shortened script IDs, published reference-script out-refs with Explorer links, closed-by-default raw `Advanced details`, and off-chain SDK/CLI builders | [Open full-size PNG](docs/screenshots/04-contracts.png) |
| **Claim** | Stream lookup bar, Treasury → Stream UTxO → Recipient diagram, live claimable balance, 4 Lace CIP-30 readiness checks, and browser submission | [Open full-size PNG](docs/screenshots/05-claim.png) |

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

- [Live App & Demo Video](#live-app--demo-video)
- [Screenshots](#screenshots)
- [Architecture](#architecture)
- [On-Chain Protocol & Withdraw-0 Flow](#on-chain-protocol--withdraw-0-flow)
- [Live Preprod Addresses, Policy IDs & Parameters](#live-preprod-addresses-policy-ids--parameters)
- [Preprod Transaction Lineage & Metrics](#preprod-transaction-lineage--metrics)
- [Contract Specification, Datums & Safeguards](#contract-specification-datums--safeguards)
- [Full Tech Stack](#full-tech-stack)
- [Also Built (SDK and Devnet Scope)](#also-built-sdk-and-devnet-scope)
- [Repository Layout](#repository-layout)
- [Getting Started & Testing](#getting-started--testing)
- [Creating a Stream Release (`just release`)](#creating-a-stream-release-just-release)
- [Configuration](#configuration)
- [Security & Trust Notes](#security--trust-notes)
- [Attributions](#attributions)

---

## Architecture

OuroGrants follows the strict **`cardano-init` composable component contract**: `on-chain/`, `off-chain/`, `frontend/`, and `devnet/` never import each other's source files directly. They integrate solely through three interface artifacts:

1. [`blueprint/plutus.json`](blueprint/plutus.json) — CIP-57 Plutus blueprint generated by `on-chain/` build.
2. [`deployments/preprod.json`](deployments/preprod.json) — Public Preprod deployment manifest (addresses, hashes, reference-script out-refs, parameters, and tx hashes).
3. [`.env`](.env) — Non-secret connection seam (`CARDANO_NETWORK=preprod` plus local devnet endpoints when `devnet/` is running).

```mermaid
flowchart LR
  OC["on-chain/ (Aiken v1.1.24 · Plutus V3)"] -->|"just build writes"| BP["blueprint/plutus.json (CIP-57)"]
  BP -->|"reads script bytes & ABIs"| OFF["off-chain/ (MeshJS · TS · CLI)"]
  OFF -->|"deploy writes public manifest"| DEP["deployments/preprod.json"]
  DEV["devnet/ (Yaci DevKit 0.12.x)"] -->|"dev writes local URLs"| ENV[".env (connection seam)"]
  ENV --> OFF
  DEP -->|"serves /api/deployment"| FE["frontend/ (Local Proxy 127.0.0.1:4173)"]
  FE -->|"allowlisted Preprod read & submit"| NET["Blockfrost / Demeter Preprod"]
  UI["React 18 + Vite UI (Browser)"] -->|"/api/* proxy calls"| FE
  UI -->|"CIP-30 client signing only"| LACE["Lace Wallet (window.cardano.lace)"]
```

### How the Components Fit Together

| Component | Stack | Responsibility |
|---|---|---|
| [`on-chain/`](on-chain) | Aiken `v1.1.24`, stdlib `v4.0.0`, `contracts-library` `v0.2.0` | Defines custom validator [`stream_guard.ak`](on-chain/validators/stream_guard.ak), composes ContractsLibrary scripts, runs 36 Aiken checks, writes `blueprint/plutus.json`. |
| [`off-chain/`](off-chain) | TypeScript, `@meshsdk/core` `2.0.1`, `@contracts-library/meshjs`, Vitest | Bundles `blueprint/plutus.json`, implements [`ourogrants.ts`](off-chain/src/ourogrants.ts) (`createTreasury`, `releaseStream`, `releaseBatch`, `claimStream`, `recoverStream`), [`deploy.ts`](off-chain/src/deploy.ts), and [`release.ts`](off-chain/src/release.ts). |
| [`frontend/`](frontend) | React `18.3.1`, Vite `5.4.21`, Framer Motion, MeshJS `2.0.1`, Vitest | Runs restricted server proxy ([`proxy.ts`](frontend/src/server/proxy.ts)) bound to `127.0.0.1:4173`, computes read-only operations rollups & `WALLET` NFT provenance ([`ourogrants-data.ts`](frontend/src/lib/ourogrants-data.ts)), and executes client-side Lace CIP-30 claims ([`claim-stream.ts`](frontend/src/lib/claim-stream.ts)). |
| [`devnet/`](devnet) | Yaci DevKit `0.12.x`, TypeScript | Spins up an ephemeral or persistent local Cardano chain with Blockfrost-compatible indexer for E2E verification. |
| [`spec/`](spec) | Markdown | Protocol invariants, actor powers, datum contracts, and Yaci sizing metrics ([`spec/ourogrants.md`](spec/ourogrants.md)). |

---

## On-Chain Protocol & Withdraw-0 Flow

Every treasury disbursement executes inside a single atomic Plutus V3 transaction using ContractsLibrary's withdraw-0 delegation pattern:

```mermaid
flowchart TB
  REF["Reference Inputs: settings UTxO + 3 Published Ref Scripts"] -.->|"read without spending"| SPEND
  IN["Input: smart_wallet UTxO (WALLET NFT) · Sole Script Input"] --> SPEND["smart_wallet (Spend) · 2-of-3 Signer Quorum"]
  SPEND -->|"must invoke withdraw(0) for every registered spender"| W1["lovelace_spending_period_limit (Withdraw-0)"]
  SPEND -->|"must invoke withdraw(0) for every registered spender"| W2["stream_guard (Withdraw-0)"]
  SPEND --> OUTW["Output: smart_wallet Continuation (WALLET NFT + Remaining ADA)"]
  W1 -->|"acc_spend + paid_out <= 25 ADA / 1h"| OUTW
  W2 -->|"paid_out <= 10 ADA & paid_out <= sum(vesting ADA)"| OUTV["Output(s): linear_vesting ADA-Only UTxOs + Inline VestingDatum"]
  OUTV -->|"after start_time (Beneficiary)"| CLAIM["linear_vesting (Claim) -> Beneficiary Wallet (Lace CIP-30)"]
  OUTV -->|"strictly after recovery_time (Locker)"| RECOVER["linear_vesting (Cancel) -> Locker Recovery Address"]
```

### Life of a Stream & Composed Validators

OuroGrants composes four reference validators from **ContractsLibrary v0.2.0** with one custom validator ([`on-chain/validators/stream_guard.ak`](on-chain/validators/stream_guard.ak)):

1. **`settings` (`ContractsLibrary v0.2.0`)**: One-shot NFT holding `WalletConfig { members, threshold }`. Read via reference input on treasury spends so signer rotation works cleanly without changing the treasury script address.
2. **`smart_wallet` (`ContractsLibrary v0.2.0`)**: Holds treasury ADA and `WALLET` NFT (`WalletDatum { spenders, depositors }`). Checks `2-of-3` signatures, forces all scripts in `spenders` to run withdraw-0, keeps non-ADA assets intact, and preserves the `WALLET` NFT in the continuation UTxO.
3. **`lovelace_spending_period_limit` (`ContractsLibrary v0.2.0`)**: Stateful withdraw-0 script storing `SpendingPeriodState { period, acc_spend }` inside `WalletDatum.spenders`. Requires finite validity intervals bounded inside one fixed period and caps cumulative spend (`25 ADA / hour` on Preprod).
4. **`stream_guard` (Custom — `on-chain/validators/stream_guard.ak`)**: Stateless (`Data = 0`) withdraw-0 guard enforcing **treasury money can only leave as a vesting stream** (`<= 10 ADA` per release, no other script inputs, ADA-only `linear_vesting` outputs, `total == held`, non-backdated `start_time >= valid_until`, minimum duration & grace, fixed recovery `locker`).
5. **`linear_vesting` (`ContractsLibrary v0.2.0`)**: Releases accrued ADA linearly between `start_time` and `end_time` to `beneficiary` (keeping unvested remainder + `1.50 ADA` continuing min-ADA floor until `end_time`), or lets `locker` reclaim unclaimed funds after `recovery_time`.

---

## Live Preprod Addresses, Policy IDs & Parameters

Recorded in [`deployments/preprod.json`](deployments/preprod.json) (`network: "preprod"`, `networkId: 0`):

### Script Addresses & Credentials

| Role | Address / Credential | Explorer |
|---|---|---|
| **`settings` validator** | `addr_test1wq5ayc8ka6h78clrp808nezpmxhwd89hd0gamfmrwpzns4gmm0tn3` | [Cardanoscan Preprod](https://preprod.cardanoscan.io/address/addr_test1wq5ayc8ka6h78clrp808nezpmxhwd89hd0gamfmrwpzns4gmm0tn3) |
| **`smart_wallet` treasury** | `addr_test1wz4cxq3sp8f958mep58tgnf746nxlysf00w3qe9zkxaw80quqcjfl` | [Cardanoscan Preprod](https://preprod.cardanoscan.io/address/addr_test1wz4cxq3sp8f958mep58tgnf746nxlysf00w3qe9zkxaw80quqcjfl) |
| **`linear_vesting` stream lock** | `addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq` | [Cardanoscan Preprod](https://preprod.cardanoscan.io/address/addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq) |
| **`reference_script_store`** | `addr_test1wpfdc02rkmfyvh5kzzwwwk4kr2l9a8qa3g7feehl3ga022qez7f2d` | [Cardanoscan Preprod](https://preprod.cardanoscan.io/address/addr_test1wpfdc02rkmfyvh5kzzwwwk4kr2l9a8qa3g7feehl3ga022qez7f2d) |
| **Configured `locker` (key)** | `addr_test1qrshu60l9qd8xn6ln9u3ckm8fj05juepurqe43jcg5pxpnmjky9tncjqakmmda0qx8tjf3cnu6u3xxdgwwdflpk26kcqaxk4h8` (`e17e69ff281a734f5f99791c5b674c9f497321e0c19ac658450260cf`) | [Cardanoscan Preprod](https://preprod.cardanoscan.io/address/addr_test1qrshu60l9qd8xn6ln9u3ckm8fj05juepurqe43jcg5pxpnmjky9tncjqakmmda0qx8tjf3cnu6u3xxdgwwdflpk26kcqaxk4h8) |

### Policy IDs, Script Hashes & Seed UTxOs

| Artifact | Value |
|---|---|
| **`settings` policy ID / script hash** | `29d260f6eeafe3e3e309de79e441d9aee69cb76bd1dda76370453855` |
| **`smart_wallet` policy ID / script hash** | `ab83023009d25a1f790d0eb44d3eaea66f92097bdd1064a2b1bae3bc` |
| **`WALLET` NFT asset unit** | `ab83023009d25a1f790d0eb44d3eaea66f92097bdd1064a2b1bae3bc57414c4c4554` (`walletTokenName`: `57414c4c4554` / `"WALLET"`) |
| **`linear_vesting` script hash** | `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` |
| **`lovelace_spending_period_limit` hash** | `592127e94e495624a47f1ecca30cb689c5b1a92a3b75342b6236d969` |
| **`stream_guard` script hash** | `97f91384bfbcebb39893c61ced0b5f20bb0a27f67723abad8ddd3542` |
| **One-shot `settingsSeed`** | `f2b060a4f2f44c9b724ee6502df6d04820c98004ee343e07b02ae76ff8c8a7b3#0` |
| **One-shot `walletSeed`** | `c74d008569c10c05c3c80b26664937b75407a2fc65ccdb3edac7fb2557ec23c3#1` |

### Published Reference-Script Out-Refs

| Role | Published Out-Ref (`txHash#outputIndex`) | Script Hash |
|---|---|---|
| `settings` | [`5df3069a09affe4d4ecc3b2a10ae76339132494c483df40207dfe60ed88533c4#0`](https://preprod.cardanoscan.io/transaction/5df3069a09affe4d4ecc3b2a10ae76339132494c483df40207dfe60ed88533c4) | `29d260f6eeafe3e3e309de79e441d9aee69cb76bd1dda76370453855` |
| `wallet` | [`5df3069a09affe4d4ecc3b2a10ae76339132494c483df40207dfe60ed88533c4#1`](https://preprod.cardanoscan.io/transaction/5df3069a09affe4d4ecc3b2a10ae76339132494c483df40207dfe60ed88533c4) | `ab83023009d25a1f790d0eb44d3eaea66f92097bdd1064a2b1bae3bc` |
| `vesting` | [`5df3069a09affe4d4ecc3b2a10ae76339132494c483df40207dfe60ed88533c4#2`](https://preprod.cardanoscan.io/transaction/5df3069a09affe4d4ecc3b2a10ae76339132494c483df40207dfe60ed88533c4) | `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` |
| `periodLimit` | [`446b31dc1695c9958920f824b5115c8ceae0101088a3783409cc7ffcc99f57f4#0`](https://preprod.cardanoscan.io/transaction/446b31dc1695c9958920f824b5115c8ceae0101088a3783409cc7ffcc99f57f4) | `592127e94e495624a47f1ecca30cb689c5b1a92a3b75342b6236d969` |
| `streamGuard` | [`446b31dc1695c9958920f824b5115c8ceae0101088a3783409cc7ffcc99f57f4#1`](https://preprod.cardanoscan.io/transaction/446b31dc1695c9958920f824b5115c8ceae0101088a3783409cc7ffcc99f57f4) | `97f91384bfbcebb39893c61ced0b5f20bb0a27f67723abad8ddd3542` |

### Active On-Chain Parameters (`deployments/preprod.json`)

| Parameter Scope | Configured Values |
|---|---|
| **`walletConfig`** | `threshold = 2` of `3` signers (`e17e69ff...260cf`, `5354249f...c91e6`, `59fd2329...1f0eb`) |
| **`periodLimit`** | `intervalMs = 3,600,000` (1 hour), `maxSpendLovelace = 25,000,000` (25 ADA / period) |
| **`streamGuard`** | `maxReleaseLovelace = 10,000,000` (10 ADA / tx), `minDurationMs = 60,000` (1 min), `minGraceMs = 60,000` (1 min) |

---

## Preprod Transaction Lineage & Metrics

Measured directly during live Preprod deployment (`off-chain/src/deploy.ts`):

| Step | What it proves | Tx Hash (Cardanoscan Preprod) | Size / 16,384 B | Fee (lovelace) | ExUnits (`mem`, `steps`) |
|---|---|---|---|---|---|
| `settings.launch` | Mints `settings` NFT with `2-of-3` multisig config | [`c74d008569c10c05c3c80b26664937b75407a2fc65ccdb3edac7fb2557ec23c3`](https://preprod.cardanoscan.io/transaction/c74d008569c10c05c3c80b26664937b75407a2fc65ccdb3edac7fb2557ec23c3) | `3,313 B` | `310,917` | `115,919` mem, `42,645,299` steps |
| `smart_wallet.mint` | Mints `WALLET` NFT + publishes `periodLimit` & `streamGuard` withdraw-0 certs | [`637db4b878a007cdc14b009cf60c4517f629b1e1934765434e81a05f2c4de95a`](https://preprod.cardanoscan.io/transaction/637db4b878a007cdc14b009cf60c4517f629b1e1934765434e81a05f2c4de95a) | `12,561 B` | `748,226` | `499,955` mem, `156,906,566` steps |
| `smart_wallet.deposit` | Deposits initial ADA into treasury `smart_wallet` | [`898cd104b028dbd92ed464e361ccd07090cf136fddbd06f4b480bf6324d5ce72`](https://preprod.cardanoscan.io/transaction/898cd104b028dbd92ed464e361ccd07090cf136fddbd06f4b480bf6324d5ce72) | `6,522 B` | `478,138` | `442,518` mem, `142,234,862` steps |
| `reference_scripts.publish_1` | Publishes `settings`, `wallet`, and `vesting` reference scripts | [`5df3069a09affe4d4ecc3b2a10ae76339132494c483df40207dfe60ed88533c4`](https://preprod.cardanoscan.io/transaction/5df3069a09affe4d4ecc3b2a10ae76339132494c483df40207dfe60ed88533c4) | `10,820 B` | `631,461` | `0`, `0` |
| `reference_scripts.publish_2` | Publishes `periodLimit` and `streamGuard` reference scripts | [`446b31dc1695c9958920f824b5115c8ceae0101088a3783409cc7ffcc99f57f4`](https://preprod.cardanoscan.io/transaction/446b31dc1695c9958920f824b5115c8ceae0101088a3783409cc7ffcc99f57f4) | `6,199 B` | `428,137` | `0`, `0` |
| `ourogrants.release` | Releases `5.00 ADA` stream (`d3e7ea09...#0`) using published ref scripts | [`d3e7ea09376bc37a2b14017c18ee3a220d3656b828070d2a8b29874deee7213a`](https://preprod.cardanoscan.io/transaction/d3e7ea09376bc37a2b14017c18ee3a220d3656b828070d2a8b29874deee7213a) | `1,188 B` | `502,877` | `1,434,650` mem, `489,105,672` steps |
| `ourogrants.claim` | Full beneficiary withdrawal using published `vesting` ref script | [`5cc2dee76effdc7443af3353bcaeffa57809a79b519ce732062c5776791837f7`](https://preprod.cardanoscan.io/transaction/5cc2dee76effdc7443af3353bcaeffa57809a79b519ce732062c5776791837f7) | `576 B` | `215,599` | `77,531` mem, `28,221,031` steps |

---

## Contract Specification, Datums & Safeguards

Full validator invariants and negative test cases live in [`spec/ourogrants.md`](spec/ourogrants.md) and [`on-chain/validators/stream_guard.ak`](on-chain/validators/stream_guard.ak).

### Parameterized Validator: `stream_guard`

`stream_guard(wallet: Credential, wallet_token_name: AssetName, vesting_hash: ScriptHash, locker: Credential, max_release: Lovelace, min_duration: Int, min_grace: Int)` (`Data = 0` stateless entry in `WalletDatum.spenders`):

- **`publish`**: Delegates to ContractsLibrary `withdrawal.reference_publish(..., Spender, ...)` and rejects non-positive `max_release`, `min_duration`, or `min_grace`, or non-zero `spenders[own_hash]` data; permits `UnregisterCredential` only on wallet close/permission updates.
- **`withdraw`**: Delegates to ContractsLibrary `withdrawal.reference_withdraw` and enforces 7 protocol invariants:

| Rule | Enforced Condition | Attack Vector Prevented |
|---|---|---|
| **1. Sole script input** | `smart_wallet` UTxO (`wallet` + `wallet_token_name`) is the only script input in `tx.inputs` | Recycled-UTxO double satisfaction (`linear_vesting` or external scripts in the same tx) |
| **2. Single wallet continuation** | Exactly 1 output at `wallet` with `WALLET` NFT, identical address, `reference_script == None` | Attaching a malicious reference script or diverting the `WALLET` NFT |
| **3. Per-tx release cap** | `0 <= paid_out <= max_release` (`10 ADA` on Preprod) | Single-transaction treasury drainage even with a `2-of-3` signer quorum |
| **4. Full vesting coverage** | `paid_out <= sum(lovelace)` across all `Script(vesting_hash)` outputs | Paying out treasury ADA to any normal key address or unguarded script |
| **5. Non-ADA preservation** | `assets.match_assets` leaves non-ADA assets in `smart_wallet` unchanged | Extracting native tokens / treasury NFTs during a grant release |
| **6. Vesting output integrity** | Every `Script(vesting_hash)` output has `stake_credential == None`, `reference_script == None`, valid inline `VestingDatum`, ADA-only value, single ADA entry matching `total == held`, and `datum.locker == locker` | Surplus ADA sweeps, rogue native-token drops, missing recovery paths, spoofed `locker` |
| **7. Time & schedule floor** | `upper_bound = Finite(u)` with `start_time >= u`, `end_time - start_time >= min_duration`, `recovery_time - end_time >= min_grace` | Backdating `start_time` for instant unlock or shrinking recovery grace windows |

### Key On-Chain Shapes

```aiken
SettingsDatum { current: WalletConfig { members, threshold }, next, next_apply }
WalletDatum   { spenders: Pairs<ScriptHash, Data>, depositors: List<Credential> }
VestingDatum  { beneficiary: Credential, locker: Credential, vesting: List<VestedAsset>,
                start_time: Int, end_time: Int, recovery_time: Int }
```

---

## Full Tech Stack

| Layer | Technologies | Notes |
|---|---|---|
| **On-chain smart contracts** | **Aiken** `v1.1.24`, **Plutus V3**, `aiken-lang/stdlib` `v4.0.0`, `contracts-library` `v0.2.0` | Compiled bytecode size well below script limits; CIP-57 output at [`blueprint/plutus.json`](blueprint/plutus.json) |
| **Off-chain SDK & CLI** | **TypeScript**, **Node.js** `>=22`, **MeshJS** (`@meshsdk/core` `2.0.1`, `@meshsdk/core-cst`), `@contracts-library/meshjs` | Pure off-chain builders (`releaseStream`, `releaseBatch`, `payrollRunSpecs`, `milestoneTrancheSpecs`), `deploy.ts`, and interactive/non-interactive [`release.ts`](off-chain/src/release.ts) CLI |
| **Web frontend & proxy** | **React** `18.3.1`, **Vite** `5.4.21`, **Framer Motion**, **MeshJS** `2.0.1`, custom Node HTTP server | Bound strictly to `127.0.0.1:4173`; allowlists Blockfrost/Demeter paths; never loads `MNEMONIC` or private keys |
| **Local devnet & runner** | **Yaci DevKit** `0.12.x`, **`just`** command runner, **Vitest** `v2.1.9` | Reproducible one-command `just build`, `just test`, `CARDANO_INIT_REQUIRE_DEVNET=1 just test`, and `just frontend` |

---

## Also Built (SDK and Devnet Scope)

The following capabilities exist in `off-chain/`, [`spec/ourogrants.md`](spec/ourogrants.md), and the read-only UI rollups, verified against Yaci DevKit and unit suites rather than deployed as separate Preprod interactive flows:

- **Batch releases (`off-chain/src/ourogrants.ts`, `spec/ourogrants.md`)**: `releaseBatch`, `payrollRunSpecs`, and `milestoneTrancheSpecs` construct atomic multi-output release transactions (`MAX_BATCH_STREAMS = 10`) verified on Yaci DevKit; multi-stream releases remain SDK/CLI workflows and are not interactive browser signing flows.

| Batch Size (`N`) | Signed Tx Size | Fee (lovelace) | Memory Units | Step Units |
|---|---|---|---|---|
| `N = 3` (`live` on Yaci) | `13,207 / 16,384 B` (`80.61%`) | `868,912` | `1,597,887` (`9.68%`) | `557,891,996` (`5.58%`) |
| `N = 5` | `13,523 / 16,384 B` (`82.54%`) | `903,089` | `1,833,517` (`11.11%`) | `650,502,633` (`6.51%`) |
| `N = 8` | `13,997 / 16,384 B` (`85.43%`) | `956,050` | `2,203,090` (`13.35%`) | `800,033,352` (`8.00%`) |
| `N = 10` (`MAX_BATCH_STREAMS`) | `14,313 / 16,384 B` (`87.36%`) | `991,358` | `2,449,472` (`14.85%`) | `899,720,498` (`9.00%`) |

- **Public accounting labels (`metadata 67400`)**: Release transactions can attach optional transaction metadata under label `67400` (`program`, `category`, `memo`, `evidenceHash`). This provides **public accounting visibility only, not on-chain enforcement** (`stream_guard` does not read transaction metadata).

---

## Repository Layout

```text
cardano-devx-defi/
├── Justfile                         # Top-level build / test / clean / frontend tasks
├── .env                             # Shared non-secret runtime seam (CARDANO_NETWORK=preprod + devnet keys)
├── AGENTS.md / CLAUDE.md            # Component interface contract
├── blueprint/plutus.json            # CIP-57 blueprint written by on-chain/ build
├── deployments/preprod.json         # Public Preprod addresses, script hashes, ref-scripts, tx hashes
├── docs/screenshots/                # Full-page UI screenshots (01-home.png .. 05-claim.png)
├── spec/ourogrants.md               # Protocol specification & Yaci batch measurements
├── on-chain/
│   ├── validators/stream_guard.ak   # Custom withdraw-0 validator + 31 unit tests
│   └── validators/giftcard.ak       # cardano-init baseline validator + 5 unit tests
├── off-chain/
│   ├── src/ourogrants.ts            # Treasury & stream tx builders (create, release, batch, claim, recover)
│   ├── src/deploy.ts                # Preprod/Yaci full deployment & ref-script publisher
│   ├── src/release.ts               # CLI release command (`just release`)
│   ├── src/ourogrants.test.ts       # Unit tests (builder validations & metadata)
│   └── src/ourogrants.integration.test.ts  # Full Yaci DevKit on-chain + negative rejection tests
├── frontend/
│   ├── src/App.tsx                  # 5-view UI (Home, Overview, Streams, Contracts, Claim)
│   ├── src/components/              # Hero coin stage, Lace modal, SVG icons
│   ├── src/lib/ourogrants-data.ts   # Provenance verification, live ticker, rollups
│   ├── src/lib/claim-stream.ts      # Preprod reference-script CIP-30 Lace tx builder
│   └── src/server/proxy.ts          # Restricted proxy (127.0.0.1:4173, no signing secrets)
└── devnet/                          # Yaci DevKit ephemeral & persistent local chain harness
```

---

## Getting Started & Testing

### Prerequisites

- [Aiken](https://aiken-lang.org) `v1.1.24`
- [`just`](https://just.systems)
- Node.js `>=22` and `npm`
- Optional for live local devnet integration tests (`CARDANO_INIT_REQUIRE_DEVNET=1`): `@bloxbean/yaci-devkit` (`0.12.x`), Java, and Docker

### Build Everything

```bash
just build
```

### Automated Verification Suites

| Suite | Coverage | Command |
|---|---|---|
| **On-chain (Aiken)** | `36` unit tests (`31` `stream_guard` accepting/rejecting scenarios + `5` `giftcard` tests) | `just test-on-chain` (`cd on-chain && aiken check`) |
| **Off-chain + Yaci E2E** | `17` tests (`5` files: SDK builders, `release` CLI guards, GiftCard devnet, OuroGrants create/release/claim/recover & on-chain rejections, batch releases `N = 3..10` + label `67400`) | `CARDANO_INIT_REQUIRE_DEVNET=1 just -f off-chain/Justfile test` |
| **Frontend (Vitest)** | `21` tests (`4` files: UI helpers/filters/ticker, operations rollups & spoofed-stream exclusion, restricted proxy tests, Preprod reference-script CIP-30 claim construction) | `just test-frontend` |
| **Everything (Fresh-Clone Verified)** | Builds all components + runs all 36 Aiken + 17 off-chain/Yaci + 21 frontend tests | `CARDANO_INIT_REQUIRE_DEVNET=1 just test` |

### Run the Preprod Web App (`just frontend`)

1. Copy [`frontend/.env.example`](frontend/.env.example) to gitignored `frontend/.env.local`:
   ```bash
   cp frontend/.env.example frontend/.env.local
   ```
2. Set either `BLOCKFROST_PROJECT_ID` (Cardano Preprod) or `DEMETER_API_KEY` in `frontend/.env.local`. Never put `MNEMONIC` in `frontend/.env.local`. (When blank in `frontend/.env.local`, the proxy reads provider keys only from `off-chain/.env.local`.)
3. Start with one command:
   ```bash
   just frontend
   ```
4. Open `http://127.0.0.1:4173`. Direct claim links open `#stream=<txhash>#<index>`, verify `WALLET` NFT provenance, check Lace (`networkId === 0` `addr_test1...`, beneficiary key match, 5 ADA collateral, and minimum withdrawable ADA above `1.00 ADA` after the `1.50 ADA` continuing remainder), and sign client-side in Lace.

> Read-only Preprod queries (`WALLET` NFT provenance, UTxO decoding, live schedule math) and browser Plutus V3 transaction construction are verified in automated Vitest suites and live Preprod proxy reads; interactive Chrome-extension Lace signing on an active unspent Preprod stream has not been executed live in Chrome yet.

---

## Creating a Stream Release (`just release`)

> **Why stream creation is CLI/SDK rather than a single-wallet browser button:** Treasury funds are guarded by a `2-of-3` multisig `smart_wallet` and `stream_guard` on-chain, so stream creation is a `2-of-3` multisig CLI/SDK action (`just release` in `off-chain/`), while recipients claim vested ADA in the browser with Lace.

Authorized multisig operators can release a new linear vesting stream on Preprod via CLI:

1. Configure `off-chain/.env.local` from [`off-chain/.env.example`](off-chain/.env.example) with your Preprod provider key and 24-word `MNEMONIC`, keeping root `.env` at `CARDANO_NETWORK=preprod` and blank `INDEXER_URL`.
2. Run:
   ```bash
   cd off-chain
   just release <beneficiary_addr> <ada> <duration_minutes> [--yes]
   ```
3. `just release` refuses non-`preprod` environments, active `INDEXER_URL` devnets, mainnet addresses, and script-address beneficiaries; reconstructs live `settings`, `smart_wallet`, and published reference scripts from [`deployments/preprod.json`](deployments/preprod.json); fixes recovery grace to `60` minutes; confirms via `stderr` unless `--yes` is set; and prints `txHash` and `streamOutRef` (`<txhash>#<index>`).

---

## Configuration

Only public network configuration is committed in `.env`; API keys and mnemonics belong strictly in gitignored `*.env.local` files.

| File | Variables | Purpose |
|---|---|---|
| [`.env`](.env) | `CARDANO_NETWORK`, `INDEXER_URL`, `OGMIOS_URL`, ... | Shared runtime seam (`preprod` default; populated dynamically during `just -f devnet/Justfile dev`) |
| [`off-chain/.env.example`](off-chain/.env.example) | `BLOCKFROST_PROJECT_ID` / `DEMETER_API_KEY`, `MNEMONIC` | Preprod provider credentials & deployer/multisig mnemonic for `deploy` / `just release` (`off-chain/.env.local`) |
| [`frontend/.env.example`](frontend/.env.example) | `BLOCKFROST_PROJECT_ID` / `DEMETER_API_KEY`, `HOST`, `PORT` | Server-side read/submit proxy config (`frontend/.env.local`; never accepts `MNEMONIC`) |

---

## Security & Trust Notes

- **Unit-tested and self-reviewed, not independently audited**: Validators, off-chain builders/rejections, and frontend proxy/CIP-30 claim paths are covered by automated suites with no external security audit performed.
- **`smart_wallet` `admin` privilege**: Under ContractsLibrary `smart_wallet`, the `admin` credential can propose or execute `UpdatePermissions` or `Close`; guarantees against rogue outflows rely on keeping `stream_guard` and `lovelace_spending_period_limit` attached.
- **Demo signer derivation**: The three Preprod multisig signers (`threshold: 2` of `3`) in [`deployments/preprod.json`](deployments/preprod.json) are derived from accounts `0`, `1`, and `2` of one throwaway deployer mnemonic in `off-chain/.env.local`.
- **Locker recovery privilege**: Account `0` is configured as `stream_guard.locker` and may reclaim unclaimed stream ADA strictly after `recovery_time`.
- **ADA-only enforcement**: `stream_guard` rejects non-ADA assets (`assets.without_lovelace`) on every `linear_vesting` output while leaving non-ADA wallet assets unchanged on the `smart_wallet` continuation UTxO.

---

## Attributions

- **[ContractsLibrary v0.2.0](https://github.com/input-output-hk/contracts-library)** (`input-output-hk/contracts-library-aiken` and `@contracts-library/meshjs`): Composed reference `settings`, `smart_wallet`, `lovelace_spending_period_limit`, `linear_vesting`, and withdraw-0 primitives without forking.
- **[cardano-init](https://github.com/input-output-hk/cardano-init)**: Project scaffold, `Justfile` composition, `.env` seam, and baseline `giftcard` example.
- **[Yaci DevKit](https://devkit.yaci.xyz)**: Ephemeral local Cardano node and Blockfrost-compatible indexer for `devnet/` and off-chain integration tests.
- **[MeshJS](https://meshjs.dev)** (`@meshsdk/core`, `@meshsdk/core-cst`): Off-chain and browser transaction building, datum encoding, and CIP-30 wallet signing.
- **Built for Cardano DevX Hackathon (Team OuroLabs — Yash Annadate)**: [`on-chain/validators/stream_guard.ak`](on-chain/validators/stream_guard.ak), [`spec/ourogrants.md`](spec/ourogrants.md), [`off-chain/src/`](off-chain/src), [`deployments/preprod.json`](deployments/preprod.json), and [`frontend/`](frontend/).
