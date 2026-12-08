"""Analyze explicitly exported game observations; never connect to a host or alter rules."""
import argparse
from collections import Counter, defaultdict
from datetime import date
import hashlib
import json
import math
from pathlib import Path
import re
import sys


TIERS = ('bronze', 'silver', 'gold')
MECHANICS = ('barrier', 'regrowth', 'reflection', 'silence', 'venom', 'fury')
OPERATIONS = ('bounty_tick', 'guildwar_tick', 'friends_read', 'contract_preview')
MODES = ('bounty', 'guildwar', 'friends')
FAULTS = ('before_commit', 'after_commit')
MAX_BYTES = 64 * 1024 * 1024


def require(condition, message):
    if not condition:
        raise ValueError(message)


def fields(value, required, optional=()):
    require(isinstance(value, dict), 'Expected an object')
    require(set(required) <= value.keys() <= set(required) | set(optional), 'Missing or unknown fields')


def integer(value, low=0, high=2**53 - 1):
    require(type(value) is int and low <= value <= high, 'Invalid integer')
    return value


def number(value):
    require(type(value) in (int, float) and math.isfinite(value) and 0 <= value <= 2**53 - 1, 'Invalid measurement')
    return value


def identifier(value):
    require(isinstance(value, str) and re.fullmatch(r'[A-Za-z0-9_-]{1,64}', value), 'Invalid anonymous identifier')


def digest(value):
    require(isinstance(value, str) and re.fullmatch(r'[a-f0-9]{64}', value), 'Invalid SHA256')


def boolean(value):
    require(type(value) is bool, 'Expected a boolean')


def choice(value, choices):
    require(isinstance(value, str) and value in choices, 'Invalid category')


def quantile(values, fraction):
    """Nearest-rank quantiles: report integer battle rounds without interpolation."""
    if not values:
        return None
    ordered = sorted(values)
    return ordered[max(0, math.ceil(len(ordered) * fraction) - 1)]


def distribution(values):
    return {'n': len(values), 'mean': sum(values) / len(values) if values else None,
            'p10': quantile(values, .1), 'p40': quantile(values, .4),
            'p50': quantile(values, .5), 'p95': quantile(values, .95)}


def unique_rows(rows, key):
    require(isinstance(rows, list), 'Expected an observation array')
    seen, unique, duplicates = {}, [], 0
    for row in rows:
        require(isinstance(row, dict), 'Expected an observation object')
        identity = key(row)
        # Canonical serialization also avoids silently accepting True as 1.
        encoded = json.dumps(row, sort_keys=True, allow_nan=False)
        if identity in seen:
            require(seen[identity] == encoded, 'Conflicting duplicate observations')
            duplicates += 1
        else:
            seen[identity] = encoded
            unique.append(row)
    return unique, duplicates


def row_key(row, *names):
    values = tuple(row.get(name) for name in names)
    for value in values:
        identifier(value)
    return values


def analyze_dual(rows, cohort, origin, minimum):
    rows, duplicates = unique_rows(rows, lambda row: row_key(row, 'receipt'))
    groups = defaultdict(list)
    users = set()
    for row in rows:
        fields(row, ('receipt', 'actor', 'tier', 'mechanic', 'double', 'phase', 'win',
                     'rounds', 'stamina_spent', 'stamina_refunded', 'intel', 'grade'))
        identifier(row['actor'])
        choice(row['tier'], TIERS)
        choice(row['mechanic'], MECHANICS)
        boolean(row['double'])
        require(not row['double'] or row['tier'] == 'gold', 'Double modifier is gold-only')
        integer(row['phase'], 1, 2)
        boolean(row['win'])
        integer(row['rounds'], 1, 100000)
        integer(row['stamina_spent'], 1)
        integer(row['stamina_refunded'], 0, row['stamina_spent'])
        integer(row['intel'], 0, 3)
        choice(row['grade'], ('', 'B', 'A', 'S'))
        require((row['grade'] != '') == (row['phase'] == 2 and row['win']), 'Grade must describe a completed second win')
        users.add(row['actor'])
        groups[(row['tier'], row['double'])].append(row)
    require(len(users) <= cohort, 'Dual participants exceed cohort size')
    result = []
    for tier, double in [('bronze', False), ('silver', False), ('gold', False), ('gold', True)]:
        group = groups[(tier, double)]
        first_wins = [r for r in group if r['phase'] == 1 and r['win']]
        phases = {}
        for phase in (1, 2):
            battles = [r for r in group if r['phase'] == phase]
            phases[str(phase)] = {'attempts': len(battles), 'wins': sum(r['win'] for r in battles),
                                  'win_rate': sum(r['win'] for r in battles) / len(battles) if battles else None}
        participants = len({r['actor'] for r in group})
        result.append({'tier': tier, 'double': double, 'participants': participants,
                       'participation_rate': participants / cohort, 'phases': phases,
                       'first_win_rounds': distribution([r['rounds'] for r in first_wins]),
                       'first_win_rounds_by_mechanic': {
                           mechanic: distribution([r['rounds'] for r in first_wins if r['mechanic'] == mechanic])
                           for mechanic in MECHANICS},
                       'r1_candidate': quantile([r['rounds'] for r in first_wins], .4)
                       if origin == 'host_observation' and len(first_wins) >= minimum else None,
                       'net_stamina_per_participant': sum(r['stamina_spent'] - r['stamina_refunded'] for r in group) / participants if participants else None,
                       'first_win_intel': distribution([r['intel'] for r in first_wins]),
                       'completion_grades': dict(Counter(r['grade'] for r in group if r['grade']))})
    return {'duplicates_removed': duplicates, 'observations': len(rows), 'groups': result}


