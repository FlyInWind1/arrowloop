// What only the desktop app has: the small window at the tray icon, the pause
// the tray keeps, and the tray's words. Mirrors internal/web/window.go.

import { useEffect, useSyncExternalStore } from 'react'

import type { Translate } from './i18n'
import { at } from './base'
import { failureSentences } from './failure'

/** The tray's lines, in the language the interface shows. */
export type TrayWords = {
  open: string
  syncNow: string
  pause: string
  resume: string
  quit: string
  paused: string
  running: string
  done: string
  /** The notification about a finding: `held` and `note` keep their placeholders, which the shell fills. */
  held: string
  note: string
  kindDelete: string
  kindChange: string
  kindEmpty: string
  kindFailing: string
  kindOverdue: string
  kindUnusual: string
  kindDiffers: string
  kindWaiting: string
  kindDamaged: string
  /** Why a failing job failed, as the history says it; see failureSentences. */
  failures: Record<string, string>
  engineSaid: string
}

/** The query the desktop app opens its tray window with. */
export function isActivityView(): boolean {
  return new URLSearchParams(window.location.search).get('view') === 'activity'
}

/** Whether this page runs in a desktop app window, which Wails serves from an origin of its own. */
export function inDesktopWindow(): boolean {
  // Another instance's interface in a window of the app's page is that
  // instance's, which neither draws the app's frame nor hears its events.
  if (window.self !== window.top) return false
  return window.location.protocol === 'wails:' || window.location.hostname === 'wails.localhost'
}

/** The event the desktop app sends each run event as; runEvent in desktop/bridge.go. */
const RUN_EVENT = 'arrowloop:run'

/** The version the desktop app has put in place for its next start; updateReadyEvent in desktop/updates.go. */
const UPDATE_READY_EVENT = 'arrowloop:update-ready'

type WailsHost = {
  _wails?: {
    dispatchWailsEvent?: (ev: { name: string; data: unknown }) => void
    invoke?: (message: string) => void
  }
}

const listeners = new Map<string, Set<(data: unknown) => void>>()

let announced = false

/**
 * Tells Wails the page can take events. Wails holds every script for a window
 * until it hears this, which its own runtime would send. It can only be sent
 * once Wails has put `invoke` on the page, after the page itself has loaded.
 */
function announce(host: WailsHost) {
  if (announced) return
  announced = true
  const send = () => host._wails?.invoke?.('wails:runtime:ready')
  if (host._wails?.invoke) send()
  else window.addEventListener('wails:runtime-config-ready', send, { once: true })
}

/**
 * Calls back with every Wails event of one name. Wails delivers them to the
 * dispatcher set here; its own runtime, which would set one, is not loaded.
 */
function listen(name: string, onEvent: (data: unknown) => void): () => void {
  const host = window as unknown as WailsHost
  host._wails = host._wails ?? {}
  host._wails.dispatchWailsEvent = (ev) => {
    for (const listener of listeners.get(ev.name) ?? []) listener(ev.data)
  }
  announce(host)
  const named = listeners.get(name) ?? new Set()
  listeners.set(name, named)
  named.add(onEvent)
  return () => {
    named.delete(onEvent)
  }
}

/**
 * Follows the run events the desktop app sends into its windows. On Windows the
 * window's asset server hands a response over only once it is complete, so the
 * /api/events stream never arrives and the app sends each event this way
 * instead.
 */
export function watchDesktop(onEvent: (data: unknown) => void): () => void {
  return listen(RUN_EVENT, onEvent)
}

/**
 * Calls back with the version the desktop app has downloaded for its next
 * start. Outside a desktop window nothing sends it, and nothing is set up.
 */
export function onUpdateReady(callback: (version: string) => void): () => void {
  if (!inDesktopWindow()) return () => {}
  return listen(UPDATE_READY_EVENT, (data) => callback(String(data)))
}

/** The sizes the desktop interface can take, the steps a browser zooms in; ZoomSteps in internal/deskset/zoom.go. */
export const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3] as const

/** The size the desktop app has set some other way, such as from the Mac's View menu; zoomEvent in desktop/zoom.go. */
const ZOOM_EVENT = 'arrowloop:zoom'

/** How far the wheel turns, in pixels, for one step: a notch of most mice. */
const WHEEL_STEP = 100

/** Returns the step `by` places from the one nearest `zoom`, held at either end. */
export function stepZoom(zoom: number, by: number): number {
  const distance = (step: number) => Math.abs(step - zoom)
  const nearest = ZOOM_STEPS.reduce((best, step, i) => (distance(step) < distance(ZOOM_STEPS[best]!) ? i : best), 0)
  return ZOOM_STEPS[Math.max(0, Math.min(ZOOM_STEPS.length - 1, nearest + by))]!
}

