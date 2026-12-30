import type { SignInOffer } from '@glimstone/core'
import { SignInReauthWindow } from '@glimstone/react/SignInReauthWindow'
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react'

import { BottomBar } from './components/BottomBar'
import { Sidebar } from './components/Sidebar'
import { TopBar } from './components/TopBar'
import { WhatsNewDots } from './components/WhatsNewDots'
import { Card } from './lib/glimstone/Card'
import { SignIn } from './pages/SignIn'
import { Activity } from './pages/Activity'
import { Anomalies } from './pages/Anomalies'
import { Conflicts } from './pages/Conflicts'
import { History } from './pages/History'
import { JobPage } from './pages/JobPage'
import { RemoteJob } from './pages/RemoteJob'
import { Jobs } from './pages/Jobs'
import { Overview } from './pages/Overview'
import { Instances } from './pages/Instances'
import { Targets } from './pages/Targets'
import { StartUnlock } from './pages/StartUnlock'
import { Trash } from './pages/Trash'
import { UnknownHost } from './pages/UnknownHost'
import { Welcome } from './pages/Welcome'
import { Settings } from './pages/settings/Settings'
import { SettingsHead } from './pages/settings/SettingsHead'
import { SharedFoldersHere } from './pages/settings/SharesCard'
import { DEFAULT_ACCENT, type LookProps } from './pages/settings/LookPage'
import { settingsTiles } from './pages/settings/tiles'
import { WhatsNewHost } from './pages/settings/WhatsNew'
import {
  api,
  whenNameRefused,
  whenSignedOut,
  type ApiError,
  type ConflictListing,
  type Job,
  type Run,
  type RunEvent,
  type TrashSide,
  type Remote,
  type Volume,
  type WindowSettings,
  type StartSecret,
} from './lib/api'
import type { FindingListing } from './lib/anomalies'
import { mergeConflicts } from './lib/conflicts'
import { heardMoving, type Moving } from './lib/inTransfer'
import { engineSpeeds, joinedRuns, movedShare } from './lib/joinedRuns'
import { inJobOrder, mergeTrash, trashTotals } from './lib/trashView'
import { GoTo, type Place } from './lib/goTo'
import { LiveJobs } from './lib/live'
import { OpenJob } from './lib/openJob'
import { Places } from './lib/places'
import { applyRainbow, DEFAULT_LAYOUT, DEFAULT_LIGHT, DEFAULT_SHAPE, DEFAULT_TONE_STRENGTH, rainbowState, type Layout, type Light, type RainbowState, type Shape, type ToneStrength } from './lib/appearance'
import { DEFAULT_GLYPHS, type GlyphStyle } from './lib/glyphStyle'
import { applyLook, storedLook } from './lib/look'
import { applyDisco } from './lib/disco'
import { getDisco, setDisco } from './lib/discoSetting'
import { CONTROL_AXES, getLabelMode, labelModeChanged, setLabelMode, type ControlAxis, type LabelMode } from './lib/controls'
import { errorText } from './lib/errorText'
import { useT } from './lib/i18n'
import type { TranslationKey } from './lib/i18n.data'
import { arrivalCode, dropArrival, NO_SIGN_IN, reauthClient, signIn, takeNote, type SignInNote } from './lib/signIn'
import { reauthText } from './lib/signInWords'
import { getMotion, setMotion, type MotionIntensity } from './lib/motion'
import type { NavCounts } from './lib/navModel'
import { useNavPins } from './lib/navPins'
import { followSettings, useAnomaliesOn } from './lib/anomalyModule'
import { coalesce } from './lib/coalesce'
import { navigate, useLocation } from './lib/router'
import { jobPlace, resolveRoute } from './lib/routes'
import { followDevice, paintTheme, storedTheme, storeTheme, type ThemeChoice } from './lib/themeSetting'
import { wireTooltips } from './lib/tooltip'
import { isActivityView, useTrayWords } from './lib/desk'
import { ToastProvider, useToast } from './lib/toast'
import { useUpdateReadyToast } from './lib/updateToast'
import { startWhatsNew, useWhatsNew } from './lib/whatsNewStore'

/**
 * The sign-in gate. App mounts only once there is a session, since its
 * fetches and event stream would all answer 401 where anyone can sign in.
 * While nobody can, the app is open and shows no sign-in page.
 */
