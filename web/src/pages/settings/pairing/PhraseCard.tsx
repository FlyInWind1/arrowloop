import { componentText, copyText } from '@glimstone/core'
import { Notice } from '@glimstone/react/Notice'
import { useDismissed } from '@glimstone/react/useDismissed'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { ConfirmWindow } from '../../../components/ConfirmWindow'
import { Dialog } from '../../../components/Dialog'
import { IconCheck, IconClose, IconCopy, IconEye, IconSignOut } from '../../../components/glyphs'
import { api, type ConnectInfo } from '../../../lib/api'
import type { FortressInfo } from '../../../lib/fortress'
import { inDesktopWindow } from '../../../lib/desk'
import { Button } from '../../../lib/glimstone/Button'
import { Card } from '../../../lib/glimstone/Card'
import { useT } from '../../../lib/i18n'
import { refusalText, type PairStage } from '../../../lib/pairing'
import { wantsSignIn, withPassword } from '../../../lib/signIn'
import { navigate } from '../../../lib/router'
import { useToast } from '../../../lib/toast'
import { PhraseRow } from './FortressSection'
import { PhraseGlyph } from './pairingArt'
import { usePhraseEntry } from './PhraseEntry'
import { CardFoot } from './parts'
import { WordSlots } from './WordSlots'

/**
 * Where an instance joins a group. Outside one it offers two tiles: make a
 * phrase, or enter one that already exists, each opening a window. Inside one
 * it holds the way back to the words and out of the group. Who is in the
 * group stands in the card below it.
 */
