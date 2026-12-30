import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { DRAWINGS } from "./drawings.ts";
import {
  ART_MOTION,
  artPalette,
  deepenOklab,
  DRIFT,
  IDLE_ROUNDS,
  idleOf,
  layerOf,
  mixOklab,
  ORBIT_RADIUS,
  partXml,
  PICTURE_HEIGHT,
  popDelay,
  SIGN_IN_PICTURE_HEIGHT,
  type ArtPalette,
} from "./drawing.ts";

const css = readFileSync(createRequire(import.meta.url).resolve("@glimstone/core/tokens.css"), "utf8");

const THEME = {
  scheme: "dark" as const,
  oled: false,
  accent: "#FCC419",
  accentInk: "#8A6400",
  surface3: "#3A3833",
  background: "#151412",
  textMuted: "#8F8A80",
  text: "#F2EFE8",
  okSolid: "#2F9E5A",
};

/** The declarations of the first rule whose selector is exactly `selector` and that names `dial`. */
function rule(selector: string, dial = ""): string {
  for (let at = css.indexOf(`${selector} {`); at >= 0; at = css.indexOf(`${selector} {`, at + 1)) {
    const block = css.slice(at, css.indexOf("}", at));
    if (block.includes(dial)) return block;
  }
  assert.fail(`tokens.css has no rule ${selector} with ${dial}`);
}

function ms(block: string, dial: string): number {
  const v = new RegExp(`${dial}: ([\\d.]+)(ms|s)`).exec(block)!;
  return Number(v[1]) * (v[2] === "s" ? 1000 : 1);
}

function num(block: string, dial: string): number {
  return Number(new RegExp(`${dial}: (-?[\\d.]+)`).exec(block)![1]);
}

test("the picture palette mixes the colours as GlimStone's .glim-art rule does", () => {
  const art = rule(".glim-art");
  assert.match(art, /--art-accent: light-dark\(var\(--accent\), color-mix\(in oklab, var\(--accent\), var\(--accent-ink\)\)\);/);
  assert.match(
    art,
    /--art-accent-shade: light-dark\(color-mix\(in oklab, var\(--accent\), oklab\(from var\(--accent-ink\) calc\(l \* 0\.8\) a b\)\), color-mix\(in oklab, var\(--art-accent\) 76%, black\)\);/,
  );
  assert.match(art, /--art-stone: light-dark\(color-mix\(in oklab, var\(--stone-surface3\) 72%, var\(--stone-text\)\), var\(--stone-surface3\)\);/);
  assert.match(
    art,
    /--art-stone-shade: light-dark\(color-mix\(in oklab, var\(--art-stone\) 55%, var\(--art-deep\)\), color-mix\(in oklab, var\(--art-stone\) 75%, var\(--art-deep\)\)\);/,
  );
  assert.match(rule("[data-oled] .glim-art"), /--art-stone-shade: color-mix\(in oklab, var\(--art-stone\) 55%, var\(--art-deep\)\);/);
  assert.match(art, /--art-deep: light-dark\(color-mix\(in oklab, var\(--stone-ground\) 88%, var\(--stone-text\)\), var\(--stone-ground\)\);/);
  assert.match(art, /--art-detail: var\(--stone-text-muted\);/);
  assert.match(art, /--art-cut: var\(--stone-text\);/);
  assert.match(art, /--art-ok-shade: color-mix\(in oklab, var\(--status-ok-solid\) 78%, black\);/);

  const p = artPalette(THEME);
  assert.equal(p.accent, mixOklab(THEME.accent, 0.5, THEME.accentInk));
  assert.equal(p["accent-shade"], mixOklab(p.accent, 0.76, "#000000"));
  const light = artPalette({ ...THEME, scheme: "light", accentInk: "#6B4E00" });
  assert.equal(light.accent, THEME.accent);
  assert.equal(light["accent-shade"], mixOklab(THEME.accent, 0.5, deepenOklab("#6B4E00", 0.8)));
  assert.equal(p["stone-shade"], mixOklab(THEME.surface3, 0.75, THEME.background));
  assert.equal(p.stone, THEME.surface3);
  assert.equal(light.stone, mixOklab(THEME.surface3, 0.72, THEME.text));
  assert.equal(light.deep, mixOklab(THEME.background, 0.88, THEME.text));
  assert.equal(light["stone-shade"], mixOklab(light.stone, 0.55, light.deep));
  assert.equal(artPalette({ ...THEME, oled: true })["stone-shade"], mixOklab(THEME.surface3, 0.55, THEME.background));
  assert.equal(p.deep, THEME.background);
  assert.equal(p.detail, THEME.textMuted);
});

test("an oklab mix keeps its ends and lands between them", () => {
  assert.equal(mixOklab("#FCC419", 1, "#000000"), "#FCC419");
  assert.equal(mixOklab("#FCC419", 0, "#000000"), "#000000");
  const half = mixOklab("#FFFFFF", 0.5, "#000000");
  assert.ok(half > "#000000" && half < "#FFFFFF");
});

