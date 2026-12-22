import Svg, { Circle, G, Path, Rect, SvgXml } from "react-native-svg";
import {
  BRANDS,
  DONATE_GLYPHS,
  GLYPH_LINES,
  GLYPHS,
  type BrandData,
  type GlyphData,
} from "../../web/src/lib/glyphs.data";
import { COFFEE_BUTTON_SVG, MANUAL_SVG } from "../../web/src/lib/appMarks";
import { glyphNameFor } from "../../web/src/lib/glyphName";
import { INFO_GRID, infoOutline } from "./infoOutline";
import { useAppearance } from "./settings";
import { BRAND, radiusFor } from "./theme";
import { markXml, vpnMark } from "./vpn";

// The web app's icon set and brand marks, drawn from the generated
// web/src/lib/glyphs.data.ts so both apps share one set. Text symbols such as
// "✓" would take whatever the handset's font draws.

/** The default size of every mark. */
export const GLYPH = 16;

/** One of the app's own marks, drawn in the given ink. */
export function Glyph({
  name,
  color,
  size = GLYPH,
  width,
  height,
  part,
}: {
  name: string;
  color: string;
  size?: number;
  /** A non-square box; both default to `size`. */
  width?: number;
  height?: number;
  /** Draws only this group of the mark, on the mark's own grid, for a part that moves on its own. */
  part?: number;
}) {
  const glyph = GLYPHS[name];
  const line = useAppearance().glyphs === "line" && part === undefined ? GLYPH_LINES[name] : undefined;
  if (!glyph) return null;
  if (line) {
    return (
      <Svg width={width ?? size} height={height ?? size} viewBox="0 0 24 24">
        {line.map((stroke, i) => (
          <Path key={i} d={stroke.d} fill="none" stroke={color} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
        ))}
      </Svg>
    );
  }
  const drawn = part === undefined ? glyph : { ...glyph, groups: glyph.groups.slice(part, part + 1) };
  return <Drawn glyph={drawn} color={color} width={width ?? size} height={height ?? size} />;
}

/** How many separately drawn groups a mark has. */
export function glyphParts(name: string): number {
  return GLYPHS[name]?.groups.length ?? 0;
}

/** The width of a mark's grid, to turn a distance on it into points. */
export function glyphSpan(name: string): number {
  return Number(GLYPHS[name]?.box.split(/\s+/)[2] ?? 14);
}

/**
 * Draws a mark on the app's grid in one ink. Separate from Glyph so the two
 * donation marks, which are not in the app's set, draw the same way.
 */
function Drawn({
  glyph,
  color,
  width,
  height,
}: {
  glyph: GlyphData;
  color: string;
  width: number;
  height: number;
}) {
  return (
    <Svg width={width} height={height} viewBox={glyph.box}>
      {glyph.groups.map((group, gi) => (
        <G key={gi} transform={group.transform}>
          {group.parts.map((part, pi) =>
            part.rect ? (
              <Rect
                key={pi}
                x={part.rect[0]}
                y={part.rect[1]}
                width={part.rect[2]}
                height={part.rect[3]}
                rx={part.rect[4]}
                fill={color}
              />
            ) : (
              <Path
                key={pi}
                d={part.d}
                // The one stroked mark takes no fill.
                fill={part.fill === "none" ? "none" : color}
                fillRule={part.evenodd ? "evenodd" : "nonzero"}
                stroke={part.stroke ? color : undefined}
                strokeWidth={part.stroke}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ),
          )}
        </G>
      ))}
    </Svg>
  );
}

/** The mark a button wears for its label key, through the shared rule table. */
export function glyphNameForKey(key: string): string | undefined {
  return glyphNameFor(key);
}

const INFO_SIZE = 15;
const INFO_LETTER = "M8 3.5a1 1 0 1 0 0 2a1 1 0 1 0 0-2ZM7.2 7.6a.8.8 0 0 1 1.6 0v3.4a.8.8 0 0 1-1.6 0Z";

/** GlimStone's (i): solid with the letter cut out, or a ring in the line style, in the corner of the shape setting. */
export function InfoMark({ color }: { color: string }) {
  const { glyphs, shape } = useAppearance();
  const unit = INFO_GRID / INFO_SIZE;
  const corner = (radiusFor(shape).control / 2) * unit;
  const leaf = shape === "leaf";
  const ring = 1.25 * unit;
  return (
    <Svg width={INFO_SIZE} height={INFO_SIZE} viewBox={`0 0 ${INFO_GRID} ${INFO_GRID}`} fill="none">
      {glyphs === "line" ? (
        <>
          <Path d={infoOutline(corner, { inset: ring / 2, leaf })} stroke={color} strokeWidth={ring} />
          <Circle cx={8} cy={4.6} r={0.9} fill={color} />
          <Path d="M8 7v4.4" stroke={color} strokeWidth={1.3} strokeLinecap="round" />
        </>
      ) : (
        <Path d={infoOutline(corner, { leaf }) + INFO_LETTER} fill={color} fillRule="evenodd" />
      )}
    </Svg>
  );
}

