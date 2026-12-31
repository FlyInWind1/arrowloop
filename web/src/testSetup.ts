// What jsdom leaves out and GlimStone's parts call: the animations a closing
// window waits for, the size of what a select lays out, the scroll of an open
// list, the top layer and the canvas the sign-in pictures are painted on.
if (typeof Element !== 'undefined') {
  Element.prototype.getAnimations ??= () => []
  Element.prototype.scrollTo ??= () => {}
  HTMLElement.prototype.showPopover ??= function (this: HTMLElement) {
    this.style.display = 'block'
  }
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  const brush: object = new Proxy(() => brush, {
    get: (_, name) => (name === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : brush),
    set: () => true,
  })
  HTMLCanvasElement.prototype.getContext = (() => brush) as unknown as HTMLCanvasElement['getContext']
  globalThis.Path2D ??= function () {
    return brush
  } as unknown as typeof Path2D
}
