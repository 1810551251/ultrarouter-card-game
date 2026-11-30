"""Audited test-only compatibility adapter for one immutable review snapshot.

The original go-test result remains in the artifact. Production files and the
source snapshot are untouched; any other compiler/runtime failure blocks CI.
"""
from pathlib import Path
import hashlib
import json
import sys


BASELINE = '34ee691c5a7dd25bfab07ae86447794fd457158c'
TEST_FIXTURES = {
    'model/gacha_difficulty_test.go': {
        'before_sha256': '7575eb3b227ab64b4cfcb96b04a7504514caf896ce02c30ddf0baf3f8451466b',
        'replacements': {
            'Snapshot: string(encoded)': 'Snapshot: GachaDocument(encoded)',
            'BattleReport: string(encodedReport)': 'BattleReport: GachaDocument(encodedReport)',
        },
    },
    'model/gacha_training_test.go': {
        'before_sha256': '671b618274b73e84724447bd284f122e1b8ba3986e07a59e1c67bf8a6b78c17a',
        'replacements': {
            'applyGachaSkillAction(state, trainingTestIntent(action, "rage"), &GachaActionResult{})':
            'applyGachaSkillAction(state, trainingTestIntent(action, "rage"), &GachaActionResult{}, now)',
        },
    },
}
MODEL_BUILD = 'github.com/QuantumNous/new-api/model [github.com/QuantumNous/new-api/model.test]'
EXPECTED_BUILD_LINES = [
    '# '+MODEL_BUILD,
    'model/gacha_difficulty_test.go:145:49: cannot use string(encoded) (value of type string) as GachaDocument value in struct literal',
    'model/gacha_difficulty_test.go:145:80: cannot use string(encodedReport) (value of type string) as GachaDocument value in struct literal',
    'model/gacha_training_test.go:234:87: not enough arguments in call to applyGachaSkillAction',
    '\thave (*GachaGameState, GachaActionIntent, *GachaActionResult)',
    '\twant (*GachaGameState, GachaActionIntent, *GachaActionResult, "time".Time)',
]


def digest(data):
    return hashlib.sha256(data).hexdigest()


def adapt(workspace, out, baseline, returncode):
    report = {'baseline_sha': baseline, 'raw_baseline_passed': False,
              'raw_exit_code': returncode, 'adapter_applied': False,
              'scope': 'two test fixture type conversions and one missing existing clock argument; no assertion changes'}
    try:
        if baseline != BASELINE or returncode != 1:
            raise ValueError('Only the audited immutable snapshot and failed go-test exit code are supported')
        raw = (out/'baseline-raw-tests.jsonl').read_bytes()
        build = (out/'baseline-raw-build.txt').read_bytes()
        report['raw_test_sha256'] = digest(raw)
        report['raw_build_sha256'] = digest(build)
        build_lines = []
        for line in raw.decode().splitlines():
            event = json.loads(line)
            if event.get('Action') == 'skip' or event.get('Action') == 'fail' and event.get('Test'):
                raise ValueError('Original baseline has skipped or failing runtime tests beyond the audited compilation errors')
            if event.get('Action') == 'build-output':
                if event.get('ImportPath') != MODEL_BUILD:
                    raise ValueError('Unreviewed build output from '+str(event.get('ImportPath')))
                build_lines.extend(event['Output'].splitlines())
            if event.get('Action') == 'build-fail' and event.get('ImportPath') != MODEL_BUILD:
                raise ValueError('Unreviewed build failure')
            if event.get('Action') == 'fail' and (event.get('Package') != 'github.com/QuantumNous/new-api/model' or event.get('FailedBuild') != MODEL_BUILD):
                raise ValueError('Unreviewed package failure')
        if build_lines != EXPECTED_BUILD_LINES:
            raise ValueError('Original compiler output does not exactly match all three audited errors: '+repr(build_lines))
        if any(line and not line.startswith('go: downloading ') for line in build.decode().splitlines()):
            raise ValueError('Unreviewed compiler stderr output')
        adapted = {}
        for name, fixture in TEST_FIXTURES.items():
            before = (workspace/name).read_bytes()
            if digest(before) != fixture['before_sha256']:
                raise ValueError('Original test fixture SHA-256 changed: '+name)
            after = before
            for old, new in fixture['replacements'].items():
                if after.count(old.encode()) != 1:
                    raise ValueError('Test adapter anchor is absent or ambiguous: '+name)
                after = after.replace(old.encode(), new.encode())
            adapted[name] = after
        production = {str(p.relative_to(workspace)): digest(p.read_bytes())
                      for part in ('model', 'controller', 'common', 'middleware')
                      for p in (workspace/part).glob('*')
                      if p.is_file() and not p.name.endswith('_test.go')}
        for name, after in adapted.items():
            (workspace/name).write_bytes(after)
        if any(digest((workspace/name).read_bytes()) != sha for name, sha in production.items()):
            raise ValueError('Production or host fixture changed during test adaptation')
        report.update(adapter_applied=True,
                      test_files={name: dict(fixture, after_sha256=digest(adapted[name]))
                                  for name, fixture in TEST_FIXTURES.items()},
                      raw_failure_diagnostics=build_lines,
                      production_files_unchanged=True, production_sha256=production)
    except (OSError, ValueError) as error:
        report['error'] = str(error)
        (out/'baseline-test-adapter.json').write_text(json.dumps(report, indent=2)+'\n')
        raise
    (out/'baseline-test-adapter.json').write_text(json.dumps(report, indent=2)+'\n')
    print('RAW BASELINE FAILED: applying only the three recorded test compatibility fixes; assertions and production source are unchanged')


if __name__ == '__main__':
    try:
        adapt(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3], int(sys.argv[4]))
    except (OSError, ValueError) as error:
        sys.exit(str(error))
