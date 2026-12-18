import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { copyText } from '@glimstone/core'
import { ConnectionRow } from '@glimstone/react/ConnectionRow'
import { Popover } from '@glimstone/react/Popover'

import { InfoBubble } from '../lib/glimstone/InfoBubble'
import { Empty, Rows, Stack } from '../components/Shell'
import { EmptyPicture, type EmptyKind } from '../components/emptyArt'
import { Dialog } from '../components/Dialog'
import { IconAction } from '../components/IconAction'
import { ProviderPicker } from '../components/ProviderPicker'
import { Since } from '../components/Since'
import { Card } from '../lib/glimstone/Card'
import { Badge } from '../lib/glimstone/Badge'
import { SubCard } from '../lib/glimstone/SubCard'
import { Button } from '../lib/glimstone/Button'
import { ConfirmWindow } from '../components/ConfirmWindow'
import {
  IconCheck,
  IconCheckDraw,
  IconClose,
  IconCopy,
  IconFolder,
  IconSave,
  IconShieldOff,
  IconShieldOn,
  IconTabStorage,
  IconTrash,
} from '../components/glyphs'
import { pickMark } from '../components/brandMarks'
import { PickedBrand } from '../components/PickedBrand'
import { Choice, FieldRow, Text } from '../components/Field'
import { replay } from '../lib/animate'
import {
  api,
  type Backend,
  type CheckAnswer,
  type DriveCandidate,
  type Provider,
  type Remote,
  type SetupQuestion,
  type Share,
  type Usage,
  type Volume,
} from '../lib/api'
import { bytes } from '../lib/bytes'
import { groupStage } from '../lib/controls'
import { isLocalTarget } from '../lib/localTarget'
import { useT } from '../lib/i18n'
import { useToast } from '../lib/toast'
import { nameAndKind, optionHint, providerName } from '../lib/optionHint'
import { optionLabel } from '../lib/optionNames'
import { oneTimeCode, questionHint, questionLabel, typedAnswer } from '../lib/setupQuestion'
import { suggestTargetName, TARGET_LABEL_MAX } from '../lib/targetName'
import { driveCount, setTargetCount } from '../lib/targetCount'
import { errorText } from '../lib/errorText'
import { FTP_TLS, ftpTls, withFtpTls } from '../lib/ftpTls'
import { KDRIVE_ROOTS, kdriveRoot, kdriveRootValue } from '../lib/kdriveRoot'
import { ToggleRow } from '../components/ToggleRow'
import { TargetId, UpstreamsPick, WrapPick } from '../components/WrappedTarget'
import { PEER, PeerPick } from '../components/PeerTarget'
import { SecretRow } from './settings/rows'
import { ShareRow, useSharedFoldersHere } from './settings/SharesCard'
import { failureLine, type Failure } from '../lib/failure'
import { CERTIFICATE_KEY, type RefusedCertificate } from '../lib/certificate'
import { FLAGS_KEY } from '../lib/rcloneFlags'
import { anySaved } from '../lib/savedSettings'
import { checkWord, relayOnlyWhy } from '../lib/targetCheck'
import { unpairedClient } from '../lib/clientPair'
import { withTargetIds } from '../lib/wrappedTarget'

/**
 * The storage targets and registered drives a job's sides can point at: one
 * card of tiles that each add a kind of target, and one list of every target
 * there is, with the folders this instance shares where it pairs.
 */
export function Targets() {
  const { t } = useT()
  const [remotes, setRemotes] = useState<Remote[]>([])
  const [backends, setBackends] = useState<Backend[]>([])
  const [providers, setProviders] = useState<Provider[]>([])
  const [unlisted, setUnlisted] = useState<Backend[]>([])
  const [volumes, setVolumes] = useState<Volume[]>([])
  const [drives, setDrives] = useState({ registering: false, letters: false })
  const [error, setError] = useState<string | null>(null)
  const [registering, setRegistering] = useState(false)
  const [adding, setAdding] = useState<Group | null>(null)
  const [editing, setEditing] = useState<Remote | null>(null)
  const shared = useSharedFoldersHere()

  const refresh = useCallback(() => {
    const targets = api.remotes().then((r) => {
      setRemotes(r.remotes)
      setBackends(r.backends)
      setProviders(r.providers ?? [])
      setUnlisted(r.unlisted ?? [])
      return r.remotes.length
    })
    const registered = api.volumes().then((v) => {
      setVolumes(v.volumes)
      setDrives({ registering: v.registering, letters: v.letters })
      return driveCount(v)
    })
    Promise.all([targets, registered])
      .then(([saved, drives]) => {
        setError(null)
        setTargetCount({ targets: saved, drives })
      })
      .catch((e: Error) => setError(e.message))
  }, [])

  useEffect(refresh, [refresh])

  // A saved target only remembers its rclone type, which several groups share
  // (s3 above all), so the groups claim backends in order: clouds, then
  // storage, and the protocols take the rest. No row appears twice.
  const listed = useMemo(() => {
    const cloud = new Set(providers.filter((p) => p.group === 'cloud').map((p) => p.backend))
    const store = new Set(providers.filter((p) => p.group === 'storage' && !cloud.has(p.backend)).map((p) => p.backend))
    const groupOf = (r: Remote): Group => (cloud.has(r.type) ? 'cloud' : store.has(r.type) ? 'storage' : 'protocol')
    return GROUPS.flatMap((group) => remotes.filter((r) => groupOf(r) === group).map((r) => ({ remote: r, group })))
  }, [remotes, providers])

  const shares = shared?.shares ?? []
  const done = (saved: boolean) => {
    setAdding(null)
    setEditing(null)
    if (saved) refresh()
  }

  return (
    <Stack>
      {error && (
        <Card title={t('error.unreachable')}>
          <p className="text-subline text-statusFail">{error}</p>
        </Card>
      )}
      <Card title={t('targets.addTitle')} hueIndex={0}>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-3">
          {shared && (
            <AddTile art="shares" title={t('shares.add')} sub={t('targets.shareSub')} onClick={shared.add} newId="shared-folders" />
          )}
          {/* Clouds hand over folders, bucket stores a container with a key and
              a secret, and servers need a machine and an address (plain S3
              included, although it is Amazon's). */}
          <AddTile art="cloud" title={t('targets.cloudTile')} sub={t('targets.cloudSub')} onClick={() => setAdding('cloud')} newId="provider-names" />
          <AddTile art="storage" title={t('targets.storage')} sub={t('targets.storageSub')} onClick={() => setAdding('storage')} />
          <AddTile art="protocol" title={t('targets.serverTile')} sub={t('targets.serverSub')} onClick={() => setAdding('protocol')} newWay="connect" />
          {drives.registering && (
            <AddTile art="drives" title={t('targets.registerDrive')} sub={t('targets.driveSub')} onClick={() => setRegistering(true)} />
          )}
        </div>
      </Card>
      {(listed.length > 0 || shares.length > 0 || shared?.error) && (
        <Card title={t('targets.yours')} hueIndex={1}>
          {/* Every row as tall as one with its space bar, so the bands line up. */}
          <div className="flex flex-col gap-2 [&>.glim-connection]:min-h-[7rem] [&>.glim-connection>.glim-connection-main]:justify-center">
            {listed.map(({ remote }, i) => (
              <RemoteRow
                key={remote.name}
                remote={remote}
                newId={i === 0 ? 'target-rows' : undefined}
                onEdit={() => setEditing(remote)}
                onChanged={refresh}
              />
            ))}
            {shared &&
              shares.map((share) => (
                <ShareRow key={share.id} share={share} onEdit={() => shared.edit(share)} onRemove={() => shared.remove(share)} />
              ))}
          </div>
          {shared?.error && <p className="text-subline text-statusFail">{shared.error}</p>}
        </Card>
      )}
      {volumes.length > 0 && <Drives volumes={volumes} letters={drives.letters} onChanged={refresh} />}

      {adding && (
        <AddTarget
          title={t(ADD_TITLE[adding])}
          backends={backends}
          providers={providers.filter((p) => p.group === adding || (adding === 'protocol' && p.group === 'layered'))}
          // The backends no provider covers are protocols, by their rclone names.
          unlisted={adding === 'protocol' ? unlisted : []}
          targets={remotes}
          onDone={done}
        />
      )}
      {editing && (
        <RemoteForm
          title={t('targets.editTitle', { name: editing.label || editing.name })}
          backends={backends}
          targets={remotes}
          existing={editing}
          // The engine identifies the product from the target's settings
          // (internal/remotes/identify.go).
          provider={providers.find((x) => x.id === editing.provider) ?? null}
          onDone={done}
        />
      )}
      {registering && (
        <DriveForm
          letters={drives.letters}
          onDone={(saved) => {
            setRegistering(false)
            if (saved) refresh()
          }}
        />
      )}
    </Stack>
  )
}