def deviation(current, baseline):
    if baseline == 0:
        return {'relative': None, 'over_10_percent': current != 0, 'zero_baseline': True}
    value = abs(current - baseline) / abs(baseline)
    return {'relative': value, 'over_10_percent': value > .1, 'zero_baseline': False}


def analyze_economy(rows, baselines, cohort):
    rows, duplicates = unique_rows(rows, lambda row: row_key(row, 'actor', 'resource'))
    require(isinstance(baselines, dict), 'Expected baseline object')
    for resource, baseline in baselines.items():
        identifier(resource)
        fields(baseline, ('mean_net', 'mean_closing'))
        value = baseline['mean_net']
        require(type(value) in (int, float) and math.isfinite(value) and abs(value) <= 2**53 - 1, 'Invalid net baseline')
        number(baseline['mean_closing'])
    groups = defaultdict(list)
    actors = set()
    for row in rows:
        fields(row, ('actor', 'resource', 'opening', 'earned', 'spent', 'closing'))
        for key in ('opening', 'earned', 'spent', 'closing'):
            integer(row[key])
        actors.add(row['actor'])
        groups[row['resource']].append(row)
    require(len(actors) <= cohort, 'Economic participants exceed cohort size')
    result = {}
    for resource in sorted(groups.keys() | baselines.keys()):
        group = groups[resource]
        net = distribution([r['earned'] - r['spent'] for r in group])
        closing = distribution([r['closing'] for r in group])
        mismatches = sum(r['opening'] + r['earned'] - r['spent'] != r['closing'] for r in group)
        # A partial export or broken ledger must not look like a clean baseline comparison.
        comparable = len(group) == cohort and not mismatches and resource in baselines
        result[resource] = {'coverage': len(group) / cohort, 'missing_accounts': cohort - len(group),
                            'ledger_mismatches': mismatches, 'net': net, 'closing': closing,
                            'baseline_comparison': {
                                'net': deviation(net['mean'], baselines[resource]['mean_net']),
                                'closing': deviation(closing['mean'], baselines[resource]['mean_closing'])}
                            if comparable else None}
    return {'duplicates_removed': duplicates, 'observations': len(rows), 'resources': result}


def analyze_runtime(rows, limits):
    rows, duplicates = unique_rows(rows, lambda row: row_key(row, 'sample'))
    require(isinstance(limits, dict), 'Expected runtime limit object')
    for operation, budget in limits.items():
        choice(operation, OPERATIONS)
        fields(budget, ('elapsed_p95_ms', 'lock_p95_ms', 'error_rate'))
        for value in budget.values():
            number(value)
        require(budget['error_rate'] <= 1, 'Invalid error-rate budget')
    groups = defaultdict(list)
    for row in rows:
        fields(row, ('sample', 'operation', 'elapsed_ms', 'lock_wait_ms', 'ok', 'concurrency', 'population'))
        choice(row['operation'], OPERATIONS)
        number(row['elapsed_ms'])
        number(row['lock_wait_ms'])
        require(row['lock_wait_ms'] <= row['elapsed_ms'], 'Lock wait exceeds elapsed time')
        boolean(row['ok'])
        integer(row['concurrency'], 1, 1000000)
        integer(row['population'], 1)
        groups[(row['operation'], row['concurrency'], row['population'])].append(row)
    result = []
    for (operation, concurrency, population), group in sorted(groups.items()):
        elapsed = distribution([r['elapsed_ms'] for r in group])
        lock = distribution([r['lock_wait_ms'] for r in group])
        error_rate = sum(not r['ok'] for r in group) / len(group)
        budget = limits.get(operation)
        result.append({'operation': operation, 'concurrency': concurrency, 'population': population,
                       'elapsed_ms': elapsed, 'lock_wait_ms': lock, 'error_rate': error_rate,
                       'within_supplied_budget': (elapsed['p95'] <= budget['elapsed_p95_ms'] and
                                                 lock['p95'] <= budget['lock_p95_ms'] and
                                                 error_rate <= budget['error_rate']) if budget else None})
    return {'duplicates_removed': duplicates, 'observations': len(rows), 'groups': result,
            'missing_operations': [op for op in OPERATIONS if not any(key[0] == op for key in groups)]}


