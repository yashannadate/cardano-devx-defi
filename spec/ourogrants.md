# OuroGrants Protocol Specification

OuroGrants is a treasury-backed grant streaming protocol on Cardano built by
composing **ContractsLibrary v0.2.0** reference validators (`settings`,
`smart_wallet`, `lovelace_spending_period_limit`, and `linear_vesting`) with
one custom withdraw-0 spender validator: **`stream_guard`**.

> Note: `lovelace_spending_limit` is not used in OuroGrants. The smart wallet's
> delegated `spenders` are `lovelace_spending_period_limit` (periodic budget)
> and `stream_guard` (per-tx cap + enforced linear-vesting destination).

## Overview

A treasury **smart wallet** holds protocol ADA behind an M-of-N signer floor
(read dynamically from a **settings** UTxO) and two delegated withdraw-0
spender scripts:

1. **`lovelace_spending_period_limit`**: caps cumulative net ADA outflow from
   the wallet within each fixed `interval` window (`acc_spend <= max_spend`).
2. **`stream_guard`**: caps single-transaction outflow (`paid_out <= max_release`)
   and guarantees that every lovelace leaving the wallet is locked into
   well-formed **`linear_vesting`** streams with a non-backdated start time,
   minimum vesting duration, minimum recovery grace period, and the protocol's
   configured recovery `locker`.

## Actors

| Actor | Credential / Role | Powers |
|---|---|---|
| **Settings Admin** | `propose_auth` / `apply_auth` on `settings` | Proposes and (after `apply_delay`) applies changes to the treasury's M-of-N `members` and `threshold`. |
| **Wallet Admin** | `admin` parameter on `smart_wallet` | Launches the wallet (`Mint`), updates delegated scripts (`UpdatePermissions`), and closes the wallet (`Close`). |
| **Treasury Signers** | `members` / `threshold` in `SettingsDatum.current` | M-of-N keys authorizing grant-stream disbursements (`Spend`). |
| **Depositor** | Anyone (when `depositors` is empty) | Adds funds to the smart wallet (`Deposit`). |
| **Beneficiary (Grantee)** | `beneficiary` in `VestingDatum` | Claims linearly vested ADA from `linear_vesting` from `start_time` onward. |
| **Recovery Locker** | `locker` parameter on `stream_guard` | Set as `VestingDatum.locker` on every stream; recovers unclaimed ADA strictly after `recovery_time`. |

## Assets

- **Settings NFT**: `(settings_policy, "settings")`, one-shot NFT identifying
  the active `SettingsDatum` UTxO.
- **Wallet NFT**: `(wallet_policy, wallet_token_name)`, one-shot NFT
  identifying the single active `smart_wallet` treasury UTxO.
- **Treasury & Stream ADA**: lovelace held in the smart wallet and released into
  ADA-only `linear_vesting` UTxOs. Non-ADA native assets in the wallet cannot
  leave during a `stream_guard`-guarded `Spend`.

## Validators

### Composed ContractsLibrary v0.2.0 Validators

- **`settings`**: manages `SettingsDatum { current, next, next_apply }` where
  `current` encodes `WalletConfig { members, threshold }`. Read as a reference
  input by `smart_wallet` on `Spend`.
- **`smart_wallet`**: holds the treasury UTxO (`WalletDatum { spenders, depositors }`),
  enforces M-of-N member signatures, requires every script in `spenders` to run
  as withdraw-0 on `Spend`, preserves `depositors`, and keeps the wallet NFT in
  the continuation output.
- **`lovelace_spending_period_limit`**: stateful withdraw-0 spender tracking
  `SpendingPeriodState { period, acc_spend }` in `spenders`, enforcing finite
  validity bounds within one fixed period and `acc_spend <= max_spend`.
- **`linear_vesting`**: spending validator guarding each grant stream UTxO with
  immutable inline `VestingDatum`, supporting `Claim` (partial or full by
  `beneficiary`) and `Cancel` (by `locker` strictly after `recovery_time`).

### New Validator: `stream_guard` (`on-chain/validators/stream_guard.ak`)

Stateless (`Data = 0`) delegated withdraw-0 spender script attached to
`smart_wallet` via `withdrawal.reference_publish` and `withdrawal.reference_withdraw`.

#### Parameters