const GROUPS = ['cloud', 'storage', 'protocol'] as const

type Group = (typeof GROUPS)[number]

const ADD_TITLE = { cloud: 'targets.addCloud', storage: 'targets.addBucket', protocol: 'targets.addServer' } as const

/**
 * One way to add a target, as a tile with the picture of its kind. The
 * What's new marks the picker's changes wait on stand on the tiles
 * that open it: the names of the services, which start with the clouds, and
 * the protocols' own forms, behind the servers' tile.
 */
function AddTile({
  art,
  title,
  sub,
  onClick,
  newId,
  newWay,
}: {
  art: EmptyKind
  title: string
  sub: string
  onClick: () => void
  newId?: string
  newWay?: string
}) {
  return (
    <button
      type="button"
      data-new={newId}
      data-new-way={newWay}
      onClick={onClick}
      className="glim-choice grid-cols-1 content-start justify-items-start gap-4"
    >
      <span className="glim-choice-art">
        <EmptyPicture kind={art} />
      </span>
      <span>
        <span className="glim-choice-title">{title}</span>
        <span className="glim-choice-sub">{sub}</span>
      </span>
    </button>
  )
}

/**
 * Adding picks a product first, then shows that backend's fields in the same
 * window, so nobody has to know Nextcloud is "webdav". Back returns to the
 * products with the search as it was.
 */
function AddTarget({
  title,
  backends,
  providers,
  unlisted,
  targets,
  onDone,
}: {
  title: string
  backends: Backend[]
  providers: Provider[]
  unlisted: Backend[]
  targets: Remote[]
  onDone: (saved: boolean) => void
}) {
  const { t, lang } = useT()
  const [picked, setPicked] = useState<Picked | null>(null)
  const form = useRemoteForm({ backends, picked, targets, onDone })
  const { trying, tried, checking, busy, kind, name, unpaired } = form

  return (
    <ProviderPicker
      title={title}
      providers={providers}
      unlisted={unlisted}
      onPick={(choice) =>
        setPicked(typeof choice === 'string' ? { kind: choice, provider: null } : { kind: choice.backend, provider: choice })
      }
      form={picked ? form.body : undefined}
      // The words stay put, so the buttons keep their width. Colour, glyph
      // and the bubble carry the verdict.
      actions={[
        {
          label: t('targets.check'),
          labelKey: 'targets.check',
          glyph: trying || !tried ? undefined : tried.ok ? <IconCheck /> : <IconClose />,
          tone: trying || !tried ? undefined : tried.ok ? 'ok' : 'danger',
          busy: trying,
          title:
            trying || !tried
              ? undefined
              : tried.ok
                ? t('targets.checkOk')
                : tried.reason
                  ? failureLine(tried.reason, tried.failure, t, lang)
                  : t('targets.checkFailed'),
          disabled: busy || trying || !kind,
          attrs: tried && !tried.ok && !trying ? { className: 'glim-shake' } : undefined,
          onClick: () => {
            void form.tryIt()
            return false
          },
        },
        {
          label: t('targets.save'),
          labelKey: 'targets.save',
          glyph: <IconSave />,
          primary: true,
          busy: checking,
          title: checking ? t('targets.checking') : undefined,
          disabled: busy || checking || !name.trim() || !kind || !!unpaired,
          attrs: form.unsaved > 0 && !busy ? { className: 'glim-shake' } : undefined,
          onClick: () => {
            void form.save()
            return false
          },
        },
      ]}
      onBack={() => setPicked(null)}
      onClose={() => onDone(false)}
    />
  )
}

