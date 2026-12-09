"""Keep the manual database harness runnable from the public release files."""
from pathlib import Path
import hashlib
import importlib.util
import json
import re
import subprocess
import sys
import tempfile
import unittest


PROJECT = Path(__file__).resolve().parents[1]


class DatabaseHarnessTests(unittest.TestCase):
    def test_ci_entry_points_and_fixtures_are_published(self):
        spec = importlib.util.spec_from_file_location('release_audit', PROJECT / 'scripts/audit-release.py')
        audit = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(audit)
        published = {path.relative_to(PROJECT).as_posix() for path in audit.release_files()}
        workflow = (PROJECT / '.github/workflows/game-checks.yml').read_text(encoding='utf-8')
        # The database suite is manual; it need not be a GitHub Actions job.
        entry_points = {'tests/database/ci.sh', *re.findall(r'sh /src/(\S+\.sh)', workflow)}
        for entry in entry_points:
            self.assertIn(entry, published)
            for dependency in re.findall(r'sh /src/(\S+\.sh)', (PROJECT / entry).read_text(encoding='utf-8')):
                self.assertIn(dependency, published)
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / 'source'
            for name in published:
                if name.startswith(('backend/', 'tests/database/')):
                    target = source / name
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_bytes((PROJECT / name).read_bytes())
            manifest = root / 'hashes.json'
            workspace = root / 'workspace'
            subprocess.run([
                sys.executable, str(source / 'tests/database/setup.py'),
                str(source), str(source / 'tests/database'), str(workspace), str(manifest),
            ], check=True, capture_output=True, text=True)
            hashes = json.loads(manifest.read_text(encoding='utf-8'))
            self.assertTrue(hashes)
            for name, digest in hashes.items():
                self.assertEqual(hashlib.sha256((workspace / name.removeprefix('backend/')).read_bytes()).hexdigest(), digest)
            for name in ['go.mod', 'common/common.go', 'middleware/session.go',
                         'model/adapter.go', 'model/review_upgrade_test.go',
                         'model/bootstrap.go', 'model/review_worker.go']:
                self.assertTrue((workspace / name).is_file(), name)


if __name__ == '__main__':
    unittest.main()
