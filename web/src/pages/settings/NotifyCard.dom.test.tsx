// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { SERVICE_MARKS } from '@glimstone/core/serviceMarks'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Notify } from '../../lib/notify'

vi.mock('../../lib/api', async (actual) => ({
  ...(await actual<typeof import('../../lib/api')>()),
  api: { jobs: () => Promise.resolve([]) },
}))

// jsdom has no ResizeObserver, which the tiles use to fit their names.
globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
} as unknown as typeof ResizeObserver

const { NotifyCard } = await import('./NotifyCard')

afterEach(cleanup)

function Card({ start = {} }: { start?: Notify }) {
  const [notify, setNotify] = useState<Notify>(start)
  return (
    <>
      <NotifyCard notify={notify} setNotify={setNotify} hueIndex={0} />
      <output data-testid="kinds">{(notify.channels ?? []).map((c) => c.kind).join(' ')}</output>
      <output data-testid="channels">{JSON.stringify(notify.channels ?? [])}</output>
    </>
  )
}

function openChooser() {
  render(<Card />)
  fireEvent.click(screen.getByRole('button', { name: 'Add a channel' }))
  return screen.getByRole('dialog')
}

const tiles = (within: HTMLElement) =>
  Array.from(within.querySelectorAll<HTMLButtonElement>('.glim-provider-pick button.glim-readme-btn'))