/** The settings that name where a target leads, in the order they are looked for. */
const PLACE_KEYS = ['host', 'url', 'endpoint', 'server']

/**
 * One target as a connection row: its brand on the tile, its name, whether it
 * is connected and where it leads, and its test, edit and delete. A test it
 * runs on its own as it shows is said in a badge, so an unreachable row does
 * not shake its button as the page appears; one somebody pressed answers on
 * the button too.
 */
function RemoteRow({
  remote,
  newId,
  onEdit,
  onChanged,
}: {
  remote: Remote
  newId?: string
  onEdit: () => void
  onChanged: () => void
}) {
  const { t, lang } = useT()
  const [checking, setChecking] = useState(false)
  const [result, setResult] = useState<CheckAnswer | null>(null)
  const [asked, setAsked] = useState(false)
  // How full the target is, fetched on the same press once the check has
  // succeeded.
  const [usage, setUsage] = useState<Usage | null>(null)
  // Deleting a target takes its credentials, which nothing here can restore.
  const [confirming, setConfirming] = useState(false)
  // Kept on the row rather than in a toast, which is gone in seconds while
  // the target it was about stays in the list.
  const [notDeleted, setNotDeleted] = useState('')

  async function check(pressed = false) {
    setChecking(true)
    setAsked(pressed)
    setResult(null)
    setUsage(null)
    try {
      const answer = await api.checkRemote(remote.name, pressed)
      setResult(answer)
      if (answer.ok) {
        // Many targets cannot report their space; that is no failure.
        try {
          setUsage(await api.aboutRemote(remote.name, pressed))
        } catch {
          setUsage(null)
        }
      }
    } catch (e) {
      setResult({ ok: false, reason: (e as Error).message })
    } finally {
      setChecking(false)
    }
  }

  // A folder on this device has nothing to connect to, so only a target
  // elsewhere says whether it is connected, and does so as soon as it shows.
  const local = isLocalTarget(remote)
  useEffect(() => {
    if (!local) void check()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remote.name, local])

  const label = remote.label || remote.name
  // Where it leads, without the scheme and the path a web address carries.
  const place = PLACE_KEYS.map((key) => remote.settings.find((s) => s.key === key && !s.secret)?.value)
    .find(Boolean)
    ?.replace(/^[a-z]+:\/\//, '')
    .replace(/\/.*$/, '')
  const failed = !!result && !result.ok && !result.unchecked
  const relayOnly = result ? relayOnlyWhy(result) : undefined
  const why = failed && result.reason ? failureLine(result.reason, result.failure, t, lang) : relayOnly ? t(relayOnly) : ''

  return (
    <ConnectionRow
      data-new={newId}
      name={label}
      // The engine identifies the product and its mark from the saved
      // settings (internal/remotes/identify.go).
      mark={pickMark(remote.mark) ?? <IconTabStorage />}
      status={place}
      badges={
        failed ? (
          <Badge tone="fail">{t('targets.checkFailed')}</Badge>
        ) : relayOnly ? (
          <Badge tone="warn">{t('targets.relayOnly')}</Badge>
        ) : (
          result && <Badge tone={result.unchecked ? 'neutral' : 'ok'}>{t(checkWord(result))}</Badge>
        )
      }
      test={{
        busy: checking,
        tone: checking || !result || relayOnly ? undefined : result.ok ? 'ok' : asked ? 'danger' : undefined,
        title: t('targets.checkHint'),
        ...(result && { title: why || t(checkWord(result)) }),
      }}
      text={{ test: t('targets.check'), edit: t('action.edit'), remove: t('action.delete') }}
      labelKeys={{ test: 'targets.check', edit: 'action.edit', remove: 'action.delete' }}
      onTest={() => {
        if (!checking) void check(true)
      }}
      onEdit={onEdit}
      onRemove={() => setConfirming(true)}
    >
      {why && <p className="glim-connection-status">{why}</p>}
      {notDeleted && (
        <p data-new="target-in-use" className="glim-connection-status" role="alert">
          {notDeleted}
        </p>
      )}
      {usage && <UsageBar usage={usage} label={space(usage, t)} />}

      {confirming && (
        <ConfirmWindow
          title={t('confirm.deleteRemote')}
          message={t('confirm.deleteRemoteStakes', { name: label })}
          confirmLabel={t('confirm.delete')}
          confirmGlyph={<IconTrash />}
          cancelLabel={t('confirm.cancel')}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false)
            setNotDeleted('')
            api
              .deleteRemote(remote.name)
              .then(onChanged)
              .catch((e: Error) => setNotDeleted(errorText(t, e)))
          }}
        />
      )}
    </ConnectionRow>
  )
}

/** The share of a target in use, where it reports both what it holds and what it can. */
function usedShare(usage: Usage): number | null {
  if (!usage.supported || !usage.total) return null
  const used = usage.used ?? (usage.free !== undefined ? usage.total - usage.free : undefined)
  return used === undefined ? null : Math.min(1, Math.max(0, used / usage.total))
}

/**
 * How full a target is, as a short bar beside where it leads. The fill
 * sloshes at its end like every fill level in GlimStone, as lively as the
 * motion setting allows and level at "off" or under reduced motion.
 */
function UsageBar({ usage, label }: { usage: Usage; label: string }) {
  const { t, lang } = useT()
  const share = usedShare(usage)
  if (share === null || !usage.total) return null
  const percent = Math.round(share * 100)
  const used = usage.used ?? usage.total - (usage.free ?? 0)
  const free = usage.free ?? usage.total - used
  return (
    <span data-new="target-space" className="mt-1 flex w-full max-w-[26rem] flex-col gap-1.5">
      <span
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="block h-2 w-full overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--stone-text-muted)_18%,transparent)]"
      >
        <span
          className={`glim-slosh-edge block h-full rounded-full ${share >= 0.9 ? 'bg-statusFailSolid' : share >= 0.75 ? 'bg-statusWarnSolid' : 'bg-accent'}`}
          style={{ width: `${Math.max(percent, 2)}%` }}
        >
          <span className="glim-slosh-pop-bar" />
          <span className="glim-slosh-pop-bar" />
        </span>
      </span>
      <span className="glim-num flex justify-between gap-4 text-meta text-stone-textSub">
        <span>{t('targets.spaceUsed', { used: bytes(used, lang) })}</span>
        <span>{t('targets.spaceFree', { free: bytes(free, lang), total: bytes(usage.total, lang) })}</span>
      </span>
    </span>
  )
}

