import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { componentText, watchButtonRowFit } from '@glimstone/core'
import { ConfirmButton } from '@glimstone/react/ConfirmButton'
import { MultiSelect } from '@glimstone/react/MultiSelect'

import { Dialog } from './Dialog'
import { Field, FieldRow, Lines, Text } from './Field'
import { IconTrash } from './glyphs'
import { PatternExamples } from './PatternExamples'
import { Empty } from './Shell'
import { api } from '../lib/api'
import { Button } from '../lib/glimstone/Button'
import { SubCard } from '../lib/glimstone/SubCard'
import { errorText } from '../lib/errorText'
import { listNames, useHost, type SharedLists } from '../lib/host'
import { useT } from '../lib/i18n'
import { useToast } from '../lib/toast'
import { addList, handOver, jobsUsing, LIST_EXAMPLE, offered, refusedLine, setSide, stranded, type SetChoice, type Way } from '../lib/sharedLists'

/**
 * Shared lists, written once in the settings and named by jobs, each of which
 * includes or excludes a list.
 *
 * The loader refuses a job that names an undefined list, because a filter that
 * silently matches nothing syncs exactly what somebody asked to leave alone.
 */

export type Sets = Record<string, string[]>

type Choice = SetChoice & { include?: string[]; exclude?: string[] }