describe('the channel chooser', () => {
  it('shows every service as a tile with its mark, by name', () => {
    const chooser = openChooser()
    const names = tiles(chooser).map((b) => b.getAttribute('aria-label'))
    expect(names.sort()).toEqual(
      ['Apprise', 'Discord', 'Email', 'Gotify', 'Healthchecks.io', 'Matrix', 'ntfy', 'Shoutrrr', 'Slack', 'Webhook'].sort(),
    )
    for (const tile of tiles(chooser)) {
      expect(tile.querySelector('.glim-readme-btn-mark svg')).not.toBeNull()
    }
  })

  it('puts the services first and email and webhooks in a section of their own', () => {
    const chooser = openChooser()
    const sections = Array.from(chooser.querySelectorAll('section')).map((s) => ({
      title: s.querySelector('h3')?.textContent,
      names: tiles(s).map((b) => b.getAttribute('aria-label')),
    }))
    expect(sections).toEqual([
      { title: 'Services', names: ['Apprise', 'Discord', 'Gotify', 'Healthchecks.io', 'Matrix', 'ntfy', 'Shoutrrr', 'Slack'] },
      { title: 'Email and webhooks', names: ['Email', 'Webhook'] },
    ])
  })

  it("explains a service in its tile's bubble unless its name says it", () => {
    const chooser = openChooser()
    const item = within(chooser).getByRole('button', { name: 'ntfy' }).closest('li')!
    expect(item.querySelector('.glim-readme-btn-hint')).not.toBeNull()
    expect(item.textContent).not.toContain('Publishes each message')
    for (const name of ['Discord', 'Slack']) {
      expect(within(chooser).getByRole('button', { name }).closest('li')!.querySelector('.glim-readme-btn-hint')).toBeNull()
    }
  })

  it("lights a brand's tile in its own colour and a generic one in the accent", () => {
    const chooser = openChooser()
    const item = (name: string) => within(chooser).getByRole('button', { name }).closest('li')!
    expect(item('Discord').style.getPropertyValue('--provider-tile')).toBe('#5865f2')
    expect(item('Shoutrrr').style.getPropertyValue('--provider-tile')).toBe('#f5d089')
    expect(item('Email').style.getPropertyValue('--provider-tile')).toBe('')
    expect(item('Webhook').style.getPropertyValue('--provider-tile')).toBe('')
  })

  it('asks for everything the chosen service needs before it adds the channel', () => {
    const chooser = openChooser()
    fireEvent.click(within(chooser).getByRole('button', { name: 'Gotify' }))
    const form = within(screen.getByRole('dialog', { name: 'Gotify' }))
    for (const name of ['Name', 'Address', 'Token']) expect(form.getByLabelText(name)).toBeTruthy()
    expect(screen.getByTestId('kinds').textContent).toBe('')
    fireEvent.change(form.getByLabelText('Address'), { target: { value: 'https://push.example.org' } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(JSON.parse(screen.getByTestId('channels').textContent!)).toMatchObject([
      { kind: 'gotify', enabled: true, gotify: { url: 'https://push.example.org' } },
    ])
  })

  it('goes back to the tiles without adding anything', () => {
    const chooser = openChooser()
    fireEvent.click(within(chooser).getByRole('button', { name: 'Gotify' }))
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Slack' })).toBeTruthy()
    expect(screen.getByTestId('kinds').textContent).toBe('')
  })

  it('adds a second channel of a service already there', () => {
    render(<Card start={{ channels: [{ id: 'slack', kind: 'slack', enabled: true, on: 'failure', slack: { url: '' } }] }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Add a channel' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Slack' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByTestId('kinds').textContent).toBe('slack slack')
  })

  it('reaches every tile by keyboard as a plain button', () => {
    const chooser = openChooser()
    for (const tile of tiles(chooser)) {
      expect(tile.tagName).toBe('BUTTON')
      expect(tile.getAttribute('type')).toBe('button')
      expect(tile.tabIndex).toBe(0)
    }
    const slack = within(chooser).getByRole('button', { name: 'Slack' })
    slack.focus()
    expect(document.activeElement).toBe(slack)
    expect(slack.classList).toContain('glim-brand-tile')
  })

  it('opens without a search, with the focus on the first tile', () => {
    const chooser = openChooser()
    expect(within(chooser).queryByRole('searchbox')).toBeNull()
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Apprise')
  })

  it('takes the marks GlimStone carries and keeps its own drawing of Shoutrrr', () => {
    const chooser = openChooser()
    const drawn = (name: string) => within(chooser).getByRole('button', { name }).querySelector('.glim-brand-svg')!.innerHTML.replaceAll(/_r_\w+_r-|r_\w+r-/g, '')
    const as = (svg: string) => {
      const box = document.createElement('div')
      box.innerHTML = svg
      return box.innerHTML
    }
    for (const [name, id] of [['Gotify', 'gotify'], ['Slack', 'slack'], ['Apprise', 'apprise'], ['Healthchecks.io', 'healthchecks']] as const) {
      expect(drawn(name), name).toBe(as(SERVICE_MARKS[id].svg))
    }
    expect(drawn('Shoutrrr')).not.toBe(as(SERVICE_MARKS.shoutrrr.svg))
    expect(drawn('Shoutrrr')).toContain('var(--brand-shoutrrr-0)')
  })

  it("puts the What's new dot of Shoutrrr on its tile", () => {
    const chooser = openChooser()
    expect(chooser.querySelector('[data-new="notify-shoutrrr"]')?.closest('button')?.getAttribute('aria-label')).toBe('Shoutrrr')
  })

})

describe('a channel', () => {
  it('stands as a connection row that says when it sends', () => {
    render(<Card start={{ channels: [{ id: 'phone', kind: 'ntfy', enabled: true, on: 'always', ntfy: { url: '********' } }] }} />)
    const row = screen.getByRole('group', { name: 'ntfy' })
    expect(row.getAttribute('data-glim')).toBe('ConnectionRow')
    expect(within(row).getByText('After every run')).toBeTruthy()
    for (const name of ['Send a test', 'Edit', 'Remove']) expect(within(row).getByRole('button', { name })).toBeTruthy()
  })

  it('offers no test while it is switched off', () => {
    render(<Card start={{ channels: [{ id: 'phone', kind: 'ntfy', enabled: false, ntfy: { url: '********' } }] }} />)
    const row = screen.getByRole('group', { name: 'ntfy' })
    expect(within(row).getByText('Never')).toBeTruthy()
    expect(within(row).queryByRole('button', { name: 'Send a test' })).toBeNull()
  })

  it('goes with its Remove button', () => {
    render(<Card start={{ channels: [{ id: 'phone', kind: 'ntfy', enabled: true, ntfy: { url: '********' } }] }} />)
    fireEvent.click(within(screen.getByRole('group', { name: 'ntfy' })).getByRole('button', { name: 'Remove' }))
    expect(screen.getByRole('group', { name: 'ntfy' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Really remove?' }))
    expect(screen.getByTestId('kinds').textContent).toBe('')
  })
})

describe('a Shoutrrr channel', () => {
  it('takes its addresses in one field, separated by spaces', () => {
    render(<Card />)
    fireEvent.click(screen.getByRole('button', { name: 'Add a channel' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Shoutrrr' }))
    const field = screen.getByLabelText('Address')
    expect(field.getAttribute('type')).toBe('password')
    fireEvent.change(field, { target: { value: 'telegram://token@telegram?chats=1  pushover://shoutrrr:app@user ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const [channel] = JSON.parse(screen.getByTestId('channels').textContent!)
    expect(channel).toMatchObject({
      kind: 'shoutrrr',
      enabled: true,
      on: 'failure',
      shoutrrr: { urls: ['telegram://token@telegram?chats=1', 'pushover://shoutrrr:app@user'] },
    })
  })

  it('keeps a space typed after an address, so a second one can follow', () => {
    render(<Card />)
    fireEvent.click(screen.getByRole('button', { name: 'Add a channel' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Shoutrrr' }))
    const field = screen.getByLabelText<HTMLInputElement>('Address')
    fireEvent.change(field, { target: { value: 'telegram://token@telegram?chats=1 ' } })
    expect(field.value).toBe('telegram://token@telegram?chats=1 ')
  })

  it('shows addresses the engine keeps as saved', () => {
    render(<Card start={{ channels: [{ id: 'shoutrrr', kind: 'shoutrrr', enabled: true, shoutrrr: { urls: ['********'] } }] }} />)
    fireEvent.click(within(screen.getByRole('group', { name: 'Shoutrrr' })).getByRole('button', { name: 'Edit' }))
    expect(screen.getByText('Saved')).toBeTruthy()
    expect(screen.queryByLabelText('Address')).toBeNull()
  })
})

describe('the headers of a webhook', () => {
  const open = () => {
    render(
      <Card
        start={{ channels: [{ id: 'hook', kind: 'webhook', enabled: true, webhook: { url: '********', headers: { Accept: '********' } } }] }}
      />,
    )
    fireEvent.click(within(screen.getByRole('group', { name: 'Webhook' })).getByRole('button', { name: 'Edit' }))
    return within(screen.getByRole('dialog'))
  }
  const headers = () => JSON.parse(screen.getByTestId('channels').textContent!)[0].webhook.headers

  it('take a name and a value together', () => {
    const form = open()
    const add = form.getByRole<HTMLButtonElement>('button', { name: 'Add a header' })
    fireEvent.change(form.getByLabelText('New header'), { target: { value: 'Authorization' } })
    expect(add.disabled).toBe(true)
    fireEvent.change(form.getByLabelText('Value'), { target: { value: 'Bearer abc' } })
    fireEvent.click(add)
    expect(headers()).toEqual({ Accept: '********', Authorization: 'Bearer abc' })
    expect((form.getByLabelText('New header') as HTMLInputElement).value).toBe('')
  })

  it('go on the second press', () => {
    const form = open()
    fireEvent.click(form.getByRole('button', { name: 'Remove' }))
    expect(headers()).toEqual({ Accept: '********' })
    fireEvent.click(form.getByRole('button', { name: 'Really remove?' }))
    expect(headers()).toEqual({})
  })
})
