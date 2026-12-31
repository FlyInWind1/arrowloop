import { signInScene, type SignInMark, type SignInScene } from '@glimstone/core'

import logo from '../../public/favicon.svg?raw'

let sheet = 0

/**
 * The logo as the sign-in screens draw it. Its four groups, the outer ring,
 * the inner ring and the arrow's two halves, lie on each other as sheets of paper.
 */
export const LOGO_MARK: SignInMark = {
  svg: logo.replace(/^ {6}<g>/gm, () => `<g data-sheet="${sheet++}">`),
  colours: ['#23272d', '#3a4048', '#566070', '#7d8896', '#e6bc59'],
}

const KEY = 'arrowloop.signInScene'

/** The sign-in screen this browser shows. The page has no account to ask yet, so the choice stays here. */
export function storedScene(): SignInScene {
  try {
    return signInScene(localStorage.getItem(KEY))
  } catch {
    return signInScene(undefined)
  }
}

export function storeScene(scene: SignInScene): void {
  try {
    localStorage.setItem(KEY, scene)
  } catch {
    // Without storage the page keeps showing the default.
  }
}
