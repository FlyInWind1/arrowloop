// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { en } from '../lib/i18n.data'
import { Link } from '../lib/router'
import { markSeen, startWhatsNew, useWhatsNew } from '../lib/whatsNewStore'
import { WhatsNewDots } from './WhatsNewDots'

// jsdom lays nothing out, so every element is given a box of its own.
beforeEach(() => {
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(() => [{}] as unknown as DOMRectList)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    () => ({ left: 0, top: 0, right: 100, bottom: 40, width: 100, height: 40 }) as DOMRect,
  )
  localStorage.clear()
  window.history.replaceState(null, '', '/jobs')
  // Updated from a release before every change, so each one carries its dot.
  localStorage.setItem('arrowloop.whatsNew', JSON.stringify({ version: 'v1.9.0', from: '', seen: [] }))
  startWhatsNew('dev')
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function Page({ active = true }: { active?: boolean }) {
  const news = useWhatsNew()
  return (
    <>
      <aside data-nav-rail data-new="navigation">
        <Link to="/jobs">Jobs</Link>
        <Link to="/settings">Settings</Link>
      </aside>
      <main />
      <WhatsNewDots news={news} active={active} />
    </>
  )
}

function WhatsNewDotsPage() {
  return <WhatsNewDots news={useWhatsNew()} active />
}

const dot = (id: string) => document.querySelector<HTMLButtonElement>(`[data-new-dot="${id}"]`)

describe('the dots of what is new', () => {
  it('mark a changed element and hide it for good once clicked', async () => {
    render(<Page />)
    await waitFor(() => expect(dot('navigation')).not.toBeNull())
    act(() => dot('navigation')!.click())
    await waitFor(() => expect(dot('navigation')).toBeNull())
    expect(JSON.parse(localStorage.getItem('arrowloop.whatsNew')!).seen).toContain('navigation')
  })

  it('put one dot on the link that leads to the changes behind it', async () => {
    render(<Page />)
    const way = await waitFor(() => {
      const found = dot('way')
      expect(found).not.toBeNull()
      return found!
    })
    expect(way.getAttribute('aria-label')).toMatch(/^This way to 66 changes: /)
    fireEvent.click(way)
    expect(window.location.pathname).toBe('/settings')
  })

  it('take the dot off a link once everything behind it was seen', async () => {
    render(<Page />)
    await waitFor(() => expect(dot('way')).not.toBeNull())
    act(() => markSeen(['one-code-set', 'monthly-check', 'sign-in-picture', 'one-password', 'sign-in-switch', 'report-zip', 'group-relay', 'speed-unit', 'fortress-default', 'served-relay', 'interface-zoom', 'shadow-copy', 'fortress-pairing', 'backup-targets', 'jotta-sections', 'list-file-edit', 'ground-tone', 'shared-folders', 'fortress-card', 'paired-device-target', 'list-files', 'target-flags', 'look-layout', 'look-light', 'wrap-pick', 'target-id', 'vpn', 'appimage', 'download-buttons', 'notify-shoutrrr', 'notify-tiles', 'settings-tiles', 'settings-search', 'anomalies-module', 'info-tile', 'login-reset', 'provider-names', 'target-rows', 'notify-channels', 'notify-tile', 'tile-order', 'schedule-hs', 'exceptions', 'two-factor-once', 'internxt-two-factor', 'target-in-use', 'smb-share', 'sftp-host-key', 'target-switches', 'target-setup-choice', 'target-bucket', 'provider-marks', 'label-glyphs', 'version-card', 'fdroid-logo', 'jobs-view', 'oled', 'system-accent', 'auto-backup', 'import-others', 'pairing', 'apps-flatpak', 'auto-update', 'sign-in', 'api-tokens', 'sessions', 'password-question']))
    await waitFor(() => expect(dot('way')).toBeNull())
  })

  it('mark the page once for every change it does not draw, and name them all', async () => {
    render(<Page />)
    const page = await waitFor(
      () => {
        const found = dot('page')
        expect(found).not.toBeNull()
        return found!
      },
      { timeout: 3000 },
    )
    const others = Array.from(document.querySelectorAll('[data-new-dot]')).filter((d) => !['page', 'way', 'navigation'].includes(d.getAttribute('data-new-dot')!))
    expect(others).toHaveLength(0)
    for (const key of ['new.change.runStrip'] as const) {
      expect(page.getAttribute('aria-label')).toContain(en[key])
    }
    // A change no page draws keeps its dot in the list.
    expect(page.getAttribute('aria-label')).not.toContain(en['new.change.releaseCards'])
    act(() => page.click())
    await waitFor(() => expect(dot('page')).toBeNull())
    expect(JSON.parse(localStorage.getItem('arrowloop.whatsNew')!).seen).toEqual(expect.arrayContaining(['run-strip']))
  })

  it('wait on the control that opens the window a change is drawn in', async () => {
    window.history.replaceState(null, '', '/settings/targets')
    render(
      <>
        <main>
          <span data-new-way="connect">Connect</span>
        </main>
        <WhatsNewDotsPage />
      </>,
    )
    const way = await waitFor(
      () => {
        const found = dot('way')
        expect(found).not.toBeNull()
        return found!
      },
      { timeout: 3000 },
    )
    expect(way.getAttribute('aria-label')).toContain(en['new.change.bucketField'])
    expect(dot('page')?.getAttribute('aria-label') ?? '').not.toContain(en['new.change.bucketField'])
  })

  it('wait on the tab whose closed panel holds the change', async () => {
    // A hidden panel has no boxes, unlike everything the mock above lays out.
    vi.mocked(Element.prototype.getClientRects).mockImplementation(function (this: Element) {
      return (this.closest('[hidden]') ? [] : [{}]) as unknown as DOMRectList
    })
    render(
      <>
        <main>
          <button role="tab" aria-controls="when">
            When
          </button>
          <div role="tabpanel" id="when" hidden>
            <span data-new="job-parts">Schedule</span>
          </div>
        </main>
        <WhatsNewDotsPage />
      </>,
    )
    const way = await waitFor(
      () => {
        const found = [...document.querySelectorAll('[data-new-dot="way"]')].find((d) => d.getAttribute('aria-label')?.includes(en['new.change.jobGroups']))
        expect(found).toBeTruthy()
        return found as HTMLElement
      },
      { timeout: 3000 },
    )
    const clicked = vi.fn()
    screen.getByRole('tab').addEventListener('click', clicked)
    fireEvent.click(way)
    expect(clicked).toHaveBeenCalled()
  })

  it('draw nothing during the first start', async () => {
    render(<Page active={false} />)
    await new Promise((done) => setTimeout(done, 50))
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })
})
