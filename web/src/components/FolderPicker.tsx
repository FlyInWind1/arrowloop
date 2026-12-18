import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { isTileMark, pickMarkClass, pickTileStyle, type TileMark } from '@glimstone/core'

import { pickMark } from './brandMarks'
import { IconAction } from './IconAction'
import { Text } from './Field'
import { BusyRing } from '../lib/glimstone/BusyRing'
import { Button } from '../lib/glimstone/Button'
import { Card } from '../lib/glimstone/Card'
import { BrandMark, ReadmeButton } from '../lib/glimstone/ReadmeButton'
import { Toggle } from '../lib/glimstone/Toggle'
import { IconAdd, IconBack, IconCheck, IconClose, IconFolder, IconRetry, IconSearch, IconTabStorage } from './glyphs'
import { errorText } from '../lib/errorText'
import { useHost } from '../lib/host'
import { useT, type Translate } from '../lib/i18n'
import { useModal } from '../lib/modal'
import { nameAndKind, providerName } from '../lib/optionHint'
import { pickTrouble, silentTarget, withPatience } from '../lib/outOfReach'
import { useRemembered } from '../lib/remember'
import { labelledSide, targetLabel } from '../lib/targetLabels'

/**
 * A place the picker offers as a tile above the folders, with the logo of
 * where it lies and what kind of place it is. A registered drive is taken as
 * it is; a target opens, so a folder on it can be chosen or made.
 */
export type Known = { value: string; label: string; sub?: string; mark?: TileMark | ReactNode; browse?: boolean }

const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean'

/**
 * The registered drives and the configured targets as the picker offers them.
 * A drive that is not plugged in cannot be opened and is taken whole.
 */
export function placeOffers(
  drives: { path: string; label: string; attached: boolean }[],
  targets: { name: string; label?: string; type?: string; provider?: string; mark?: string }[],
  t: Translate,
): Known[] {
  return [
    ...drives.map((d) => ({ value: `${d.path}/`, label: d.label, sub: t('edit.pickDrive'), mark: <IconTabStorage />, browse: d.attached })),
    // Offered by label and opened by id, which is what the side keeps. A
    // paired device's tile names it as the source of the shared folder.
    ...targets.map((r) => ({
      value: `${r.name}:`,
      label: r.label || r.name,
      sub: r.provider ? nameAndKind(providerName({ id: r.provider, name: r.type ?? r.provider }, t)).name : undefined,
      mark: r.type === 'local' ? <IconFolder /> : (pickMark(r.mark) ?? <IconTabStorage />),
      browse: true,
    })),
  ]
}

type Crumb = { label: string; path: string }

/**
 * A folder's path cut into the folders that lead to it, each with the path
 * that opens it. The head is the target with its colon, a drive, or the root,
 * and reads as `shown` begins where the engine sent one.
 */
function crumbsOf(at: string, shown: string): Crumb[] {
  const volume = /^(volume:[^/]+\/)([\s\S]*)$/.exec(at)
  const target = volume ? null : /^([^:/\\]{2,}:)([\s\S]*)$/.exec(at)
  const local = volume || target ? null : /^([A-Za-z]:[\\/]?|[\\/]{1,2})?([\s\S]*)$/.exec(at)
  const [, head = '', rest = ''] = volume ?? target ?? local ?? []
  const sep = local && rest.includes('\\') ? '\\' : '/'
  const names = rest.split(/[\\/]/).filter(Boolean)

  let headLabel = target ? `${targetLabel(head.slice(0, -1))}:` : head
  const tail = names.join('/')
  if (shown && (!tail || shown.endsWith(tail))) {
    headLabel = shown.slice(0, shown.length - tail.length).trimEnd()
    if (target && !headLabel.endsWith(':')) headLabel += ':'
  }

  const crumbs: Crumb[] = head ? [{ label: headLabel, path: head }] : []
  names.forEach((name, i) => crumbs.push({ label: name, path: head + names.slice(0, i + 1).join(sep) }))
  return crumbs
}

