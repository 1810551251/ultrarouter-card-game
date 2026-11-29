"""Audited test-only type adapter for one immutable review snapshot.

The original go-test result remains in the artifact. Production files and the
source snapshot are untouched; any other compiler/runtime failure blocks CI.
"""
from pathlib import Path
import hashlib
import json
import re
import sys


BASELINE = '34ee691c5a7dd25bfab07ae86447794fd457158c'
TEST_FILE = 'model/gacha_difficulty_test.go'
BEFORE = '7575eb3b227ab64b4cfcb96b04a7504514caf896ce02c30ddf0baf3f8451466b'
REPLACEMENTS = {
    'Snapshot: string(encoded)': 'Snapshot: GachaDocument(encoded)',
    'BattleReport: string(encodedReport)': 'BattleReport: GachaDocument(encodedReport)',
}
EXPECTED_MESSAGES = {
    'cannot use string(encoded) (value of type string) as GachaDocument value in struct literal',
    'cannot use string(encodedReport) (value of type string) as GachaDocument value in struct literal',
}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def adapt(workspace, out, baseline, returncode):
    report = {'baseline_sha': baseline, 'raw_baseline_passed': False,
              'raw_exit_code': returncode, 'adapter_applied': False,
              'scope': 'two type conversions in an existing test fixture only'}
    try:
        if baseline != BASELINE or returncode != 1:
            raise ValueError('Only the audited immutable snapshot and failed go-test exit code are supported')
        raw = (out/'baseline-raw-tests.jsonl').read_text()
        build = (out/'baseline-raw-build.txt').read_text()
        report['raw_test_sha256'] = digest(raw.encode())
        report['raw_build_sha256'] = digest(build.encode())
        messages = [build]
        for line in raw.splitlines():
            event = json.loads(line)
            if event.get('Action') == 'skip' or event.get('Action') == 'fail' and event.get('Test'):
                raise ValueError('Original baseline has skipped or failing runtime tests beyond the type mismatch')
            if event.get('Output'):
                messages.append(event['Output'])
        diagnostics = set()
        for line in ''.join(messages).splitlines():
            match = re.match(r'^(.+\.go):(\d+):(?:\d+:)?\s*(.*)$', line)
            if not match:
                continue
            filename, number, message = match.groups()
            if not filename.replace('\\', '/').endswith(TEST_FILE) or number != '145' or message not in EXPECTED_MESSAGES:
                raise ValueError('Unreviewed compiler diagnostic: '+line)
            diagnostics.add(message)
        if diagnostics != EXPECTED_MESSAGES:
            raise ValueError('Original compiler failure does not match both audited type errors')
        path = workspace/TEST_FILE
        before = path.read_bytes()
        if digest(before) != BEFORE:
            raise ValueError('Original test fixture SHA-256 changed')
        after = before
        for old, new in REPLACEMENTS.items():
            if after.count(old.encode()) != 1:
                raise ValueError('Test adapter anchor is absent or ambiguous')
            after = after.replace(old.encode(), new.encode())
        production = {str(p.relative_to(workspace)): digest(p.read_bytes())
                      for part in ('model', 'controller', 'common', 'middleware')
                      for p in (workspace/part).glob('*')
                      if p.is_file() and not p.name.endswith('_test.go')}
        path.write_bytes(after)
        if any(digest((workspace/name).read_bytes()) != sha for name, sha in production.items()):
            raise ValueError('Production or host fixture changed during test adaptation')
        report.update(adapter_applied=True, test_file=TEST_FILE,
                      before_sha256=digest(before), after_sha256=digest(after),
                      replacements=REPLACEMENTS, raw_failure_diagnostics=sorted(diagnostics),
                      production_files_unchanged=True, production_sha256=production)
    except (OSError, ValueError) as error:
        report['error'] = str(error)
        (out/'baseline-test-adapter.json').write_text(json.dumps(report, indent=2)+'\n')
        raise
    (out/'baseline-test-adapter.json').write_text(json.dumps(report, indent=2)+'\n')
    print('RAW BASELINE FAILED: applying only the recorded test fixture type adapter; production source is unchanged')


if __name__ == '__main__':
    try:
        adapt(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3], int(sys.argv[4]))
    except (OSError, ValueError) as error:
        sys.exit(str(error))
