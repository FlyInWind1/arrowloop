// What belongs in one field of a target, in the reader's language, for both the
// desktop and the phone. Three sources, each allowed to be absent:
//
//  1. What this field is, in this app's own words.
//  2. What this product needs in it, the sign-in style and the shape of its
//     address, built from tokens in the provider table, which has no language.
//  3. rclone's own help, for a field this app has no sentence of its own for,
//     then rclone's name for the field and its default.

import type { TranslationKey } from './i18n.data'
import { hasOptionLabel } from './optionNames'

type Translate = (key: TranslationKey, vars?: Record<string, string | number>) => string

/** Just enough of an option for this to decide. Structural, because the
 *  desktop and the phone declare their own types. */
export type HintOption = {
  name: string
  help?: string
  type?: string
  default?: string
  examples?: { value: string }[]
}

/** Likewise the product, which may not be known at all for a raw backend. */
export type HintProvider = {
  backend?: string
  auth?: string
  urlHint?: string
  addsPath?: boolean
  authUrl?: string
  defaults?: Record<string, string>
}

/**
 * Which fields carry the credential, so the sign-in sentence lands on them.
 * rclone's option names are the same across backends: `pass` covers webdav,
 * sftp, ftp and smb.
 */
const SECRET_FIELDS = new Set(['pass', 'password', 'secret_access_key', 'key', 'api_key', 'token', 'access_token', 'private_key'])

/**
 * This app's own sentence per field: what goes in, where to get it, and the
 * one trap. Hand-kept for the common fields only.
 */
const GENERAL: Record<string, TranslationKey> = {
  url: 'opt.urlHint',
  user: 'opt.userHint',
  username: 'opt.userHint',
  pass: 'opt.passHint',
  password: 'opt.passHint',
  host: 'opt.hostHint',
  port: 'opt.portHint',
  token: 'opt.tokenHint',
  access_key_id: 'opt.accessKeyHint',
  secret_access_key: 'opt.secretKeyHint',
  endpoint: 'opt.endpointHint',
  region: 'opt.regionHint',
  bucket: 'opt.bucketHint',
  vendor: 'opt.vendorHelp',
  key_file: 'opt.keyFileHelp',
  namenode: 'opt.namenodeHint',
  remote: 'opt.remoteHint',
  upstreams: 'opt.upstreamsHint',
  level: 'opt.levelHint',
  doi: 'opt.doiHint',
  zone: 'opt.zoneHint',
  api_url: 'opt.apiUrlHint',
  satellite_address: 'opt.satelliteHint',
  passphrase: 'opt.passphraseHint',
  share_name: 'opt.shareNameHint',
  share: 'opt.smbShareHint',
}

/** Where one backend writes a field differently from the others. */
const BY_BACKEND: Record<string, TranslationKey> = {
  'combine.upstreams': 'opt.upstreamsCombineHint',
  'iclouddrive.trust_token': 'opt.icloudTrustHint',
  'iclouddrive.cookies': 'opt.icloudCookiesHint',
  'ftp.concurrency': 'opt.ftpConcurrencyHint',
  'sftp.pass': 'opt.sftpPassHint',
}

/**
 * The general sentence for one field. The password field depends on the
 * backend: on SFTP or a share it is the account password, while a WebDAV cloud
 * such as OpenCloud refuses that and needs an app token.
 */
function general(o: HintOption, provider: HintProvider | null | undefined, t: Translate) {
  if ((o.name === 'pass' || o.name === 'password') && provider?.backend === 'webdav') {
    return t('opt.passCloudHint')
  }
  if (o.name === 'url' && provider?.addsPath) return t('opt.cloudUrlHint')
  const key = BY_BACKEND[`${provider?.backend}.${o.name}`] ?? GENERAL[o.name]
  return key ? t(key) : undefined
}

/**
 * One line about what a product is, for the ones whose name does not say it,
 * by the provider's id in internal/remotes/providers.go.
 */