let zoom = 1
const zoomWatchers = new Set<() => void>()

function showZoom(next: number) {
  if (next === zoom) return
  zoom = next
  for (const watcher of zoomWatchers) watcher()
}

/** The size of the desktop interface, 1 being its own. */
export function interfaceZoom(): number {
  return zoom
}

/** Follows the size of the desktop interface, however it changes. */
export function useInterfaceZoom(): number {
  return useSyncExternalStore((changed) => {
    zoomWatchers.add(changed)
    return () => zoomWatchers.delete(changed)
  }, interfaceZoom)
}

/**
 * Asks the desktop app to show its interface at `next`. The page counts from
 * the new size at once, so a second quick press steps on from there, and an
 * answer counts only while no later step has been shown.
 */
export async function setInterfaceZoom(next: number): Promise<void> {
  const was = zoom
  showZoom(next)
  try {
    const kept = (await send<{ zoom: number }>('/api/window/zoom', 'PUT', { zoom: next })).zoom
    if (zoom === next) showZoom(kept)
  } catch (e) {
    if (zoom === next) showZoom(was)
    throw e
  }
}

/**
 * Lets Ctrl with Plus, Minus, 0 or the mouse wheel size the desktop main
 * window, and follows the size the app keeps. Command counts as Ctrl, as on a
 * Mac it does.
 */
export function followZoom(): () => void {
  const quietly = (next: number) => void setInterfaceZoom(next).catch(() => {})
  void send<{ zoom?: number }>('/api/window', 'GET')
    .then((w) => typeof w.zoom === 'number' && showZoom(w.zoom))
    .catch(() => {})
  const unlisten = listen(ZOOM_EVENT, (data) => typeof data === 'number' && showZoom(data))

  const key = (e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return
    const by = { '+': 1, '=': 1, '-': -1, '0': 0 }[e.key]
    if (by === undefined) return
    e.preventDefault()
    quietly(by === 0 ? 1 : stepZoom(zoom, by))
  }
  // A touchpad sends a stream of small turns where a mouse sends one per notch.
  let turned = 0
  const wheel = (e: WheelEvent) => {
    if (!e.ctrlKey) return
    e.preventDefault()
    turned += e.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? e.deltaY : Math.sign(e.deltaY) * WHEEL_STEP
    if (Math.abs(turned) < WHEEL_STEP) return
    const by = turned < 0 ? 1 : -1
    turned = 0
    quietly(stepZoom(zoom, by))
  }
  window.addEventListener('keydown', key)
  window.addEventListener('wheel', wheel, { passive: false })
  return () => {
    unlisten()
    window.removeEventListener('keydown', key)
    window.removeEventListener('wheel', wheel)
  }
}

/** Where the window keeps, for its session, that the window manager draws its title bar. */
const SYSTEM_FRAME_KEY = 'arrowloop:system-frame'

/**
 * Whether the window manager draws the title bar, which the shell says with
 * frame=system in the address it opens. A move to another page drops the
 * query, and a reload there has to know all the same.
 */
function systemFrame(): boolean {
  const said = new URLSearchParams(window.location.search).get('frame') === 'system'
  try {
    if (said) sessionStorage.setItem(SYSTEM_FRAME_KEY, '1')
    return said || sessionStorage.getItem(SYSTEM_FRAME_KEY) === '1'
  } catch {
    return said
  }
}

/**
 * Whether this page draws the window's title bar. The main window is frameless
 * on Windows and Linux and keeps its own title bar on macOS, whose traffic
 * lights people expect, and on a Linux desktop whose window manager draws one
 * regardless; see desktop/shell.go.
 */
export function drawsOwnFrame(): boolean {
  return inDesktopWindow() && !isActivityView() && !/Macintosh/.test(navigator.userAgent) && !systemFrame()
}

// The runtime's window object and its methods, as @wailsio/runtime numbers them.
const WINDOW = 6
const WINDOW_CLOSE = 2
const WINDOW_IS_MAXIMISED = 14
const WINDOW_MINIMISE = 17
const WINDOW_TOGGLE_MAXIMISE = 39

/**
 * Runs a method of one of the runtime's objects. Methods of the window run on
 * the window the request comes from, which the webview names itself.
 */
