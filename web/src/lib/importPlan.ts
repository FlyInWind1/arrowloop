// What a file adds or, for a backup of ArrowLoop's own, leaves in place of the
// setup, as the engine reads it (internal/importer, internal/web/restoreplan.go),
// and the sections the web and the phone show before anything is saved.

import type { Translate, TranslationKey } from './i18n.data'

export interface ImportPlan {
  source: 'ArrowLoop' | 'FolderSync' | 'luckyBackup'
  jobs: { name: string; left: string; right: string; direction?: string; mode?: string }[]
  targets: { name: string; type: string; settings: Record<string, string> }[]
  /** What a target needs typed in again, since no secret comes along. */
  fillIn: { subject: string; what: 'signIn' | 'password' | 'secretKey' }[]
  /** Settings with nothing like them here, quoted as the file spells them. */
  skipped: { subject: string; what: string }[]
  /** Only for an ArrowLoop backup, whose jobs are all there are afterwards: the targets it changes. */
  replaced?: ImportPlan['targets']
  /** The targets it leaves as they are. */
  kept?: ImportPlan['targets']
  /** The jobs lie in the backup in clear although a password locks the backups made here. */
  plain?: boolean
}

export interface ImportSection {
  heading: string
  lines: string[]
}

const FILL: Record<ImportPlan['fillIn'][number]['what'], TranslationKey> = {
  signIn: 'import.fill.signIn',
  password: 'import.fill.password',
  secretKey: 'import.fill.secretKey',
}

const ARROW: Record<string, string> = { leftToRight: '→', rightToLeft: '←' }

/** What the jobs that take files away do, by their mode. */
const TAKES: Record<string, [TranslationKey, TranslationKey]> = {
  mirror: ['mode.mirror', 'mode.mirrorText'],
  move: ['mode.move', 'mode.moveText'],
}

function jobLine(j: ImportPlan['jobs'][number], t: Translate): string {
  if (!j.left && !j.right) return j.name
  const line = `${j.name}: ${j.left} ${ARROW[j.direction ?? ''] ?? '↔'} ${j.right}`
  const takes = TAKES[j.mode ?? '']
  return takes ? `${line}. ${t(takes[0])}: ${t(takes[1])}` : line
}

/** The settings that say where a target leads, the first one set. */
const SERVER = ['host', 'url', 'endpoint', 'api_url', 'namenode', 'remote', 'upstreams']

function targetLine({ name, type, settings }: ImportPlan['targets'][number]): string {
  const server = SERVER.map((key) => settings[key]).find(Boolean)
  return `${name} (${server ? `${type}, ${server}` : type})`
}

function restoreSections(plan: ImportPlan, t: Translate): ImportSection[] {
  return [
    // Said even without a job, since every job here goes then.
    { heading: t('backup.jobs'), lines: plan.jobs.length ? plan.jobs.map((j) => jobLine(j, t)) : [t('backup.noJobs')] },
    { heading: t('import.targets'), lines: plan.targets.map(targetLine) },
    { heading: t('backup.replaced'), lines: (plan.replaced ?? []).map(targetLine) },
    { heading: t('backup.kept'), lines: (plan.kept ?? []).map(targetLine) },
  ].filter((s) => s.lines.length > 0)
}

export function importSections(plan: ImportPlan, t: Translate): ImportSection[] {
  if (plan.source === 'ArrowLoop') return restoreSections(plan, t)
  const targets = t('nav.targets')
  const fillIn = plan.fillIn.map((n) => t(FILL[n.what], { target: n.subject, targets }))
  // luckyBackup keeps its schedule in cron, outside the profile.
  if (plan.source === 'luckyBackup' && plan.jobs.length > 0) fillIn.push(t('import.luckySchedule'))

  const sections: ImportSection[] = [
    {
      heading: t('import.jobs'),
      lines: plan.jobs.map((j) => jobLine(j, t)),
    },
    { heading: t('import.targets'), lines: plan.targets.map(targetLine) },
    { heading: t('import.fillIn'), lines: fillIn },
    { heading: t('import.skipped'), lines: plan.skipped.map((n) => `${n.subject}: ${n.what}`) },
  ]
  return sections.filter((s) => s.lines.length > 0)
}