// Filled in either glyph set, since the accent folder is what tells a folder
// row from the rows around it.
function FolderMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true" className="shrink-0" style={{ color: 'var(--accent)' }}>
      <path d="M6.12675 0.805269c-0.2708 -0.205804 -0.60343 -0.313418 -0.9433 -0.305333H1.5c-0.39782 0 -0.779356 0.158035 -1.06066 0.43934C0.158035 1.22058 0 1.60211 0 1.99994v9.99996c0 0.3979 0.158035 0.7794 0.43934 1.0607 0.281304 0.2813 0.66283 0.4393 1.06066 0.4393h11c0.3978 0 0.7794 -0.158 1.0607 -0.4393S14 12.3978 14 11.9999V3.99994c0 -0.39783 -0.158 -0.77936 -0.4393 -1.06066 -0.2813 -0.28131 -0.6629 -0.43934 -1.0607 -0.43934H6.89039l-0.21495 -0.85979c-0.08224 -0.33249 -0.27599 -0.62762 -0.54869 -0.834881Z" />
    </svg>
  )
}

const nested = { borderRadius: 'var(--radius-nested)' }
const rowClass =
  'flex w-full items-center gap-3 text-start transition hover:bg-[color-mix(in_oklab,var(--accent)_12%,transparent)]'
const rowStyle = { padding: '10px 12px', borderRadius: 'var(--radius-control)' }

/**
 * Picks a folder that really exists, on this machine or on a configured
 * target, where a typo in a typed path would only show up as a run that copied
 * nothing. It sits beside the path field rather than replacing it, since a
 * path can also be typed by hand.
 */
