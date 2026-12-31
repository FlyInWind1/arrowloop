import { componentText, dismissedNoticeCount, restoreNotices, settingsNavReordered, subscribeNotices } from '@glimstone/core'
import { AccentChoice } from '@glimstone/react/AccentChoice'
import { Selector } from '@glimstone/react/Selector'
import { SignInSceneChoice } from '@glimstone/react/SignInSceneChoice'
import { SpeedUnitChoice } from '@glimstone/react/SpeedUnitChoice'
import { ToneChoice } from '@glimstone/react/ToneChoice'
import { useRef, useState, useSyncExternalStore } from 'react'

import { Choice, FieldRow } from '../../components/Field'
import {
  IconCornerLeaf,
  IconCornerRound,
  IconCornerSoft,
  IconCornerSquare,
  IconGlyphsFilled,
  IconGlyphsLine,
  IconLabelGlyph,
  IconLabelReactive,
  IconLabelText,
  IconLabelTextGlyph,
  IconLayoutCards,
  IconLayoutFlat,
  IconLightEdge,
  IconLightGlow,
  IconLightOff,
  IconLightStone,
  IconMoon,
  IconMotionOff,
  IconMotionStorm,
  IconMotionSubtle,
  IconMotionWild,
  IconRefresh,
  IconRowComfortable,
  IconRowCompact,
  IconServer,
  IconSun,
  IconThemeSystem,
  IconToneNeutral,
  IconToneSoft,
  IconToneStrong,
} from '../../components/glyphs'
import { useHueText } from '../../components/JobGroupWindow'
import { useOtherInstances } from '../../components/OtherInstances'
import { Stack } from '../../components/Shell'
import { PaletteSwatches } from '../../components/Swatches'
import { ToggleRow } from '../../components/ToggleRow'
import { wipeColours } from '../../lib/animate'
import { ACCENTS, leafTap, LIGHT_LEVELS, RAINBOW, stoneTap, TONE_STRENGTHS, type Layout, type Light, type RainbowState, type Shape, type ToneStrength } from '../../lib/appearance'
import { CONTROL_AXES, LABEL_MODES, type ControlAxis, type LabelMode } from '../../lib/controls'
import { discoTap } from '../../lib/disco'
import { inDesktopWindow, isActivityView, setInterfaceZoom, useInterfaceZoom, ZOOM_STEPS } from '../../lib/desk'
import { Button } from '../../lib/glimstone/Button'
import { Card } from '../../lib/glimstone/Card'
import { InfoBubble } from '../../lib/glimstone/InfoBubble'
import { GLYPH_STYLES, type GlyphStyle } from '../../lib/glyphStyle'
import { useT } from '../../lib/i18n'
import { useJobView, type JobView } from '../../lib/jobView'
import { MOTION_INTENSITIES, type MotionIntensity } from '../../lib/motion'
import { setNavPin, useNavPins } from '../../lib/navPins'
import { LOGO_MARK, storedScene, storeScene } from '../../lib/signInScene'
import { setSpeedUnit, useSpeedUnit } from '../../lib/speedUnit'
import { applyOled, darkShowing, oledRefusal, storedOled, watchDarkShowing } from '../../lib/theme'
import type { ThemeChoice } from '../../lib/themeSetting'
import { setTileOrder, useTileOrder } from './tiles'

/** The house accent, the first preset. */
export const DEFAULT_ACCENT = ACCENTS[0]?.hex ?? '#FCC419'
export const PRESET_HEXES = ACCENTS.map((a) => a.hex)

export interface LookProps {
  theme: ThemeChoice
  onTheme: (next: ThemeChoice) => void
  shape: Shape
  onShape: (next: Shape) => void
  accent: string
  onAccent: (next: string) => void
  /** The ground tone, or none while the stone follows the accent. */
  tone: string | undefined
  onTone: (next: string | undefined) => void
  toneStrength: ToneStrength
  onToneStrength: (next: ToneStrength) => void
  light: Light
  onLight: (next: Light) => void
  glyphs: GlyphStyle
  onGlyphs: (next: GlyphStyle) => void
  layout: Layout
  onLayout: (next: Layout) => void
  rainbow: RainbowState
  onRainbow: (next: RainbowState) => void
  disco: boolean
  onDisco: (on: boolean) => void
  motion: MotionIntensity
  onMotion: (next: MotionIntensity) => void
  labels: Record<ControlAxis, LabelMode>
  onLabels: (axis: ControlAxis, next: LabelMode) => void
  lang: string
  onLang: (next: string) => void
  languages: { code: string; label: string; flag: string }[]
}

