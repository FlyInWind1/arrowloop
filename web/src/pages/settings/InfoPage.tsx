import { componentText, type ComponentRow, type UpdateRoute, type UpdateState } from '@glimstone/core'
import { useEffect, useMemo, useState } from 'react'

import { About } from '../../components/About'
import { IconDiscord, IconGithub } from '../../components/brandGlyphs'
import { IconDiagnostics } from '../../components/glyphs'
import { Stack } from '../../components/Shell'
import { api, ApiError, type DeskUpdate, type Deployment, type WindowSettings } from '../../lib/api'
import { MANUAL_SVG } from '../../lib/appMarks'
import { onUpdateReady } from '../../lib/desk'
import { download } from '../../lib/download'
import { ADIANTUM_REPO, ADIANTUM_TAGS, AGE_REPO, DISCORD, MANUAL, PARLEYPORT_REPO, POMMELPORTER_REPO, RCLONE_REPO, REPO, YGGDRASIL_REPO } from '../../lib/donate'
import { openExternal } from '../../lib/external'
import { InfoComponentsCard, InfoVersionCard } from '../../lib/glimstone/InfoTile'
import { Card } from '../../lib/glimstone/Card'
import { BrandMark, ReadmeButton } from '../../lib/glimstone/ReadmeButton'
import { manualPage } from '../../lib/handbook'
import { useT, type Translate, type TranslationKey } from '../../lib/i18n'
import { shownVersion } from '../../lib/infoTile'
import { useToast } from '../../lib/toast'
import { openNewsWindow, useWhatsNew } from '../../lib/whatsNewStore'

const REFUSED: Record<string, TranslationKey> = {
  'dev-build': 'info.refusedDevBuild',
  offline: 'info.refusedOffline',
  'rate-limited': 'info.refusedRateLimited',
  'bad-response': 'info.refusedBadResponse',
  unsigned: 'info.refusedUnsigned',
}

/** Why a check or an update failed, in the reader's words where the code is known. */
const refusal = (t: Translate, code: string | undefined, message: string) => (code && REFUSED[code] ? t(REFUSED[code]) : message)

/** Where a container learns how to update, which it cannot do from inside. */
const GUIDE = `${MANUAL}installing/#updates`

/** The commands that add the Flatpak repository a Flatpak updates from. */
const FLATPAK_REPO = `${MANUAL}installing/desktop/#flatpak`

type Versions = Awaited<ReturnType<typeof api.versions>>

/**
 * How this copy gets a new version: the desktop app installs its own, a
 * Flatpak and the phone leave it to their store, and a container or a server
 * is updated the way it was deployed. A phone reached from here does not say
 * which store installed it, so none is named.
 */
export function routeOf(deployment: Deployment | undefined, windowSettings: WindowSettings | null): { route: UpdateRoute; store?: string } {
  if (windowSettings) return windowSettings.updatesFromStore ? { route: 'store', store: 'Flatpak' } : { route: 'install' }
  if (deployment === 'phone' || deployment === 'android') return { route: 'store' }
  return { route: 'guide' }
}

/**
 * What the Version card shows: the desktop app's own update while it has one
 * under way or in place, otherwise what the last check found.
 */
export function stateOf(route: UpdateRoute, store: string | undefined, checked: UpdateState, desk: DeskUpdate | null, t: Translate): UpdateState {
  if (route === 'store') return { kind: 'store', store }
  if (desk?.ready) return { kind: 'ready', version: shownVersion(desk.ready) }
  if (desk?.busy) return desk.percent >= 0 ? { kind: 'downloading', percent: desk.percent } : { kind: 'checking' }
  if (desk?.failed) return { kind: 'failed', reason: refusal(t, desk.failedCode, desk.failed) }
  return checked
}

/** What the server remembers of its last check. */
function lastCheck(v: Versions): UpdateState {
  if (v.newRelease) return { kind: 'available', version: shownVersion(v.newRelease) }
  return v.checkedAt ? { kind: 'current', checkedAt: new Date(v.checkedAt) } : { kind: 'unchecked' }
}