/**
 * How full a target is, in words, as far as the target said. A bucket store
 * with no quota says nothing rather than a figure at zero.
 */
function space(usage: Usage, t: ReturnType<typeof useT>['t']): string {
  if (!usage.supported) return ''
  const total = usage.total
  const used = usage.used ?? (total !== undefined && usage.free !== undefined ? total - usage.free : undefined)
  if (usage.free !== undefined && total !== undefined) return t('targets.spaceFree', { free: bytes(usage.free), total: bytes(total) })
  if (used !== undefined) return t('targets.spaceUsed', { used: bytes(used) })
  if (total !== undefined) return t('targets.spaceTotal', { total: bytes(total) })
  return ''
}

/** Which product or bare backend the picker chose, before the form opens. */
type Picked = { kind: string; provider: Provider | null }

/**
 * A target's form, built from the option metadata rclone carries for each
 * backend, so it stays right as backends gain options. The product's mark
 * and name stand above the questions most targets need, and every other
 * setting is folded away below them. The fields come back as `body` for the
 * window around them, which also holds the buttons.
 */
function useRemoteForm({
  backends,
  picked,
  edited,
  targets,
  existing,
  onDone,
}: {
  backends: Backend[]
  /** What the provider picker chose, for a new target. */
  picked?: Picked | null
  /** The product a saved target was made from, null when the engine cannot tell. */
  edited?: Provider | null
  /** Every saved target: a suggested name must not collide, and a wrapping target picks one. */
  targets: Remote[]
  existing?: Remote
  onDone: (saved: boolean) => void
}) {
  const { t, lang } = useT()
  const push = useToast()
  const provider = existing ? edited : (picked?.provider ?? null)
  const preset = provider?.preset
  // The name is suggested from the product's own, numbered when taken (`OpenCloud-2`).
  const start = () => ({
    name: existing
      ? existing.label || existing.name
      : provider
        ? suggestTargetName(
            provider.name,
            targets.map((r) => r.label || r.name),
          )
        : '',
    values: withTargetIds(
      { ...(preset ?? {}), ...Object.fromEntries((existing?.settings ?? []).map((s) => [s.key, s.value])) },
      targets,
      (existing?.type ?? picked?.kind) === 'combine',
    ),
  })
  const [name, setName] = useState(() => start().name)
  const kind = existing?.type ?? picked?.kind ?? backends[0]?.name ?? ''
  const [values, setValues] = useState<Record<string, string>>(() => start().values)
  const [busy, setBusy] = useState(false)
  const [checking, setChecking] = useState(false)
  const [trying, setTrying] = useState(false)
  /** The result of a test run before saving. */
  const [tried, setTried] = useState<CheckAnswer | null>(null)
  /** What rclone's setup left to choose at the last test. */
  const [question, setQuestion] = useState<SetupQuestion | null>(null)
  // Count failed tests and saves, so each one remounts its button and shakes it again.
  const [refused, setRefused] = useState(0)
  const [unsaved, setUnsaved] = useState(0)
  /** Why the engine refused the name, said under the field. */
  const [nameRefused, setNameRefused] = useState('')

  const backend = useMemo(() => backends.find((b) => b.name === kind), [backends, kind])
  // rclone's required and essential options first; s3 alone has fourteen
  // others. A setting the chosen product already presets (the WebDAV vendor
  // for Nextcloud) is no question, so it waits with the rest.
  const [first, rest] = useMemo(() => {
    const options = backend?.options ?? []
    const main = options.filter((o) => (o.required || o.essential) && (!preset || preset[o.name] === undefined))
    return [main, options.filter((o) => !main.includes(o))]
  }, [backend, preset])
  // Folded until opened, unless one of them is already set on this target.
  const [moreOpen, setMoreOpen] = useState<boolean>()
  const moreShown = moreOpen ?? anySaved(existing?.settings ?? [], [...rest.map((o) => o.name), FLAGS_KEY])
  const unpaired = unpairedClient(backend, values)

  /**
   * Tests the settings save would send, preset included, without writing
   * anything (internal/remotes/trycheck.go).
   */
  async function tryIt(sent = values) {
    setTrying(true)
    setTried(null)
    try {
      const filled = Object.fromEntries(Object.entries(sent).filter(([, value]) => value !== ''))
      // The name lets the engine fill in the saved secrets this form never
      // received.
      const answer = await api.tryRemote(kind, { ...(preset ?? {}), ...filled }, existing?.name)
      // A question is no verdict: the form shows the choice, its hint in the
      // bubble beside it, and the next test sends the choice.
      if (answer.question) {
        setQuestion(answer.question)
        return
      }
      setTried(answer)
      if (!answer.ok) setRefused((n) => n + 1)
    } catch (e) {
      setTried({ ok: false, reason: (e as Error).message })
      setRefused((n) => n + 1)
    } finally {
      setTrying(false)
    }
  }

  /** Holds the target to the certificate the test refused, and tests again with it. */
  function trust(fingerprint: string) {
    const next = { ...values, [CERTIFICATE_KEY]: fingerprint }
    setValues(next)
    void tryIt(next)
  }
  const pinned = values[CERTIFICATE_KEY] ?? ''
  const refusedCert = backend?.trustsCertificate && tried && !tried.ok ? tried.certificate : undefined

  async function save() {
    setBusy(true)
    try {
      // An empty field clears its setting, so only filled fields and existing
      // settings are sent, not every untouched option.
      const filled = Object.fromEntries(
        Object.entries(values).filter(([key, value]) => value !== '' || existing?.settings.some((s) => s.key === key)),
      )
      const label = name.trim()
      // A rename keeps the id, so the jobs on the target keep their sides.
      const { saved } = existing
        ? await api.saveRemote(existing.name, kind, filled, label)
        : await api.addRemote(label, kind, filled)
      // Checked after saving, so a typo shows at once rather than as a failed
      // run. The answer never blocks, since the server may simply be off.
      setBusy(false)
      setChecking(true)
      try {
        const answer = await api.checkRemote(saved)
        if (!answer.ok)
          push(t('targets.savedButUnreachable', { reason: failureLine(answer.reason ?? '', answer.failure, t, lang) }), 'fail')
      } catch {
        // A check that could not run says nothing about the target.
      } finally {
        setChecking(false)
      }
      onDone(true)
    } catch (e) {
      setUnsaved((n) => n + 1)
      // The test is where the form asks the question the save is waiting for.
      const { code, failure } = e as { code?: string; failure?: Failure }
      if (code === 'setup-question') void tryIt()
      else if (code === 'target-name-taken') setNameRefused(errorText(t, e))
      else push(failure ? failureLine((e as Error).message, failure, t, lang) : (e as Error).message, 'fail')
    } finally {
      setBusy(false)
    }
  }

  // A stored secret arrives as the placeholder and goes back untouched unless
  // it is changed, which tells the engine to keep it (remotes.Save). An empty
  // field shows rclone's name, which its documentation uses, and the default
  // goes in the bubble, where nobody takes it for a value already filled in.
  // A target cannot be built on itself.
  const others = useMemo(() => targets.filter((r) => r.name !== existing?.name), [targets, existing])
  const setOption = (key: string) => (next: string) => setValues((prev) => ({ ...prev, [key]: next }))

  // Explicit TLS is part of the TLS choice, and a shared folder is picked
  // under its device.
  const folded = (name: string) => (kind === 'ftp' && name === 'explicit_tls') || (kind === PEER && name === 'share')

  const plainField = (o: Backend['options'][number]) =>
    folded(o.name) ? null : kind === PEER && o.name === 'member' ? (
      <PeerPick key={o.name} values={values} onChange={(next) => setValues((prev) => ({ ...prev, ...next }))} />
    ) : o.name === 'remote' ? (
      <WrapPick
        key={o.name}
        label={optionLabel(o.name, t, kind)}
        hint={optionHint(o, t, provider)}
        value={values.remote ?? ''}
        targets={others}
        onChange={setOption('remote')}
      />
    ) : o.name === 'upstreams' ? (
      <UpstreamsPick
        key={o.name}
        label={optionLabel(o.name, t, kind)}
        hint={optionHint(o, t, provider)}
        value={values.upstreams ?? ''}
        targets={others}
        combine={kind === 'combine'}
        onChange={setOption('upstreams')}
      />
    ) : kind === 'kdrive' && o.name === 'root_folder_id' ? (
      <KdriveRootField
        key={o.name}
        value={values.root_folder_id ?? ''}
        onChange={(next) => setValues((prev) => ({ ...prev, root_folder_id: next }))}
      />
    ) : kind === 'ftp' && o.name === 'tls' ? (
      <FieldRow key={o.name} label={t('targets.ftpTls')} hint={t('targets.ftpTlsHint')}>
        <span data-new="target-switches" className="flex w-full">
          <Choice
            value={ftpTls(values)}
            onChange={(mode) => setValues((prev) => withFtpTls(prev, mode))}
            label={t('targets.ftpTls')}
            options={FTP_TLS.map((mode) => ({ value: mode, label: t(`targets.ftpTls.${mode}`) }))}
          />
        </span>
      </FieldRow>
    ) : o.type === 'bool' ? (
      // Off is left unsaved where it is rclone's default, as an untouched
      // field would be.
      <ToggleRow
        key={o.name}
        label={optionLabel(o.name, t, kind)}
        hint={optionHint(o, t, provider)}
        checked={(values[o.name] || o.default) === 'true'}
        onChange={(on) => setValues((prev) => ({ ...prev, [o.name]: String(on) === o.default ? '' : String(on) }))}
      />
    ) : o.secret ? (
      <SecretRow
        key={o.name}
        label={optionLabel(o.name, t, kind)}
        hint={optionHint(o, t, provider)}
        value={values[o.name] ?? ''}
        onChange={(next) => setValues((prev) => ({ ...prev, [o.name]: next }))}
        placeholder={o.name}
        hidePlaceholderOnFocus
      />
    ) : (
      <FieldRow key={o.name} label={optionLabel(o.name, t, kind)} hint={optionHint(o, t, provider)}>
        {kind === 'smb' && o.name === 'host' ? (
          <ShareHost
            label={optionLabel(o.name, t, kind)}
            value={values.host ?? ''}
            onChange={(next) => setValues((prev) => ({ ...prev, host: next }))}
            placeholder={o.name}
            // The account comes along where the field is still empty; the
            // password cannot be read back from Windows.
            onShare={(picked) =>
              setValues((prev) => ({
                ...prev,
                host: picked.host,
                ...(picked.user && !prev.user ? { user: picked.user } : {}),
                ...(picked.domain && !prev.domain ? { domain: picked.domain } : {}),
              }))
            }
          />
        ) : (
          <span data-new={NEW_FIELDS[`${kind}.${o.name}`]} className="flex w-full">
            <Text
              value={values[o.name] ?? ''}
              onChange={(next) => setValues((prev) => ({ ...prev, [o.name]: next }))}
              placeholder={o.name}
              hidePlaceholderOnFocus
              label={optionLabel(o.name, t, kind)}
              mono
            />
          </span>
        )}
      </FieldRow>
    )

  const marked = (o: Backend['options'][number]) => {
    if (o.name === '2fa' && (kind === 'mega' || kind === 'protondrive')) return 'two-factor-once'
    if (o.name === 'share' && kind === 'smb') return 'smb-share'
    return undefined
  }
  const field = (o: Backend['options'][number]) => {
    const newId = marked(o)
    return newId ? (
      <div key={o.name} data-new={newId}>
        {plainField(o)}
      </div>
    ) : (
      plainField(o)
    )
  }

  // The picker stays open while a pick's form comes and goes, so each pick
  // starts its form afresh.
  const [shown, setShown] = useState(picked)
  if (shown !== picked) {
    setShown(picked)
    setName(start().name)
    setNameRefused('')
    setValues(start().values)
    setTried(null)
    setQuestion(null)
    setMoreOpen(undefined)
  }

  const body = (
    <div className="flex flex-col gap-4 py-2">
      <PickedBrand
        mark={pickMark(provider?.mark) ?? <IconTabStorage />}
        name={provider ? nameAndKind(providerName(provider, t)).name : kind}
      />
      {/* An OAuth token needs a browser at the provider's sign-in page on the
          engine's machine, which this interface cannot open, so the form
          names the command that produces one. */}
      {backend?.needsToken && (
        <p className="flex items-start gap-2 text-subline text-stone-textMuted">
          <InfoBubble tip={t('targets.tokenHowTo', { backend: backend.name })} />
          <span>{t('targets.tokenNeeded', { backend: backend.name })}</span>
        </p>
      )}
      {/* No backend type on screen: the picker already chose it in terms of
          products. */}
      <FieldRow label={t('targets.remoteName')} hint={t('targets.remoteNameHint')}>
        <Text
          value={name}
          onChange={(next) => {
            setName(next)
            setNameRefused('')
          }}
          placeholder={t('targets.namePlaceholder')}
          label={t('targets.remoteName')}
          maxLength={TARGET_LABEL_MAX}
        />
      </FieldRow>
      {nameRefused && (
        <p role="alert" className="text-subline text-statusFail">
          {nameRefused}
        </p>
      )}
      {existing && <TargetId id={existing.name} />}
      {first.map(field)}
      {question && (
        <FieldRow label={t(questionLabel(question))} hint={t(questionHint(question))}>
          <span data-new="target-setup-choice" className="flex w-full">
            {typedAnswer(question) ? (
              <Text
                value={values[question.name] ?? ''}
                onChange={(next) => setValues((prev) => ({ ...prev, [question.name]: next }))}
                label={t(questionLabel(question))}
                code={oneTimeCode(question)}
                mono
              />
            ) : (
              <Choice
                value={values[question.name] ?? ''}
                onChange={(next) => setValues((prev) => ({ ...prev, [question.name]: next }))}
                label={t(questionLabel(question))}
                options={[
                  { value: '', label: t('targets.question.pick') },
                  ...question.choices.map((c) => ({ value: c.value, label: c.help || c.value })),
                ]}
              />
            )}
          </span>
        </FieldRow>
      )}
      {/* Shown to compare with the fingerprint the provider publishes:
          saving holds the target to this key. */}
      {tried?.hostKey && (
        <p data-new="sftp-host-key" className="flex flex-wrap items-center gap-x-2 text-subline text-stone-textMuted">
          <span className="flex items-center gap-1.5">
            {t('targets.hostKey')}
            <InfoBubble tip={t('targets.hostKeyHint')} />
          </span>
          <span className="font-mono text-stone-text [overflow-wrap:anywhere]">{tried.hostKey}</span>
        </p>
      )}
      {refusedCert ? (
        <CertificateOffer cert={refusedCert} busy={trying} onTrust={() => trust(refusedCert.fingerprint)} />
      ) : (
        pinned && (
          <SubCard
            title={t('targets.certificate.trusted')}
            hint={t('targets.certificate.trustedHint')}
            end={
              <Button
                label={t('targets.certificate.remove')}
                labelKey="targets.certificate.remove"
                glyph={<IconShieldOff />}
                onClick={() => setValues((prev) => ({ ...prev, [CERTIFICATE_KEY]: '' }))}
              />
            }
          >
            <p className="font-mono text-subline text-stone-text [overflow-wrap:anywhere]">{pinned}</p>
          </SubCard>
        )
      )}
      <section className="flex flex-col gap-4">
          <button
            type="button"
            aria-expanded={moreShown}
            onClick={() => setMoreOpen(!moreShown)}
            className="glim-btn-subtle flex h-[var(--btn-h)] items-center gap-1.5 self-start rounded-control bg-stone-surface2 px-3 text-body font-semibold text-stone-text outline-none transition hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus-ring)"
          >
            <svg
              aria-hidden
              width="10"
              height="10"
              viewBox="0 0 10 10"
              className={`glim-btn-glyph transition-transform ${moreShown ? '' : '-rotate-90 rtl:rotate-90'}`}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            >
              <path d="M2 4l3 3 3-3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {t('targets.moreSettings')}
          </button>
          {moreShown && (
            <div role="region" aria-label={t('targets.moreSettings')} className="flex flex-col gap-4">
              {rest.map(field)}
              <FieldRow label={t('targets.flags')} hint={t('targets.flagsHint')}>
                <span data-new="target-flags" className="flex w-full">
                  <Text
                    value={values[FLAGS_KEY] ?? ''}
                    onChange={setOption(FLAGS_KEY)}
                    placeholder="--disable-http2"
                    hidePlaceholderOnFocus
                  />
                </span>
              </FieldRow>
            </div>
          )}
        </section>
      {/* Below the folded settings, so it shows while they are closed. */}
      {unpaired && (
        <p role="alert" className="text-subline text-statusFail">
          {t('targets.clientPair')}
        </p>
      )}
    </div>
  )

  return { body, kind, name, busy, checking, trying, tried, refused, unsaved, unpaired, tryIt, save }
}