export function Gate() {
  const { t } = useT()
  const [offer, setOffer] = useState<StartOffer | null>(null)
  const [state, setState] = useState<'asking' | 'in' | 'out'>('asking')
  const [canLeave, setCanLeave] = useState(false)
  const [note, setNote] = useState<SignInNote | null>(takeNote)
  // The host name of the page while the engine waits for somebody to allow it.
  const [unknownHost, setUnknownHost] = useState<string | null>(null)

  // The sign-in answers under any host name, so another call has to tell
  // whether the engine opens under this one.
  const enter = useCallback(
    () =>
      api
        .capabilities()
        .then(
          () => true,
          (e: ApiError) => e.code !== 'unknownHost',
        )
        .then((open) => {
          if (open) {
            setUnknownHost(null)
            setState('in')
          }
          return open
        }),
    [],
  )

  const ask = useCallback(() => {
    signIn.options().then(
      (r) => {
        // An unreachable engine is no sign-in problem; App shows its own
        // banner for it.
        if (!r.ok) return setState('in')
        setOffer(r.value)
        if ((r.value as StartOffer).waitsFor) setState('in')
        else if (r.value.open || r.value.signedIn) void enter()
        else setState('out')
        // With the sign-in turned off the kit counts everyone as signed in.
        if (r.value.open || !r.value.signedIn) setCanLeave(false)
        else void signIn.me().then((me) => setCanLeave(!me.ok || me.value.via !== NO_SIGN_IN))
      },
      () => setState('in'),
    )
  }, [enter])

  useEffect(ask, [ask])
  useEffect(() => whenNameRefused(setUnknownHost), [])
  // A first password or the last one removed on the Security tile opens or
  // closes the app, and with it the way to sign out.
  useEffect(() => signIn.subscribe(ask), [ask])
  useEffect(
    () =>
      whenSignedOut((why) => {
        dropArrival()
        setNote(why)
        ask()
      }),
    [ask],
  )

  if (unknownHost !== null) return <UnknownHost host={unknownHost} onAgain={enter} />
  if (state === 'asking') return null
  if (offer?.waitsFor) return <StartUnlock key={offer.waitsFor} what={offer.waitsFor} onOpen={ask} />
  if (state === 'out' && offer) {
    const signedIn = () => {
      dropArrival()
      setNote(null)
      ask()
    }
    return <SignIn offer={offer} onIn={signedIn} note={note ? t(NOTES[note]) : undefined} arrived={arrivalCode()} />
  }
  // The desktop app's tray window loads the same page.
  return isActivityView() ? (
    <Activity />
  ) : (
    <ToastProvider>
      <App signOut={canLeave} />
      <SignInReauthWindow api={reauthClient} text={reauthText(t)} />
    </ToastProvider>
  )
}

/** An engine that cannot start yet says in its offer what it waits for. */
type StartOffer = SignInOffer & { waitsFor?: StartSecret }

const NOTES: Record<SignInNote, TranslationKey> = {
  bye: 'signin.bye',
  ended: 'signin.again',
  again: 'signin.fresh',
}

/** The width below which the rail gives way to the bar along the bottom. */
const SMALL_WINDOW = '(max-width: 639px)'

function useSmallWindow(): boolean {
  const [small, setSmall] = useState(() => window.matchMedia(SMALL_WINDOW).matches)
  useEffect(() => {
    const query = window.matchMedia(SMALL_WINDOW)
    const follow = () => setSmall(query.matches)
    query.addEventListener('change', follow)
    return () => query.removeEventListener('change', follow)
  }, [])
  return small
}

// The findings are asked for at most this often on the engine's events, so an
// engine that reports a change on every read cannot keep the page asking.
const FINDINGS_GAP_MS = 1000

/**
 * @param signOut whether anyone can sign in here, the one case where the rail
 *                offers to sign out.
 */