export function PhraseCard({
  group,
  stage,
  hueIndex,
  onCreatedHere,
  onGroup,
  onRefresh,
}: {
  group: ConnectInfo
  stage: PairStage
  hueIndex: number
  /** Tells the page whether the group this instance is in was made here. */
  onCreatedHere: (made: boolean) => void
  onGroup: (g: ConnectInfo) => void
  onRefresh: () => void
}) {
  const { t, lang } = useT()
  const [passwordNoticeDismissed, dismissPasswordNotice] = useDismissed('no-password')
  const push = useToast()
  const [phrase, setPhrase] = useState<{ phrase: string; code: string } | null>(null)
  // The window over the card: the words to read out, or the field for the words of a first instance.
  const [shown, setShown] = useState<'words' | 'enter' | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [shake, setShake] = useState(0)
  const [copied, setCopied] = useState(false)

  // Words shown here belong to the group they were shown for. Another tab can
  // leave it, which this one learns only by reading the group again.
  const wasActive = useRef(group.active)
  useEffect(() => {
    if (wasActive.current && !group.active) forget()
    wasActive.current = group.active
  })

  function forget() {
    setPhrase(null)
    setCopied(false)
    onCreatedHere(false)
  }

  async function run(action: () => Promise<void>) {
    setBusy(true)
    try {
      await action()
    } catch (e) {
      // The password question was closed, or the page went to the sign-in.
      if (wantsSignIn(e)) return
      push(refusalText(t, e), 'fail')
      setShake((n) => n + 1)
    } finally {
      setBusy(false)
    }
  }

  const create = () =>
    run(async () => {
      const made = await api.makePhrase()
      setPhrase({ phrase: made.phrase, code: made.code })
      onCreatedHere(true)
      onGroup(made.info)
      setShown('words')
    })

  /** Takes this instance out of its group, then runs `then` to set up what the card shows next. */
  const leave = (then: () => void = () => {}) =>
    run(async () => {
      await api.leaveGroup()
      forget()
      then()
      onRefresh()
    })

  async function join(words: string): Promise<string | null> {
    setBusy(true)
    try {
      onGroup(await api.joinGroup(words))
      forget()
      setShown(null)
      push(t('pairing.joined'), 'success')
      return null
    } catch (e) {
      return refusalText(t, e)
    } finally {
      setBusy(false)
    }
  }

  async function copy() {
    if (!phrase) return
    setCopied(await copyText(phrase.phrase))
  }

  // Where anyone can sign in, the words want a fresh sign-in, and the
  // password question comes up first when the last one is a while ago.
  const openWords = () =>
    run(async () => {
      if (!phrase) setPhrase(await withPassword(() => api.revealPhrase()))
      setShown('words')
    })
  const close = () => setShown(null)

  // Pairing works without a password, but then whoever opens this page holds
  // the words and, through the group, every instance in it.
  const noPassword = !group.passwordSet && !inDesktopWindow() && !passwordNoticeDismissed && (
    <Notice
      tone="warn"
      onDismiss={() => dismissPasswordNotice(true)}
      text={componentText(lang).notice}
      action={
        <Button
          label={t('password.saveFirst')}
          labelKey="password.saveFirst"
          tone="accent"
          onClick={() => navigate('/settings/security')}
        />
      }
    >
      <strong className="block font-semibold">{t('pairing.noPasswordTitle')}</strong>
      {t('pairing.noPassword')}
    </Notice>
  )

  let body: ReactNode
  let foot: ReactNode = null
  if (stage === 'unpaired') {
    body = (
      <>
        {noPassword}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Choice
            key={`create-${shake}`}
            glyph={<PhraseGlyph kind="create" size={22} />}
            title={t('pairing.create')}
            sub={t('pairing.createSub')}
            disabled={busy}
            shaking={shake > 0}
            onClick={() => void create()}
          />
          <Choice glyph={<PhraseGlyph kind="enter" size={22} />} title={t('pairing.enter')} sub={t('pairing.enterSub')} onClick={() => setShown('enter')} />
        </div>
        <p className="text-meta text-stone-textMuted">{t('pairing.relayFromHere')}</p>
      </>
    )
  } else {
    const lead = stage === 'alone' ? 'pairing.aloneLead' : stage === 'paired' ? 'pairing.pairedLead' : 'pairing.searchingLead'
    body = (
      <>
        {noPassword}
        {stage === 'new' ? (
          <>
            <div className="flex flex-wrap items-center justify-end gap-2 text-subline text-stone-textMuted">
              {t('pairing.notFirst')}
              <Button
                label={t('pairing.enter')}
                labelKey="pairing.enter"
                glyph={<PhraseGlyph kind="enter" />}
                disabled={busy}
                onClick={() => void leave(() => setShown('enter'))}
              />
            </div>
            <NextStep />
          </>
        ) : (
          <p className="text-body text-stone-textSub">{t(lead)}</p>
        )}
      </>
    )
    foot = (
      <>
        <Button label={t('pairing.show')} labelKey="pairing.show" glyph={<IconEye />} disabled={busy} onClick={openWords} />
        <Button label={t('pairing.leave')} labelKey="pairing.leave" glyph={<IconSignOut />} disabled={busy} onClick={() => setLeaving(true)} />
      </>
    )
  }

  const tip = t('pairing.enterTip', { path: [t('nav.settings'), t('settings.pairing'), t('pairing.show')].join(', ') })

  return (
    <Card title={t('pairing.phraseTitle')} hint={t('pairing.phraseHint')} hueIndex={hueIndex}>
      <div className="flex flex-col gap-[1.125rem]" data-stage={stage}>
        {body}
      </div>
      {foot && <CardFoot>{foot}</CardFoot>}

      {shown === 'words' && phrase && (
        <Dialog
          title={t('pairing.wordsLabel')}
          hint={t('pairing.wordsTip')}
          hueIndex={hueIndex}
          width="wide"
          onClose={close}
          footer={
            <>
              <Button label={t('common.close')} labelKey="common.close" glyph={<IconClose />} onClick={close} />
              <Button
                label={copied ? t('common.copied') : t('common.copy')}
                labelKey={copied ? 'common.copied' : 'common.copy'}
                glyph={copied ? <IconCheck /> : <IconCopy />}
                onClick={() => void copy()}
              />
            </>
          }
        >
          <div className="flex flex-col gap-2">
            <WordSlots words={phrase.phrase.split(/\s+/)} label={t('pairing.wordsLabel')} code={phrase.code} />
            <p className="text-center text-meta text-stone-textMuted sm:text-end">{t('pairing.qrCaption')}</p>
          </div>
        </Dialog>
      )}
      {shown === 'enter' && <JoinWindow hint={`${t('pairing.enterSub')} ${tip}`} hueIndex={hueIndex} busy={busy} onPair={join} onClose={close} />}

      {leaving && (
        <ConfirmWindow
          title={t('pairing.leaveTitle')}
          message={t('pairing.leaveStakes')}
          confirmLabel={t('pairing.leave')}
          confirmLabelKey="pairing.leave"
          cancelLabel={t('confirm.cancel')}
          onCancel={() => setLeaving(false)}
          onConfirm={() => {
            setLeaving(false)
            void leave()
          }}
        />
      )}
    </Card>
  )
}

