// First, so that nothing reads storage before it works in a sandboxed page.
import './lib/storageShim'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { Gate } from './App'
import { WindowFrame } from './components/WindowFrame'
import { armShapeTransitions } from './lib/animate'
import { applyCachedAppearance, takePageHue } from './lib/appearance'
import { followZoom, inDesktopWindow, isActivityView } from './lib/desk'
import { applyStoredLabelModes } from './lib/controls'
import { applyDisco } from './lib/disco'
import { getDisco } from './lib/discoSetting'
import { setGlyphResolver as setPackageGlyphResolver } from '@glimstone/react/glyphs'
import { setGlyphResolver } from './lib/glimstone/glyphs'
import { glyphFor } from './lib/glyphFor'
import { applyStoredLanguage, I18nProvider } from './lib/i18n'
import { applyStoredMotion } from './lib/motion'
import { takeOlderStyles } from './lib/olderStyles'
import { watchSystemAccent } from './lib/systemAccent'
import { paintTheme, storedTheme } from './lib/themeSetting'
import '@fontsource-variable/ibm-plex-sans'
import '@fontsource-variable/noto-sans'
import '@fontsource-variable/noto-sans-arabic'
import '@fontsource-variable/noto-sans-hebrew'
import '@fontsource-variable/noto-sans-thai'
// The app's name on the sign-in page.
import '@fontsource/bree-serif'
import './index.css'
// Bundled rather than fetched: the interface runs on machines with no route to
// the internet.
import 'flag-icons/css/flag-icons.min.css'

takeOlderStyles()
// Applied before React renders, so the page never paints in the default colours
// first and a right-to-left page never arrives the wrong way round.
applyCachedAppearance()
// Disco walks the rainbow's colours, so it starts once they are applied.
applyDisco(getDisco())
applyStoredLanguage()
applyStoredMotion()
applyStoredLabelModes()
paintTheme(storedTheme())
// For the wand swatch and for an accent set to the system's colour. The core
// remembers the last colour, so the first frame does not wait for this.
watchSystemAccent()
// A browser zooms by itself, so only the desktop main window takes the keys.
if (inDesktopWindow() && !isActivityView()) followZoom()

// Registered once rather than passed at every call site, so a button in
// glyph-only mode has a mark to draw even where nobody handed it one. The
// fortress comes from GlimStone's package, whose buttons ask a resolver of
// their own.
setGlyphResolver(glyphFor)
setPackageGlyphResolver(glyphFor)

// The glyph buttons ArrowLoop draws itself never pass through Button, so they
// take their colour of the page here.
for (const type of ['pointerover', 'focusin'] as const) {
  document.addEventListener(type, (e) => {
    const button = (e.target as Element | null)?.closest?.('.glim-btn-neutral, .glim-btn-subtle, .glim-btn-bare')
    if (button instanceof HTMLElement) takePageHue(button)
  })
}

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(
    <StrictMode>
      <I18nProvider>
        {/* Outside the gate, so the window can be moved and closed from the login. */}
        <WindowFrame />
        {/* In a box of its own, which fades in after the sign-in without the title bar. */}
        <div>
          <Gate />
        </div>
      </I18nProvider>
    </StrictMode>,
  )
  armShapeTransitions()
}