/**
 * A platform mark from the web's appMarks, which are written for CSS:
 * `currentColor`, the cut-out variable and the Unraid gradient's variables
 * take plain colours here, since react-native-svg reads no stylesheet.
 */
export function AppMark({
  svg,
  ink,
  cut,
  width = 32,
  height = 25,
}: {
  svg: string;
  ink: string;
  /** The colour of the parts that sit on the mark, such as Tux's beak. */
  cut?: string;
  width?: number;
  height?: number;
}) {
  // Unraid's gradient reads GlimStone's --brand-unraid-from and -to, which
  // are the same on both themes.
  const xml = svg
    .replaceAll("currentColor", ink)
    .replace(/var\(--mark-cut, (#[0-9a-fA-F]{6})\)/g, (_, own: string) => cut ?? own)
    .replaceAll("var(--brand-unraid-from)", "#e32929")
    .replaceAll("var(--brand-unraid-to)", "#ff8d30");
  return <SvgXml xml={xml} width={width} height={height} />;
}

/**
 * A brand mark, rendered whole through SvgXml since the marks use gradients,
 * clip paths and nested groups. `scheme` picks the second colour some marks
 * carry for the theme they would vanish on.
 */
export function BrandMark({
  name,
  size = 20,
  width,
  height,
  scheme,
  mono,
  lit,
}: {
  name: string;
  size?: number;
  /** A wide box for wordmarks, which letterbox inside a square. */
  width?: number;
  height?: number;
  scheme: "dark" | "light";
  /** An ink to draw the mark in, where it stands in for a glyph. */
  mono?: string;
  /** Painted for a lit tile rather than in its own colours. */
  lit?: Lit;
}) {
  const brand = BRANDS[name];
  if (!brand) return null;
  return (
    <SvgXml
      xml={mono ? oneInk(whole(brand, scheme), mono) : whole(brand, scheme, lit)}
      width={width ?? size}
      height={height ?? size}
    />
  );
}

/**
 * Repaints every fill and stroke in one ink. `none` is left alone, since it
 * cuts the holes that keep an outline from becoming a blob.
 */
function oneInk(svg: string, ink: string): string {
  return svg
    .replace(/fill="(?!none")[^"]*"/g, `fill="${ink}"`)
    .replace(/stroke="(?!none")[^"]*"/g, `stroke="${ink}"`);
}

/**
 * How a lit tile paints a mark, as GlimStone's `--mark-ink` and `--mark-cut`:
 * every part in the tile's ink, a part lying on another part in the tile's
 * own colour, so it reads as a hole.
 */
export interface Lit {
  ink: string;
  cut: string;
}

/** The colour a brand's tile fills with while pressed, and the ink on it. */
export function brandTile(name: string | undefined): { color: string; ink: string } | undefined {
  return name ? BRANDS[name]?.tile : undefined;
}

/**
 * Wraps a mark's markup in an svg element and fills in its themed colour
 * slots and the roles its parts take on a lit tile, neither of which an SVG
 * parser can resolve the way a browser resolves CSS variables.
 */
function whole(mark: BrandData, scheme: "dark" | "light", lit?: Lit): string {
  const drawing = lit && mark.lit ? mark.lit : mark;
  const rest =
    mark.fill === null ? undefined : typeof mark.fill === "string" ? mark.fill : mark.fill[scheme];
  // `none` on the root cuts the holes of an outlined mark and stays on a lit
  // tile too.
  const fill = lit && (drawing !== mark || (rest && rest !== "none")) ? lit.ink : rest;
  let body = drawing.svg.replace(/\[\[(ink|cut)\|([^\]]*)\]\]/g, (_, role: string, own: string) =>
    !lit ? own : role === "ink" ? lit.ink : lit.cut,
  );
  for (const [slot, pair] of Object.entries(mark.vars)) {
    body = body.split(`{{${slot}}}`).join(pair[scheme]);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${drawing.box}"${
    fill ? ` fill="${fill}"` : ""
  }>${body}</svg>`;
}

/**
 * A mark for the About card's give and repository buttons, always passed
 * explicitly. At rest the colour comes from BRAND in theme.ts rather than the
 * button's ink; a lit button hands its own ink in as `ink`.
 */
export function DonateMark({
  name,
  width = 32,
  height = 25,
  scheme,
  ink,
}: {
  name: "paypal" | "bitcoin" | "github";
  width?: number;
  height?: number;
  scheme: "dark" | "light";
  ink?: string;
}) {
  const colour = ink ?? BRAND[scheme][name];
  if (name === "github") {
    const mark = BRANDS.IconGithub;
    if (!mark) return null;
    // The fill is forced, since the stylesheet's published near-black is
    // unreadable on the dark theme.
    return (
      <SvgXml
        xml={`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${mark.box}" fill="${colour}">${mark.svg}</svg>`}
        width={width}
        height={height}
      />
    );
  }
  const glyph = DONATE_GLYPHS[name === "paypal" ? "IconPayPal" : "IconBitcoin"];
  if (!glyph) return null;
  return <Drawn glyph={glyph} color={colour} width={width} height={height} />;
}