/**
 * The last tile: the Version card with how this copy updates, the Components
 * card with what it brings along, the ways to report a problem, and the
 * maker's card.
 */
export function InfoPage({
  version,
  window: windowSettings,
  onWindow,
}: {
  version: string
  /** Null on a build with no window of its own. */
  window: WindowSettings | null
  onWindow: (next: WindowSettings) => void
}) {
  const { t, lang } = useT()
  const push = useToast()
  const words = useMemo(() => componentText(lang), [lang])
  // The line beside the button names the waiting version already.
  const versionText = useMemo(() => ({ ...words.versionCard, restart: () => t('update.restartNow') }), [words, t])
  const [versions, setVersions] = useState<Versions | null>(null)
  const [checked, setChecked] = useState<UpdateState>({ kind: 'unchecked' })
  const [desk, setDesk] = useState<DeskUpdate | null>(null)
  const news = useWhatsNew()

  const { route, store } = routeOf(versions?.deployment, windowSettings)
  const selfUpdating = route === 'install'

  useEffect(() => {
    let live = true
    api
      .versions()
      .then((got) => {
        if (!live) return
        setVersions(got)
        setChecked(lastCheck(got))
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])

  // The desktop app's own update: where it stands when the tile opens, every
  // second while an update runs, and the moment the shell has it in place.
  // An update that found nothing newer is as good as a check.
  const following = selfUpdating && desk?.busy === true
  useEffect(() => {
    if (!selfUpdating) return
    let live = true
    const read = () =>
      api
        .windowUpdate()
        .then((got) => {
          if (!live) return
          setDesk(got)
          if (following && !got.busy && got.current) setChecked({ kind: 'current', checkedAt: new Date() })
        })
        .catch(() => {})
    void read()
    const poll = following ? window.setInterval(read, 1000) : undefined
    const stop = onUpdateReady((ready) => live && setDesk((d) => ({ percent: -1, ...d, busy: false, ready })))
    return () => {
      live = false
      window.clearInterval(poll)
      stop()
    }
  }, [selfUpdating, following])

  const check = async () => {
    setChecked({ kind: 'checking' })
    setDesk((d) => d && { ...d, failed: undefined })
    try {
      const got = await api.updateCheck()
      setChecked(got.updateAvailable ? { kind: 'available', version: shownVersion(got.latest) } : { kind: 'current', checkedAt: new Date() })
    } catch (e) {
      setChecked({ kind: 'failed', reason: refusal(t, e instanceof ApiError ? e.code : undefined, (e as Error).message) })
    }
  }

  const update = () =>
    api
      .startUpdate()
      .then(setDesk)
      .catch((e: Error) => push(e.message, 'fail'))

  const restart = () => api.restart().catch((e: Error) => push(e.message, 'fail'))

  const state = stateOf(route, store, checked, desk, t)
  // A new version's notes are not in this build, so they open on its release page.
  const coming = state.kind === 'available' || state.kind === 'ready' ? state.version : null
  const whatsNew = () => (coming ? openExternal(`${REPO}/releases/tag/v${coming}`) : openNewsWindow())

  const autoUpdate = route === 'install' && windowSettings ? windowSettings.autoUpdate : undefined
  const setAutoUpdate = (on: boolean) => {
    if (windowSettings) onWindow({ ...windowSettings, autoUpdate: on })
  }
  const autoRefused =
    versions?.deployment === 'container' ? t('update.autoRefused') : versions?.deployment === 'server' ? t('update.autoRefusedServer') : undefined

  // What the engine leaves out gets no row: an older engine names fewer
  // programs, and only a desktop build has an installer.
  const rows: ComponentRow[] = versions
    ? (
        [
          { name: 'Adiantum', kind: 'tool', hint: t('info.adiantumHint'), version: versions.adiantum ?? '', repoUrl: ADIANTUM_REPO, releasePage: ADIANTUM_TAGS },
          { name: 'age', kind: 'tool', hint: t('info.ageHint'), version: versions.age ?? '', repoUrl: AGE_REPO },
          { name: 'ParleyPort', kind: 'tool', hint: t('info.parleyportHint'), version: versions.parleyport ?? '', repoUrl: PARLEYPORT_REPO },
          { name: 'rclone', kind: 'tool', hint: t('info.rcloneHint'), version: versions.rclone, repoUrl: RCLONE_REPO },
          { name: 'Yggdrasil', kind: 'tool', hint: t('info.yggdrasilHint'), version: versions.yggdrasil ?? '', repoUrl: YGGDRASIL_REPO },
          { name: 'PommelPorter', kind: 'installer', hint: words.componentsCard.installer, version: versions.installer ?? '', repoUrl: POMMELPORTER_REPO },
        ] satisfies ComponentRow[]
      ).filter((row) => row.version)
    : []

  const bugReport = () => {
    api
      .diagnostics()
      .then((zip) => download(`arrowloop-diagnostics-${new Date().toISOString().slice(0, 10)}.zip`, zip))
      .catch((e: Error) => push(e.message, 'fail'))
  }

  return (
    <Stack>
      <InfoVersionCard
        hueIndex={0}
        openUrl={openExternal}
        text={versionText}
        name="ArrowLoop"
        version={versions?.arrowloop ?? version}
        repoUrl={REPO}
        route={route}
        state={state}
        onCheck={() => void check()}
        onUpdate={() => void update()}
        onRestart={() => void restart()}
        guideUrl={GUIDE}
        onWhatsNew={whatsNew}
        unseen={news?.unseen.length ?? 0}
        autoUpdate={autoUpdate}
        onAutoUpdateChange={setAutoUpdate}
        autoRefused={autoRefused}
      />

      <InfoComponentsCard hueIndex={1} openUrl={openExternal} text={words.componentsCard} name="ArrowLoop" rows={rows} />

      {/* Built here rather than with the reference Help card so the bug
          report's mark takes GitHub's colour beside the issue button. */}
      <Card title={t('info.help')} hint={t('info.helpHint')} hueIndex={2}>
        <p className="text-body text-stone-textSub">{t('about.report')}</p>
        <div className="glim-readme-btn-rows">
          <ReadmeButton
            brand="github"
            parts={[{ name: t('about.repo'), onClick: () => openExternal(REPO) }]}
            mark={<IconGithub />}
            markClass="glim-github-mark"
          />
          <ReadmeButton
            brand="discord"
            parts={[{ name: t('about.discord'), onClick: () => openExternal(DISCORD) }]}
            mark={<IconDiscord />}
            markClass="glim-discord-mark"
          />
          {/* The README's docs button, its book and its yellow. */}
          <ReadmeButton
            brand="docs"
            parts={[{ name: t('info.manual'), sub: t('settings.open'), onClick: () => openExternal(manualPage(lang)) }]}
            mark={<BrandMark svg={MANUAL_SVG} />}
            markClass="glim-docs-mark"
          />
          {windowSettings?.updatesFromStore && (
            <ReadmeButton
              brand="docs"
              parts={[{ name: t('info.flatpakRepo'), sub: t('settings.open'), onClick: () => openExternal(FLATPAK_REPO) }]}
              mark={<BrandMark svg={MANUAL_SVG} />}
              markClass="glim-docs-mark"
            />
          )}
          {/* The file goes with an issue on GitHub, so it lights up beside it. */}
          <span data-new="report-zip" className="inline-flex">
            <ReadmeButton
              brand="github"
              parts={[{ name: t('info.bugReport'), sub: t('info.download'), onClick: bugReport }]}
              mark={<IconDiagnostics />}
              markClass="glim-github-mark"
            />
          </span>
        </div>
      </Card>

      <About hueIndex={3} />
    </Stack>
  )
}
