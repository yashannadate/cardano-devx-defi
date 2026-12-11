//// OuroGrants `stream_guard` — stateless delegated withdraw-0 spender script.
////
//// Guards every smart wallet `Spend` so ADA leaving the treasury is capped by
//// `max_release` and flows strictly into well-formed `linear_vesting` UTxOs
//// with non-backdated schedules, minimum duration/grace, and pinned `locker`.

use aiken/collection/list
use aiken/crypto.{ScriptHash}
use aiken/interval.{Finite, Interval, IntervalBound, PositiveInfinity}
use cardano/address.{
  Address, Credential, Inline, Script, VerificationKey, from_script,
  from_verification_key,
}
use cardano/assets.{AssetName, Lovelace}
use cardano/certificate.{Certificate, RegisterCredential, UnregisterCredential}
use cardano/transaction.{
  DatumHash, InlineDatum, Input, NoDatum, Output, OutputReference, Transaction,
  placeholder,
}
use contracts_library/smart_wallet/types as smart_wallet_types
use contracts_library/smart_wallet/withdrawal
use contracts_library/vesting/types.{VestedAsset, VestingDatum}

/// Stateless delegated spender script for OuroGrants smart wallets.
validator stream_guard(
  wallet: Credential,
  wallet_token_name: AssetName,
  vesting_hash: ScriptHash,
  locker: Credential,
  max_release: Lovelace,
  min_duration: Int,
  min_grace: Int,
) {
  publish(_redeemer: Data, certificate: Certificate, self: Transaction) {
    withdrawal.reference_publish(
      certificate,
      self,
      wallet,
      wallet_token_name,
      withdrawal.Spender,
      fn(d) {
        max_release > 0 && min_duration > 0 && min_grace > 0 && withdrawal.stateless_data_valid(
          d,
        )
      },
    )
  }

  withdraw(_redeemer: Data, account: Credential, self: Transaction) {
    expect Script(own_hash) = account
    withdrawal.reference_withdraw(
      self,
      wallet,
      wallet_token_name,
      own_hash,
      withdrawal.Spender,
      fn(t) {
        validate_stream_guard(
          t,
          wallet,
          wallet_token_name,
          vesting_hash,
          locker,
          max_release,
          min_duration,
          min_grace,
        )
      },
    )
  }

  else(_) {
    fail
  }
}

/// Core `stream_guard` validation over a spend transaction.
pub fn validate_stream_guard(
  self: Transaction,
  wallet: Credential,
  wallet_token_name: AssetName,
  vesting_hash: ScriptHash,
  locker: Credential,
  max_release: Lovelace,
  min_duration: Int,
  min_grace: Int,
) -> Bool {
  expect Script(wallet_hash) = wallet
  // Rule 1: the wallet UTxO is the only script input in the transaction.
  expect [wallet_in] = list.filter(
    self.inputs,
    fn(input) {
      when input.output.address.payment_credential is {
        Script(_) -> True
        _ -> False
      }
    },
  )
  expect [wallet_cont] = list.filter(
    self.outputs,
    fn(output) { output.address.payment_credential == wallet },
  )
  // Rule 6: the validity upper bound `u` must be finite.
  expect Finite(u) = self.validity_range.upper_bound.bound_type

  let paid_out = assets.lovelace_of(wallet_in.output.value) - assets.lovelace_of(
    wallet_cont.value,
  )
  let vesting_cred = Script(vesting_hash)

  // Rules 5 & 6: validate every output at `vesting_hash` and sum their ADA.
  let total_vesting = list.foldl(
    self.outputs,
    0,
    fn(output, acc) {
      if output.address.payment_credential == vesting_cred {
        expect None = output.address.stake_credential
        expect None = output.reference_script
        expect InlineDatum(raw) = output.datum
        expect datum: VestingDatum = raw
        expect [VestedAsset { policy, name, total }] = datum.vesting
        let held = assets.lovelace_of(output.value)
        expect and {
            assets.is_zero(assets.without_lovelace(output.value)),
            policy == assets.ada_policy_id,
            name == assets.ada_asset_name,
            total == held,
            datum.locker == locker,
            datum.start_time >= u,
            datum.end_time - datum.start_time >= min_duration,
            datum.recovery_time - datum.end_time >= min_grace,
          }
        acc + held
      } else {
        acc
      }
    },
  )

  and {
    wallet_in.output.address.payment_credential == wallet,
    wallet_cont.address == wallet_in.output.address,
    wallet_cont.reference_script == None,
    assets.has_nft(wallet_in.output.value, wallet_hash, wallet_token_name),
    assets.has_nft(wallet_cont.value, wallet_hash, wallet_token_name),
    // Rule 4: non-ada assets in the wallet are unchanged.
    assets.match_assets(wallet_cont.value, wallet_in.output.value),
    // Rules 2 & 3: outflow bounded by `max_release` and backed by vesting outputs.
    paid_out >= 0,
    paid_out <= max_release,
    paid_out <= total_vesting,
  }
}

