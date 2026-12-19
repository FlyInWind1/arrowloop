import { useMemo, type ReactNode } from 'react'
import { componentText, FolderNoAnswer, type FolderWindowText, type TileMark } from '@glimstone/core'
import { FolderWindow } from '@glimstone/react/FolderWindow'

import { pickMark } from './brandMarks'
import { IconAction } from './IconAction'
import { IconFolder, IconTabStorage } from './glyphs'
import { errorText } from '../lib/errorText'
import { useHost } from '../lib/host'
import { useT, type Translate } from '../lib/i18n'
import { nameAndKind, providerName } from '../lib/optionHint'
import { pickTrouble, silentTarget, withPatience } from '../lib/outOfReach'
import { useRemembered } from '../lib/remember'
import { labelledSide } from '../lib/targetLabels'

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
  const { t, lang } = useT()
  const host = useHost()
  // One choice for every picker in this browser, since a hidden folder wanted
  // for one field is usually wanted for the next.
  const [hidden, setHidden] = useRemembered('arrowloop.picker.hidden', false, isBoolean)

  const text = useMemo(
    (): FolderWindowText => ({
      ...componentText(lang).folderWindow,
      title: t('pick.title'),
      selected: t('pick.chosen'),
      places: t('pick.roots'),
      search: t('pick.search'),
      none: t('pick.noMatch'),
      up: t('pick.up'),
      loading: t('pick.loading'),
      empty: t('pick.empty'),
      noAnswer: t('pick.noAnswer', { target: '{place}' }),
      retry: t('pick.retry'),
      newFolder: t('pick.newFolder'),
      create: t('pick.create'),
      hidden: t('pick.hidden'),
      choose: t('pick.choose'),
      cancel: t('pick.cancel'),
    }),
    [t, lang],
  )

  if (!open) return null

  // The band reads a target by its label where the engine names it by its id.
  // A target that does not answer gets a way to ask again, and any other
  // refusal says what the target lacks or what the engine said.
  const browse = (path: string, withHidden: boolean) =>
    withPatience(host.browse(path || undefined, withHidden)).then(
      (listing) => ({ ...listing, shown: listing.shown || labelledSide(listing.path) }),
      (e: unknown) => {
        throw silentTarget(path, e) !== undefined ? new FolderNoAnswer() : new Error(pickTrouble(path, e, t))
      },
    )
  const makeFolder =
    host.makeDir &&
    ((parent: string, name: string) =>
      host.makeDir!(parent, name).then(
        (made) => made.path,
        (e: unknown) => {
          throw new Error(errorText(t, e))
        },
      ))

  return (
    <FolderWindow
      key={start}
      path={start}
      browse={browse}
      makeFolder={makeFolder}
      places={known.map((k) => ({ path: k.value, label: k.label, sub: k.sub, mark: k.mark, whole: !k.browse }))}
      showHidden={hidden}
      onShowHiddenChange={setHidden}
      title={host.name ? t('pick.titleOn', { name: host.name }) : undefined}
      text={text}
      onPick={onPick}
      onClose={onClose}
    />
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