| Parameter | Type | Meaning |
|---|---|---|
| `wallet` | `Credential` | Payment credential of the treasury smart wallet (`Script(wallet_hash)`). |
| `wallet_token_name` | `AssetName` | Asset name of the wallet's identifying NFT. |
| `vesting_hash` | `ScriptHash` | Script hash of `linear_vesting`. |
| `locker` | `Credential` | Required recovery `locker` credential on every created `VestingDatum`. |
| `max_release` | `Lovelace` | Maximum lovelace allowed to leave the wallet in one spend (`> 0`). |
| `min_duration` | `Int` | Minimum vesting duration `end_time - start_time` in POSIX ms (`> 0`). |
| `min_grace` | `Int` | Minimum recovery grace `recovery_time - end_time` in POSIX ms (`> 0`). |

#### Datum & Redeemer

- **Wallet Datum Entry**: `spenders[own_hash] = 0` (`withdrawal.stateless_data_valid`).
- **Redeemer**: `Data` (unused; `Constr 0 []` by convention).

#### `publish` Rules

Delegates to `withdrawal.reference_publish(..., withdrawal.Spender, ...)`:

- **`RegisterCredential`**: requires `max_release > 0`, `min_duration > 0`,
  `min_grace > 0`, and `spenders[own_hash] == 0` in the wallet output datum.
- **`UnregisterCredential`**: accepted only when `stream_guard` is leaving the
  wallet (`own_withdrawal_removed`) or re-registered in the same transaction
  (`script_reregistered`).

#### `withdraw` Rules

Delegates to `withdrawal.reference_withdraw(..., withdrawal.Spender, ...)`
(enforcing `spenders[own_hash] == 0` in both wallet input and continuation
datums) and enforces:

1. **Single script input**: the authenticated wallet UTxO (at `wallet` carrying
   `wallet_token_name` NFT) is the **only** script-credential input in
   `tx.inputs`. Key inputs (fee payer) and reference inputs (`settings` UTxO)
   are allowed.
2. **Single wallet continuation**: there is exactly one output at `wallet`, and
   it carries the `wallet_token_name` NFT, preserves the spent wallet input's
   exact address (`wallet_cont.address == wallet_in.output.address`), and
   carries no reference script (`wallet_cont.reference_script == None`).
3. **Per-tx release cap**: `paid_out = lovelace_of(wallet_in) - lovelace_of(wallet_cont)`
   satisfies `0 <= paid_out <= max_release`.
4. **Full vesting coverage**: `paid_out <= total_vesting_ada`, where
   `total_vesting_ada` is the sum of lovelace across all outputs with payment
   credential `Script(vesting_hash)`.
5. **Wallet non-ADA preservation**: non-ADA assets in the wallet continuation
   match the wallet input (`assets.match_assets`).
6. **Strict vesting output invariants**: **every** output with payment
   credential `Script(vesting_hash)` must satisfy:
   - `address.stake_credential == None` (no staking credential),
   - `reference_script == None` (no attached reference script),
   - `datum == InlineDatum(raw)` decoding cleanly to `VestingDatum`,
   - `value` contains **only** ADA (no native tokens),
   - `datum.vesting` has **exactly one** `VestedAsset` for ADA
     (`policy == #""`, `name == #""`) with `total == lovelace_of(output.value)`,
   - `datum.locker == locker`.
7. **Finite upper bound & schedule floor**: `tx.validity_range.upper_bound` is
   `Finite(u)` (POSIX ms), and **every** output at `Script(vesting_hash)` satisfies:
   - `datum.start_time >= u`,
   - `datum.end_time - datum.start_time >= min_duration`,
   - `datum.recovery_time - datum.end_time >= min_grace`.

## Transactions

| Transaction | Scripts Executing | Purpose |
|---|---|---|
| **Launch Settings** | `settings.mint` | Deploys `WalletConfig { members, threshold }` with Settings NFT. |
| **Mint Wallet** | `smart_wallet.mint`, `lovelace_spending_period_limit.publish`, `stream_guard.publish` | Creates the treasury UTxO and registers both spenders. |
| **Deposit** | `smart_wallet.spend` (`Deposit`) | Adds ADA to the treasury wallet. |
| **Disburse Stream** | `smart_wallet.spend` (`Spend`), `lovelace_spending_period_limit.withdraw`, `stream_guard.withdraw` | M-of-N signers spend `<= max_release` (and within period budget) directly into compliant `linear_vesting` UTxO(s). |
| **Claim Stream** | `linear_vesting.spend` (`Claim`) | Beneficiary withdraws vested ADA; remainder stays locked until `end_time`. |
| **Recover Stream** | `linear_vesting.spend` (`Cancel`) | Configured `locker` recovers unclaimed ADA strictly after `recovery_time`. |

