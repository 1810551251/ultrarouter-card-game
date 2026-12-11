"""Verify the reference WebP files and the shop's portrait and resource icon mappings."""
import argparse
import hashlib
import json
from pathlib import Path


def read_js_catalog(path, assignment):
    declaration = path.read_text(encoding="utf-8").split(assignment, 1)[1]
    return json.loads(declaration.strip().removesuffix(";"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reference", type=Path, help="Directory containing the reference index.html")
    reference = parser.parse_args().reference
    root = Path(__file__).resolve().parents[3]
    manifest = Path(__file__).resolve().parents[1] / "data/artwork.json"
    rows = json.loads(manifest.read_text(encoding="utf-8"))
    assert {p.relative_to(reference).as_posix() for p in reference.rglob("*.webp")} == {r["reference"] for r in rows}
    for row in rows:
        for file in (reference / row["reference"], root / row["game"]):
            assert hashlib.sha256(file.read_bytes()).hexdigest() == row["sha256"], file

    reference_items = read_js_catalog(reference / "data.js", "const DATA = ")["items"]
    icons = read_js_catalog(root / "frontend/js/shared/item-icon-data.js", "const ITEM_ICON_DATA = ")["items"]
    for resource, item in reference_items.items():
        if "rarity" in item:
            card = json.loads((root / f"content/cards/{resource}/card.json").read_text(encoding="utf-8"))
            art, quality = card["img"], {"SR": "purple", "SSR": "gold"}[card["rarity"]]
        else:
            design = icons[resource]
            art, quality = f"assets/ui/items/{design['sprite']}.webp", design["quality"]
        assert (art, quality) == (item["art"], item["quality"]), resource
    print(f"Verified {len(rows)} pairs of WebP files and {len(reference_items)} portrait/icon mappings.")


if __name__ == "__main__":
    main()