/** How many clicks on the chosen level open the one above the ceiling. */
const STORM_CLICKS = 5

/**
 * The storm, a hidden fourth motion level: with the motion on "wild", click
 * "wild" five more times.
 *
 * The discovery is not stored. The option shows while it is chosen, and
 * otherwise only while this screen stays open. The chosen value itself is
 * stored like any other (see MOTION_VALUES in lib/motion.ts). The phone runs
 * the same rule in mobile/src/eggs.tsx.
 */
function useStormUnlock(motion: MotionIntensity, onMotion: (next: MotionIntensity) => void) {
  const [found, setFound] = useState(false)
  const clicks = useRef(0)
  return {
    offered: found || motion === 'storm',
    click: (level: MotionIntensity) => {
      if (level !== 'wild' || motion !== 'wild') {
        clicks.current = 0
        return
      }
      clicks.current += 1
      if (clicks.current < STORM_CLICKS) return
      clicks.current = 0
      setFound(true)
      onMotion('storm')
    },
  }
}

/**
 * The leaf, a hidden fourth shape found the storm's way: with the corners on
 * "square", click "square" five more times. Offered by the same rule.
 */
function useLeafUnlock(shape: Shape, onShape: (next: Shape) => void) {
  const [found, setFound] = useState(false)
  const taps = useRef({ taps: 0 })
  return {
    offered: found || shape === 'leaf',
    click: (tapped: Shape) => {
      if (!leafTap(taps.current, tapped, shape)) return
      setFound(true)
      onShape('leaf')
    },
  }
}

/**
 * The stone, a hidden fourth light found the storm's way: with the light on
 * "glow", click "glow" five more times. Offered by the same rule.
 */
function useStoneUnlock(light: Light, onLight: (next: Light) => void) {
  const [found, setFound] = useState(false)
  const taps = useRef({ taps: 0 })
  return {
    offered: found || light === 'stone',
    click: (tapped: Light) => {
      if (stoneTap(taps.current, tapped, light) !== 'stone') return
      setFound(true)
      onLight('stone')
    },
  }
}

/**
 * Disco, the colour engine's easter egg: turn Rainbow Mode on five times, each
 * within three seconds of the last, and the palette starts to walk. Like the
 * storm, the discovery is not stored; the switch shows while disco is on and
 * otherwise only while this screen stays open. The phone runs the same rule in
 * mobile/src/eggs.tsx.
 */
function useDiscoUnlock(disco: boolean, onDisco: (on: boolean) => void) {
  const [found, setFound] = useState(false)
  const taps = useRef({ taps: 0, last: 0 })
  return {
    offered: found || disco,
    turned: (on: boolean) => {
      if (!discoTap(taps.current, on, { now: performance.now() })) return
      setFound(true)
      onDisco(true)
    },
  }
}