## Invariants & Security Rationale

- **No recycled script-input double satisfaction (Rule 1)**: forbidding other
  script inputs stops an attacker from spending an existing `linear_vesting`
  UTxO in the same transaction to satisfy `total_vesting_ada` with already-locked
  ADA while draining the wallet elsewhere.
- **No off-protocol payout diversion (Rules 4, 6)**: because `paid_out <= total_vesting_ada`
  and `linear_vesting` outputs hold no surplus above `total` (`total == held`),
  every net lovelace leaving the treasury wallet must be schedule-locked for
  at least `min_duration` starting at or after `u`, with `locker` recovery
  preserved after `end_time + min_grace`.
- **No backdated instant-vesting (Rule 7)**: because Cardano guarantees inclusion
  time `t < u` when `upper_bound = Finite(u)`, `start_time >= u` prevents a
  quorum from setting `start_time` in the past to make funds immediately
  withdrawable.
- **No ADA surplus sweep (Rule 6)**: `linear_vesting` only protects up to
  `VestedAsset.total`; requiring `total == lovelace_of(output.value)` and
  ADA-only values prevents attaching unprotected ADA or native tokens that the
  beneficiary could sweep on the first partial claim.
- **No non-ADA leakage (Rule 5)**: any native tokens held in the treasury
  cannot move out on a grant stream disbursement.

## Batch releases

Because `stream_guard` already sums `lovelace` across all outputs at `Script(vesting_hash)` and enforces `paid_out <= max_release` and per-output `VestingDatum` checks over every vesting output in the transaction, the off-chain SDK supports atomic multi-stream treasury disbursements (`releaseBatchParts` and `releaseBatch`) without modifying any on-chain validator.

- **Batch inputs & helpers**: `BatchStreamSpec` specifies per-output `{ beneficiary, amountLovelace, startTime?, durationMs, graceMs }`. Pure constructors `payrollRunSpecs` (shared schedule across multiple recipients, allowing repeated beneficiaries) and `milestoneTrancheSpecs` (multiple tranches for one beneficiary, enforcing ascending `startTime` order) build `BatchStreamSpec[]` arrays.
- **Accounting & output ordering**: A single `smart_wallet` `Spend` reduces wallet ADA by `total = sum(streams.amountLovelace)`, advances `lovelace_spending_period_limit`'s `acc_spend` by `total`, creates `N` `linear_vesting` UTxOs carrying exact ADA-only inline `VestingDatum` payloads, and maps returned `VestingStreamRecord[]` outputs in input order.
- **Off-chain builder guards (`enforcePolicyChecks = true` by default)**: Enforces `1 <= N <= MAX_BATCH_STREAMS` (`10`), positive per-stream ADA `>= DEFAULT_VESTING_MIN_LOVELACE` (`1,500,000`), key-credential beneficiaries only (rejecting script beneficiaries), per-stream `durationMs >= minDurationMs`, `graceMs >= minGraceMs`, `startTime >= validUntil`, `total <= maxRelease`, and cumulative period spend `<= maxPeriodSpend`. Set `enforcePolicyChecks: false` only for negative testing against node/validator rejection.
- **Measured sizing (`MAX_BATCH_STREAMS = 10`)**: Measured on Yaci DevKit with 2-of-3 co-signers (`2` key witnesses) and inline scripts (worst-case transaction byte size before reference-script compression, vs `14,500 B` cap and `60%` execution-unit caps against `16,384 B` / `16,500,000` mem / `10,000,000,000` steps):

| Batch Size (`N`) | Signed Tx Size | Fee (lovelace) | Memory Units | Step Units |
|---|---|---|---|---|
| `3` (`live`) | `13,207 / 16,384 B` (`80.61%`) | `868,912` | `1,597,887` (`9.68%`) | `557,891,996` (`5.58%`) |
| `3` | `13,207 / 16,384 B` (`80.61%`) | `867,781` | `1,587,135` (`9.62%`) | `550,815,487` (`5.51%`) |
| `5` | `13,523 / 16,384 B` (`82.54%`) | `903,089` | `1,833,517` (`11.11%`) | `650,502,633` (`6.51%`) |
| `8` | `13,997 / 16,384 B` (`85.43%`) | `956,050` | `2,203,090` (`13.35%`) | `800,033,352` (`8.00%`) |
| `10` (`MAX_BATCH_STREAMS`) | `14,313 / 16,384 B` (`87.36%`) | `991,358` | `2,449,472` (`14.85%`) | `899,720,498` (`9.00%`) |