def analyze_recovery(rows):
    rows, duplicates = unique_rows(rows, lambda row: row_key(row, 'case'))
    counts = Counter()
    failures = Counter()
    for row in rows:
        fields(row, ('case', 'mode', 'fault', 'restarted', 'completed', 'reports_before',
                     'reports_after', 'awards_before', 'awards_after', 'expected_award_delta'))
        choice(row['mode'], MODES)
        choice(row['fault'], FAULTS)
        boolean(row['restarted'])
        boolean(row['completed'])
        for key in ('reports_before', 'reports_after', 'awards_before', 'awards_after', 'expected_award_delta'):
            require(isinstance(row[key], dict), 'Expected checkpoint map')
            for name, value in row[key].items():
                identifier(name)
                digest(value) if key.startswith('reports_') else integer(value)
        errors = []
        if not row['restarted'] or not row['completed']:
            errors.append('restart_or_completion_missing')
        if not row['reports_before']:
            errors.append('no_committed_report_to_compare')
        if any(row['reports_after'].get(key) != value for key, value in row['reports_before'].items()):
            errors.append('committed_report_changed_or_missing')
        keys = row['awards_before'].keys() | row['awards_after'].keys() | row['expected_award_delta'].keys()
        if not keys:
            errors.append('no_award_evidence')
        if any(row['awards_after'].get(key, 0) - row['awards_before'].get(key, 0) != row['expected_award_delta'].get(key, 0) for key in keys):
            errors.append('award_delta_mismatch')
        counts[(row['mode'], row['fault'])] += 1
        failures.update(errors)
    return {'duplicates_removed': duplicates, 'observations': len(rows), 'failure_counts': dict(failures),
            'covered_cases': [{'mode': mode, 'fault': fault, 'samples': counts[(mode, fault)]}
                              for mode in MODES for fault in FAULTS if counts[(mode, fault)]],
            'missing_cases': [{'mode': mode, 'fault': fault} for mode in MODES for fault in FAULTS
                              if not counts[(mode, fault)]]}


def analyze(data, minimum=30):
    fields(data, ('schema_version', 'origin', 'ruleset_sha256', 'week', 'cohort_size'),
           ('dual', 'economy', 'economy_baseline', 'runtime', 'runtime_limits', 'recovery'))
    require(type(data['schema_version']) is int and data['schema_version'] == 1, 'Unsupported schema version')
    choice(data['origin'], ('host_observation', 'synthetic'))
    digest(data['ruleset_sha256'])
    week = data['week']
    require(isinstance(week, str) and re.fullmatch(r'\d{4}-W\d{2}', week), 'Invalid ISO week')
    date.fromisocalendar(int(week[:4]), int(week[6:]), 1)
    cohort = integer(data['cohort_size'], 1)
    integer(minimum, 1, 1000000)
    dual = analyze_dual(data.get('dual', []), cohort, data['origin'], minimum)
    economy = analyze_economy(data.get('economy', []), data.get('economy_baseline', {}), cohort)
    runtime = analyze_runtime(data.get('runtime', []), data.get('runtime_limits', {}))
    recovery = analyze_recovery(data.get('recovery', []))
    missing = [name for name, result in [('dual', dual), ('economy', economy), ('runtime', runtime), ('recovery', recovery)] if not result['observations']]
    status = 'synthetic_only' if data['origin'] == 'synthetic' else 'no_observations' if len(missing) == 4 else 'observations_analyzed'
    return {'schema_version': 1, 'origin': data['origin'], 'ruleset_sha256': data['ruleset_sha256'],
            'week': week, 'cohort_size': cohort, 'status': status,
            'scope': 'Input provenance is declared by the exporter, not independently verified. No automatic acceptance or rules changes. Phase 1 winning attempts supply P40; runtime groups never mix load levels. Partial economic exports are not zero-filled.',
            'p40_minimum_samples': minimum, 'missing_sections': missing,
            'dual': dual, 'economy': economy, 'runtime': runtime, 'recovery': recovery}


def unique_object(pairs):
    value = {}
    for key, item in pairs:
        require(key not in value, 'Duplicate JSON object key')
        value[key] = item
    return value


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input', required=True, type=Path, help='Anonymized, one-week JSON observation export')
    parser.add_argument('--output', type=Path, help='New JSON report path; existing files are not overwritten')
    parser.add_argument('--min-p40-samples', type=int, default=30, help='Reporting threshold, not a gameplay rule (default: 30)')
    args = parser.parse_args(argv)
    try:
        require(args.input.suffix.lower() == '.json', 'Input must be a JSON text file')
        with args.input.open('rb') as stream:
            raw = stream.read(MAX_BYTES + 1)
        require(len(raw) <= MAX_BYTES, 'Input exceeds 64 MiB')
        data = json.loads(raw.decode('utf-8-sig'), object_pairs_hook=unique_object)
        report = analyze(data, args.min_p40_samples)
        report['input_sha256'] = hashlib.sha256(raw).hexdigest()
        text = json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + '\n'
        if args.output:
            require(args.output.suffix.lower() == '.json', 'Output must be a JSON text file')
            with args.output.open('x', encoding='utf-8') as stream:
                stream.write(text)
        else:
            print(text, end='')
        return 0
    except (OSError, UnicodeError, ValueError, TypeError, OverflowError, RecursionError):
        # Do not echo input values, filesystem paths, or possibly secret-bearing JSON.
        print('Evidence analysis failed: check schema, finite values, duplicate identities, file size and output availability.', file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main())
