"""Takes the pictures of the manual from a running ArrowLoop, in dark and light, into docs/assets/screenshots/.

The instance needs made-up data: a few jobs, three targets, one open conflict and something in the trash.

Run: uv run --no-project --with playwright --with pillow python scripts/docs_screenshots.py URL en|de [name ...]
"""
import io
import json
import math
import re
import sys
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

OUT = Path(__file__).resolve().parent.parent / "docs" / "assets" / "screenshots"
WIDTH, HEIGHT, SCALE = 1280, 1000, 2
GERMAN = {
    "More": "Mehr",
    "Edit": "Bearbeiten",
    "Jobs": "Aufträge",
    "What happens": "Was passiert",
    "When": "Wann",
    "Which files": "Welche Dateien",
    "Deleted files": "Gelöschtes",
    "Transfer": "Übertragung",
    "Preview": "Vorschau",
    "Show what would happen": "Zeigen, was passieren würde",
    "Run 5 of 5": "5 von 5 ausführen",
    "Turn Recipes/Gingerbread.md around": "Recipes/Gingerbread.md umdrehen",
    "Include Letters/Moving checklist.md": "Letters/Moving checklist.md einbeziehen",
    "Today, 01:00 PM": "Heute, 13:00 Uhr",
    "Your targets": "Deine Ziele",
    "Add a target": "Ziel hinzufügen",
    "Drives": "Datenträger",
    "Automatic backups": "Automatische Sicherungen",
    "Appearance": "Erscheinungsbild",
    "Notifications": "Benachrichtigungen",
    "Add a channel": "Kanal hinzufügen",
    "Shared lists": "Gemeinsame Listen",
    "Automatic runs": "Automatische Läufe",
    "Anomalies": "Anomalien",
    "Sign-in": "Anmeldung",
    "Set up a VPN": "VPN einrichten",
    "Show phrase": "Phrase zeigen",
    "Help": "Hilfe",
    "/Folder1/\n/Folder2/\n/.folder3/": "/Ordner1/\n/Ordner2/\n/.ordner3/",
    "Backup disk": "Sicherungsplatte",
    "Travel stick": "Reisestick",
    "one two three four five six seven eight nine ten eleven twelve":
        "eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf",
}


def say(text):
    return GERMAN.get(text, text) if LANG == "de" else text


def visit(page, path, height=HEIGHT):
    page.set_viewport_size({"width": WIDTH, "height": height})
    page.goto(URL + path)
    page.wait_for_load_state("networkidle")
    page.wait_for_timeout(900)
    page.evaluate("scrollTo(0, 0)")


def answer(page, path, change):
    """Lets the page read a changed answer, for a state the demo instance is not in."""

    def handle(route):
        if route.request.method == "GET" or path.endswith("reveal"):
            route.fulfill(json=change(None if path.endswith("reveal") else route.fetch().json()))
        else:
            route.continue_()

    page.route(f"**/api/{path}", handle)


def press(page, name, nth=0, exact=True):
    page.get_by_role("button", name=say(name), exact=exact).nth(nth).click()
    page.wait_for_timeout(700)


def box(page, selector):
    return page.locator(selector).last.bounding_box()


def main_area(page, bottom=None):
    b = page.evaluate(
        """() => { const m = document.querySelector('main'); const r = m.getBoundingClientRect();
        const low = Math.max(...[...m.querySelectorAll('*')].filter((e) => e.offsetHeight && e.offsetHeight < innerHeight * 0.98)
          .map((e) => e.getBoundingClientRect().bottom));
        const high = Math.max(0, Math.min(r.y, ...[...m.querySelectorAll('.glim-badge')].map((e) => e.getBoundingClientRect().top - 8)));
        return { x: r.x, y: high, width: r.width, height: Math.min(low, innerHeight) - high }; }"""
    )
    if bottom:
        b["height"] = min(b["height"], bottom - b["y"])
    return b


def dialog(page):
    page.add_style_tag(content="#root { visibility: hidden }")
    b = box(page, "[role=dialog]")
    top = page.evaluate(
        "() => Math.min(...[...document.querySelectorAll('[role=dialog] .glim-badge')].map((e) => e.getBoundingClientRect().top))"
    )
    y = min(b["y"], top)
    return {**b, "y": y, "height": b["y"] + b["height"] - y}


def menu(page, item):
    page.get_by_role("menuitem", name=say(item), exact=True).click()
    page.wait_for_timeout(900)