export function FolderPicker({
  open,
  start,
  known = [],
  onPick,
  onClose,
}: {
  open: boolean
  /** Where to begin. An unusable value simply starts at the top. */
  start?: string
  /** Registered drives and configured targets, offered above the folders. */
  known?: Known[]
  onPick: (path: string) => void
  onClose: () => void
}) {
  const { t } = useT()
  const host = useHost()
  const title = host.name ? t('pick.titleOn', { name: host.name }) : t('pick.title')
  const [at, setAt] = useState('')
  const [shown, setShown] = useState('')
  const [parent, setParent] = useState('')
  const [entries, setEntries] = useState<{ name: string; path: string }[]>([])
  const [query, setQuery] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // The target that did not answer and the folder that was asked for on it.
  const [silent, setSilent] = useState<{ id: string; path: string } | null>(null)
  // The folder being listed, named before it answers so the one just left
  // cannot pass for it. null while nothing is being opened.
  const [opening, setOpening] = useState<string | null>(null)
  // null while the new-folder name box is closed.
  const [naming, setNaming] = useState<string | null>(null)
  // One choice for every picker in this browser, since a hidden folder wanted
  // for one field is usually wanted for the next.
  const [hidden, setHidden] = useRemembered('arrowloop.picker.hidden', false, isBoolean)

  // Each opening starts from the field it was opened from, not where the last
  // visit ended.
  useEffect(() => {
    if (!open) return
    setError(null)
    setSilent(null)
    setEntries([])
    setQuery('')
    void go(start ?? '')
    // Listing go would re-run the effect on every keystroke in the field behind.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, start])

  const picker = useRef<HTMLDivElement>(null)
  useModal(picker, onClose, { open, focus: 'first' })

  /**
   * Lists one folder. With fallback set, an unusable starting path (often a
   * placeholder or a path from another machine) opens the top of the tree
   * instead of a dead end; a folder navigated to keeps its error. A target
   * that does not answer is named either way, above the places.
   */
  async function go(path: string, fallback = true, withHidden = hidden, keepSilent = false) {
    setBusy(true)
    setOpening(path)
    if (!keepSilent) setSilent(null)
    try {
      const answer = await withPatience(host.browse(path || undefined, withHidden))
      // A filter typed for one folder rarely fits the next.
      if (answer.path !== at) setQuery('')
      setAt(answer.path)
      setShown(answer.shown ?? '')
      setParent(answer.parent)
      setEntries(answer.entries)
      setError(null)
    } catch (e) {
      const id = silentTarget(path, e)
      if (id !== undefined) setSilent({ id, path })
      if (fallback && path) {
        setBusy(false)
        return go('', false, withHidden, id !== undefined)
      }
      if (id === undefined) setError(pickTrouble(path, e, t))
    } finally {
      setBusy(false)
      setOpening(null)
    }
  }

  async function create() {
    const name = (naming ?? '').trim()
    if (!at || name === '' || !host.makeDir) return
    setBusy(true)
    setError(null)
    try {
      const made = await host.makeDir(at, name)
      setNaming(null)
      await go(made.path, false)
    } catch (e) {
      setError(errorText(t, e))
    } finally {
      setBusy(false)
    }
  }

  function showHidden(next: boolean) {
    setHidden(next)
    // The roots hold no hidden folders, so only an open folder is listed again.
    if (at) void go(at, false, next)
  }

  if (!open) return null

  const bandAt = opening || at
  const crumbs = bandAt ? crumbsOf(bandAt, opening ? '' : shown) : []
  const needle = query.trim().toLowerCase()
  const listed = needle ? entries.filter((e) => e.name.toLowerCase().includes(needle)) : entries

  // Portalled, since a card that animates in is a transformed ancestor and
  // would pin the fixed backdrop to itself instead of the window.
  return createPortal(
    <div
      ref={picker}
      className="glim-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-6"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      {/* Wide enough for the switch and both buttons in one footer row in German. */}
      <div className="w-full max-w-2xl" onClick={(e) => e.stopPropagation()}>
        <Card title={title}>
          <div
            className="mb-3 flex items-center gap-3"
            style={{ ...nested, padding: '10px 14px', background: 'color-mix(in oklab, var(--accent) 12%, var(--stone-surface2))' }}
          >
            <FolderMark />
            <span className="shrink-0 text-subline text-stone-textSub">{t('pick.chosen')}</span>
            {crumbs.length === 0 ? (
              <span className="min-w-0 truncate text-body font-semibold text-stone-text">{t('pick.roots')}</span>
            ) : (
              <span className="flex min-w-0 flex-wrap items-baseline font-mono text-body" title={labelledSide(bandAt)}>
                {crumbs.map((c, i) => {
                  const last = i === crumbs.length - 1
                  const glue = i > 0 && !/[\\/:]$/.test(crumbs[i - 1]!.label) ? (c.path.includes('\\') ? '\\' : '/') : ''
                  const gap = i > 0 && crumbs[i - 1]!.label.endsWith(':') ? ' ' : ''
                  return (
                    <span key={c.path} className="whitespace-pre">
                      <span className="text-stone-textSub">{glue || gap}</span>
                      {last ? (
                        <span className="font-semibold text-stone-text">{c.label}</span>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void go(c.path, false)}
                          className="underline decoration-dotted underline-offset-4 transition hover:decoration-solid"
                          style={{ color: 'var(--accent-ink)' }}
                        >
                          {c.label}
                        </button>
                      )}
                    </span>
                  )
                })}
              </span>
            )}
          </div>

          {error && <p className="mb-3 text-subline text-statusFail">{error}</p>}

          {silent && !busy && (
            <div role="alert" className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card bg-statusFailBg px-3 py-2.5">
              <p className="min-w-0 flex-[1_1_16rem] text-body leading-relaxed text-stone-text">
                {t('pick.noAnswer', { target: targetLabel(silent.id) })}
              </p>
              <Button label={t('pick.retry')} labelKey="pick.retry" glyph={<IconRetry />} onClick={() => void go(silent.path, false)} />
            </div>
          )}

          {/* Drives and targets cannot be reached by walking the tree, so they
              stand as tiles above the folders and open like any folder. */}
          {known.length > 0 && (
            <ul aria-label={t('pick.roots')} className="glim-provider-pick mb-3 max-h-60 overflow-y-auto p-1">
              {known.map((k) => (
                <li key={k.value} style={pickTileStyle(k.mark)}>
                  <ReadmeButton
                    brand="house"
                    parts={[
                      {
                        name: k.label,
                        sub: k.sub,
                        onClick: () => {
                          if (!k.browse) return onPick(k.value)
                          setEntries([])
                          void go(k.value, false)
                        },
                      },
                    ]}
                    mark={isTileMark(k.mark) ? <BrandMark svg={k.mark.svg} /> : k.mark}
                    markClass={pickMarkClass(k.mark)}
                  />
                </li>
              ))}
            </ul>
          )}

          <label className="mb-3 flex items-center gap-2.5 text-stone-textSub" style={{ ...nested, padding: '9px 12px', background: 'var(--field-rest)' }}>
            <IconSearch />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('pick.search')}
              aria-label={t('pick.search')}
              className="min-w-0 flex-1 bg-transparent text-body text-stone-text outline-none placeholder:text-stone-textSub"
            />
          </label>

          <ul className="mb-4 flex max-h-80 flex-col overflow-y-auto" style={{ ...nested, padding: 6, background: 'var(--stone-surface2)' }}>
            {at && (
              <li>
                <button
                  type="button"
                  onClick={() => void go(parent, false)}
                  className={`${rowClass} text-meta text-stone-textSub hover:text-stone-text`}
                  style={rowStyle}
                >
                  <IconBack />
                  {t('pick.up')}
                </button>
              </li>
            )}
            {/* A target can take a while to answer, and the folder just left
                or an empty list would meanwhile pass for the answer. */}
            {busy ? (
              <li className="flex items-center gap-2 text-subline text-stone-textMuted" style={rowStyle}>
                <BusyRing size="small" delay={0} />
                {t('pick.loading')}
              </li>
            ) : listed.length === 0 ? (
              (at || needle) && (
                <li className="text-subline text-stone-textMuted" style={rowStyle}>
                  {needle && entries.length > 0 ? t('pick.noMatch') : t('pick.empty')}
                </li>
              )
            ) : (
              listed.map((e) => (
                <li key={e.path}>
                  <button type="button" onClick={() => void go(e.path, false)} className={`${rowClass} text-body text-stone-text`} style={rowStyle}>
                    <FolderMark />
                    <span className="min-w-0 flex-1 truncate font-medium">{e.name}</span>
                    <span aria-hidden className="text-stone-textSub">
                      ›
                    </span>
                  </button>
                </li>
              ))
            )}
            {/* Makes one folder inside the open one; a name with a separator
                is refused. Another instance's folders are only looked at. */}
            {host.makeDir && at && !busy && naming === null && (
              <li>
                <button type="button" onClick={() => setNaming('')} className={`${rowClass} text-body text-stone-textSub hover:text-stone-text`} style={rowStyle}>
                  <IconAdd />
                  {t('pick.newFolder')}
                </button>
              </li>
            )}
            {naming !== null && (
              <li className="flex flex-wrap items-center gap-2" style={{ padding: '6px 6px' }}>
                <div className="min-w-0 flex-1">
                  <Text value={naming} onChange={setNaming} placeholder={t('pick.newFolder')} mono />
                </div>
                <Button
                  label={t('pick.create')}
                  labelKey="pick.create"
                  glyph={<IconAdd />}
                  disabled={naming.trim() === '' || busy}
                  onClick={() => void create()}
                />
                <Button label={t('pick.cancel')} labelKey="pick.cancel" glyph={<IconClose />} onClick={() => setNaming(null)} />
              </li>
            )}
          </ul>

          {/* Choosing takes the folder currently open rather than a highlighted
              row, so walking in and pressing the button is one gesture. */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="me-auto flex items-center gap-2.5">
              <Toggle checked={hidden} label={t('pick.hidden')} hideLabel onChange={showHidden} />
              {/* The switch carries the name, so the words only widen its target. */}
              <span className="cursor-pointer select-none text-subline text-stone-textSub" aria-hidden onClick={() => showHidden(!hidden)}>
                {t('pick.hidden')}
              </span>
            </span>
            <Button label={t('pick.cancel')} labelKey="pick.cancel" glyph={<IconClose />} onClick={onClose} />
            <Button
              label={t('pick.choose')}
              labelKey="pick.choose"
              glyph={<IconCheck />}
              tone="accent"
              disabled={!at || busy}
              onClick={() => {
                if (at) onPick(at)
              }}
            />
          </div>
        </Card>
      </div>
    </div>,
    document.body,
  )
}

/** The button that opens it, sized to sit beside a field. */
export function PickButton({ onClick }: { onClick: () => void }) {
  const { t } = useT()
  return (
    <IconAction title={t('pick.open')} labelKey="pick.open" onClick={onClick}>
      <IconFolder />
    </IconAction>
  )
}