/**
 * Buy Me a Coffee's own button artwork, which stands for the button's mark and
 * words: the cup in `cup`, the lettering in `ink`. An SVG parser cannot read
 * the browser's custom properties, so both are written in.
 */
export function CoffeeArt({ cup, ink }: { cup: string; ink: string }) {
  const xml = COFFEE_BUTTON_SVG.split("var(--mark-ink, var(--brand-coffee))")
    .join(cup)
    .split("currentColor")
    .join(ink);
  return <SvgXml xml={xml} width={160} height={46.6} />;
}

/** The Manual button's book, closed at rest and open while the button is pressed. */
export function ManualMark({ open, ink }: { open: boolean; ink: string }) {
  return <PairMark svg={MANUAL_SVG} open={open} ink={ink} />;
}

/** One of a pair of drawings that share a string, the resting one first. */
function PairMark({ svg, open, ink }: { svg: string; open: boolean; ink: string }) {
  const [closed, opened] = svg.split("</svg>");
  const xml = `${open ? opened : closed}</svg>`.split("currentColor").join(ink);
  return <SvgXml xml={xml} width={32} height={25} />;
}

export function hasBrandMark(name: string | undefined): boolean {
  return !!name && name in BRANDS;
}

/**
 * A storage provider's mark, which names either a brand logo (drawn in its
 * own colours) or an app glyph (drawn in the surrounding ink). Several
 * providers have no mark, since a wrong logo is worse than none.
 */
export function ProviderMark({
  name,
  size = 20,
  width,
  height,
  color,
  scheme,
  mono,
  lit,
}: {
  name: string | undefined;
  size?: number;
  /** A non-square box, for a tile that gives a wordmark its width. */
  width?: number;
  height?: number;
  /** The ink for an app glyph, and for a brand too when `mono` is set. */
  color: string;
  scheme: "dark" | "light";
  /** Draws a brand in `color` rather than its own colours. */
  mono?: boolean;
  /** Draws a brand for a lit tile. */
  lit?: Lit;
}) {
  if (!name) return null;
  if (name in BRANDS)
    return (
      <BrandMark
        name={name}
        size={size}
        width={width}
        height={height}
        scheme={scheme}
        mono={mono ? color : undefined}
        lit={lit}
      />
    );
  if (name in GLYPHS)
    return <Glyph name={name} color={color} size={size} width={width} height={height} />;
  return null;
}

export function hasMark(name: string | undefined): boolean {
  return !!name && (name in BRANDS || name in GLYPHS);
}

/**
 * A VPN provider's mark from GlimStone, in its own colours at rest or lit for
 * its tile. A provider the catalog has no mark for wears the shield.
 */
export function VpnMark({
  provider,
  width,
  height,
  scheme,
  lit,
  color,
}: {
  provider: string;
  width: number;
  height: number;
  scheme: "dark" | "light";
  lit: boolean;
  /** The ink of the shield. */
  color: string;
}) {
  const mark = vpnMark(provider);
  if (!mark) return <Glyph name="IconShieldOn" color={color} width={width} height={height} />;
  return <SvgXml xml={markXml(mark, scheme, lit)} width={width} height={height} />;
}

/** The colour a provider's tile lights up in and the ink on it, or none for one without a mark. */
export function vpnTile(provider: string): { color: string; ink: string } | undefined {
  const mark = vpnMark(provider);
  return mark?.tile && mark.ink ? { color: mark.tile, ink: mark.ink } : undefined;
}