/** The looks a person owns. */
export function LookPage({
  theme,
  onTheme,
  shape,
  onShape,
  accent,
  onAccent,
  tone,
  onTone,
  toneStrength,
  onToneStrength,
  light,
  onLight,
  glyphs,
  onGlyphs,
  layout,
  onLayout,
  rainbow,
  onRainbow,
  disco,
  onDisco,
  motion,
  onMotion,
  labels,
  onLabels,
  lang,
  onLang,
  languages,
  pairing = false,
  pages = [],
}: LookProps & {
  /** Whether this build pairs instances, without which Instances has no page to pin. */
  pairing?: boolean
  /** The settings pages in the app's order, which a stored tile order is held against. */
  pages?: readonly { id: string }[]
}) {
  const { t } = useT()
  const words = componentText(lang)
  const hues = useHueText()
  const hiddenNotices = useSyncExternalStore(subscribeNotices, dismissedNoticeCount)
  const pins = useNavPins()
  const speedUnit = useSpeedUnit()
  const storm = useStormUnlock(motion, onMotion)
  const leaf = useLeafUnlock(shape, onShape)
  const stone = useStoneUnlock(light, onLight)
  const discoUnlock = useDiscoUnlock(disco, onDisco)
  // The list by instance groups the jobs by where they run, which takes a second instance.
  const byInstance = useOtherInstances()[0].some((other) => other.state === 'ok')
  const [jobView, setJobView] = useJobView(byInstance)
  const reordered = settingsNavReordered([{ items: pages }], useTileOrder())
  // A switch that changes the rainbow wipes across the page. A colour dragged
  // in the picker does not, since it has to follow the pointer.
  const switchRainbow = (next: RainbowState) => {
    wipeColours()
    onRainbow(next)
  }
  return (
    <Stack>
      <Card title={t('look.appearance')} hueIndex={0}>
        {/* First, because somebody who cannot read the screen comes looking
            for exactly this. */}
        <FieldRow label={t('look.language')}>
          <Choice
            value={lang}
            onChange={onLang}
            label={t('look.language')}
            options={languages.map((l) => ({ value: l.code, label: l.label, flag: l.flag }))}
          />
        </FieldRow>
        <div data-new="speed-unit">
          <SpeedUnitChoice value={speedUnit} onChange={setSpeedUnit} text={words.speedUnit} />
        </div>
        <ZoomRow lang={lang} />

        <FieldRow label={t('look.design')}>
          <Selector<'one', ThemeChoice>
            value={theme}
            onChange={onTheme}
            items={[
              { id: 'dark', label: t('look.dark'), glyph: <IconMoon /> },
              { id: 'light', label: t('look.light'), glyph: <IconSun /> },
              { id: 'system', label: t('look.system'), glyph: <IconThemeSystem /> },
            ]}
          />
        </FieldRow>
        <OledRow theme={theme} />
        <FieldRow label={t('look.tone')} hint={t('look.toneHint')}>
          <Selector<'one', ToneStrength>
            label={t('look.toneStrength')}
            value={toneStrength}
            onChange={onToneStrength}
            items={TONE_STRENGTHS.map((s) => ({ id: s, label: t(toneKey[s]), glyph: toneGlyph[s] }))}
          />
        </FieldRow>

        <FieldRow label={t('look.corners')}>
          <Selector<'one', Shape>
            value={shape}
            onChange={(next) => {
              onShape(next)
              leaf.click(next)
            }}
            items={[
              { id: 'round', label: t('look.round'), glyph: <IconCornerRound /> },
              { id: 'soft', label: t('look.soft'), glyph: <IconCornerSoft /> },
              { id: 'square', label: t('look.square'), glyph: <IconCornerSquare /> },
              ...(leaf.offered ? [{ id: 'leaf' as Shape, label: t('look.leaf'), glyph: <IconCornerLeaf /> }] : []),
            ]}
          />
        </FieldRow>

        <FieldRow label={t('look.lighting')} hint={t('look.lightingHint')} data-new="look-light">
          <Selector<'one', Light>
            value={light}
            onChange={(next) => {
              onLight(next)
              stone.click(next)
            }}
            items={[
              ...LIGHT_LEVELS.map((l) => ({ id: l, label: t(lightKey[l]), glyph: lightGlyph[l] })),
              ...(stone.offered ? [{ id: 'stone' as Light, label: t(lightKey.stone), glyph: lightGlyph.stone }] : []),
            ]}
          />
        </FieldRow>

        <FieldRow label={t('look.glyphs')}>
          <Selector<'one', GlyphStyle>
            value={glyphs}
            onChange={onGlyphs}
            items={GLYPH_STYLES.map((g) => ({ id: g, label: t(glyphsKey[g]), glyph: glyphsGlyph[g] }))}
          />
        </FieldRow>

        <FieldRow label={t('look.layout')} hint={t('look.layoutHint')} data-new="look-layout">
          <Selector<'one', Layout>
            value={layout}
            onChange={onLayout}
            items={[
              { id: 'cards', label: t('look.layoutCards'), glyph: <IconLayoutCards /> },
              { id: 'flat', label: t('look.layoutFlat'), glyph: <IconLayoutFlat /> },
            ]}
          />
        </FieldRow>
        {/* Only while there is an order of the person's to undo. Without cards
            the list keeps the app's order and the stored one waits. */}
        {reordered && (
          <FieldRow label={t('look.tileOrder')} hint={t('look.tileOrderHint')} data-new="tile-order">
            <Button label={t('look.orderReset')} labelKey="look.orderReset" onClick={() => setTileOrder(null)} />
          </FieldRow>
        )}

        <FieldRow label={t('look.motion')} hint={t('look.motionHint')}>
          <Selector<'one', MotionIntensity>
            value={motion}
            onChange={(next) => {
              onMotion(next)
              storm.click(next)
            }}
            items={[
              ...MOTION_INTENSITIES.map((m) => ({ id: m, label: t(motionKey[m]), glyph: motionGlyph[m] })),
              ...(storm.offered ? [{ id: 'storm' as MotionIntensity, label: t(motionKey.storm), glyph: motionGlyph.storm }] : []),
            ]}
          />
        </FieldRow>

        <FieldRow label={t('look.jobView')} data-new="jobs-view">
          <Selector<'one', JobView>
            value={jobView}
            onChange={setJobView}
            items={[
              { id: 'cards', label: t('jobs.view.cards'), glyph: <IconRowComfortable /> },
              { id: 'compact', label: t('jobs.view.compact'), glyph: <IconRowCompact /> },
              ...(byInstance ? [{ id: 'list' as const, label: t('jobs.view.list'), glyph: <IconServer /> }] : []),
            ]}
          />
        </FieldRow>
        <FieldRow label={t('settings.hiddenNotices')} hint={t('settings.hiddenNoticesHint')}>
          <Button
            label={t('settings.hiddenNoticesShow')}
            labelKey="settings.hiddenNoticesShow"
            disabled={hiddenNotices === 0}
            onClick={restoreNotices}
          />
        </FieldRow>
        <SignInSceneRow lang={lang} />
      </Card>

      <Card title={t('look.labels')} hueIndex={1}>
        <div data-new="label-glyphs" className="flex flex-col gap-4">
          {CONTROL_AXES.map((axis) => (
            <FieldRow key={axis} label={t(axisKey[axis])}>
              <Selector<'one', LabelMode>
                value={labels[axis]}
                onChange={(next) => onLabels(axis, next)}
                items={LABEL_MODES.map((m) => ({ id: m, label: t(labelModeKey[m]), glyph: labelModeGlyph[m] }))}
              />
            </FieldRow>
          ))}
        </div>
      </Card>

      {/* Every page that can leave the sidebar, in the sidebar's order, as
          KnightLoader gathers them. Targets and Instances keep the same switch
          on their own tiles, as in BombVault. */}
      <Card title={t('look.labelsSidebar')} hueIndex={2}>
        <div data-new="sidebar-pins" className="flex flex-col gap-4">
          <ToggleRow
            label={t('nav.overview')}
            hint={t('look.overviewHint')}
            checked={pins.dashboard}
            onChange={(on) => setNavPin('dashboard', on)}
            hueIndex={0}
          />
          <ToggleRow
            label={t('nav.targets')}
            hint={t('look.pinTileHint')}
            checked={pins.targets}
            onChange={(on) => setNavPin('targets', on)}
            hueIndex={1}
          />
          {pairing && (
            <ToggleRow
              label={t('nav.instances')}
              hint={t('look.pinTileHint')}
              checked={pins.instances}
              onChange={(on) => setNavPin('instances', on)}
              hueIndex={2}
            />
          )}
        </div>
      </Card>

      {/* Accent and rainbow share one card, last, as in BombVault: the accent
          is the rainbow's position zero. */}
      <Card title={t('look.colors')} hueIndex={3}>
        <div className="flex flex-wrap items-center gap-3">
          <span data-glim-label={t('look.accent')} className={`text-body ${rainbow.on ? 'text-off' : 'text-stone-text'}`}>
            {t('look.accent')}
          </span>
          {/* Inert while the rainbow hands out the colours. */}
          <div data-new="system-accent" inert={rainbow.on} className={`ms-auto ${rainbow.on ? 'opacity-50' : ''}`}>
            <AccentChoice
              value={accent}
              onChange={onAccent}
              label={t('look.accent')}
              text={{ ...words.accentChoice, ...hues, system: t('look.systemAccent') }}
            />
          </div>
        </div>

        {/* The stone keeps its tone under the rainbow too, so this row stays live. */}
        <div data-new="ground-tone" className="flex flex-wrap items-center gap-3">
          <span data-glim-label={t('look.tone')} className="text-body text-stone-text">
            {t('look.tone')}
          </span>
          <div className="ms-auto">
            <ToneChoice
              value={tone}
              onChange={onTone}
              label={t('look.tone')}
              text={{ ...words.toneChoice, ...hues, follow: t('look.toneFollow') }}
            />
          </div>
        </div>

        <ToggleRow
          checked={rainbow.on}
          onChange={(on) => {
            switchRainbow({ ...rainbow, on })
            discoUnlock.turned(on)
          }}
          label={t('look.rainbowOn')}
          hint={t('look.rainbowHint')}
          hueIndex={0}
        />
        {/* Reactive, rotate and the palette only mean something while the
            rainbow runs, so they are absent rather than dimmed when it is
            off. */}
        {rainbow.on && (
          <>
            <ToggleRow
              checked={rainbow.reactive}
              onChange={(reactive) => switchRainbow({ ...rainbow, reactive })}
              label={t('look.rainbowReactive')}
              hint={t('look.reactiveHint')}
              hueIndex={1}
            />
            <ToggleRow
              checked={rainbow.rotate}
              onChange={(rotate) => switchRainbow({ ...rainbow, rotate, seed: rotate ? (rainbow.seed + 1) % 8 : 0 })}
              label={t('look.rainbowRotate')}
              hint={t('look.rotateHint')}
              hueIndex={2}
            />
            {discoUnlock.offered && (
              <ToggleRow
                checked={disco}
                onChange={onDisco}
                label={t('look.disco')}
                hint={t('look.discoHint')}
                hueIndex={3}
              />
            )}
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex items-center gap-1.5 text-body text-stone-text">
                {t('look.palette')}
              </span>
              <div className="ms-auto flex flex-wrap items-center gap-2">
                <PaletteSwatches palette={rainbow.palette} onChange={(palette) => onRainbow({ ...rainbow, palette })} />
                <ResetBadge
                  tip={t('look.paletteReset')}
                  disabled={rainbow.palette.join() === RAINBOW.join()}
                  onClick={() => switchRainbow({ ...rainbow, palette: [...RAINBOW] })}
                />
              </div>
            </div>
          </>
        )}
      </Card>
    </Stack>
  )
}

