#!/usr/bin/env python3
"""Check migration/PARITY.md and report progress.

Usage: parity.py PARITY.md [--gate plan|cutover]
Exit code 1 means the table breaks a rule or the gate isn't met; 2 means it can't be read.
"""
import argparse
import re
import sys
from collections import Counter
from pathlib import Path

COLUMNS = ["id", "module", "behaviour", "source", "fate", "status", "evidence"]
FATES = {"?", "keep", "change", "cut", "defer"}
STATUSES = {"todo", "ported", "verified"}


def parse(text):
    """Return (line number, row) pairs for tables with the expected header, and problems."""
    rows, problems, in_table = [], [], False
    for number, line in enumerate(text.splitlines(), 1):
        if not line.strip().startswith("|"):
            in_table = False
            continue
        cells = [c.strip().replace(r"\|", "|") for c in re.split(r"(?<!\\)\|", line.strip())[1:-1]]
        if [c.lower() for c in cells] == COLUMNS:
            in_table = True
        elif in_table and not all(re.fullmatch(r":?-+:?", c) for c in cells):
            if len(cells) == len(COLUMNS):
                rows.append((number, dict(zip(COLUMNS, cells))))
            else:
                problems.append(f"line {number}: expected {len(COLUMNS)} columns, found {len(cells)}")
    return rows, problems


def check(rows, gate):
    problems, seen = [], set()
    for number, row in rows:
        fate, status, evidence = row["fate"].lower(), row["status"].lower(), row["evidence"]
        where = f"line {number} ({row['id'] or 'no id'})"
        if not row["id"] or row["id"] in seen:
            problems.append(f"{where}: id is missing or repeated")
        seen.add(row["id"])
        if fate not in FATES:
            problems.append(f"{where}: unknown fate '{row['fate']}'")
        if status not in STATUSES:
            problems.append(f"{where}: unknown status '{row['status']}'")
        check_note = re.sub(r"approved:.*", "", evidence, flags=re.I).strip(" -;")
        if status == "verified" and not check_note:
            problems.append(f"{where}: verified without evidence of a check")
        if fate in {"change", "cut", "defer"} and not re.search(r"approved:\s*\S", evidence, re.I):
            problems.append(f"{where}: '{fate}' needs 'approved: <who>, <date>' from the user")
        if gate and fate == "?":
            problems.append(f"{where}: fate not decided")
        if gate == "cutover" and fate in {"keep", "change"} and status != "verified":
            problems.append(f"{where}: still '{status}'")
    return problems


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("file", type=Path)
    parser.add_argument("--gate", choices=["plan", "cutover"])
    args = parser.parse_args()
    try:
        rows, problems = parse(args.file.read_text(encoding="utf-8"))
    except OSError as error:
        print(f"cannot read {args.file}: {error}", file=sys.stderr)
        return 2
    if not rows:
        print(f"no rows found; expected a table with the header: {' | '.join(COLUMNS)}", file=sys.stderr)
        return 2

    problems += check(rows, args.gate)
    in_scope = [row for _, row in rows if row["fate"].lower() in {"?", "keep", "change"}]
    totals = Counter(row["module"] for row in in_scope)
    verified = Counter(row["module"] for row in in_scope if row["status"].lower() == "verified")
    fates = Counter(row["fate"].lower() for _, row in rows)
    print(f"{sum(verified.values())} of {len(in_scope)} in-scope behaviours verified")
    print("fates: " + ", ".join(f"{fate} {count}" for fate, count in sorted(fates.items())))
    for module, total in sorted(totals.items()):
        print(f"  {module}: {verified[module]}/{total}")
    for problem in problems:
        print(f"PROBLEM {problem}")
    if args.gate:
        print(f"gate '{args.gate}': {'NOT met' if problems else 'met'}")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