/**
 * The phrase card of an instance in a fortress, whose phrase pairs it: Show
 * phrase and Change, each behind its window. An instance that keeps no phrase
 * has nothing to show here, so the card stays away.
 */
export function FortressPhraseCard({
  fortress,
  pairedWith,
  hueIndex,
  onRefresh,
}: {
  fortress: FortressInfo
  pairedWith: string[]
  hueIndex: number
  onRefresh: () => void
}) {
  const { t } = useT()
  if (!fortress.phrase) return null
  return (
    <Card title={t('pairing.phraseTitle')} hueIndex={hueIndex}>
      <PhraseRow fortress={fortress} pairedWith={pairedWith} onRefresh={onRefresh} />
    </Card>
  )
}

/** The window that takes the words of the first instance. */
function JoinWindow({ hint, hueIndex, busy, onPair, onClose }: {
  hint: string
  hueIndex: number
  busy: boolean
  onPair: (phrase: string) => Promise<string | null>
  onClose: () => void
}) {
  const { t } = useT()
  const { field, paste, pair } = usePhraseEntry({ id: 'pairing-phrase', label: t('pairing.enterLabel'), busy, onPair })
  return (
    <Dialog
      title={t('pairing.enter')}
      hint={hint}
      hueIndex={hueIndex}
      width="wide"
      closeOnBackdrop={false}
      onClose={onClose}
      footer={
        <>
          <Button label={t('common.close')} labelKey="common.close" glyph={<IconClose />} onClick={onClose} />
          {paste}
          {pair}
        </>
      }
    >
      {field}
    </Dialog>
  )
}

/** One of two ways forward, as a tile large enough to say what happens after it. */
function Choice({ glyph, title, sub, disabled = false, shaking = false, onClick }: {
  glyph: ReactNode
  title: string
  sub: string
  disabled?: boolean
  shaking?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      data-choice
      disabled={disabled}
      onClick={onClick}
      className={`grid grid-cols-[44px_minmax(0,1fr)] items-center gap-3.5 rounded-control bg-stone-surface2 p-4 text-start transition-colors enabled:hover:bg-hover disabled:cursor-not-allowed disabled:bg-off disabled:text-off focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--focus-ring)]${
        shaking ? ' glim-shake' : ''
      }`}
    >
      <span className="grid h-11 w-11 place-items-center rounded-control bg-accent text-accentContrast">{glyph}</span>
      <span>
        <span className="block text-title font-semibold leading-snug text-stone-text">{title}</span>
        <span className="mt-0.5 block text-subline leading-snug text-stone-textSub">{sub}</span>
      </span>
    </button>
  )
}

/** The button to press on the other instance, along the path to it. */
function NextStep() {
  const { t } = useT()
  const path = [t('nav.settings'), t('settings.pairing'), t('pairing.enter')]
  return (
    <div className="grid grid-cols-[28px_minmax(0,1fr)] items-start gap-x-3 gap-y-1 rounded-control bg-accentSoft px-4 py-3.5">
      <span className="row-span-2 grid h-7 w-7 place-items-center rounded-full bg-accent text-accentContrast">
        <PhraseGlyph kind="arrow" />
      </span>
      <strong className="text-body font-semibold text-stone-text">{t('pairing.nextTitle')}</strong>
      <p className="text-body text-stone-textSub">
        <span className="font-semibold text-stone-text">
          {path.map((step, i) => (
            <span key={i}>
              {i > 0 && (
                <span className="mx-1 inline-block align-[-1px] text-stone-textMuted">
                  <PhraseGlyph kind="chevron" size={12} />
                </span>
              )}
              {step}
            </span>
          ))}
        </span>{' '}
        {t('pairing.nextTail')}
      </p>
    </div>
  )
}