/**
 * The size of the desktop app's interface, which Ctrl with Plus, Minus or 0
 * changes too. A browser has a zoom of its own and leaves the row out.
 */
function ZoomRow({ lang }: { lang: string }) {
  const { t } = useT()
  const zoom = useInterfaceZoom()
  if (!inDesktopWindow() || isActivityView()) return null
  const percent = new Intl.NumberFormat(lang, { style: 'percent' })
  return (
    <FieldRow label={t('look.zoom')} hint={t('look.zoomHint')} data-new="interface-zoom">
      <Choice
        value={String(zoom)}
        onChange={(next) => void setInterfaceZoom(Number(next)).catch(() => {})}
        label={t('look.zoom')}
        options={ZOOM_STEPS.map((step) => ({ value: String(step), label: percent.format(step) }))}
      />
    </FieldRow>
  )
}

/** The picture behind the sign-in page. The tiles need the card's width, so they stand under their name. */
function SignInSceneRow({ lang }: { lang: string }) {
  const { t } = useT()
  const text = componentText(lang).signInScene
  const [scene, setScene] = useState(storedScene)
  return (
    <div data-new="sign-in-picture" className="flex flex-col gap-2 pt-2">
      <span data-glim-label={text.label} className="flex items-center gap-1.5 text-body text-stone-text">
        {text.label}
        <InfoBubble tip={t('look.signInHint')} />
      </span>
      <SignInSceneChoice
        value={scene}
        onChange={(next) => {
          storeScene(next)
          setScene(next)
        }}
        mark={LOGO_MARK}
        text={text}
      />
    </div>
  )
}