def job_window(tab=None):
    def take(page):
        visit(page, "/jobs/Photos")
        press(page, "More")
        menu(page, "Edit")
        if tab:
            page.get_by_role("tab", name=say(tab)).click()
            page.wait_for_timeout(700)
        if tab == "Which files":
            page.locator("[role=dialog] textarea").first.fill(say("/Folder1/\n/Folder2/\n/.folder3/"))
        return dialog(page)

    return take


def plain(path, bottom=None, height=900, **answers):
    def take(page):
        for name, change in answers.items():
            answer(page, name, change)
        visit(page, path, height)
        return main_area(page, bottom)

    return take


def card(path, badge):
    """One card of a page, found by the word on its badge."""

    def take(page):
        visit(page, path)
        return card_at(page, badge)

    return take


def card_at(page, badge):
    found = page.locator(".glim-notch-card").filter(has=page.locator(".glim-badge", has_text=re.compile(f"^{say(badge)}", re.I))).first
    found.scroll_into_view_if_needed()
    page.wait_for_timeout(500)
    b = found.bounding_box()
    return {"x": b["x"], "y": b["y"] - 10, "width": b["width"], "height": b["height"] + 10}


def opened(path, *steps):
    """The window that is open after the named buttons were pressed."""

    def take(page):
        visit(page, path)
        for step in steps:
            page.get_by_role("button", name=say(step)).last.click()
            page.wait_for_timeout(800)
        return dialog(page)

    return take


def job_menu(page):
    visit(page, "/jobs")
    press(page, "More")
    b = page.locator("[role=menu]").bounding_box()
    m = main_area(page)
    return {"x": m["x"], "y": 0, "width": m["width"], "height": b["y"] + b["height"] + 20}


def group_menu(page):
    visit(page, "/jobs", 900)
    page.locator(".glim-list-group-head").get_by_role("button", name=say("More"), exact=True).first.click()
    page.wait_for_timeout(700)
    return main_area(page)


def welcome(page):
    answer(page, "jobs", lambda _: [])
    answer(page, "remotes", lambda got: {**got, "remotes": []})
    visit(page, "/welcome", 820)
    return main_area(page)


def drives(page):
    volumes = [
        {"id": "a", "label": say("Backup disk"), "mount": "E:\\", "attached": True, "lastSeen": None, "path": ""},
        {"id": "b", "label": say("Travel stick"), "mount": "", "attached": False, "lastSeen": "2026-12-20T17:40:00Z", "path": ""},
    ]
    answer(page, "volumes", lambda _: {"volumes": volumes, "registering": True, "letters": True})
    return card("/settings/targets", "Drives")(page)


def words(page):
    made_up = say("one two three four five six seven eight nine ten eleven twelve")
    answer(page, "connect/reveal", lambda _: {"phrase": made_up, "code": made_up})
    visit(page, "/settings/pairing")
    press(page, "Show phrase")
    page.wait_for_timeout(900)
    return dialog(page)


def instances(page):
    visit(page, "/settings/instances")
    page.locator("main").get_by_role("button", name=say("Jobs"), exact=True).last.click()
    page.wait_for_timeout(900)
    return main_area(page)


def remote_job(page):
    instances(page)
    page.get_by_text("Photos", exact=True).last.click()
    page.wait_for_timeout(1500)
    return main_area(page)


def alone(group):
    return {**group, "active": False, "connected": False, "members": [], "awaiting": False, "memberSeen": False}


def findings(_):
    seen = {"since": "2026-12-27T09:12:00Z", "seen": "2026-12-27T11:30:00Z"}
    return {
        "closed": [],
        "open": [
            {"id": "1", "job": "Projects", "kind": "delete", "severity": "critical", "held": True,
             "count": 212, "known": 260, "limit": 50, "open": True, **seen},
            {"id": "2", "job": "Music", "kind": "overdue", "severity": "info", "held": False, "count": 3, "open": True, **seen},
        ],
    }


def preview(turned=False):
    def take(page):
        visit(page, "/jobs/Documents")
        press(page, "Show what would happen")
        page.get_by_role("button", name=say("Run 5 of 5")).wait_for()
        page.wait_for_timeout(1200)
        if turned:
            page.get_by_label(say("Turn Recipes/Gingerbread.md around")).click()
            page.get_by_label(say("Include Letters/Moving checklist.md")).click()
            page.wait_for_timeout(900)
        found = page.locator(".glim-notch-card").filter(has=page.locator(".glim-badge", has_text=say("Preview"))).first
        found.evaluate("(e) => e.scrollIntoView({ block: 'start' })")
        page.wait_for_timeout(700)
        b = found.bounding_box()
        return {"x": b["x"], "y": max(0, b["y"] - 10), "width": b["width"], "height": b["height"] + 10}

    return take