export function App({ signOut = false }: { signOut?: boolean }) {
  const { t, lang, setLanguage, languages } = useT()
  const { pathname, search } = useLocation()
  const pins = useNavPins()
  const anomaliesOn = useAnomaliesOn()
  const small = useSmallWindow()
  const [jobs, setJobs] = useState<Job[]>([])
  // Whether the engine has listed its jobs once, which is what tells a first
  // start from an install that has jobs.
  const [jobsRead, setJobsRead] = useState(false)
  const [runs, setRuns] = useState<Run[]>([])
  const [progress, setProgress] = useState<Record<string, RunEvent>>({})
  const [speeds, setSpeeds] = useState<Record<string, number>>({})
  const [moving, setMoving] = useState<Record<string, Moving[]>>({})
  const [error, setError] = useState<string | null>(null)

  const [theme, setTheme] = useState<ThemeChoice>(storedTheme)
  const [shape, setShape] = useState<Shape>(() => storedLook().shape ?? DEFAULT_SHAPE)
  const [accent, setAccent] = useState<string>(() => storedLook().accent ?? DEFAULT_ACCENT)
  const [light, setLight] = useState<Light>(() => storedLook().light ?? DEFAULT_LIGHT)
  const [glyphs, setGlyphs] = useState<GlyphStyle>(() => storedLook().glyphs ?? DEFAULT_GLYPHS)
  const [layout, setLayout] = useState<Layout>(() => storedLook().layout ?? DEFAULT_LAYOUT)
  const [tone, setTone] = useState<string | undefined>(() => storedLook().tone)
  const [toneStrength, setToneStrength] = useState<ToneStrength>(() => storedLook().toneStrength ?? DEFAULT_TONE_STRENGTH)
  const [rainbow, setRainbow] = useState<RainbowState>(rainbowState)
  const [motion, setMotionState] = useState<MotionIntensity>(getMotion)
  const [disco, setDiscoState] = useState(getDisco)
  const [labels, setLabels] = useState(
    () => Object.fromEntries(CONTROL_AXES.map((axis) => [axis, getLabelMode(axis)])) as Record<ControlAxis, LabelMode>,
  )
  // Only for naming a drive in the file log, so a failed fetch leaves the id.
  const [drives, setDrives] = useState<Volume[]>([])
  // Only for naming a target by its label, so a failed fetch leaves the id.
  const [targets, setTargets] = useState<Remote[]>([])
  const [device, setDevice] = useState(false)
  const places = useMemo(() => ({ jobs, drives, targets, device }), [jobs, drives, targets, device])
  // Null until asked, and always on a build with no window of its own.
  const [window_, setWindow] = useState<WindowSettings | null>(null)
  const [version, setVersion] = useState('dev')
  // The version as the engine stamps it, null until it has answered.
  const [running, setRunning] = useState<string | null>(null)
  // Null until the engine has said, so the Security tile's address does not
  // bounce to the first tile while the question is out.
  const [canSecure, setCanSecure] = useState<boolean | null>(null)
  const [canPair, setCanPair] = useState<boolean | null>(null)
  const [hasVpn, setHasVpn] = useState<boolean | null>(null)
  useTrayWords(window_ !== null, t)
  useUpdateReadyToast()
  const push = useToast()

  const refresh = useCallback(() => {
    api
      .jobs()
      .then((got) => {
        setJobs(got)
        setJobsRead(true)
        setError(null)
      })
      .catch((e: Error) => setError(e.message))
    api
      .history(undefined, 'all', 50)
      .then(setRuns)
      .catch(() => {
        // The job list is still useful without the history.
      })
  }, [])

  useEffect(() => {
    void api
      .volumes()
      .then((v) => setDrives(v.volumes))
      .catch(() => {})
    void api
      .remotes()
      .then((r) => setTargets(r.remotes))
      .catch(() => {})
    void api
      .capabilities()
      .then((can) => {
        setVersion(can.version || 'dev')
        setRunning(can.version || 'dev')
        setCanSecure(can.security === true || can.ownPassword === true)
        setCanPair(can.pairing === true)
        setHasVpn(can.vpn === true)
        setDevice(can.device === true)
        if (can.window) void api.window().then(setWindow)
      })
      .catch(() => {
        setCanSecure(false)
        setCanPair(false)
        setHasVpn(false)
      })
    api
      .settings()
      .then(followSettings)
      // Unread, the notes count as on, which is the engine's own default.
      .catch(() => followSettings({}))
  }, [])

  // What waits on somebody, for the two pages and their counts. Asked for in
  // full at the start and after a save, and for one job whenever one of its
  // runs ends, since a run is what sets a conflict aside or fills a trash.
  const [conflicts, setConflicts] = useState<ConflictListing | null>(null)
  const [trashSides, setTrashSides] = useState<TrashSide[] | null>(null)
  const reloadWaiting = useCallback((job: string) => {
    api
      .conflicts(job || undefined)
      .then((got) => setConflicts((prev) => mergeConflicts(prev, job, got)))
      .catch(() => {})
    api
      .trashAll(job || undefined)
      .then((got) => setTrashSides((prev) => mergeTrash(prev, job, got.sides)))
      .catch(() => {})
  }, [])
  // The same for one job, with its VPN brought up, once somebody asks for it.
  const checkWaiting = useCallback((job: string) => {
    api
      .conflicts(job, true)
      .then((got) => setConflicts((prev) => mergeConflicts(prev, job, got)))
      .catch(() => {})
    api
      .trashAll(job, true)
      .then((got) => setTrashSides((prev) => mergeTrash(prev, job, got.sides)))
      .catch(() => {})
  }, [])
  // What the engine found about the jobs, asked for again whenever it says the
  // findings changed. `refused` counts the runs a brake refused, so the page
  // can tell a change that grew after it was let through.
  const [findings, setFindings] = useState<FindingListing | null>(null)
  const [refused, setRefused] = useState<Record<string, number>>({})
  const reloadFindings = useCallback(
    () =>
      api
        .anomalies()
        .then((got) => {
          setFindings(got)
          return got
        })
        .catch(() => null),
    [],
  )
  const orderedTrash = useMemo(
    () => (trashSides ? inJobOrder(trashSides, jobs.map((j) => j.name)) : null),
    [trashSides, jobs],
  )

  const goTo = useCallback((place: Place) => {
    navigate(
      place.tab === 'jobs' && place.job ? `/jobs/${encodeURIComponent(place.job)}` : jobPlace(place.tab, place.job, place.finding),
    )
  }, [])
  const openJob = useCallback((name: string) => navigate(`/jobs/${encodeURIComponent(name)}`), [])
  // A saved job can drop conflicts and trash along with it.
  const saved = useCallback(() => {
    refresh()
    reloadWaiting('')
  }, [refresh, reloadWaiting])
  const live = useMemo(
    () => ({
      jobs,
      findings: findings?.open ?? [],
      conflicted: [...new Set(conflicts?.conflicts.map((c) => c.job))],
      progress,
      speeds,
      moving,
      onSaved: saved,
    }),
    [jobs, findings, conflicts, progress, speeds, moving, saved],
  )

  useEffect(() => {
    wireTooltips()
    refresh()
    reloadWaiting('')
    // The findings an event told of, said once the listing that holds them is in.
    const told = new Set<string>()
    const askFindings = coalesce(
      () =>
        reloadFindings().then((got) => {
          for (const id of told) {
            const fresh = got?.open.find((f) => f.id === id)
            if (!fresh) continue
            told.delete(id)
            const what = t(`anomaly.kind.${fresh.kind}`)
            push(
              fresh.held
                ? t('anomaly.heldNow', { job: fresh.job, what })
                : `${t('anomaly.noteTitle', { job: fresh.job })}: ${what}`,
              fresh.held ? 'fail' : undefined,
            )
          }
        }),
      FINDINGS_GAP_MS,
    )
    askFindings()
    const stop = api.watch((ev) => {
      // A preview changes no job, and the preview page draws its own reading.
      if (ev.phase === 'group' || ev.phase === 'previewing' || ev.phase === 'previewed') return
      if (ev.phase === 'anomaly') {
        if (ev.told) told.add(ev.told)
        askFindings()
        return
      }
      // "moving" frames arrive twice a second during a run, and falling
      // through would refetch the job list each time.
      if (ev.phase === 'moving') {
        const speed = ev.speed ?? 0
        setSpeeds((prev) => ((prev[ev.job] ?? 0) === speed ? prev : { ...prev, [ev.job]: speed }))
        setMoving((prev) => heardMoving(prev, ev))
        setProgress((prev) => movedShare(prev, ev))
        return
      }
      if (ev.phase === 'progress') {
        // Progress does not change the job list, so it is not refetched.
        setProgress((prev) => ({ ...prev, [ev.job]: ev }))
        return
      }
      setProgress((prev) => {
        const next = { ...prev }
        delete next[ev.job]
        return next
      })
      setSpeeds((prev) => {
        if (!(ev.job in prev)) return prev
        const next = { ...prev }
        delete next[ev.job]
        return next
      })
      setMoving((prev) => heardMoving(prev, ev))
      refresh()
      if (ev.phase === 'finished') {
        reloadWaiting(ev.job)
        askFindings()
        if (ev.held) setRefused((prev) => ({ ...prev, [ev.job]: (prev[ev.job] ?? 0) + 1 }))
      }
    })
    // A page opened during a long transfer hears speeds at once but the next
    // count only when the file is done, so it asks the engine where the runs are.
    api.working().then(
      (working) => {
        setProgress((prev) => joinedRuns(prev, working))
        setSpeeds((prev) => ({ ...engineSpeeds(working), ...prev }))
      },
      () => {},
    )
    return () => {
      stop()
      askFindings.cancel()
    }
    // The toast speaks the language of the moment the stream was opened; a
    // reconnect per language change would drop events for a word.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh, reloadWaiting, reloadFindings])

  useEffect(() => {
    paintTheme(theme)
    return followDevice(theme)
  }, [theme])
  useEffect(() => {
    applyLook({ shape, accent, rainbow, light, glyphs, layout, tone, toneStrength })
  }, [shape, accent, rainbow, light, glyphs, layout, tone, toneStrength])

  useEffect(() => {
    applyRainbow(rainbow)
  }, [rainbow])

  // After the rainbow, which writes the resting colours the walk starts from.
  useEffect(() => {
    applyDisco(disco)
  }, [disco, rainbow])

  // The first start lasts while there is no job. Null until the jobs are read.
  const fresh = jobsRead ? jobs.length === 0 : null
  const news = useWhatsNew()
  useEffect(() => {
    if (running !== null) startWhatsNew(running)
  }, [running])

  const tiles = useMemo(() => settingsTiles(canSecure, canPair, hasVpn), [canSecure, canPair, hasVpn])
  const resolved = useMemo(
    () =>
      resolveRoute(pathname, search, {
        pins,
        anomalies: anomaliesOn,
        tiles: tiles.map((x) => x.id),
        fresh,
      }),
    [pathname, search, pins, anomaliesOn, tiles, fresh],
  )
  const extras = { dashboard: pins.dashboard, targets: pins.targets, instances: pins.instances, anomalies: anomaliesOn === true }
  useLayoutEffect(() => {
    if ('redirect' in resolved) navigate(resolved.redirect, { replace: true })
  }, [resolved])
  const view = 'view' in resolved ? resolved.view : null

  // Nothing can need attention during the first start, so the rail counts nothing.
  const counts: NavCounts = fresh
    ? { running: 0, conflicts: 0, trash: 0, findings: 0 }
    : {
        running: jobs.filter((j) => j.running).length,
        conflicts: conflicts?.conflicts.length ?? 0,
        trash: orderedTrash ? trashTotals(orderedTrash.filter((s) => !s.error)).entries : 0,
        findings: anomaliesOn ? (findings?.open.length ?? 0) : 0,
      }
  // The job a link from another page narrowed this one to, and on Anomalies
  // the finding it brings into view.
  const focus = search.get('job') ?? ''
  const finding = search.get('finding') ?? undefined
  // A page's job filter lives in the address, so the rail's plain link and
  // the browser's back button undo it like any other step.
  const focusOn = (job: string) => navigate(job ? `${pathname}?job=${encodeURIComponent(job)}` : pathname, { replace: true })

  const look: LookProps = {
    theme,
    onTheme: (next) => {
      setTheme(next)
      storeTheme(next)
    },
    shape,
    onShape: setShape,
    accent,
    onAccent: setAccent,
    tone,
    onTone: setTone,
    toneStrength,
    onToneStrength: setToneStrength,
    light,
    onLight: setLight,
    glyphs,
    onGlyphs: setGlyphs,
    layout,
    onLayout: setLayout,
    rainbow,
    onRainbow: setRainbow,
    disco,
    onDisco: (on) => {
      setDisco(on)
      setDiscoState(on)
    },
    motion,
    onMotion: (next) => {
      setMotion(next)
      setMotionState(next)
    },
    labels,
    onLabels: (axis, next) => {
      setLabelMode(axis, next)
      setLabels((prev) => ({ ...prev, [axis]: next }))
      // Buttons and strips read the mode themselves rather than through props.
      labelModeChanged()
    },
    lang,
    onLang: setLanguage,
    languages,
  }

  const page = !view ? null : view.page === 'welcome' ? (
    <Welcome fresh={fresh} />
  ) : view.page === 'dashboard' ? (
    <Overview
      jobs={jobs}
      runs={runs}
      findings={findings?.open ?? []}
      conflicts={conflicts?.conflicts}
      counts={counts}
      anomalies={anomaliesOn === true}
      progress={progress}
      onSaved={saved}
    />
  ) : view.page === 'jobs' ? (
    <Jobs jobs={jobs} findings={findings?.open ?? []} progress={progress} speeds={speeds} conflicts={conflicts?.conflicts} onSaved={saved} />
  ) : view.page === 'job' ? (
    <JobPage name={view.name} />
  ) : view.page === 'remoteJob' ? (
    <RemoteJob instance={view.instance} name={view.name} back="/instances" />
  ) : view.page === 'targets' ? (
    canPair ? (
      <SharedFoldersHere hueIndex={1}>
        <Targets />
      </SharedFoldersHere>
    ) : (
      <Targets />
    )
  ) : view.page === 'instances' ? (
    <Instances />
  ) : view.page === 'conflicts' ? (
    <Conflicts listing={conflicts} job={focus} onJob={focusOn} onChanged={reloadWaiting} onCheck={checkWaiting} />
  ) : view.page === 'anomalies' ? (
    <Anomalies
      listing={findings}
      job={focus}
      finding={finding}
      refused={refused}
      onJob={focusOn}
      onChanged={() => void reloadFindings()}
    />
  ) : view.page === 'trash' ? (
    <Trash sides={orderedTrash} job={focus} onJob={focusOn} onChanged={reloadWaiting} onCheck={checkWaiting} />
  ) : view.page === 'history' ? (
    // The log is the whole page, so its card reaches the bottom of the
    // window however few lines it has.
    <div className="flex flex-1 flex-col *:flex-1">
      <History runs={runs} jobs={jobs} closed={anomaliesOn ? (findings?.closed ?? []) : null} onFindingChanged={() => void reloadFindings()} />
    </div>
  ) : null

  return (
    // A fixed rail and a page that scrolls beside it, or above the bar where
    // the window is too narrow for both side by side. The gutter padding lets
    // the rail float as a card on the ground. The page reaches up through the
    // gutter and pads its start by the same amount, so its first card meets
    // the rail's top line and the badge on that card's edge is not cut off.
    // Beside the rail it reaches down the same way, so a page that fills the
    // window, or one scrolled to its end, stops on the rail's bottom line with
    // room for its cards' shadow. Its start padding tops up the gutter to
    // --space-12, the distance GlimStone keeps between the settings list and
    // its page, so the rail, the list and the page stand evenly apart.
    <div className="glim-shell flex h-[calc(100dvh-var(--window-bar))] flex-col overflow-hidden bg-stone-ground p-[var(--page-gutter)] sm:flex-row sm:gap-[var(--page-gutter)]">
      {!small && <Sidebar extras={extras} counts={counts} pathname={pathname} mode={labels.sidebar} signOut={signOut} />}
      {small && <TopBar extras={extras} pathname={pathname} signOut={signOut} />}

      <Places.Provider value={places}>
        <GoTo.Provider value={goTo}>
          <OpenJob.Provider value={openJob}>
            <LiveJobs.Provider value={live}>
              {view?.page === 'settings' ? (
                <main className="flex min-h-0 min-w-0 flex-1 flex-col">
                  <Settings
                    tile={view.tile}
                    tiles={tiles}
                    look={look}
                    version={version}
                    window={window_}
                    onWindow={(next) => {
                      const before = window_
                      setWindow(next)
                      api
                        .saveWindow(next)
                        .then(setWindow)
                        .catch((e: Error) => {
                          setWindow(before)
                          push(errorText(t, e), 'fail')
                        })
                    }}
                    targets={<Targets />}
                    instances={<Instances firstHue={small ? 0 : 1} />}
                    head={small ? <SettingsHead extras={extras} counts={counts} /> : undefined}
                  />
                </main>
              ) : (
                <main className="-mt-[var(--page-gutter)] min-h-0 min-w-0 flex-1 overflow-y-auto sm:-mb-[var(--page-gutter)]">
                  {/* Keyed on the address, so the subtree remounts and GlimStone's
                      entrance animation plays on every page change. */}
                  <div
                    key={pathname}
                    className="glim-page-enter flex min-h-full w-full flex-col gap-8 pt-[var(--page-gutter)] pb-4 sm:ps-[calc(var(--space-12)-var(--page-gutter))] sm:pe-6 sm:pb-[var(--page-gutter)] md:pe-8"
                  >
                    {error && (
                      <Card title={t('error.unreachable')} hueIndex={0}>
                        <p className="text-subline text-statusFail">{error}</p>
                      </Card>
                    )}
                    {page}
                  </div>
                </main>
              )}
            </LiveJobs.Provider>
          </OpenJob.Provider>
        </GoTo.Provider>
      </Places.Provider>

      {small && <BottomBar extras={extras} counts={counts} pathname={pathname} />}

      <WhatsNewDots news={news} active={fresh === false && news?.version === running && view?.page !== 'welcome'} />
      <WhatsNewHost />
    </div>
  )
}
