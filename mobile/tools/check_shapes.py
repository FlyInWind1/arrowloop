#!/usr/bin/env python3
"""Checks the response shapes declared in src/api.ts against a live engine.

TypeScript trusts the declarations, so a field the engine calls `reason` and
the app calls `error` compiles and renders an empty string. Run it against a
live engine:

    python mobile/tools/check_shapes.py http://127.0.0.1:8422

It reports fields the app declares and the engine never sends. Extra fields
from the engine are normal.
"""

from __future__ import annotations

import json
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

API = Path(__file__).resolve().parent.parent / "src" / "api.ts"

# Which interface describes which endpoint, and how to reach the object. A
# `[]` means the answer is a list and the shape describes one element; a
# name after it means the objects are under that key.
CHECKS = [
    ("Job", "/api/jobs", ["[]"]),
    # Several runs, so a successful and a failed one are both in view.
    ("Run", "/api/history?limit=10", ["[]"]),
    ("Entry", "/api/history/1/entries", ["[]"]),
    ("Plan", "/api/jobs/{job}/plan", []),
    ("Action", "/api/jobs/{job}/plan", ["actions", "[]"]),
    ("Reason", "/api/jobs/{job}/plan", ["actions", "[]", "reason"]),
    ("Storage", "/api/remotes", []),
    ("Remote", "/api/remotes", ["remotes", "[]"]),
    ("Provider", "/api/remotes", ["providers", "[]"]),
    ("Backend", "/api/remotes", ["backends", "[]"]),
    ("Bin", "/api/jobs/{job}/trash/left", []),
    ("TrashItem", "/api/jobs/{job}/trash/left", ["entries", "[]"]),
    # A target answering `supported: false` rightly sends none of the numbers.
    ("Usage", "/api/remotes/{remote}/about", [], ("supported", True)),
    ("ConnectInfo", "/api/connect", []),
    ("RelayConfig", "/api/relay/config", []),
    ("OtherInstance", "/api/instances", ["[]"]),
]

# Shapes that fail the check when they cannot be reached. They only exist when
# the sides differ and the bin holds something, and an engine without that has
# not checked them.
REQUIRED = {"Action", "Reason", "TrashItem"}

# Optional fields the engine leaves out until something calls for them. A
# healthy history has no failed run, so `Run.Failure` is rightly absent from
# every object, and the check must not read that as a field the engine lacks.
SOMETIMES = {
    # The check's jobs all have a trash, so NoTrash never comes up, and
    # nobody stops one of their runs, so no run says why it stopped either.
    "Run": {"Failure", "NoTrash", "Stopped", "StopReason"},
    # Only a job whose drive or folder is gone carries since when, only a
    # one-way job told to wait for older files carries the age, and only one
    # whose shared include lists are empty says it takes nothing. A job is due
    # for its first check of files after a day.
    "Job": {"away", "minAgeDays", "includesNothing", "check"},
    # An instance that answered has jobs and no error. Only one that is away
    # carries lastSeen, and an address only where its announce named one.
    "OtherInstance": {"address", "jobs", "lastSeen", "error"},
    # Only a skip carries its reason's code and values, and the check's runs
    # skip nothing.
    "Entry": {"Code", "Vars"},
    # Only an own relay with a daily limit reports what it carried, only a
    # member on the relay another instance serves names that instance, only a
    # relay another member passed on names where it came from, and the check's
    # engine has no relay.
    "RelayConfig": {"usage", "follows", "from"},
    # Only a move names the side it renames on, only a conflict in a job that
    # lets the newer version win carries its answer, and the check's plan
    # moves nothing and has no conflict.
    "Action": {"side", "resolve"},
}

# Every entry is (interface, path, into) with an optional fourth element: a
# (key, value) the answer must carry for the check to mean anything.
CHECKS = [check if len(check) == 4 else (*check, None) for check in CHECKS]