def run_details(page):
    visit(page, "/jobs/Documents")
    page.get_by_text(say("Today, 01:00 PM"), exact=True).first.click()
    page.wait_for_timeout(1200)
    return dialog(page)


SHOTS = {
    "overview": plain("/dashboard", height=980),
    "jobs": plain("/jobs"),
    "job-menu": job_menu,
    "group-menu": group_menu,
    "job-page": plain("/jobs/Documents", 620, 1000),
    "job-window": job_window(),
    "tab-what": job_window("What happens"),
    "tab-when": job_window("When"),
    "tab-files": job_window("Which files"),
    "tab-deleted": job_window("Deleted files"),
    "tab-transfer": job_window("Transfer"),
    "preview": preview(),
    "preview-turned": preview(turned=True),
    "run-details": run_details,
    "conflicts": plain("/conflicts"),
    "trash": plain("/trash"),
    "history": plain("/history"),
    "anomalies": plain("/anomalies", anomalies=findings),
    "targets": card("/settings/targets", "Your targets"),
    "target-kinds": card("/settings/targets", "Add a target"),
    "target-form": opened("/settings/targets", "Server", "SFTP"),
    "backup": card("/settings/general", "Automatic backups"),
    "look": card("/settings/look", "Appearance"),
    "notifications": card("/settings/notifications", "Notifications"),
    "notification-form": opened("/settings/notifications", "Add a channel", "ntfy"),
    "shared-lists": card("/settings/sync", "Shared lists"),
    "sync-settings": card("/settings/sync", "Automatic runs"),
    "safety-settings": card("/settings/safety", "Anomalies"),
    "security": card("/settings/security", "Sign-in"),
    "vpn": opened("/settings/integrations", "Set up a VPN"),
    "pairing": plain("/settings/pairing", None, 1000, connect=alone),
    "pairing-words": words,
    "instances": instances,
    "info": card("/settings/info", "Help"),
    "remote-job": remote_job,
    "drives": drives,
    "welcome": welcome,
}


def clip(b):
    x, y = math.ceil(max(0, b["x"])), math.ceil(max(0, b["y"]))
    right, bottom = min(WIDTH, b["x"] + b["width"]), min(HEIGHT, b["y"] + b["height"])
    return {"x": x, "y": y, "width": math.floor(right) - x, "height": math.floor(bottom) - y}


def shoot(browser, names, scheme):
    context = browser.new_context(
        viewport={"width": WIDTH, "height": HEIGHT},
        device_scale_factor=SCALE,
        color_scheme=scheme,
        reduced_motion="reduce",
        locale={"en": "en-US", "de": "de-DE"}[LANG],
        timezone_id="Europe/Berlin",
    )
    page = context.new_page()
    page.add_init_script(INIT)
    for name in names:
        page.unroute_all()
        try:
            area = SHOTS[name](page)
            page.mouse.move(2, HEIGHT - 2)
            page.wait_for_timeout(400)
            raw = page.screenshot(clip=clip(area))
        except Exception as err:
            print("FAILED", name, scheme, str(err).splitlines()[0])
            continue
        suffix = ("" if scheme == "dark" else "-light") + ("" if LANG == "en" else f".{LANG}")
        picture = Image.open(io.BytesIO(raw)).convert("RGB")
        picture.save(OUT / f"{name}{suffix}.webp", quality=86, method=6)
        print(name, scheme, picture.size)
    context.close()


SCHEMES = ("dark", "light")
INIT = """localStorage.setItem('arrowloop.whatsNew', %s)
localStorage.setItem('glim-notice-paired-files', '1')""" % json.dumps(json.dumps({"version": "99.0.0", "seen": []}))

if __name__ == "__main__":
    URL = sys.argv[1].rstrip("/")
    OUT.mkdir(parents=True, exist_ok=True)
    LANG = sys.argv[2]
    wanted = sys.argv[3:] or list(SHOTS)
    with sync_playwright() as p:
        firefox = p.firefox.launch()
        for scheme in SCHEMES:
            shoot(firefox, wanted, scheme)
        firefox.close()