/**
 * OLED belongs to this screen rather than to the person, so it stays in the
 * browser and never goes into the settings the engine keeps. It counts only
 * while the dark look shows, and steps back meanwhile without letting go.
 * Under Light it refuses, since there is no dark look to put on black.
 */
function OledRow({ theme }: { theme: ThemeChoice }) {
  const { t } = useT()
  const [on, setOn] = useState(storedOled)
  const dark = useSyncExternalStore(watchDarkShowing, darkShowing)
  return (
    <div data-new="oled">
      <ToggleRow
        checked={on}
        onChange={(next) => {
          applyOled(next)
          setOn(next)
        }}
        label={t('look.oled')}
        hint={t('look.oledHint')}
        resting={!dark}
        refused={oledRefusal(theme, {
          sentence: t('look.oledLight'),
          dark: t('look.dark'),
          system: t('look.system'),
          light: t('look.light'),
        })}
      />
    </div>
  )
}

/**
 * The rainbow palette's reset, at the end of its row. Always rendered and
 * disabled when there is nothing to undo, so the row never changes length.
 *
 * The one control outside the colour engine, as in BombVault: in a row of
 * swatches an accent fill would read as one more colour to pick.
 */
function ResetBadge({ tip, onClick, disabled }: { tip: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-tip={tip}
      aria-label={tip}
      // Built like a swatch, a border around a fill, so it reads the same size.
      className="inline-flex h-7 w-7 items-center justify-center bg-stone-surface2 text-stone-textSub transition disabled:cursor-not-allowed disabled:bg-off disabled:text-off"
      style={{
        borderRadius: 'var(--radius-pill)',
        border: '2px solid var(--stone-border)',
      }}
    >
      <IconRefresh />
    </button>
  )
}