/** The editor, for the settings page and the window the job form opens. */
export function SharedListEditor({
  sets,
  files = {},
  folder,
  onChange,
  editing,
  onRemoved,
  editFiles = false,
}: {
  sets: Sets
  /** The lists read from files, shown to read beside the ones edited here. */
  files?: Sets
  /** The folder those files are read from, as the engine sees it. */
  folder?: string
  onChange: (next: Sets) => void
  /** The job open in a form, counted by what it picks now rather than by what was saved. */
  editing?: Choice & { name: string }
  /** Told each list that went, with the patterns its jobs took over. */
  onRemoved?: (name: string, patterns: string[]) => void
  /** Lets the lists read from files be edited, which writes their files at once. */
  editFiles?: boolean
}) {
  const { t, lang } = useT()
  const push = useToast()
  const [adding, setAdding] = useState(false)
  const [refused, setRefused] = useState<{ name: string; text: string } | null>(null)
  const confirmWords = useMemo(() => componentText(lang).confirmButton, [lang])

  const names = Object.keys(sets).sort()
  // A list still named by a job would make the engine refuse the settings,
  // so the jobs take over its patterns first, which changes nothing for them.
  // An empty list a job takes all its files from cannot go: the job would be
  // left taking every file.
  const remove = async (name: string) => {
    const { jobs } = await api.config()
    const named = jobs as (Choice & { name: string })[]
    const seen = editing ? [...named.filter((j) => j.name !== editing.name), editing] : named
    const blocked = stranded(seen, name, sets[name] ?? [])
    if (blocked.length > 0) return setRefused({ name, text: t('sets.removeStranded', { name: blocked.join(', ') }) })
    setRefused(null)
    const count = jobsUsing(named, name, editing)
    if (count > 0) {
      await api.saveConfig(handOver(jobs, name, sets[name] ?? []))
      push(t('sets.removeUsed', { count }), 'success')
    }
    const next = { ...sets }
    delete next[name]
    onChange(next)
    onRemoved?.(name, sets[name] ?? [])
  }

  return (
    <div className="flex flex-col gap-4">
      {names.length === 0 && Object.keys(files).length === 0 && <Empty art="lists">{t('sets.none')}</Empty>}
      {names.map((name) => (
        <SubCard key={name}>
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-mono text-subline font-medium text-stone-text">{name}</span>
              <ConfirmButton
                label={t('action.delete')}
                labelKey="action.delete"
                text={confirmWords}
                glyph={<IconTrash />}
                onConfirm={() => void remove(name)}
              />
            </div>
            <Patterns name={name} value={sets[name]!} rows={4} onChange={(list) => onChange({ ...sets, [name]: list })} />
            {refused?.name === name && <p className="text-subline text-statusFail">{refused.text}</p>}
          </div>
        </SubCard>
      ))}

      {Object.keys(files)
        .sort()
        .map((name) => (
          <SubCard key={name}>
            <FileList name={name} patterns={files[name]!} folder={folder} editable={editFiles} />
          </SubCard>
        ))}
      <div className="glim-empty-foot">
        <PatternExamples />
        <Button label={t('sets.new')} labelKey="sets.new" onClick={() => setAdding(true)} />
      </div>
      {adding && (
        <NewListWindow
          sets={sets}
          files={files}
          onAdd={(next) => {
            onChange(next)
            setAdding(false)
          }}
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  )
}

/** Asks a new list's name and patterns, and hands back the lists with it among them. */
function NewListWindow({
  sets,
  files = {},
  refused,
  onAdd,
  onClose,
}: {
  sets: Sets
  files?: Sets
  /** Why the list could not be saved. */
  refused?: string | null
  onAdd: (next: Sets, name: string) => void
  onClose: () => void
}) {
  const { t } = useT()
  const [typed, setTyped] = useState('')
  const [patterns, setPatterns] = useState<string[]>([])
  const name = typed.trim()
  const added = name in files ? null : addList(sets, name)
  const add = () => added && onAdd({ ...added, [name]: patterns }, name)

  return (
    <Dialog
      title={t('sets.new')}
      closeOnBackdrop={false}
      onClose={onClose}
      footer={
        <>
          <Button label={t('confirm.cancel')} labelKey="confirm.cancel" onClick={onClose} />
          <Button label={t('sets.add')} labelKey="sets.add" tone="accent" disabled={!added} onClick={add} />
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <FieldRow label={t('edit.name')}>
          <Text value={typed} onChange={setTyped} label={t('edit.name')} mono />
        </FieldRow>
        <Patterns name={t('sets.patterns')} value={patterns} rows={6} onChange={setPatterns} end={<PatternExamples />} />
        {refused && <p className="text-subline text-statusFail">{refused}</p>}
      </form>
    </Dialog>
  )
}

/** The value of the dropdown entry that starts a new list rather than picking one. */
const NEW_LIST = '\u0000new'

/**
 * The field for one side of a job: GlimStone's MultiSelect, so twenty lists
 * still fit, with the picks as tags. A list the other side holds is not
 * offered, since a list both included and excluded takes nothing it matches.
 * Where this instance lets the lists be edited, each picked list shows its
 * patterns below, and a list can be started from the dropdown.
 */
export function SharedListField({
  label,
  job,
  way,
  lists,
  onLists,
  onChange,
}: {
  /** Names the field for a screen reader, since a job form holds one for each side. */
  label: string
  job: Choice & { name?: string }
  way: Way
  lists: SharedLists | null
  onLists: (next: SharedLists) => void
  onChange: (next: Choice) => void
}) {
  const { t, lang } = useT()
  const host = useHost()
  const [names, setNames] = useState<string[] | null>(null)
  const [adding, setAdding] = useState(false)
  const [refused, setRefused] = useState<string | null>(null)
  const [managing, setManaging] = useState<Sets | null>(null)
  const words = useMemo(() => componentText(lang).multiSelect, [lang])
  const editable = lists !== null && !!host.saveSharedLists

  useEffect(() => {
    host
      .excludeSets()
      .then(setNames)
      .catch(() => setNames([]))
  }, [host])

  const available = lists ? listNames(lists) : names
  if (available === null) return null
  if (available.length === 0 && !editable) {
    return <Empty art="lists">{t('sets.none')}</Empty>
  }

  const picked = (way === 'include' ? job.includeSets : job.excludeSets) ?? []
  const save = async (sets: Record<string, string[]>) => {
    try {
      await host.saveSharedLists!(sets)
      onLists({ ...lists!, sets })
      setRefused(null)
      return true
    } catch (e) {
      setRefused(errorText(t, e))
      return false
    }
  }
  // A list removed in the window is gone at once, as in the settings, and the
  // job in this form takes its patterns over the same way the saved jobs did.
  const removed = async (name: string, patterns: string[]) => {
    const rest = { ...lists!.sets }
    delete rest[name]
    if (job.includeSets?.includes(name) || job.excludeSets?.includes(name)) onChange(handOver([job], name, patterns)[0]!)
    try {
      await host.saveSharedLists!(rest)
      onLists((await host.sharedLists?.()) ?? { ...lists!, sets: rest })
    } catch (e) {
      setRefused(errorText(t, e))
    }
  }
  const create = async (sets: Sets, name: string) => {
    if (await save(sets)) {
      setAdding(false)
      onChange(setSide(job, way, [...picked, name]))
    }
  }

  // The picker and Manage lists share a line once the field has room for both.
  return (
    <div className="@container flex flex-col gap-3">
      <div className="flex flex-col gap-2 @md:flex-row @md:items-center">
        <div className="min-w-0 @md:flex-1">
          <MultiSelect
            label={label}
            hideLabel
            options={[
              ...offered(available, job, way).map((name) => ({ value: name, label: name })),
              ...(editable ? [{ value: NEW_LIST, label: t('sets.newList') }] : []),
            ]}
            value={picked}
            onChange={(next) => {
              if (next.includes(NEW_LIST)) setAdding(true)
              else onChange(setSide(job, way, next))
            }}
            placeholder={t('edit.pickLists')}
            text={words}
          />
        </div>
        {editable && (
          <div className="flex justify-end">
            <Button
              label={t('sets.manage')}
              labelKey="sets.manage"
              tone="subtle"
              onClick={() => {
                setRefused(null)
                setManaging(lists.sets)
              }}
            />
          </div>
        )}
      </div>
      {adding && (
        <NewListWindow
          sets={lists!.sets}
          files={lists!.files}
          refused={refused}
          onAdd={(next, name) => void create(next, name)}
          onClose={() => {
            setAdding(false)
            setRefused(null)
          }}
        />
      )}
      {editable &&
        picked.map((name) =>
          lists.files?.[name] ? (
            <FileList key={name} name={name} patterns={lists.files[name]} folder={lists.folder} />
          ) : (
            <ListPatterns
              key={name}
              name={name}
              patterns={lists.sets[name] ?? []}
              jobs={jobsUsing(lists.jobs as (SetChoice & { name: string })[], name, { ...job, name: job.name ?? '' })}
              onSave={(patterns) => save({ ...lists.sets, [name]: patterns })}
            />
          ),
        )}
      {refused && !adding && !managing && <p className="text-subline text-statusFail">{refused}</p>}
      {managing && (
        <Dialog
          title={t('engine.sets')}
          hint={t('engine.setsHint')}
          width="wide"
          closeOnBackdrop={false}
          onClose={() => setManaging(null)}
          footer={
            <>
              <Button label={t('confirm.cancel')} labelKey="confirm.cancel" tone="subtle" onClick={() => setManaging(null)} />
              <Button
                label={t('edit.save')}
                labelKey="edit.save"
                onClick={() => void save(managing).then((ok) => ok && setManaging(null))}
              />
            </>
          }
        >
          <SharedListEditor
            sets={managing}
            files={lists?.files}
            folder={lists?.folder}
            onChange={setManaging}
            editing={{ ...job, name: job.name ?? '' }}
            onRemoved={(name, patterns) => void removed(name, patterns)}
          />
          {refused && <p className="mt-3 text-subline text-statusFail">{refused}</p>}
        </Dialog>
      )}
    </div>
  )
}

// The container sees its config folder as /config. Where that lies on the
// host is up to the mapping, so only Unraid's usual one is named.
const CONTAINER_CONFIG = '/config/'
const UNRAID_APPDATA = '/mnt/user/appdata/arrowloop/'

/**
 * A list read from a file in the lists folder. Where it may be edited, the
 * file opens as it is written, comments and blank lines too, and a save
 * writes it back at once.
 */
function FileList({
  name,
  patterns,
  folder = 'lists',
  editable = false,
}: {
  name: string
  patterns: string[]
  folder?: string
  editable?: boolean
}) {
  const { t } = useT()
  const push = useToast()
  const [shown, setShown] = useState(patterns)
  const [draft, setDraft] = useState<string | null>(null)
  const [refused, setRefused] = useState<{ text: string; line?: number } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => setShown(patterns), [patterns])
  const file = `${folder}${folder.includes('\\') ? '\\' : '/'}${name}.txt`

  const open = async () => {
    try {
      setDraft((await api.listText(name)).text)
      setRefused(null)
    } catch (e) {
      setRefused({ text: errorText(t, e) })
    }
  }
  const save = async () => {
    if (draft === null) return
    setBusy(true)
    try {
      const saved = await api.saveList(name, draft)
      setShown(saved.patterns ?? [])
      setDraft(null)
      setRefused(null)
      push(t('sets.fileSaved', { name }), 'success')
    } catch (e) {
      setRefused({ text: errorText(t, e), line: refusedLine(e) })
    } finally {
      setBusy(false)
    }
  }
  const cancel = () => {
    setDraft(null)
    setRefused(null)
  }

  return (
    <div data-new="list-files" className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-mono text-subline font-medium">{name}</span>
        {editable && draft === null && (
          <span data-new="list-file-edit" className="flex">
            <Button label={t('action.edit')} labelKey="action.edit" tone="subtle" onClick={() => void open()} />
          </span>
        )}
      </div>
      {draft === null ? (
        <textarea
          readOnly
          aria-label={name}
          value={shown.join('\n')}
          rows={3}
          className="glim-input glim-input--area glim-input--mono resize-y"
        />
      ) : (
        <NumberedText label={name} value={draft} refusedAt={refused?.line} onChange={setDraft} />
      )}
      {refused && <p className="text-subline text-statusFail">{refused.text}</p>}
      {draft !== null && (
        <div ref={watchButtonRowFit} className="glim-button-row gap-2">
          <Button label={t('confirm.cancel')} labelKey="confirm.cancel" tone="subtle" onClick={cancel} />
          <Button label={t('edit.save')} labelKey="edit.save" busy={busy} onClick={() => void save()} />
        </div>
      )}
      <p className="text-subline text-stone-textSub">
        {t('sets.fromFile', { file })}
        {file.startsWith(CONTAINER_CONFIG) && ` ${t('sets.fromFileHost', { file: UNRAID_APPDATA + file.slice(CONTAINER_CONFIG.length) })}`}
      </p>
    </div>
  )
}

/**
 * A text box with its line numbers beside it, so a refusal that names a line
 * can be found in a long list. Lines do not wrap, or a number would stand
 * beside the wrong one.
 */
function NumberedText({
  label,
  value,
  refusedAt,
  onChange,
}: {
  label: string
  value: string
  refusedAt?: number
  onChange: (next: string) => void
}) {
  const box = useRef<HTMLTextAreaElement>(null)
  const gutter = useRef<HTMLDivElement>(null)
  const lines = value.split('\n').length

  // The refused line is selected, so the caret is already where the fix goes.
  useEffect(() => {
    const el = box.current
    if (!el || !refusedAt) return
    const rows = el.value.split('\n')
    const start = rows.slice(0, refusedAt - 1).reduce((n, row) => n + row.length + 1, 0)
    el.focus()
    el.setSelectionRange(start, start + (rows[refusedAt - 1]?.length ?? 0))
  }, [refusedAt])

  return (
    <div className="flex items-stretch gap-2">
      <div
        ref={gutter}
        aria-hidden
        className="select-none overflow-hidden text-right font-mono text-subline leading-5 text-stone-textMuted"
        style={{ paddingBlock: 'var(--space-4)' }}
      >
        {Array.from({ length: lines }, (_, i) =>
          i + 1 === refusedAt ? (
            <div key={i} data-refused className="font-semibold text-statusFail">
              {i + 1}
            </div>
          ) : (
            <div key={i}>{i + 1}</div>
          ),
        )}
      </div>
      <textarea
        ref={box}
        aria-label={label}
        aria-invalid={refusedAt ? true : undefined}
        value={value}
        rows={Math.min(Math.max(lines, 4), 16)}
        wrap="off"
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        onScroll={(e) => {
          if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop
        }}
        className="glim-input glim-input--area glim-input--mono min-w-0 flex-1"
      />
    </div>
  )
}

/** A list's box under a line that says what goes into it. */
function Patterns({
  name,
  value,
  rows,
  onChange,
  end,
}: {
  name: string
  value: string[]
  rows: number
  onChange: (next: string[]) => void
  end?: ReactNode
}) {
  const { t } = useT()
  return (
    <Field plain label={t('sets.patterns')} hint={t('sets.patternsHint')} end={end}>
      <Lines label={name} value={value} rows={rows} placeholder={LIST_EXAMPLE} onChange={onChange} />
    </Field>
  )
}

/**
 * A picked list's patterns, editable where the job is edited. Saving changes
 * the shared list, so every job that uses it changes too, and the line beside
 * Save says how many before it happens.
 */
function ListPatterns({
  name,
  patterns,
  jobs,
  onSave,
}: {
  name: string
  patterns: string[]
  jobs: number
  onSave: (patterns: string[]) => Promise<boolean>
}) {
  const { t } = useT()
  const [draft, setDraft] = useState<string[] | null>(null)
  const edited = draft !== null && draft.join('\n') !== patterns.join('\n')
  return (
    <div className="flex flex-col gap-1.5">
      <span className="min-w-0 truncate font-mono text-subline font-medium">{name}</span>
      <Patterns name={name} value={draft ?? patterns} rows={3} onChange={setDraft} />
      {edited && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-subline text-stone-textSub">{t('sets.usedBy', { count: jobs })}</p>
          <Button
            label={t('sets.saveList')}
            labelKey="sets.saveList"
            onClick={() => void onSave(draft).then((ok) => ok && setDraft(null))}
          />
        </div>
      )}
    </div>
  )
}
