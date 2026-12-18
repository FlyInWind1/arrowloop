#!/usr/bin/env python3
"""Checks every translation key the app asks for against the English tables.

It reports keys that do not exist (a key assembled at runtime or renamed on the
web side gets past the compiler) and sentences with a placeholder that are asked
for without one, which would render a literal `{count}`.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
MOBILE = HERE.parent
TABLE = MOBILE.parent / "web" / "src" / "lib" / "i18n.data.ts"
# The sentences only the phone draws.
PHONE_TABLE = MOBILE / "src" / "phoneText.ts"

# `t("key")` or `t("key", { a: 1 })`, plus the `t(cond ? "a" : "b")` shape the
# screens use for a side. The trailing group tells the two apart.
CALL = re.compile(r"""\bt\(\s*(?P<args>(?:[^()]|\([^()]*\))*)\)""")
KEY = re.compile(r"""["']([a-z][a-zA-Z0-9_]*(?:\.[a-zA-Z0-9_]+)+)["']""")
PLACEHOLDER = re.compile(r"\{([a-zA-Z0-9_]+)\}")


def english(table: Path) -> dict[str, str]:
    """An English table, values joined even where they wrap over lines."""
    text = table.read_text(encoding="utf-8")
    start = text.index("export const en = {")
    # The table ends at the first line that is a closing brace on its own.
    end = text.index("\n}", start)
    # Without the trailing newline the lookahead finds nothing after the last
    # key and drops it.
    body = text[start:end] + "\n"
    out: dict[str, str] = {}
    # A value may run over several lines; the key always starts one.
    for chunk in re.finditer(
        r"^  '(?P<key>[^']+)':\s*(?P<value>.*?),?\n(?=  '|\s*//|\Z)",
        body,
        re.M | re.S,
    ):
        out[chunk.group("key")] = chunk.group("value")
    return out


def main() -> int:
    table = english(TABLE)
    if len(table) < 100:
        print(f"check_keys: read only {len(table)} keys from {TABLE}, the parser is wrong")
        return 2
    table.update(english(PHONE_TABLE))

    problems: list[str] = []
    for path in sorted(MOBILE.joinpath("src").rglob("*.ts*")):
        source = path.read_text(encoding="utf-8")
        for call in CALL.finditer(source):
            args = call.group("args")
            keys = KEY.findall(args)
            if not keys:
                continue
            line = source.count("\n", 0, call.start()) + 1
            where = f"{path.relative_to(MOBILE)}:{line}"
            # Checked per key: in `t(a, { x: t(b) })` only the outer key was
            # handed placeholders.
            spans = [m.span() for m in KEY.finditer(args)]
            for index, key in enumerate(keys):
                after = spans[index][1]
                upto = spans[index + 1][0] if index + 1 < len(spans) else len(args)
                passed = "{" in args[after:upto]
                value = table.get(key)
                if value is None:
                    problems.append(f"{where}: no such key {key!r}")
                    continue
                wants = set(PLACEHOLDER.findall(value))
                if wants and not passed:
                    problems.append(
                        f"{where}: {key!r} needs {sorted(wants)} and was asked for with none"
                    )

    for problem in problems:
        print(problem)
    print(f"check_keys: {len(problems)} problem(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