const motionKey = {
  off: 'look.motionOff',
  subtle: 'look.motionSubtle',
  wild: 'look.motionWild',
  storm: 'look.motionStorm',
} as const

const motionGlyph = {
  off: <IconMotionOff />,
  subtle: <IconMotionSubtle />,
  wild: <IconMotionWild />,
  storm: <IconMotionStorm />,
}

const lightKey = {
  off: 'look.lightOff',
  edge: 'look.lightEdge',
  glow: 'look.lightGlow',
  stone: 'look.lightStone',
} as const

const toneKey = {
  neutral: 'look.toneNeutral',
  soft: 'look.toneSoft',
  strong: 'look.toneStrong',
} as const

const toneGlyph = {
  neutral: <IconToneNeutral />,
  soft: <IconToneSoft />,
  strong: <IconToneStrong />,
}

const glyphsKey = {
  filled: 'look.glyphsFilled',
  line: 'look.glyphsLine',
} as const

const lightGlyph = {
  off: <IconLightOff />,
  edge: <IconLightEdge />,
  glow: <IconLightGlow />,
  stone: <IconLightStone />,
}

const glyphsGlyph = {
  filled: <IconGlyphsFilled />,
  line: <IconGlyphsLine />,
}

const axisKey = {
  buttons: 'look.labelsButtons',
  sidebar: 'look.labelsSidebar',
  tabs: 'look.labelsTabs',
} as const

const labelModeKey = {
  text: 'look.labelText',
  textGlyph: 'look.labelTextGlyph',
  glyph: 'look.labelGlyph',
  reactive: 'look.labelReactive',
} as const

const labelModeGlyph = {
  text: <IconLabelText />,
  textGlyph: <IconLabelTextGlyph />,
  glyph: <IconLabelGlyph />,
  reactive: <IconLabelReactive />,
}