export async function runtimeCall(object: number, method: number, args?: Record<string, unknown>): Promise<unknown> {
  const res = await fetch('/wails/runtime', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ object, method, args }),
  })
  if (!res.ok) throw new Error(res.statusText)
  return res.headers.get('Content-Type')?.includes('application/json') ? res.json() : res.text()
}

export const frame = {
  minimise: () => runtimeCall(WINDOW, WINDOW_MINIMISE).then(() => undefined),
  toggleMaximise: () => runtimeCall(WINDOW, WINDOW_TOGGLE_MAXIMISE).then(() => undefined),
  /** Asks the way the native close button does, so the shell still chooses between the tray and quitting. */
  close: () => runtimeCall(WINDOW, WINDOW_CLOSE).then(() => undefined),
  maximised: async () => (await runtimeCall(WINDOW, WINDOW_IS_MAXIMISED)) === true,
  /** Hands a press that has started to move to the system, which moves the window from there. */
  drag: () => (window as unknown as WailsHost)._wails?.invoke?.('wails:drag'),
}

/** How close to its edge, in CSS pixels at the interface's own size, a press resizes the window. */
const EDGE = 6

const EDGE_CURSOR: Record<string, string> = {
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  nw: 'nwse-resize',
  se: 'nwse-resize',
}

export function edgeAt(x: number, y: number, width: number, height: number, band = EDGE): string {
  const v = y < band ? 'n' : y >= height - band ? 's' : ''
  const h = x < band ? 'w' : x >= width - band ? 'e' : ''
  return v + h
}

/**
 * Lets a frameless window be resized from its edges. Wails starts the native
 * resize once it is told which edge was pressed, which its own runtime would
 * do; that runtime is not loaded here.
 */
export function resizeFromEdges(): () => void {
  const host = window as unknown as WailsHost
  let edge = ''
  const move = (e: PointerEvent) => {
    // The page's pixels grow and shrink with the zoom, the edge on screen does not.
    const next = edgeAt(e.clientX, e.clientY, window.innerWidth, window.innerHeight, EDGE / zoom)
    if (next === edge) return
    edge = next
    document.body.style.cursor = edge ? EDGE_CURSOR[edge]! : ''
  }
  const press = (e: PointerEvent) => {
    if (!edge || e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    host._wails?.invoke?.(`wails:resize:${edge}-resize`)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerdown', press, true)
  return () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerdown', press, true)
    document.body.style.cursor = ''
  }
}

export function trayWords(t: Translate): TrayWords {
  return {
    open: t('tray.open'),
    syncNow: t('tray.syncNow'),
    pause: t('tray.pause'),
    resume: t('tray.resume'),
    quit: t('tray.quit'),
    paused: t('tray.paused'),
    running: t('tray.running'),
    done: t('tray.done'),
    held: t('anomaly.heldNow'),
    note: t('anomaly.noteTitle'),
    kindDelete: t('anomaly.kind.delete'),
    kindChange: t('anomaly.kind.change'),
    kindEmpty: t('anomaly.kind.empty'),
    kindFailing: t('anomaly.kind.failing'),
    kindOverdue: t('anomaly.kind.overdue'),
    kindUnusual: t('anomaly.kind.unusual'),
    kindDiffers: t('anomaly.kind.differs'),
    kindWaiting: t('anomaly.kind.waiting'),
    kindDamaged: t('anomaly.kind.damaged'),
    failures: failureSentences(t),
    engineSaid: t('failure.engineSaid'),
  }
}

async function send<T>(path: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(at(path), {
    method,
    headers: method === 'GET' ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) throw new Error(res.statusText)
  return (await res.json()) as T
}

export const desk = {
  /** Whether the tray holds every automatic run. */
  paused: async (): Promise<boolean> => (await send<{ paused?: boolean }>('/api/window', 'GET')).paused === true,

  setPaused: async (paused: boolean): Promise<boolean> =>
    (await send<{ paused?: boolean }>('/api/window/paused', 'PUT', { paused })).paused === true,

  words: (words: TrayWords) => send<TrayWords>('/api/window/words', 'PUT', words),

  /** Brings the main window forward and closes the tray window. */
  open: () => send<{ opened: boolean }>('/api/window/open', 'POST'),
}

/**
 * Hands the tray its words whenever the language changes, so the menu and the
 * tooltip speak it too. `active` is false where there is no window.
 */
export function useTrayWords(active: boolean, t: Translate): void {
  useEffect(() => {
    if (!active) return
    // A failure leaves the tray in its last language, which is no reason to
    // bother anybody.
    void desk.words(trayWords(t)).catch(() => {})
  }, [active, t])
}
