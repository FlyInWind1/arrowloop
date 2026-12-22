// The tooltip and info bubble (design-language.md, "The tooltip and info
// bubble"): one floating bubble, placed from the trigger's bounding box, shared
// by every hover tooltip and every "(i)" info icon.

import { pointerWasLast, trackInputModality } from './inputModality.ts';
import { restTimer } from './tipBubble.ts';

const BUBBLE_ID = 'glim-bubble';
let currentTrigger: Element | null = null;
const tipTimer = restTimer('tip');
const isInfo = (trigger: Element) => trigger.classList.contains('glim-info-icon');

function bubbleEl(): HTMLDivElement {
  let el = document.getElementById(BUBBLE_ID) as HTMLDivElement | null;
  if (!el) {
    el = document.createElement('div');
    el.id = BUBBLE_ID;
    // An animation restarts when an element leaves `display: none`, so
    // toggling display replays the fade on every show.
    el.className = 'glim-bubble glim-fade';
    el.style.display = 'none';
    document.body.appendChild(el);
  }
  return el;
}

function hide(): void {
  tipTimer.cancel();
  const el = document.getElementById(BUBBLE_ID);
  if (el && el.style.display !== 'none') {
    el.style.display = 'none';
    tipTimer.closed(el.classList.contains('glim-bubble--tip'));
  }
  currentTrigger = null;
}

function show(trigger: Element): void {
  const tip = trigger.getAttribute('data-tip');
  if (!tip) return;
  const el = bubbleEl();
  const rect = trigger.getBoundingClientRect();
  el.textContent = tip;
  el.classList.toggle('glim-bubble--info', isInfo(trigger));
  el.classList.toggle('glim-bubble--tip', !isInfo(trigger));
  // Shown before measuring, since offsetWidth and offsetHeight need layout.
  el.style.display = 'block';
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const vh = document.documentElement.clientHeight || window.innerHeight;
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const cx = rect.left + rect.width / 2;
  const x = Math.max(8 + w / 2, Math.min(vw - 8 - w / 2, cx));
  el.style.left = `${x}px`;
  // Opens above when below would clip and there is room above; a trigger at
  // the very top keeps opening downward.
  const above = rect.bottom + 8 + h > vh && rect.top - 8 - h >= 0;
  el.classList.toggle('glim-bubble--above', above);
  el.style.top = `${above ? rect.top - 8 - h : rect.bottom + 8}px`;
  // The arrow points at the trigger's centre even when the bubble is clamped.
  el.style.setProperty('--glim-tip-ax', `${Math.max(10, Math.min(w - 10, cx - (x - w / 2)))}px`);
}

// Only a control's native title is turned into a bubble. A title on structure,
// such as a table body or a card, can be data another script reads: Unraid
// keys its Dashboard tiles by their tbody's title.
const TITLED_CONTROL = [
  'button',
  'a',
  'input',
  'select',
  'textarea',
  'summary',
  'img',
  'svg',
  'i',
  '[role="button"]',
  '[role="link"]',
  '[role="tab"]',
  '[role="switch"]',
  '[tabindex]',
]
  .map((s) => `${s}[title]`)
  .join(', ');

let wired = false;

/**
 * Wires the delegated listeners once for the whole document; later calls do
 * nothing. An element with `data-tip` shows the bubble on hover or focus, and a
 * control's native `title` is moved to `data-tip` on its first hover, so an app
 * only has to call this at boot.
 */
export function wireTooltips(): void {
  if (wired) return;
  wired = true;

  function over(event: Event): void {
    if (event.type === 'focusin' && pointerWasLast()) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const trigger = target.closest(`[data-tip], ${TITLED_CONTROL}`);
    if (!trigger) return;
    if (!trigger.getAttribute('data-tip')) {
      const nativeTitle = trigger.getAttribute('title');
      if (nativeTitle && nativeTitle.trim()) {
        trigger.setAttribute('data-tip', nativeTitle);
        trigger.removeAttribute('title');
      } else {
        return;
      }
    }
    if (trigger === currentTrigger) return;
    tipTimer.cancel();
    currentTrigger = trigger;
    // A control's tooltip waits for the pointer to rest; focus and the "(i)" answer at once.
    if (event.type === 'mouseover' && !isInfo(trigger)) tipTimer.rest(() => currentTrigger === trigger && show(trigger));
    else show(trigger);
  }

  function out(event: Event): void {
    if (!currentTrigger) return;
    const to = (event as MouseEvent | FocusEvent).relatedTarget;
    if (to instanceof Node && currentTrigger.contains(to)) return;
    hide();
  }

  document.addEventListener('mouseover', over);
  document.addEventListener('mouseout', out);
  document.addEventListener('focusin', over);
  document.addEventListener('focusout', out);
  trackInputModality();
  // A press means the person is acting, not reading.
  document.addEventListener('pointerdown', hide, true);
  // Any scroll leaves the fixed bubble behind; capture catches inner scroll
  // containers too.
  window.addEventListener('scroll', hide, true);
  // Escape closes the bubble without moving focus off the trigger.
  document.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape' && currentTrigger) hide();
  });
}

/**
 * The "(i)" info icon (rule 8), using the same bubble as every tooltip. `text`
 * is both the bubble's content and the icon's accessible name; update
 * `data-tip` and `aria-label` together, for example on a locale switch.
 */
export function infoIcon(text: string): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = 'glim-info-icon';
  // The same drawing as the React InfoBubble.
  span.innerHTML =
    '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path class="glim-glyph-filled" fill="currentColor" fill-rule="evenodd" d="M0 0h16v16H0ZM8 3.5a1 1 0 1 0 0 2a1 1 0 1 0 0-2ZM7.2 7.6a.8.8 0 0 1 1.6 0v3.4a.8.8 0 0 1-1.6 0Z"/><g class="glim-glyph-line"><circle cx="8" cy="4.6" r="0.9" fill="currentColor"/><path d="M8 7v4.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></g></svg>';
  span.setAttribute('data-tip', text);
  span.setAttribute('role', 'img');
  span.setAttribute('aria-label', text);
  span.tabIndex = 0;
  return span;
}
