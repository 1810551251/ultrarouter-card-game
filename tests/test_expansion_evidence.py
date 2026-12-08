import contextlib
import copy
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest


SPEC = importlib.util.spec_from_file_location('expansion_evidence', Path(__file__).resolve().parents[1] / 'scripts/analyze-expansion-evidence.py')
evidence = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(evidence)


def bundle(**sections):
    return {'schema_version': 1, 'origin': 'host_observation', 'ruleset_sha256': 'a' * 64,
            'week': '2026-W49', 'cohort_size': 2, **sections}


def battle(receipt='r1', **updates):
    return {'receipt': receipt, 'actor': 'p1', 'tier': 'bronze', 'mechanic': 'barrier',
            'double': False, 'phase': 1, 'win': True, 'rounds': 10,
            'stamina_spent': 10, 'stamina_refunded': 0, 'intel': 2, 'grade': '', **updates}


def ledger(actor='p1', **updates):
    return {'actor': actor, 'resource': 'contract_marks', 'opening': 100,
            'earned': 40, 'spent': 20, 'closing': 120, **updates}


def runtime(sample='s1', **updates):
    return {'sample': sample, 'operation': 'friends_read', 'elapsed_ms': 100,
            'lock_wait_ms': 20, 'ok': True, 'concurrency': 1, 'population': 100, **updates}


def recovery(case='c1', **updates):
    return {'case': case, 'mode': 'guildwar', 'fault': 'after_commit', 'restarted': True,
            'completed': True, 'reports_before': {'r1': 'a' * 64}, 'reports_after': {'r1': 'a' * 64, 'r2': 'b' * 64},
            'awards_before': {'p1_gold': 100}, 'awards_after': {'p1_gold': 300},
            'expected_award_delta': {'p1_gold': 200}, **updates}


