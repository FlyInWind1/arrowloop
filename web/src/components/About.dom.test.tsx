// @vitest-environment jsdom
// The coffee and PayPal windows. What matters is that nothing from either
// provider loads before somebody asks for it, and that the amount and the
// interval PayPal receives are the ones on screen.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

interface Rendered {
  options: Record<string, any>
  close: ReturnType<typeof vi.fn>
}

let rendered: Rendered[] = []
let scripts: HTMLScriptElement[] = []

// PayPal's SDK as far as the window uses it: Buttons draws two buttons into
// the box it is given.
function fakeSdk() {
  return {
    Buttons(options: Record<string, any>) {
      const close = vi.fn(async () => {})
      rendered.push({ options, close })
      return {
        render: async (box: HTMLElement) => {
          box.replaceChildren(document.createElement('iframe'), document.createElement('iframe'))
        },
        close,
      }
    },
  }
}

async function loadScript(script: HTMLScriptElement) {
  ;(window as unknown as Record<string, unknown>)[script.dataset.namespace!] = fakeSdk()
  await act(async () => {
    script.onload!(new Event('load'))
  })
}

async function click(name: string | RegExp, role = 'button') {
  await act(async () => {
    fireEvent.click(screen.getByRole(role, { name }))
  })
}

function amountTabs() {
  return ['10 €', '25 €', '50 €', 'Other amount'].map((name) => screen.getByRole('tab', { name }))
}

function otherAmount(): HTMLInputElement {
  return screen.getByRole('textbox', { name: 'Other amount' }) as HTMLInputElement
}

/** Types a free amount, picking its segment first where the field is not open yet. */
async function type(value: string) {
  if (!screen.queryByRole('textbox')) await click('Other amount', 'tab')
  await act(async () => {
    fireEvent.change(otherAmount(), { target: { value } })
  })
}

async function mount() {
  // paypal.ts keeps its loads for the page's lifetime, so each test gets a
  // fresh copy of it.
  vi.resetModules()
  const { About } = await import('./About')
  render(<About hueIndex={0} />)
}

async function openPaypal() {
  await mount()
  await click(/^PayPal$/)
}

// The first import of the card transforms most of the app and can outlast a
// test's timeout on a busy machine; later imports after resetModules are quick.
beforeAll(() => import('./About'), 30000)

beforeEach(() => {
  rendered = []
  scripts = []
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  const create = document.createElement.bind(document)
  vi.spyOn(document, 'createElement').mockImplementation((tag: string, options?: ElementCreationOptions) => {
    const el = create(tag, options)
    if (tag === 'script') scripts.push(el as HTMLScriptElement)
    return el
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  for (const s of document.head.querySelectorAll('script')) s.remove()
  serveFrom('http://localhost:3000/')
})

function serveFrom(url: string) {
  ;(window as unknown as { jsdom: { reconfigure(options: { url: string }): void } }).jsdom.reconfigure({ url })
}

/** A desktop window whose webview names the system in its user agent, with the runtime's endpoint behind fetch. */
function desktop(userAgent: string) {
  serveFrom('http://wails.localhost/')
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent)
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }))
}

/** The addresses the card handed to the runtime's Browser.OpenURL. */
function opened(fetch: ReturnType<typeof desktop>): string[] {
  return fetch.mock.calls
    .filter(([path]) => path === '/wails/runtime')
    .map(([, init]) => JSON.parse(String(init?.body)))
    .filter((body) => body.object === 9 && body.method === 0)
    .map((body) => body.args.url)
}

describe('the PayPal button in the desktop build', () => {
  it.each([
    ['macOS', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)'],
    ['Linux', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)'],
  ])('opens the donation page in the system browser on %s', async (_, userAgent) => {
    const fetch = desktop(userAgent)
    await openPaypal()
    expect(opened(fetch)).toEqual(['https://www.paypal.com/donate/?hosted_button_id=76FVV52TKXTUS'])
    expect(scripts).toEqual([])
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps the PayPal window on Windows, where its popup works', async () => {
    const fetch = desktop('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0')
    await openPaypal()
    expect(opened(fetch)).toEqual([])
    expect(scripts).toHaveLength(1)
  })
})

describe('the coffee window', () => {
  it('loads nothing from BMAC or PayPal until a window opens', async () => {
    await mount()
    expect(document.querySelector('iframe')).toBeNull()
    expect(scripts).toEqual([])

    await click('Buy me a coffee')
    const frame = document.querySelector('iframe')!
    expect(frame.src).toBe('https://buymeacoffee.com/widget/page/junkerderprovinz?description=&color=%23FFDD00')
    expect(frame.getAttribute('allow')).toBe('payment')
    expect(scripts).toEqual([])
  })

  it('closes on Escape', async () => {
    await mount()
    await click('Buy me a coffee')
    await act(async () => {
      fireEvent.keyDown(document, { key: 'Escape' })
    })
    expect(document.querySelector('iframe')).toBeNull()
  })
})