// ------------------------------------------------------------------- TESTS

const own_hash = #"11111111111111111111111111111111111111111111111111111111"

const wallet_hash = #"22222222222222222222222222222222222222222222222222222222"

const vesting_hash = #"33333333333333333333333333333333333333333333333333333333"

const other_script = #"44444444444444444444444444444444444444444444444444444444"

const locker_vkh = #"55555555555555555555555555555555555555555555555555555555"

const grantee_vkh = #"66666666666666666666666666666666666666666666666666666666"

const wrong_locker_vkh =
  #"77777777777777777777777777777777777777777777777777777777"

const payer_vkh = #"88888888888888888888888888888888888888888888888888888888"

const extra_policy = #"99999999999999999999999999999999999999999999999999999999"

const settings_hash =
  #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const tx_id =
  #"0000000000000000000000000000000000000000000000000000000000000000"

const wallet_token = "WALLET"

const wallet_cred: Credential = Script(wallet_hash)

const locker_cred: Credential = VerificationKey(locker_vkh)

const max_release = 10_000_000

const min_duration = 60_000

const min_grace = 30_000

const tx_upper = 1_000_000

fn wallet_nft() -> assets.Assets {
  assets.from_asset(wallet_hash, wallet_token, 1)
}

fn extra_token() -> assets.Assets {
  assets.from_asset(extra_policy, "TOK", 42)
}

fn stateless_spenders() -> Pairs<ScriptHash, Data> {
  let zero_data: Data = 0
  [Pair(own_hash, zero_data)]
}

fn wallet_output(
  lovelace: Lovelace,
  extra: assets.Assets,
  spenders: Pairs<ScriptHash, Data>,
) -> Output {
  Output {
    address: from_script(wallet_hash),
    value: assets.from_lovelace(lovelace)
      |> assets.merge(wallet_nft())
      |> assets.merge(extra),
    datum: InlineDatum(
      smart_wallet_types.WalletDatum { spenders, depositors: [] },
    ),
    reference_script: None,
  }
}

fn wallet_input(lovelace: Lovelace, extra: assets.Assets) -> Input {
  Input {
    output_reference: OutputReference { transaction_id: tx_id, output_index: 0 },
    output: wallet_output(lovelace, extra, stateless_spenders()),
  }
}

fn key_input(index: Int, lovelace: Lovelace) -> Input {
  Input {
    output_reference: OutputReference {
      transaction_id: tx_id,
      output_index: index,
    },
    output: Output {
      address: from_verification_key(payer_vkh),
      value: assets.from_lovelace(lovelace),
      datum: NoDatum,
      reference_script: None,
    },
  }
}

fn valid_vesting_datum(total: Lovelace) -> VestingDatum {
  VestingDatum {
    beneficiary: VerificationKey(grantee_vkh),
    locker: locker_cred,
    vesting: [
      VestedAsset {
        policy: assets.ada_policy_id,
        name: assets.ada_asset_name,
        total,
      },
    ],
    start_time: tx_upper,
    end_time: tx_upper + min_duration,
    recovery_time: tx_upper + min_duration + min_grace,
  }
}