class ExpansionEvidenceTests(unittest.TestCase):
    def test_p40_uses_only_first_wins_and_keeps_modifiers_separate(self):
        rows = [battle(f'r{i}', rounds=value) for i, value in enumerate([2, 4, 8, 12, 20])]
        rows += [battle('loss', win=False, rounds=100, stamina_refunded=5),
                 battle('phase2', phase=2, rounds=1, grade='S'),
                 battle('gold', tier='gold', double=True, rounds=50)]
        result = evidence.analyze(bundle(dual=rows), minimum=5)['dual']['groups']
        bronze = result[0]
        self.assertEqual(bronze['r1_candidate'], 4)
        self.assertEqual(bronze['first_win_rounds']['n'], 5)
        self.assertEqual(bronze['phases']['1'], {'attempts': 6, 'wins': 5, 'win_rate': 5 / 6})
        self.assertEqual(bronze['completion_grades'], {'S': 1})
        self.assertEqual(bronze['net_stamina_per_participant'], 65)
        self.assertEqual(bronze['participation_rate'], .5)
        self.assertEqual(bronze['first_win_rounds_by_mechanic']['venom']['n'], 0)
        self.assertIsNone(result[3]['r1_candidate'])

    def test_synthetic_or_small_samples_cannot_propose_a_threshold(self):
        for origin, minimum in [('synthetic', 1), ('host_observation', 2)]:
            result = evidence.analyze(bundle(origin=origin, dual=[battle()]), minimum)
            self.assertIsNone(result['dual']['groups'][0]['r1_candidate'])
        self.assertEqual(evidence.analyze(bundle(origin='synthetic'))['status'], 'synthetic_only')

    def test_replayed_receipts_are_counted_once_and_conflicts_fail(self):
        row = battle()
        result = evidence.analyze(bundle(dual=[row, copy.deepcopy(row)]))['dual']
        self.assertEqual(result['duplicates_removed'], 1)
        self.assertEqual(result['observations'], 1)
        with self.assertRaises(ValueError):
            evidence.analyze(bundle(dual=[row, battle(rounds=11)]))

    def test_ineligible_double_modifier_and_impossible_grade_are_rejected(self):
        for row in [battle(double=True), battle(grade='S'), battle(phase=2),
                    battle(win=False, phase=2, grade='A'), battle(stamina_refunded=11)]:
            with self.subTest(row=row), self.assertRaises(ValueError):
                evidence.analyze(bundle(dual=[row]))

    def test_ledger_reconciles_and_compares_full_cohort_to_baseline(self):
        rows = [ledger(), ledger('p2', earned=60, closing=140)]
        baseline = {'contract_marks': {'mean_net': 20, 'mean_closing': 120}}
        result = evidence.analyze(bundle(economy=rows, economy_baseline=baseline))['economy']['resources']['contract_marks']
        self.assertEqual(result['coverage'], 1)
        self.assertEqual(result['ledger_mismatches'], 0)
        self.assertEqual(result['net']['mean'], 30)
        self.assertEqual(result['closing']['p50'], 120)
        self.assertTrue(result['baseline_comparison']['net']['over_10_percent'])
        self.assertFalse(result['baseline_comparison']['closing']['over_10_percent'])

    def test_partial_or_broken_ledger_never_gets_a_baseline_pass(self):
        baseline = {'contract_marks': {'mean_net': 20, 'mean_closing': 120}}
        partial = evidence.analyze(bundle(economy=[ledger()], economy_baseline=baseline))['economy']['resources']['contract_marks']
        self.assertEqual(partial['missing_accounts'], 1)
        self.assertIsNone(partial['baseline_comparison'])
        broken = evidence.analyze(bundle(economy=[ledger(), ledger('p2', closing=0)], economy_baseline=baseline))['economy']['resources']['contract_marks']
        self.assertEqual(broken['ledger_mismatches'], 1)
        self.assertIsNone(broken['baseline_comparison'])

    def test_zero_and_negative_baselines_have_explicit_comparison(self):
        self.assertEqual(evidence.deviation(0, 0), {'relative': None, 'over_10_percent': False, 'zero_baseline': True})
        self.assertTrue(evidence.deviation(1, 0)['over_10_percent'])
        self.assertEqual(evidence.deviation(-80, -100)['relative'], .2)
        self.assertFalse(evidence.deviation(110, 100)['over_10_percent'])

    def test_economic_rows_deduplicate_without_inventing_missing_zero_balances(self):
        row = ledger()
        result = evidence.analyze(bundle(economy=[row, copy.deepcopy(row)]))['economy']
        self.assertEqual(result['duplicates_removed'], 1)
        self.assertEqual(result['resources']['contract_marks']['closing']['mean'], 120)
        self.assertEqual(result['resources']['contract_marks']['coverage'], .5)
        with self.assertRaises(ValueError):
            evidence.analyze(bundle(economy=[row, ledger(earned=100, closing=180)]))

    def test_load_groups_do_not_hide_slow_high_concurrency_or_errors(self):
        rows = [runtime(), runtime('s2', concurrency=20, elapsed_ms=2000, lock_wait_ms=1800, ok=False),
                runtime('s3', population=1000, elapsed_ms=500)]
        limits = {'friends_read': {'elapsed_p95_ms': 300, 'lock_p95_ms': 100, 'error_rate': .01}}
        result = evidence.analyze(bundle(runtime=rows, runtime_limits=limits))['runtime']
        self.assertEqual(len(result['groups']), 3)
        self.assertEqual([r['within_supplied_budget'] for r in result['groups']], [True, False, False])
        self.assertEqual(result['groups'][2]['error_rate'], 1)
        self.assertIn('guildwar_tick', result['missing_operations'])

    def test_latency_without_explicit_budget_is_not_passed(self):
        result = evidence.analyze(bundle(runtime=[runtime()]))['runtime']['groups'][0]
        self.assertIsNone(result['within_supplied_budget'])
        with self.assertRaises(ValueError):
            evidence.analyze(bundle(runtime=[runtime(lock_wait_ms=101)]))

    def test_recovery_preserves_saved_reports_and_detects_duplicate_rewards(self):
        rows = [recovery(), recovery('c2', reports_after={'r1': 'c' * 64}, awards_after={'p1_gold': 500}),
                recovery('c3', reports_after={})]
        result = evidence.analyze(bundle(recovery=rows))['recovery']
        self.assertEqual(result['failure_counts']['committed_report_changed_or_missing'], 2)
        self.assertEqual(result['failure_counts']['award_delta_mismatch'], 1)
        self.assertEqual(len(result['missing_cases']), 5)

    def test_recovery_requires_restart_completion_and_nonempty_evidence(self):
        result = evidence.analyze(bundle(recovery=[recovery(restarted=False, completed=False, reports_before={},
                                                           awards_before={}, awards_after={}, expected_award_delta={})]))['recovery']
        self.assertEqual(result['failure_counts'], {'restart_or_completion_missing': 1,
                                                  'no_committed_report_to_compare': 1, 'no_award_evidence': 1})

    def test_empty_sections_are_missing_and_emit_no_zero_p40(self):
        result = evidence.analyze(bundle())
        self.assertEqual(result['status'], 'no_observations')
        self.assertEqual(result['missing_sections'], ['dual', 'economy', 'runtime', 'recovery'])
        self.assertIsNone(result['dual']['groups'][0]['first_win_rounds']['p40'])
        self.assertEqual(len(result['runtime']['missing_operations']), 4)
        self.assertEqual(len(result['recovery']['missing_cases']), 6)

    def test_invalid_numeric_week_schema_and_cohort_data_are_rejected(self):
        inputs = [bundle(week='2026-W99'), bundle(cohort_size=True), bundle(schema_version=True),
                  bundle(runtime=[runtime(elapsed_ms=float('nan'))]), bundle(economy=[ledger(earned=-1)]),
                  bundle(dual=[battle(rounds=True)]), bundle(extra='do not accept unknown input'),
                  bundle(cohort_size=1, economy=[ledger(), ledger('p2')])]
        for data in inputs:
            with self.subTest(data=data), self.assertRaises(ValueError):
                evidence.analyze(data)

    def test_export_is_aggregate_and_does_not_repeat_account_or_receipt_identifiers(self):
        report = evidence.analyze(bundle(dual=[battle('private_receipt', actor='private_actor')],
                                         economy=[ledger('private_actor')], runtime=[runtime('private_sample')],
                                         recovery=[recovery('private_case')]))
        text = json.dumps(report)
        for identifier in ['private_receipt', 'private_actor', 'private_sample', 'private_case', 'p1_gold']:
            self.assertNotIn(identifier, text)

    def test_cli_writes_report_hash_and_refuses_to_overwrite_input_or_output(self):
        with tempfile.TemporaryDirectory() as directory:
            source, output = Path(directory) / 'observations.json', Path(directory) / 'report.json'
            source.write_text(json.dumps(bundle(origin='synthetic', dual=[battle()])), encoding='utf-8')
            original = source.read_bytes()
            self.assertEqual(evidence.main(['--input', str(source), '--output', str(output)]), 0)
            report = json.loads(output.read_text(encoding='utf-8'))
            self.assertEqual(report['input_sha256'], evidence.hashlib.sha256(original).hexdigest())
            saved = output.read_bytes()
            with contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(evidence.main(['--input', str(source), '--output', str(output)]), 2)
                self.assertEqual(evidence.main(['--input', str(source), '--output', str(source)]), 2)
            self.assertEqual(source.read_bytes(), original)
            self.assertEqual(output.read_bytes(), saved)

    def test_cli_rejects_duplicate_json_keys_without_echoing_input(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / 'invalid.json'
            source.write_text('{"sensitive_value":"do_not_echo","sensitive_value":"again"}', encoding='utf-8')
            error = io.StringIO()
            with contextlib.redirect_stderr(error):
                self.assertEqual(evidence.main(['--input', str(source)]), 2)
            self.assertNotIn('do_not_echo', error.getvalue())
            self.assertNotIn(str(source), error.getvalue())

    def test_cli_rejects_non_json_before_opening_it(self):
        with contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(evidence.main(['--input', 'never-open.webp']), 2)


if __name__ == '__main__':
    unittest.main()
