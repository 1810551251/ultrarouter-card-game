from pathlib import Path
import json,sys
from baseline_compat import BASELINE as adapter_baseline, TEST_FIXTURES, EXPECTED_BUILD_LINES, digest

out=Path(sys.argv[1]) if len(sys.argv)>1 else Path('/out')
revisions=json.loads((out/'review-revisions.json').read_text())
fixed_baseline='8877d515dcb59b481709a266d25ea9e156a57213'
custom_baseline=revisions['baseline_mode']=='custom'
if revisions['baseline_mode'] not in ('fixed','custom') or not custom_baseline and revisions['baseline_sha']!=fixed_baseline:
    sys.exit('Invalid review baseline metadata')
adapter_path=out/'baseline-test-adapter.json'
adapter=json.loads(adapter_path.read_text()) if adapter_path.exists() else None
adapter_ok=bool(custom_baseline and revisions['baseline_sha']==adapter_baseline and adapter
                and adapter.get('baseline_sha')==adapter_baseline
                and adapter.get('raw_baseline_passed') is False and adapter.get('raw_exit_code')==1
                and adapter.get('adapter_applied') is True and adapter.get('production_files_unchanged') is True
                and set(adapter.get('test_files',{}))==set(TEST_FIXTURES)
                and all(adapter['test_files'][name].get('before_sha256')==fixture['before_sha256']
                        and adapter['test_files'][name].get('replacements')==fixture['replacements']
                        for name,fixture in TEST_FIXTURES.items())
                and adapter.get('raw_test_sha256')==digest((out/'baseline-raw-tests.jsonl').read_bytes())
                and adapter.get('raw_build_sha256')==digest((out/'baseline-raw-build.txt').read_bytes())
                and adapter.get('raw_failure_diagnostics')==EXPECTED_BUILD_LINES)
records=[]
gate_ok=True
for path in sorted(out.glob('*-tests.jsonl')):
    tests={};failures=[];skipped=[];packages={};output={};build=[]
    for line in path.read_text().splitlines():
        try:event=json.loads(line)
        except ValueError:continue
        action=event.get('Action');test=event.get('Test');package=event.get('Package')
        if event.get('Output'):
            output.setdefault(package+'/'+test if test else str(package),[]).append(event['Output'])
            if action=='build-output':build.append(event['Output'])
        if test and action in ('pass','fail','skip'):
            tests[package+'/'+test]=action
            if action=='fail':failures.append(package+'/'+test)
            if action=='skip':skipped.append(package+'/'+test)
        elif not test and action in ('pass','fail'):packages[package]=action
    row=dict(revision=path.name.removesuffix('-tests.jsonl'),baseline_sha=revisions['baseline_sha'],candidate_sha=revisions['candidate_sha'],baseline_mode=revisions['baseline_mode'],passed=sum(x=='pass' for x in tests.values()),failed=len(failures),skipped=len(skipped),failures=failures,skip_names=skipped,packages=packages)
    if row['revision']=='baseline-raw':
        row['raw_baseline_passed']=False
        row['test_fixture_compatibility_adapter']='applied' if adapter_ok else 'rejected'
        row['gate_passed']=adapter_ok and not skipped and not failures and any(v=='fail' for v in packages.values())
    elif row['revision']=='baseline' and not custom_baseline:
        # Immutable upstream contains two stale fixtures in all three engines:
        # supplies assert immediate stamina although that revision sends mail;
        # feeding gives a level-1 captain no room to increase card level.
        prefix='github.com/QuantumNous/new-api/model/TestGachaAuthorityDatabaseMatrix'
        expected={prefix}
        for engine in ('sqlite','mysql','postgres'):
            expected.add(prefix+'/'+engine)
            for name in ('captain_supplies_are_idempotent_and_survive_profile_reload_and_spending','picked_books_and_oaths_are_idempotent_server_spends'):
                expected.add(prefix+'/'+engine+'/'+name)
        row['known_baseline_failures']=sorted(expected)
        row['gate_passed']=set(failures)==expected and not skipped and len(tests)>600 and packages=={'github.com/QuantumNous/new-api/model':'fail','github.com/QuantumNous/new-api/controller':'pass'}
    else:
        row['gate_passed']=not failures and not skipped and bool(tests) and bool(packages) and all(v=='pass' for v in packages.values())
        if row['revision']=='baseline':
            prefix='github.com/QuantumNous/new-api/model/TestGachaAuthorityDatabaseMatrix'
            required={prefix,prefix+'/sqlite',prefix+'/mysql',prefix+'/postgres'}
            row['gate_passed']=row['gate_passed'] and required.issubset(tests) and packages=={'github.com/QuantumNous/new-api/model':'pass','github.com/QuantumNous/new-api/controller':'pass'}
            if adapter:
                row['test_fixture_compatibility_adapter']='applied' if adapter_ok else 'rejected'
                row['raw_baseline_passed']=False
                row['adapted_baseline_passed']=row['gate_passed'] and adapter_ok
                row['gate_passed']=row['adapted_baseline_passed']
    gate_ok=gate_ok and row['gate_passed']
    records.append(row)
    for name in failures:
        print('FAILURE '+name+'\n'+''.join(output.get(name,[]))[-10000:])
    for name,result in packages.items():
        if result=='fail':print('PACKAGE '+name+'\n'+''.join(output.get(name,[]))[-6000:])
    if build:print('BUILD '+''.join(build)[-6000:])
(out/'summary.json').write_text(json.dumps(records,indent=2)+'\n')
print('SUMMARY '+json.dumps(records))
for path in out.rglob('*'):
    if path.is_file():path.chmod(0o644)
expected_revisions={'actual-combat','baseline','baseline-upgrade','candidate','candidate-upgrade'}
if custom_baseline and revisions['baseline_sha']==adapter_baseline:
    expected_revisions.add('baseline-raw')
if {row['revision'] for row in records}!=expected_revisions or not gate_ok:sys.exit('Unexpected test failure, missing suite, or skipped coverage')
