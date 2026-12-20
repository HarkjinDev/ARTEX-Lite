#!/usr/bin/env python3
"""Offline MITRE ATT&CK Enterprise & MITRE ATLAS lookup and ID verification helper.

Zero external dependencies (Python 3 stdlib only). Designed so agents can search
and deterministically verify MITRE IDs without loading full JSON datasets into
the LLM context window.
"""

import argparse
import json
import os
import sys

DATA_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data")


def load_json(name):
    with open(os.path.join(DATA_DIR, name), "r", encoding="utf-8") as f:
        return json.load(f)


def load_datasets(framework):
    datasets = []
    if framework in ("all", "enterprise"):
        datasets.append(("enterprise", load_json("enterprise.json")))
    if framework in ("all", "atlas"):
        datasets.append(("atlas", load_json("atlas.json")))
    return datasets


def cmd_search(query, framework, limit):
    terms = [t.lower() for t in query.split() if t.strip()]
    if not terms:
        print(json.dumps({"error": "empty query"}))
        return 1

    results = []
    for fw_key, ds in load_datasets(framework):
        mit_map = {m["id"]: m["name"] for m in ds.get("mitigations", [])}
        for tech in ds.get("techniques", []):
            haystack = " ".join([
                tech.get("id", ""),
                tech.get("name", ""),
                " ".join(tech.get("tactics", [])),
                tech.get("summary", ""),
            ]).lower()
            score = 0
            for t in terms:
                if t == tech.get("id", "").lower():
                    score += 10
                elif t in tech.get("name", "").lower():
                    score += 4
                elif t in haystack:
                    score += 1
            if score > 0:
                item = {
                    "framework": ds["framework"],
                    "id": tech["id"],
                    "name": tech["name"],
                    "tactics": tech.get("tactics", []),
                    "is_subtechnique": tech.get("is_subtechnique", False),
                    "summary": tech.get("summary", ""),
                    "_score": score,
                }
                if tech.get("parent_id"):
                    item["parent_id"] = tech["parent_id"]
                if tech.get("attack_ref"):
                    item["attack_ref"] = tech["attack_ref"]
                if tech.get("mitigations"):
                    item["mitigations"] = [
                        {"id": mid, "name": mit_map.get(mid, mid)}
                        for mid in tech["mitigations"]
                    ]
                results.append(item)

    results.sort(key=lambda x: (-x["_score"], not x["is_subtechnique"], x["id"]))
    trimmed = []
    for r in results[:limit]:
        r.pop("_score", None)
        trimmed.append(r)

    print(json.dumps({"query": query, "framework": framework, "matches": trimmed}, ensure_ascii=False, indent=2))
    return 0


def cmd_verify(ids):
    index = {}
    for _, ds in load_datasets("all"):
        mit_map = {m["id"]: m["name"] for m in ds.get("mitigations", [])}
        for tech in ds.get("techniques", []):
            entry = {
                "framework": ds["framework"],
                "version": ds["version"],
                "id": tech["id"],
                "name": tech["name"],
                "tactics": tech.get("tactics", []),
                "is_subtechnique": tech.get("is_subtechnique", False),
            }
            if tech.get("parent_id"):
                entry["parent_id"] = tech["parent_id"]
            if tech.get("mitigations"):
                entry["mitigations"] = [
                    {"id": mid, "name": mit_map.get(mid, mid)}
                    for mid in tech["mitigations"]
                ]
            index[tech["id"].upper()] = entry

    valid = []
    invalid = []
    for raw_id in ids:
        key = raw_id.strip().upper()
        if key in index:
            valid.append(index[key])
        else:
            invalid.append(raw_id)

    print(json.dumps({"valid": valid, "invalid": invalid}, ensure_ascii=False, indent=2))
    return 0 if not invalid else 2


def main():
    p = argparse.ArgumentParser(description="Offline MITRE ATT&CK & ATLAS lookup/verification")
    p.add_argument("--search", help="Keyword search query")
    p.add_argument("--framework", choices=["all", "enterprise", "atlas"], default="all")
    p.add_argument("--limit", type=int, default=8)
    p.add_argument("--verify", nargs="+", help="Verify one or more MITRE IDs (e.g. T1078 AML.T0051)")
    p.add_argument("--version", action="store_true", help="Show bundled MITRE dataset versions")
    args = p.parse_args()

    if args.version:
        print(json.dumps(load_json("version.json"), ensure_ascii=False, indent=2))
        return 0
    if args.verify:
        return cmd_verify(args.verify)
    if args.search:
        return cmd_search(args.search, args.framework, args.limit)
    p.print_help()
    return 1


if __name__ == "__main__":
    sys.exit(main())