/** A saved target's form in a window of its own. */
function RemoteForm({
  title,
  backends,
  targets,
  provider,
  existing,
  onDone,
}: {
  title: string
  backends: Backend[]
  targets: Remote[]
  provider: Provider | null
  existing: Remote
  onDone: (saved: boolean) => void
}) {
  const { t, lang } = useT()
  const form = useRemoteForm({ backends, edited: provider, targets, existing, onDone })
  const { trying, tried, refused, unsaved, busy, checking, kind, name, unpaired } = form

  return (
    <Dialog
      title={title}
      width="wide"
      onClose={() => onDone(false)}
      closeOnBackdrop={false}
      footer={
        <>
          <Button label={t('targets.cancel')} labelKey="targets.cancel" glyph={<IconClose />} onClick={() => onDone(false)} />
          {/* Tests before anything is written; saving checks again afterwards.
              Colour, word and glyph all carry the last verdict, so colour is
              never the only signal. */}
          <Button
            key={`try-${refused}`}
            label={
              trying ? t('targets.checking') : !tried ? t('targets.check') : tried.ok ? t('targets.checkOk') : t('targets.checkFailed')
            }
            labelKey="targets.check"
            glyph={trying || !tried ? undefined : tried.ok ? <IconCheck /> : <IconClose />}
            tone={trying || !tried ? 'neutral' : tried.ok ? 'ok' : 'danger'}
            title={tried && !tried.ok && tried.reason ? failureLine(tried.reason, tried.failure, t, lang) : undefined}
            className={tried && !tried.ok && !trying ? 'glim-shake' : ''}
            busy={trying}
            stage={groupStage([t('targets.check'), t('targets.checking'), t('targets.checkOk'), t('targets.checkFailed')])}
            onClick={() => void form.tryIt()}
            disabled={busy || trying || !kind}
          />
          <Button
            key={`save-${unsaved}`}
            label={checking ? t('targets.checking') : t('targets.save')}
            labelKey={checking ? 'targets.checking' : 'targets.save'}
            glyph={<IconSave />}
            tone="accent"
            className={unsaved > 0 ? 'glim-shake' : ''}
            onClick={() => void form.save()}
            disabled={busy || checking || !name.trim() || !kind || !!unpaired}
          />
        </>
      }
    >
      {form.body}
    </Dialog>
  )
}