test("every part of every picture is painted, with no class left for a stylesheet the phone lacks", () => {
  const p = artPalette(THEME);
  for (const [kind, d] of Object.entries(DRAWINGS)) {
    const parts = [d.body, d.detail, d.add?.markup, d.mark?.markup, ...d.motes.map((m) => m.markup)].filter((x): x is string => !!x);
    for (const markup of parts) {
      const xml = partXml(markup, p);
      assert.doesNotMatch(xml, /class=/, `${kind} keeps a class`);
      assert.match(xml, /^<svg [^>]*viewBox="0 0 200 150">/);
    }
  }
});

test("every colour the pictures use comes from the palette", () => {
  const roles = new Set<string>();
  for (const d of Object.values(DRAWINGS)) {
    const all = [d.body, d.detail, d.add?.markup, d.mark?.markup, ...d.motes.map((m) => m.markup)].join("");
    for (const m of all.matchAll(/class="glim-art-(?:fill|stroke)-([a-z-]+)"/g)) roles.add(m[1]!);
  }
  const p: ArtPalette = artPalette(THEME);
  for (const role of roles) assert.ok(role in p, `no colour for ${role}`);
});

test("each picture has its body, an accent that pops, and three sparks at most", () => {
  for (const [kind, d] of Object.entries(DRAWINGS)) {
    assert.ok(d.body.length > 0, kind);
    assert.ok(d.motes.length <= 3, kind);
    for (const m of [d.add, d.mark, ...d.motes]) {
      if (!m) continue;
      assert.ok(m.at[0] > 0 && m.at[0] < 200 && m.at[1] > 0 && m.at[1] < 150, `${kind} turns about a point outside the picture`);
    }
  }
  assert.ok(DRAWINGS.cloud.add && !DRAWINGS.cloud.mark);
  assert.ok(DRAWINGS.history.mark && !DRAWINGS.history.add);
});

test("the pictures stand as tall as GlimStone's, smaller on a card about signing in", () => {
  const tall = (selector: RegExp) => Number(selector.exec(css)![1]) * 16;
  assert.equal(PICTURE_HEIGHT, tall(/\.glim-empty-art > svg[^{}]*\{[^}]*?height: ([\d.]+)rem/));
  assert.equal(SIGN_IN_PICTURE_HEIGHT, tall(/\[data-signin-card\] \.glim-empty-art > svg \{ height: ([\d.]+)rem/));
});

test("the motion figures are GlimStone's art dials at every level", () => {
  const blocks = {
    subtle: rule(":root", "--motion-art-dur"),
    wild: rule(":root[data-motion='wild']", "--motion-art-dur"),
    off: rule(":root[data-motion='off']", "--motion-art-dur"),
    storm: rule(":root[data-motion='storm']", "--motion-art-dur"),
  };
  for (const [level, block] of Object.entries(blocks)) {
    const m = ART_MOTION[level as keyof typeof blocks];
    assert.equal(m.dur, ms(block, "--motion-art-dur"), `${level} dur`);
    assert.equal(m.step, ms(block, "--motion-art-step"), `${level} step`);
    assert.equal(m.depth, num(block, "--motion-art-depth"), `${level} depth`);
    assert.equal(m.tilt, num(block, "--motion-art-tilt"), `${level} tilt`);
    assert.equal(m.idle, num(block, "--motion-art-idle"), `${level} idle`);
  }
});

test("a small picture moves, rests and stops as an empty state's does on the web", () => {
  const small = css.slice(css.indexOf(":is(.glim-choice-art, .glim-empty-art) .glim-art .glim-art-pop.glim-art-idle {"));
  assert.match(small, /--art-idle-round: calc\(var\(--motion-art-dur\) \* 13\.5\);/);
  assert.match(css, /--art-orbit-round: calc\(var\(--motion-art-dur\) \* 13\.5\);/);
  assert.match(css, new RegExp(`glim-art-idle-y var\\(--art-idle-round\\) \\S+ \\S+ \\S+ \\S+ ${IDLE_ROUNDS},`));
  assert.match(css, new RegExp(`glim-art-orbit var\\(--art-orbit-round\\) \\S+ \\S+ \\S+ \\S+ ${IDLE_ROUNDS};`));
  assert.equal(num(small, "--art-idle-x"), DRIFT.x);
  assert.equal(num(small, "--art-idle-y"), DRIFT.y);
  assert.match(css, new RegExp(`var\\(--art-orbit-r, ${ORBIT_RADIUS}px\\)`));
  const m = ART_MOTION.wild;
  const { move, rest } = idleOf(3, m);
  assert.equal(move + rest, m.dur * 13.5);
  assert.equal(rest, 2 * move);
  assert.ok(idleOf(4, m).from > idleOf(3, m).from);
});

test("deeper parts pop later, and nothing waits at off", () => {
  const m = ART_MOTION.wild;
  assert.ok(popDelay(layerOf("accent"), m) < popDelay(layerOf("mote", 0), m));
  assert.ok(popDelay(layerOf("mote", 0), m) < popDelay(layerOf("mote", 1), m));
  assert.equal(popDelay(layerOf("mote", 1), ART_MOTION.off), 0);
  assert.equal(idleOf(6, ART_MOTION.off).move, 0);
});