describe('the PayPal window', () => {
  it('loads the one-off SDK only once the window opens', async () => {
    await openPaypal()
    expect(scripts).toHaveLength(1)
    const src = new URL(scripts[0]!.src)
    expect(src.origin + src.pathname).toBe('https://www.paypal.com/sdk/js')
    expect(src.searchParams.get('intent')).toBe('capture')
    expect(src.searchParams.get('currency')).toBe('EUR')
    expect(src.searchParams.has('vault')).toBe(false)
    expect(src.searchParams.get('disable-funding')).toContain('paylater')

    await loadScript(scripts[0]!)
    expect(rendered).toHaveLength(1)
    expect(rendered[0]!.options.style).toMatchObject({ color: 'blue', label: 'donate', height: 40 })
  })

  it('offers the free amount as the last segment, and picking it opens the field', async () => {
    await openPaypal()
    expect(amountTabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false', 'false'])
    expect(screen.queryByRole('textbox')).toBeNull()

    await click('Other amount', 'tab')
    expect(amountTabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'false', 'false', 'true'])
    expect(document.activeElement).toBe(otherAmount())

    await click('10 €', 'tab')
    expect(amountTabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false', 'false'])
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('keeps the focus in the field when the selector takes it back once', async () => {
    await openPaypal()
    await click('Other amount', 'tab')
    amountTabs()[3]!.focus()
    expect(document.activeElement).toBe(otherAmount())
  })

  it('keeps PayPal closed while the free amount is picked but empty', async () => {
    await openPaypal()
    await loadScript(scripts[0]!)
    await click('Other amount', 'tab')
    const actions = { resolve: vi.fn(), reject: vi.fn() }
    rendered[0]!.options.onClick(null, actions)
    expect(actions.reject).toHaveBeenCalled()

    await type('12,5')
    rendered[0]!.options.onClick(null, actions)
    expect(actions.resolve).toHaveBeenCalled()
  })

  it('refuses an amount below one or with three decimals', async () => {
    await openPaypal()
    for (const bad of ['0,50', '3.141', 'ten']) {
      await type(bad)
      expect(otherAmount().getAttribute('aria-invalid'), bad).toBe('true')
    }
    await loadScript(scripts[0]!)
    const reject = vi.fn()
    rendered[0]!.options.onClick(null, { resolve: vi.fn(), reject })
    expect(reject).toHaveBeenCalled()
  })

  it('creates a one-off order with a DONATION item for the amount on screen', async () => {
    await openPaypal()
    await loadScript(scripts[0]!)
    const create = vi.fn()
    const actions = { order: { create } }

    rendered[0]!.options.createOrder(null, actions)
    let unit = create.mock.calls[0]![0].purchase_units[0]
    expect(unit.items[0]).toMatchObject({ category: 'DONATION', quantity: '1' })
    expect(unit.amount).toMatchObject({ currency_code: 'EUR', value: '25' })

    await type('12,50')
    rendered[0]!.options.createOrder(null, actions)
    unit = create.mock.calls[1]![0].purchase_units[0]
    expect(unit.amount.value).toBe('12.50')
    expect(unit.items[0].unit_amount.value).toBe('12.50')
  })

  it('subscribes monthly to the month plan with a whole quantity', async () => {
    await openPaypal()
    await loadScript(scripts[0]!)

    await click('Monthly', 'tab')
    expect(rendered[0]!.close).toHaveBeenCalled()
    expect(scripts).toHaveLength(2)
    const src = new URL(scripts[1]!.src)
    expect(src.searchParams.get('intent')).toBe('subscription')
    expect(src.searchParams.get('vault')).toBe('true')
    await loadScript(scripts[1]!)
    expect(rendered).toHaveLength(2)

    await type('12,60')
    const create = vi.fn()
    rendered[1]!.options.createSubscription(null, { subscription: { create } })
    expect(create).toHaveBeenCalledWith({ plan_id: 'P-2ND5083133959702RNK2375A', quantity: '13' })
  })

  it('thanks the donor once PayPal approves', async () => {
    await openPaypal()
    await loadScript(scripts[0]!)
    await act(async () => {
      await rendered[0]!.options.onApprove(null, { order: { capture: async () => ({}) } })
    })
    expect(screen.getByText('Thank you, your donation went through.')).toBeTruthy()
  })

  it('says so when the SDK cannot be loaded', async () => {
    await openPaypal()
    await act(async () => {
      scripts[0]!.onerror!(new Event('error'))
    })
    expect(screen.getByText(/PayPal cannot be reached right now/)).toBeTruthy()
  })
})