def declared(source: str, name: str) -> tuple[set[str], set[str]] | None:
    """Returns the required and optional fields one interface declares.

    A required field has to be in every object, an optional one in at least
    one: `Action.right` is legitimately absent when only the left has the file.
    """
    match = re.search(
        rf"^export interface {re.escape(name)} \{{(.*?)^\}}", source, re.M | re.S
    )
    if not match:
        return None
    body = match.group(1)
    # An index signature leaves the shape open, so there is nothing to check.
    if re.search(r"^\s*\[key: string\]", body, re.M):
        return set(), set()
    need, maybe = set(), set()
    for field in re.finditer(r"^\s{2}(\w+)(\??):", body, re.M):
        (maybe if field.group(2) else need).add(field.group(1))
    return need, maybe


def dig(value, path: list[str]) -> list[dict]:
    """Every object the path reaches, which is more than one wherever it
    crosses a list. Empty when the path runs out of data."""
    here = [value]
    for step in path:
        out = []
        for item in here:
            if step == "[]":
                if isinstance(item, list):
                    out.extend(item)
            elif isinstance(item, dict) and step in item:
                out.append(item[step])
        here = out
        if not here:
            return []
    return [item for item in here if isinstance(item, dict)]


def get(origin: str, path: str):
    with urllib.request.urlopen(origin + path, timeout=10) as answer:
        return json.loads(answer.read() or "null")


def main() -> int:
    origin = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8422").rstrip("/")
    source = API.read_text(encoding="utf-8")

    try:
        jobs = get(origin, "/api/jobs")
        storage = get(origin, "/api/remotes")
    except (urllib.error.URLError, OSError) as trouble:
        print(f"check_shapes: no engine at {origin}: {trouble}")
        return 2
    if not jobs:
        print("check_shapes: the engine has no job configured, so most shapes")
        print("cannot be asked for. Point it at a config with one.")
        return 2

    # Names go into the path as one segment each, spaces and slashes included.
    job = urllib.parse.quote(jobs[0]["name"], safe="")
    remotes = storage.get("remotes") or []
    remote = urllib.parse.quote(remotes[0]["name"], safe="") if remotes else None

    problems: list[str] = []
    unchecked: list[str] = []
    for name, path, into, only in CHECKS:
        if "{remote}" in path and remote is None:
            unchecked.append(f"{name}: no target configured")
            continue
        shape = declared(source, name)
        if shape is None:
            problems.append(f"{name}: no such interface in api.ts")
            continue
        need, maybe = shape
        if not need and not maybe:
            continue
        try:
            answer = get(origin, path.format(job=job, remote=remote))
        except urllib.error.HTTPError as trouble:
            unchecked.append(f"{name}: {path} answered {trouble.code}")
            continue
        found = dig(answer, into)
        if not found:
            unchecked.append(f"{name}: nothing at {path} to look at")
            continue
        if only is not None and found[0].get(only[0]) != only[1]:
            unchecked.append(f"{name}: {only[0]} is not {only[1]} here")
            continue

        ever = set().union(*(set(item) for item in found))
        missing = sorted(
            [field for field in need if field not in found[0]]
            + [
                field
                for field in maybe
                if field not in ever and field not in SOMETIMES.get(name, ())
            ]
        )
        if missing:
            problems.append(
                f"{name}: declares {missing} and the engine sent {sorted(ever)}"
            )

    for line in unchecked:
        print(f"not checked: {line}")
    for line in problems:
        print(line)

    blind = sorted(name for name in REQUIRED if any(line.startswith(name + ":") for line in unchecked))
    if blind:
        print(f"check_shapes: {blind} could not be checked at all")
        print("Give the engine two sides that disagree and a bin with something in it.")
    print(f"check_shapes: {len(problems)} problem(s), {len(unchecked)} not checked")
    return 1 if problems or blind else 0


if __name__ == "__main__":
    sys.exit(main())
