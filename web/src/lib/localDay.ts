const pad = (n: number) => String(n).padStart(2, '0')

/** The day on the reader's clock, written year first in every language. */
export function localDay(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