fn vesting_output(lovelace: Lovelace, datum: VestingDatum) -> Output {
  Output {
    address: from_script(vesting_hash),
    value: assets.from_lovelace(lovelace),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

fn valid_range() -> Interval {
  Interval {
    lower_bound: IntervalBound {
      bound_type: Finite(tx_upper - 10_000),
      is_inclusive: True,
    },
    upper_bound: IntervalBound {
      bound_type: Finite(tx_upper),
      is_inclusive: False,
    },
  }
}

fn valid_spend_tx() -> Transaction {
  let settings_ref = Input {
    output_reference: OutputReference { transaction_id: tx_id, output_index: 9 },
    output: Output {
      address: from_script(settings_hash),
      value: assets.from_lovelace(2_000_000),
      datum: NoDatum,
      reference_script: None,
    },
  }
  Transaction {
    ..placeholder,
    inputs: [wallet_input(20_000_000, extra_token()), key_input(1, 5_000_000)],
    reference_inputs: [settings_ref],
    outputs: [
      wallet_output(15_000_000, extra_token(), stateless_spenders()),
      vesting_output(5_000_000, valid_vesting_datum(5_000_000)),
      Output {
        address: from_verification_key(payer_vkh),
        value: assets.from_lovelace(4_500_000),
        datum: NoDatum,
        reference_script: None,
      },
    ],
    validity_range: valid_range(),
  }
}

fn run_publish(
  max_rel: Lovelace,
  min_dur: Int,
  min_gr: Int,
  certificate: Certificate,
  tx: Transaction,
) -> Bool {
  let redeemer: Data = 0
  stream_guard.publish(
    wallet_cred,
    wallet_token,
    vesting_hash,
    locker_cred,
    max_rel,
    min_dur,
    min_gr,
    redeemer,
    certificate,
    tx,
  )
}

fn run_withdraw(tx: Transaction) -> Bool {
  let redeemer: Data = 0
  stream_guard.withdraw(
    wallet_cred,
    wallet_token,
    vesting_hash,
    locker_cred,
    max_release,
    min_duration,
    min_grace,
    redeemer,
    Script(own_hash),
    tx,
  )
}

fn register_cert() -> Certificate {
  RegisterCredential { credential: Script(own_hash), deposit: Never }
}

fn unregister_cert() -> Certificate {
  UnregisterCredential { credential: Script(own_hash), refund: Never }
}

// ------------------------------------------------------------ publish tests

test publish_accepts_positive_params_and_zero_data() {
  let tx = Transaction {
    ..placeholder,
    outputs: [wallet_output(5_000_000, assets.zero, stateless_spenders())],
  }
  run_publish(max_release, min_duration, min_grace, register_cert(), tx)
}

test publish_rejects_non_positive_max_release() fail {
  let tx = Transaction {
    ..placeholder,
    outputs: [wallet_output(5_000_000, assets.zero, stateless_spenders())],
  }
  run_publish(0, min_duration, min_grace, register_cert(), tx)
}

test publish_rejects_negative_max_release() fail {
  let tx = Transaction {
    ..placeholder,
    outputs: [wallet_output(5_000_000, assets.zero, stateless_spenders())],
  }
  run_publish(-1, min_duration, min_grace, register_cert(), tx)
}

test publish_rejects_non_positive_min_duration() fail {
  let tx = Transaction {
    ..placeholder,
    outputs: [wallet_output(5_000_000, assets.zero, stateless_spenders())],
  }
  run_publish(max_release, 0, min_grace, register_cert(), tx)
}

test publish_rejects_non_positive_min_grace() fail {
  let tx = Transaction {
    ..placeholder,
    outputs: [wallet_output(5_000_000, assets.zero, stateless_spenders())],
  }
  run_publish(max_release, min_duration, 0, register_cert(), tx)
}

test publish_rejects_non_zero_stateless_data() fail {
  let bad_data: Data = 1
  let tx = Transaction {
    ..placeholder,
    outputs: [wallet_output(5_000_000, assets.zero, [Pair(own_hash, bad_data)])],
  }
  run_publish(max_release, min_duration, min_grace, register_cert(), tx)
}

test publish_accepts_unregister_when_leaving_wallet() {
  let tx = Transaction {
    ..placeholder,
    inputs: [wallet_input(5_000_000, assets.zero)],
    outputs: [wallet_output(5_000_000, assets.zero, [])],
  }
  run_publish(max_release, min_duration, min_grace, unregister_cert(), tx)
}

test publish_rejects_out_of_band_unregister() fail {
  let tx = Transaction {
    ..placeholder,
    inputs: [wallet_input(5_000_000, assets.zero)],
    outputs: [wallet_output(5_000_000, assets.zero, stateless_spenders())],
  }
  run_publish(max_release, min_duration, min_grace, unregister_cert(), tx)
}

// ------------------------------------------------------------ withdraw accepting tests

test withdraw_accepts_valid_stream() {
  run_withdraw(valid_spend_tx())
}

test withdraw_accepts_exact_max_release_split_across_streams() {
  let tx = Transaction {
    ..valid_spend_tx(),
    outputs: [
      wallet_output(10_000_000, extra_token(), stateless_spenders()),
      vesting_output(4_000_000, valid_vesting_datum(4_000_000)),
      vesting_output(6_000_000, valid_vesting_datum(6_000_000)),
    ],
  }
  run_withdraw(tx)
}

// ------------------------------------------------------------ withdraw rejecting tests

// Rule 1: second script input in the transaction
test withdraw_rejects_second_script_input() fail {
  let second_script_in = Input {
    output_reference: OutputReference { transaction_id: tx_id, output_index: 2 },
    output: Output {
      address: from_script(other_script),
      value: assets.from_lovelace(5_000_000),
      datum: NoDatum,
      reference_script: None,
    },
  }
  let base = valid_spend_tx()
  let tx = Transaction { ..base, inputs: [second_script_in, ..base.inputs] }
  run_withdraw(tx)
}

// Rule 2: paid_out > max_release
test withdraw_rejects_paid_out_above_max_release() fail {
  let tx = Transaction {
    ..valid_spend_tx(),
    outputs: [
      wallet_output(9_999_999, extra_token(), stateless_spenders()),
      vesting_output(10_000_001, valid_vesting_datum(10_000_001)),
    ],
  }
  run_withdraw(tx)
}

// Rule 2 (negative paid_out): wallet continuation gains lovelace
test withdraw_rejects_negative_paid_out() fail {
  let tx = Transaction {
    ..valid_spend_tx(),
    outputs: [
      wallet_output(21_000_000, extra_token(), stateless_spenders()),
      vesting_output(5_000_000, valid_vesting_datum(5_000_000)),
    ],
  }
  run_withdraw(tx)
}

// Rule 3: payment to a normal address instead of vesting outputs
test withdraw_rejects_payment_to_normal_address() fail {
  let tx = Transaction {
    ..valid_spend_tx(),
    outputs: [
      wallet_output(15_000_000, extra_token(), stateless_spenders()),
      Output {
        address: from_verification_key(grantee_vkh),
        value: assets.from_lovelace(5_000_000),
        datum: NoDatum,
        reference_script: None,
      },
    ],
  }
  run_withdraw(tx)
}

// Rule 3: paid_out exceeds total ada in vesting outputs
test withdraw_rejects_partial_vesting_coverage() fail {
  let tx = Transaction {
    ..valid_spend_tx(),
    outputs: [
      wallet_output(15_000_000, extra_token(), stateless_spenders()),
      vesting_output(4_000_000, valid_vesting_datum(4_000_000)),
      Output {
        address: from_verification_key(grantee_vkh),
        value: assets.from_lovelace(1_000_000),
        datum: NoDatum,
        reference_script: None,
      },
    ],
  }
  run_withdraw(tx)
}

// Rule 4: non-ada assets in the wallet changed
test withdraw_rejects_non_ada_wallet_asset_change() fail {
  let tx = Transaction {
    ..valid_spend_tx(),
    outputs: [
      wallet_output(15_000_000, assets.zero, stateless_spenders()),
      vesting_output(5_000_000, valid_vesting_datum(5_000_000)),
    ],
  }
  run_withdraw(tx)
}

// Rule 5: vesting output has a stake credential
test withdraw_rejects_vesting_with_stake_credential() fail {
  let staked_vesting = Output {
    ..vesting_output(5_000_000, valid_vesting_datum(5_000_000)),
    address: Address {
      payment_credential: Script(vesting_hash),
      stake_credential: Some(Inline(VerificationKey(grantee_vkh))),
    },
  }
  let tx = Transaction {
    ..valid_spend_tx(),
    outputs: [
      wallet_output(15_000_000, extra_token(), stateless_spenders()),
      staked_vesting,
    ],
  }
  run_withdraw(tx)
}

// Rule 5: vesting output carries a reference script
test withdraw_rejects_vesting_with_reference_script() fail {
  let ref_vesting = Output {
    ..vesting_output(5_000_000, valid_vesting_datum(5_000_000)),
    reference_script: Some(vesting_hash),
  }
  let tx = Transaction {
    ..valid_spend_tx(),
    outputs: [
      wallet_output(15_000_000, extra_token(), stateless_spenders()),
      ref_vesting,
    ],
  }
  run_withdraw(tx)
}

// Rule 5: vesting output lacks an inline datum (DatumHash)
test withdraw_rejects_vesting_without_inline_datum() fail {
  let hashed_vesting = Output {
    ..vesting_output(5_000_000, valid_vesting_datum(5_000_000)),
    datum: DatumHash(tx_id),
  }
  let tx = Transaction {
    ..valid_spend_tx(),
    outputs: [
      wallet_output(15_000_000, extra_token(), stateless_spenders()),
      hashed_vesting,
    ],
  }
  run_withdraw(tx)
}

// Rule 5: vesting output holds native tokens alongside ada
test withdraw_rejects_vesting_with_native_token() fail {
  let token_vesting = Output {
    ..vesting_output(5_000_000, valid_vesting_datum(5_000_000)),
    value: assets.from_lovelace(5_000_000) |> assets.merge(extra_token()),
  }
  let tx = Transaction {
    ..valid_spend_tx(),
    outputs: [
      wallet_output(15_000_000, extra_token(), stateless_spenders()),
      token_vesting,
    ],
  }
  run_withdraw(tx)
}

// Rule 5: surplus ada held above datum vesting total
test withdraw_rejects_surplus_ada_above_total() fail {
  let tx = Transaction {
    ..valid_spend_tx(),
    outputs: [
      wallet_output(15_000_000, extra_token(), stateless_spenders()),
      vesting_output(5_000_000, valid_vesting_datum(4_000_000)),
    ],
  }
  run_withdraw(tx)
}

// Rule 5: multiple vesting entries in datum
test withdraw_rejects_multiple_vesting_entries() fail {
  let base_datum = valid_vesting_datum(5_000_000)
  let two_entries = VestingDatum {
    ..base_datum,
    vesting: [
      VestedAsset {
        policy: assets.ada_policy_id,
        name: assets.ada_asset_name,
        total: 5_000_000,
      },
      VestedAsset { policy: extra_policy, name: "TOK", total: 1 },
    ],
  }
  let tx = Transaction {
    ..valid_spend_tx(),
    outputs: [
      wallet_output(15_000_000, extra_token(), stateless_spenders()),
      vesting_output(5_000_000, two_entries),
    ],
  }
  run_withdraw(tx)
}

// Rule 5: wrong locker in VestingDatum
test withdraw_rejects_wrong_locker() fail {
  let wrong_datum = VestingDatum {
    ..valid_vesting_datum(5_000_000),
    locker: VerificationKey(wrong_locker_vkh),
  }
  let tx = Transaction {
    ..valid_spend_tx(),
    outputs: [
      wallet_output(15_000_000, extra_token(), stateless_spenders()),
      vesting_output(5_000_000, wrong_datum),
    ],
  }
  run_withdraw(tx)
}

// Rule 6: validity upper bound is infinite
test withdraw_rejects_infinite_upper_bound() fail {
  let base = valid_spend_tx()
  let tx = Transaction {
    ..base,
    validity_range: Interval {
      ..base.validity_range,
      upper_bound: IntervalBound {
        bound_type: PositiveInfinity,
        is_inclusive: True,
      },
    },
  }
  run_withdraw(tx)
}

// Rule 6: backdated start_time (< u)
test withdraw_rejects_backdated_start_time() fail {
  let base_datum = valid_vesting_datum(5_000_000)
  let backdated = VestingDatum { ..base_datum, start_time: tx_upper - 1 }
  let tx = Transaction {
    ..valid_spend_tx(),
    outputs: [
      wallet_output(15_000_000, extra_token(), stateless_spenders()),
      vesting_output(5_000_000, backdated),
    ],
  }
  run_withdraw(tx)
}

// Rule 6: vesting duration below min_duration
test withdraw_rejects_duration_below_min() fail {
  let base_datum = valid_vesting_datum(5_000_000)
  let short_duration = VestingDatum {
    ..base_datum,
    end_time: tx_upper + min_duration - 1,
    recovery_time: tx_upper + min_duration - 1 + min_grace,
  }
  let tx = Transaction {
    ..valid_spend_tx(),
    outputs: [
      wallet_output(15_000_000, extra_token(), stateless_spenders()),
      vesting_output(5_000_000, short_duration),
    ],
  }
  run_withdraw(tx)
}

// Rule 6: recovery grace period below min_grace
test withdraw_rejects_grace_below_min() fail {
  let base_datum = valid_vesting_datum(5_000_000)
  let short_grace = VestingDatum {
    ..base_datum,
    recovery_time: base_datum.end_time + min_grace - 1,
  }
  let tx = Transaction {
    ..valid_spend_tx(),
    outputs: [
      wallet_output(15_000_000, extra_token(), stateless_spenders()),
      vesting_output(5_000_000, short_grace),
    ],
  }
  run_withdraw(tx)
}

// Stateless marker check (reference_withdraw): rewritten datum data rejected
test withdraw_rejects_rewritten_stateless_data() fail {
  let bad_data: Data = 1
  let tx = Transaction {
    ..valid_spend_tx(),
    outputs: [
      wallet_output(15_000_000, extra_token(), [Pair(own_hash, bad_data)]),
      vesting_output(5_000_000, valid_vesting_datum(5_000_000)),
    ],
  }
  run_withdraw(tx)
}

// Wallet continuation: address (e.g. stake credential) change rejected
test withdraw_rejects_wallet_continuation_address_change() fail {
  let moved_wallet = Output {
    ..wallet_output(15_000_000, extra_token(), stateless_spenders()),
    address: Address {
      payment_credential: Script(wallet_hash),
      stake_credential: Some(Inline(VerificationKey(payer_vkh))),
    },
  }
  let tx = Transaction {
    ..valid_spend_tx(),
    outputs: [
      moved_wallet,
      vesting_output(5_000_000, valid_vesting_datum(5_000_000)),
    ],
  }
  run_withdraw(tx)
}

// Wallet continuation: attached reference script rejected
test withdraw_rejects_wallet_continuation_reference_script() fail {
  let ref_wallet = Output {
    ..wallet_output(15_000_000, extra_token(), stateless_spenders()),
    reference_script: Some(wallet_hash),
  }
  let tx = Transaction {
    ..valid_spend_tx(),
    outputs: [
      ref_wallet,
      vesting_output(5_000_000, valid_vesting_datum(5_000_000)),
    ],
  }
  run_withdraw(tx)
}

// Wallet continuation: accepts lovelace decreasing alongside sibling spender datum update
test withdraw_accepts_wallet_datum_update_while_lovelace_decreases() {
  let period_limit_hash = #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
  let zero_data: Data = 0
  let before_state: Data = Pair(1_000_000, 0)
  let after_state: Data = Pair(1_000_000, 5_000_000)
  let in_spenders: Pairs<ScriptHash, Data> = [
    Pair(period_limit_hash, before_state), Pair(own_hash, zero_data),
  ]
  let out_spenders: Pairs<ScriptHash, Data> = [
    Pair(period_limit_hash, after_state), Pair(own_hash, zero_data),
  ]
  let updated_in = Input {
    output_reference: OutputReference { transaction_id: tx_id, output_index: 0 },
    output: wallet_output(20_000_000, extra_token(), in_spenders),
  }
  let tx = Transaction {
    ..valid_spend_tx(),
    inputs: [updated_in, key_input(1, 5_000_000)],
    outputs: [
      wallet_output(15_000_000, extra_token(), out_spenders),
      vesting_output(5_000_000, valid_vesting_datum(5_000_000)),
    ],
  }
  run_withdraw(tx)
}