const PROVIDER_HINTS: Record<string, TranslationKey> = {
  smb: 'provider.smbHint',
  sftp: 'provider.sftpHint',
  webdav: 'provider.webdavHint',
  http: 'provider.httpHint',
  crypt: 'provider.cryptHint',
  s3: 'provider.s3Hint',
  hidrive: 'provider.hidriveHint',
  icloud: 'provider.icloudHint',
  googlephotos: 'provider.googlephotosHint',
  minio: 'provider.selfHostedHint',
  seaweedfs: 'provider.selfHostedHint',
  ceph: 'provider.selfHostedHint',
  garage: 'provider.selfHostedHint',
  doi: 'provider.doiHint',
  peer: 'provider.peerHint',
  alias: 'provider.aliasHint',
  archive: 'provider.archiveHint',
  cache: 'provider.cacheHint',
  chunker: 'provider.chunkerHint',
  combine: 'provider.combineHint',
  compress: 'provider.compressHint',
  hasher: 'provider.hasherHint',
  union: 'provider.unionHint',
  memory: 'provider.memoryHint',
}

export function providerHint(id: string, t: Translate): string | undefined {
  const key = PROVIDER_HINTS[id]
  return key ? t(key) : undefined
}

/**
 * The few provider names that are words rather than a product's own name.
 * The rest are brands and stay as the table spells them.
 */
const PROVIDER_NAMES: Record<string, TranslationKey> = {
  smb: 'provider.smb',
  s3: 'provider.s3',
  peer: 'provider.peer',
  crypt: 'provider.crypt',
  alias: 'provider.alias',
  archive: 'provider.archive',
  cache: 'provider.cache',
  chunker: 'provider.chunker',
  combine: 'provider.combine',
  compress: 'provider.compress',
  hasher: 'provider.hasher',
  union: 'provider.union',
  memory: 'provider.memory',
}

export function providerName(p: { id: string; name: string }, t: Translate): string {
  const key = PROVIDER_NAMES[p.id]
  return key ? t(key) : p.name
}

/** The name a tile has room for: "SMB" of "SMB / Windows share". */
export function shortName(label: string): string {
  return label.split(' / ', 1)[0]!
}

/** Everything the bubble beside one field can say, joined. */
export function optionHint(
  o: HintOption,
  t: Translate,
  provider?: HintProvider | null,
): string | undefined {
  let own = general(o, provider, t) ?? o.help
  const about: string[] = []

  // The general sentence says which kind of address; this shows what one looks like.
  if (o.name === 'url' && provider?.urlHint) {
    about.push(t('help.addressShape', { shape: provider.urlHint }))
  }

  const assumed = provider?.defaults?.[o.name]
  if (assumed) about.push(t('help.serverDefault', { value: assumed }))

  if (SECRET_FIELDS.has(o.name) && provider?.auth) {
    const sentence: Record<string, TranslationKey> = {
      apppassword: 'help.authAppPassword',
      accesskey: 'help.authAccessKey',
      apikey: 'help.authApiKey',
      oauth: 'help.authOauth',
      login: 'help.authLogin',
      logintoken: 'help.authLoginToken',
    }
    // The product's sentence replaces the general one, or the bubble says the
    // same thing twice. Except where the general text is more specific: an app
    // password on WebDAV names where Nextcloud and OpenCloud make the token,
    // which the shared sentence also serving iCloud and Koofr cannot, and a
    // sentence for one backend's field knows that backend.
    const cloudToken = provider.auth === 'apppassword' && provider.backend === 'webdav'
    const ownBackend = `${provider.backend}.${o.name}` in BY_BACKEND
    const said = cloudToken || ownBackend ? undefined : sentence[provider.auth]
    if (said) {
      about.push(t(said))
      own = undefined
    }
    if (provider.authUrl) about.push(t('help.authWhere', { url: provider.authUrl }))
  }

  // The field shows rclone's name only while it is empty, and rclone's
  // documentation and a hand-written rclone.conf use that name.
  const named = hasOptionLabel(o.name) ? t('help.rcloneName', { name: o.name }) : undefined
  const parts = [own, ...about, named, fallback(o, assumed, t)].filter(Boolean)
  return parts.length > 0 ? parts.join(' ') : undefined
}

/**
 * What an empty field leaves rclone to use, or failing that a value of the
 * right shape. A switch shows its default by its position, and a value the
 * product presets is said above.
 */
function fallback(o: HintOption, assumed: string | undefined, t: Translate) {
  if (o.type === 'bool' || assumed) return undefined
  if (o.default) return t('help.optionDefault', { value: o.default })
  const example = o.examples?.[0]?.value
  return example ? t('help.optionExample', { value: example }) : undefined
}
