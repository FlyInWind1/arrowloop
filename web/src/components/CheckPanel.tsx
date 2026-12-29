import { useEffect, useState } from 'react'

import { Badge } from '../lib/glimstone/Badge'
import { Button } from '../lib/glimstone/Button'
import { IconCheck } from './glyphs'
import { api, type CheckFinding, type VerifyFinding } from '../lib/api'
import { dayTime } from '../lib/dayTime'
import type { FileCheck } from '../lib/fileCheck'
import { useFinding, useT } from '../lib/i18n'
import { useLiveTick } from '../lib/liveTick'

type Row = { key: string; text: string; bad: boolean }

/** How often a running monthly check is asked how far it is. */
const COUNT_MS = 5000

/**
 * Checks whether a job can work at all and whether both sides match its record.
 * `start` checks straight away, for somebody who asked for the check elsewhere.
 * `monthly` is the check the engine makes of the job's files on its own.
 */
export function CheckPanel({ job, start = false, monthly }: { job: string; start?: boolean; monthly?: FileCheck }) {
  const { t } = useT()
  const finding = useFinding()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(start)

  useEffect(() => {
    if (start) void look()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function look() {
    setBusy(true)
    setError(null)
    setRows(null)
    try {
      // With a side missing, the consistency check would list every file as
      // missing and bury the one finding that matters.
      const health = await api.checkJob(job)
      const out: Row[] = health.findings.map((f: CheckFinding, i: number) => ({
        key: `h${i}`,
        text: finding(f),
        bad: f.fatal,
      }))

      if (health.ok) {
        try {
          const seen = await api.verifyJob(job)
          out.push(
            ...seen.findings.map((f: VerifyFinding, i: number) => ({
              key: `v${i}`,
              text: finding(f),
              // No future run would notice an invisible finding by itself.
              bad: f.invisible,
            })),
          )
          if (seen.truncated) {
            out.push({
              key: 'more',
              text: t('check.more', { found: seen.found, shown: seen.returned }),
              bad: false,
            })
          }
        } catch (e) {
          // A refusal is an answer (no record yet, or a side listed nothing),
          // so it is shown as a row.
          out.push({ key: 'verr', text: (e as Error).message, bad: false })
        }
      }
      setRows(out)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MonthlyCheck job={job} check={monthly} />
        <span className="ms-auto">
          <Button
            label={t('jobs.check')}
            labelKey="jobs.check"
            glyph={<IconCheck />}
            busy={busy}
            disabled={busy}
            onClick={() => void look()}
          />
        </span>
      </div>

      {error && <p className="text-subline text-statusFail">{error}</p>}

      {rows !== null && rows.length === 0 && (
        <p className="text-subline text-statusOk">{t('check.healthy')}</p>
      )}

      {rows !== null && rows.length > 0 && (
        <ul className="flex flex-col gap-1">
          {rows.map((r) => (
            <li key={r.key} className="flex items-start gap-2 text-subline">
              <Badge tone={r.bad ? 'fail' : 'warn'}>{r.bad ? '!' : '?'}</Badge>
              <span className="min-w-0 flex-1 break-words text-stone-text">{r.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * When the job's files were last checked and how many there were, or how far a
 * check has got. The engine sends an event only when one starts or ends, so the
 * count in between is asked for.
 */
function MonthlyCheck({ job, check }: { job: string; check?: FileCheck }) {
  const { t, lang, locale } = useT()
  const [asked, setAsked] = useState({ since: check, now: check })
  const now = asked.since === check ? asked.now : check
  const tick = useLiveTick(!!now?.going?.running, COUNT_MS)

  useEffect(() => {
    if (tick === 0) return
    let live = true
    api
      .fileCheck(job)
      .then((got) => live && setAsked({ since: check, now: got }))
      .catch(() => {})
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick])

  const count = (n: number) => new Intl.NumberFormat(lang).format(n)
  const { last, going } = now ?? {}
  const lines: string[] = []
  // Its files are still being listed while the total is zero.
  if (going && going.total > 0) {
    lines.push(t(going.running ? 'check.going' : 'check.waiting', { done: count(going.done), total: count(going.total) }))
  } else if (last) {
    lines.push(t('check.last', { when: dayTime(last.finished, locale, (p) => t('list.when', p)) }))
    lines.push(t('check.compared', { count: count(last.compared + last.unread) }))
    if (last.found > 0) lines.push(t('anomaly.short.damaged', { count: count(last.found) }))
    if (last.unread > 0) lines.push(t('check.unread', { count: count(last.unread) }))
  }
  if (lines.length === 0) return null
  return (
    <div className="glim-num flex min-w-0 flex-col gap-0.5 text-subline text-stone-textSub">
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  )
}
