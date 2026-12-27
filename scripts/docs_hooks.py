"""MkDocs hooks: the light twin of every picture, and a stub for every page that moved."""
import json
import re
from pathlib import Path

PICTURE = re.compile(r"!\[([^\]]*)\]\(([^)\s]*assets/screenshots/[\w-]+)\.webp\)")
STUB = """<!doctype html><html lang="en"><head><meta charset="utf-8"><title>ArrowLoop</title>
<link rel="canonical" href="{base}{to}"><meta name="robots" content="noindex">
<noscript><meta http-equiv="refresh" content="0; url={base}{to}"></noscript>
<script src="{base}assets/moved.js"></script></head><body><a href="{base}{to}">This page has moved.</a></body></html>
"""


def on_page_markdown(markdown, **_):
    return PICTURE.sub(r"![\1](\2.webp#only-dark)![\1](\2-light.webp#only-light)", markdown)


def on_post_build(config, **_):
    site = Path(config["site_dir"])
    moved = json.loads((site / "assets" / "moved.js").read_text("utf-8").split("=", 1)[1].split(";\n", 1)[0])
    for page, anchors in moved.items():
        stub = site / page / "index.html"
        if not stub.exists():
            stub.parent.mkdir(parents=True)
            stub.write_text(STUB.format(base="../" * page.count("/"), to=anchors[""]), "utf-8")