/**
 * A server certificate the test refused, with what a person needs to compare
 * it with the one their server shows. Where the engine kept only the
 * fingerprint, the other rows stay away.
 */
function CertificateOffer({ cert, busy, onTrust }: { cert: RefusedCertificate; busy: boolean; onTrust: () => void }) {
  const { t, lang } = useT()
  const rows: [string, string, boolean?][] = [[t('targets.certificate.fingerprint'), cert.fingerprint, true]]
  if (cert.subject) rows.push([t('targets.certificate.subject'), cert.subject])
  if (cert.issuer) rows.push([t('targets.certificate.issuer'), cert.issuer])
  if (cert.notAfter) rows.push([t('targets.certificate.validUntil'), new Date(cert.notAfter).toLocaleDateString(lang)])
  return (
    <SubCard title={t(cert.changed ? 'targets.certificate.changed' : 'targets.certificate.untrusted')}>
      <p className="text-subline text-stone-textMuted">
        {t(cert.changed ? 'targets.certificate.changedHint' : 'targets.certificate.untrustedHint')}
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-subline">
        {rows.map(([label, value, mono]) => (
          <div key={label} className="contents">
            <dt className="text-stone-textMuted">{label}</dt>
            <dd className={`text-stone-text [overflow-wrap:anywhere] ${mono ? 'font-mono' : ''}`}>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex justify-end">
        <Button
          label={t('targets.certificate.trust')}
          labelKey="targets.certificate.trust"
          glyph={<IconShieldOn />}
          busy={busy}
          disabled={busy}
          onClick={onTrust}
        />
      </div>
    </SubCard>
  )
}

/**
 * kDrive's root folder: the private folder, the shared one, or another by its
 * ID. Which of the three is picked is kept here, since an ID still being typed
 * is empty and would read as the private folder.
 */
function KdriveRootField({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  const { t } = useT()
  const [byId, setById] = useState(() => kdriveRoot(value) === 'id')
  const mode = byId ? 'id' : kdriveRoot(value)
  return (
    <>
      <FieldRow
        label={t('targets.kdriveRoot')}
        hint={[t('targets.kdriveRootHint'), t('help.rcloneName', { name: 'root_folder_id' })].join(' ')}
      >
        <Choice
          value={mode}
          onChange={(next) => {
            setById(next === 'id')
            onChange(kdriveRootValue(next))
          }}
          label={t('targets.kdriveRoot')}
          options={KDRIVE_ROOTS.map((root) => ({ value: root, label: t(`targets.kdriveRoot.${root}`) }))}
        />
      </FieldRow>
      {byId && (
        <FieldRow label={t('targets.kdriveFolderId')} hint={t('targets.kdriveFolderIdHint')}>
          <Text value={value} onChange={onChange} label={t('targets.kdriveFolderId')} mono />
        </FieldRow>
      )}
    </>
  )
}

/** The fields a What's new entry points at, by backend and option. */
const NEW_FIELDS: Record<string, string> = { 's3.bucket': 'target-bucket' }

/**
 * The server field of a share, with a button that lists the shares this
 * computer is already connected to, such as a drive mapped in Explorer. Only a
 * Windows machine reports any; elsewhere the list says there are none.
 */
function ShareHost({
  label,
  value,
  onChange,
  placeholder,
  onShare,
}: {
  label: string
  value: string
  onChange: (next: string) => void
  placeholder?: string
  onShare: (picked: Share) => void
}) {
  const { t } = useT()
  const row = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [shares, setShares] = useState<Share[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Asked on every opening, since a share can be connected while the form is open.
  function toggle() {
    if (open) return setOpen(false)
    setOpen(true)
    setShares(null)
    setError(null)
    api
      .shares()
      .then((got) => setShares(got.shares))
      .catch((e: Error) => setError(e.message))
  }

  return (
    <div ref={row} className="flex w-full items-center gap-2">
      <div className="min-w-0 flex-1">
        <Text value={value} onChange={onChange} placeholder={placeholder} hidePlaceholderOnFocus label={label} mono />
      </div>
      <IconAction
        title={t('targets.pickShare')}
        labelKey="targets.pickShare"
        hint={t('targets.pickShareHint')}
        onClick={toggle}
      />
      <Popover open={open} anchor={row.current} onClose={() => setOpen(false)} label={t('targets.pickShare')} className="flex flex-col p-1">
        {error ? (
          <p className="px-3 py-2 text-subline text-statusFail">{error}</p>
        ) : !shares ? (
          <p className="px-3 py-2 text-subline text-stone-textMuted">{t('pick.loading')}</p>
        ) : shares.length === 0 ? (
          <p className="px-3 py-2 text-subline text-stone-textMuted">{t('targets.noShares')}</p>
        ) : (
          shares.map((sh) => (
            <button
              key={sh.path}
              type="button"
              role="option"
              aria-selected={sh.host === value}
              onClick={() => {
                onShare(sh)
                setOpen(false)
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-start text-meta text-stone-textSub transition-colors hover:bg-hover hover:text-stone-text"
            >
              <span className="shrink-0 text-stone-textMuted" aria-hidden>
                <IconFolder />
              </span>
              {sh.letter && <span className="shrink-0 font-medium text-stone-text">{sh.letter}</span>}
              <span className="min-w-0 truncate font-mono" title={sh.path}>
                {sh.path}
              </span>
            </button>
          ))
        )}
      </Popover>
    </div>
  )
}

/** The registered drives; a new one is registered from its tile among the ways to add a target. */
function Drives({ volumes, letters, onChanged }: { volumes: Volume[]; letters: boolean; onChanged: () => void }) {
  const { t } = useT()
  return (
    <Card title={t('targets.drives')} hint={t(letters ? 'targets.driveExplain' : 'targets.driveExplainMount')} hueIndex={2}>
      <Rows className="-mx-2 flex flex-col">
        {volumes.map((v) => (
          <DriveRow key={v.id} volume={v} onChanged={onChanged} />
        ))}
      </Rows>
    </Card>
  )
}

function DriveRow({ volume, onChanged }: { volume: Volume; onChanged: () => void }) {
  const { t } = useT()
  const push = useToast()
  const [copied, setCopied] = useState(false)
  const copyButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (copied) replay(copyButton.current, 'glim-confirm')
  }, [copied])
  // Asks first, since deleting removes the identity file from the volume itself.
  const [confirming, setConfirming] = useState(false)

  return (
    <li className="glim-row flex min-h-14 items-center gap-3 rounded-control px-2 py-2 hover:bg-hover">
      <span className="glim-row-glyph flex h-9 w-9 shrink-0 items-center justify-center rounded-control">
        <IconTabStorage />
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <span className="truncate text-body font-medium">{volume.label}</span>
        <InfoBubble tip={volume.attached ? volume.mount : volume.path} />
      </span>
      <span className="glim-row-actions flex shrink-0 items-center gap-1.5">
        <IconAction
          ref={copyButton}
          title={copied ? t('targets.copied') : t('targets.copyPath')}
          labelKey={copied ? 'targets.copied' : 'targets.copyPath'}
          onClick={() => {
            void copyText(volume.path).then((done) => {
              if (!done) return
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            })
          }}
        >
          {copied ? <IconCheckDraw className="glim-check-draw" /> : <IconCopy />}
        </IconAction>
        <IconAction
          title={t('targets.deleteDrive')}
          labelKey="targets.deleteDrive"
          hint={t('targets.deleteDriveHint')}
          onClick={() => setConfirming(true)}
        >
          <IconTrash />
        </IconAction>
      </span>
      {!volume.attached && volume.lastSeen && (
        <span className="shrink-0 text-subline text-stone-textMuted max-sm:hidden">
          {t('targets.lastSeen')}: <Since when={volume.lastSeen} />
        </span>
      )}
      {/* Not the accent: an attached drive is a state, not activity. */}
      <Badge tone={volume.attached ? 'ok' : 'neutral'}>{volume.attached ? t('targets.attached') : t('targets.absent')}</Badge>

      {confirming && (
        <ConfirmWindow
          title={t('confirm.deleteDrive')}
          message={t('confirm.deleteDriveStakes', { name: volume.label })}
          confirmLabel={t('confirm.delete')}
          confirmGlyph={<IconTrash />}
          cancelLabel={t('confirm.cancel')}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false)
            api
              .forgetVolume(volume.id)
              .then(onChanged)
              .catch((e: Error) => push(e.message, 'fail'))
          }}
        />
      )}
    </li>
  )
}

/** Registering a drive, in a window: which one, and what to call it. */
function DriveForm({ letters, onDone }: { letters: boolean; onDone: (saved: boolean) => void }) {
  const { t } = useT()
  const push = useToast()
  const [candidates, setCandidates] = useState<DriveCandidate[] | null>(null)
  const [mount, setMount] = useState('')
  const [label, setLabel] = useState('')
  // The drive's own name fills the field until somebody types one.
  const [typed, setTyped] = useState(false)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState(0)

  useEffect(() => {
    api
      .volumeCandidates()
      .then((c) => {
        const fresh = c.candidates.filter((x) => !x.marked)
        setCandidates(fresh)
        setMount((current) => current || fresh[0]?.mount || '')
        setLabel((current) => current || fresh[0]?.name || '')
      })
      .catch((e: Error) => {
        setCandidates([])
        push(e.message, 'fail')
      })
  }, [push])

  async function save() {
    setBusy(true)
    try {
      await api.markVolume(mount, label.trim())
      onDone(true)
    } catch (e) {
      push((e as Error).message, 'fail')
      setRefused((n) => n + 1)
    } finally {
      setBusy(false)
    }
  }

  const none = candidates !== null && candidates.length === 0
  return (
    <Dialog
      title={t('targets.registerDrive')}
      hint={t(letters ? 'targets.driveExplain' : 'targets.driveExplainMount')}
      onClose={() => onDone(false)}
      closeOnBackdrop={false}
      footer={
        <>
          <Button label={t('targets.cancel')} labelKey="targets.cancel" glyph={<IconClose />} onClick={() => onDone(false)} />
          {!none && (
            <Button
              key={refused}
              label={t('targets.save')}
              labelKey="targets.save"
              glyph={<IconSave />}
              tone="accent"
              className={refused > 0 ? 'glim-shake' : ''}
              onClick={() => void save()}
              disabled={busy || !mount}
            />
          )}
        </>
      }
    >
      {candidates === null ? (
        <Empty>{t('pick.loading')}</Empty>
      ) : none ? (
        <Empty art="drives">{t('targets.noCandidates')}</Empty>
      ) : (
        <div className="flex flex-col gap-4 py-2">
          <FieldRow label={t('targets.driveMount')}>
            <Choice
              value={mount}
              onChange={(next) => {
                setMount(next)
                if (!typed) setLabel(candidates.find((c) => c.mount === next)?.name ?? '')
              }}
              label={t('targets.driveMount')}
              options={candidates.map((c) => ({ value: c.mount, label: c.name ? `${c.mount} · ${c.name}` : c.mount }))}
            />
          </FieldRow>
          <FieldRow label={t('targets.driveLabel')} hint={t('targets.driveLabelHint')}>
            <Text
              value={label}
              onChange={(next) => {
                setLabel(next)
                setTyped(true)
              }}
              placeholder={t('targets.driveLabelPlaceholder')}
              label={t('targets.driveLabel')}
            />
          </FieldRow>
        </div>
      )}
    </Dialog>
  )
}
