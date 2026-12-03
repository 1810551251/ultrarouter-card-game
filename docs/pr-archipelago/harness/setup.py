"""Copy the exact game sources into an isolated host-contract module."""
from pathlib import Path
import hashlib
import json
import shutil
import sys

source, harness, workspace, manifest = map(Path, sys.argv[1:])
hashes = {}
for part in ("model", "controller", "common", "middleware"):
    (workspace / part).mkdir(parents=True, exist_ok=True)
for part in ("model", "controller"):
    for path in sorted((source / "backend" / part).rglob("*")):
        if not path.is_file():
            continue
        if path.suffix not in (".go", ".json"):
            continue
        destination = workspace / part / path.relative_to(source / "backend" / part)
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, destination)
        hashes[path.relative_to(source).as_posix()] = hashlib.sha256(path.read_bytes()).hexdigest()
for fixture, target in (
    ("adapter.go.example", "model/adapter.go"),
    ("common.go.example", "common/common.go"),
    ("session.go.example", "middleware/session.go"),
    ("go.mod.example", "go.mod"),
    ("upgrade_test.go.example", "model/review_upgrade_test.go"),
):
    shutil.copy2(harness / fixture, workspace / target)
for fixture, target in (
    ("gacha-database.go.example", "bootstrap.go"),
    ("gacha-ladder-worker.go.example", "review_worker.go"),
):
    shutil.copy2(source / "backend/integration" / fixture, workspace / "model" / target)
manifest.write_text(json.dumps(hashes, indent=2) + "\n", encoding="utf-8")
