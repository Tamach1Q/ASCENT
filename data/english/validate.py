"""Validate the versioned English curriculum using Python's standard library."""
from collections import Counter
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent
DIRECTIONS = {"en-ja", "ja-en"}
FIELDS = {
    "grammar": ("labelJa", "focus"),
    "syntax": ("labelJa", "focus"),
    "vocabulary": ("group", "term", "meaningJa"),
    "collocation": ("group", "term", "meaningJa"),
    "expression": ("group", "promptJa", "patternEn"),
}

def load(name):
    return json.loads((ROOT / name).read_text(encoding="utf-8"))

def require(condition, message):
    if not condition:
        raise ValueError(message)

def main():
    manifest = load("manifest.json")
    require(manifest["schemaVersion"] == 1, "unsupported manifest schema")
    ids, terms = set(), set()
    totals = Counter()
    for spec in manifest["files"]:
        data = load(spec["path"])
        require(data["schemaVersion"] == manifest["schemaVersion"], spec["path"])
        counts = Counter()
        for item in data["items"]:
            key, category = item["id"], item["category"]
            require(category in FIELDS, key)
            require(re.fullmatch(r"[a-z][a-z0-9.-]+", key) and key.startswith(category + "."), key)
            require(key not in ids, "duplicate ID: " + key)
            ids.add(key)
            require(item["priority"] in manifest["priorities"], key + ": priority")
            dirs = item["directions"]
            require(bool(dirs) and len(dirs) == len(set(dirs)) and set(dirs) <= DIRECTIONS, key + ": directions")
            for field in FIELDS[category]:
                require(isinstance(item.get(field), str) and item[field].strip(), key + ": " + field)
            if category in {"vocabulary", "collocation"}:
                term = (category, item["term"].casefold().strip())
                require(term not in terms, "duplicate term: " + str(term))
                terms.add(term)
            counts[category] += 1
        require(counts == Counter(spec["counts"]), spec["path"] + ": count mismatch")
        totals.update(counts)
    require(len(ids) == manifest["total"] == sum(totals.values()), "total mismatch")
    require(set(totals) == set(FIELDS), "category mismatch")
    print(f"OK: {len(ids)} unique IDs; {dict(totals)}")

if __name__ == "__main__":
    main()
