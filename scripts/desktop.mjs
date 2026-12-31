// Builds the desktop app for the platform it runs on, the way CI does.
//
//     node scripts/desktop.mjs [--arch amd64|arm64] [--installer] [--appimage] [--updatetest]
//
// Windows gets ArrowLoop.exe, macOS ArrowLoop.app holding one binary for both
// architectures, and Linux the bare binary, all in desktop/build/bin. With
// --installer, Windows and Linux also get their installer in
// desktop/build/installer, built from desktop/installer. With --appimage, Linux
// gets an AppImage in desktop/build/bin in place of the bare binary.
//
// --updatetest builds with the updatetest tag (desktop/updatetest.go). Its
// installer puts "ArrowLoop Test" beside a real installation, so the updates
// can be tried against a local stand-in for GitHub.
//
// The interface is built first and embedded from web/dist, like the server
// build. Wails' generated files (manifest, version resource, Info.plist, the
// icons) are written into desktop/build on every run and ignored by git, so a
// build leaves the tree as it found it.

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { installerVersion, pommelPorterVersion, version, writeWindowsVersion } from './stamp.mjs'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const desktop = join(root, 'desktop')
const bin = join(desktop, 'build', 'bin')

const args = process.argv.slice(2)
const option = (name) => {
  const at = args.indexOf(name)
  return at >= 0 ? args[at + 1] : undefined
}
const hostArch = process.arch === 'arm64' ? 'arm64' : 'amd64'
const arch = option('--arch') ?? hostArch
const installer = args.includes('--installer')
const appimage = args.includes('--appimage')
const updatetest = args.includes('--updatetest')
const tags = (extra = '') => (updatetest ? 'production,updatetest' : 'production') + extra

// Pinned for every step, the Go build and the installer alike.
const stamp = version()
process.env.ARROWLOOP_VERSION = stamp

function run(command, commandArgs, { cwd = desktop, env = {} } = {}) {
  const res = spawnSync(command, commandArgs, { cwd, stdio: 'inherit', env: { ...process.env, ...env } })
  if (res.status !== 0) {
    console.error(`failed: ${command} ${commandArgs.join(' ')}`)
    process.exit(res.status ?? 1)
  }
}

function goBuild(out, { goos, goarch, cgo, tags, ldflags = '', env = {} }) {
  run('go', [
    'build', '-tags', tags, '-trimpath', '-buildvcs=false',
    '-ldflags', `-s -w ${ldflags} -X github.com/junkerderprovinz/arrowloop/internal/boot.Version=${stamp}`,
    '-o', out, '.',
  ], { env: { GOOS: goos, GOARCH: goarch, CGO_ENABLED: cgo, ...env } })
}

// buildInstaller builds desktop/installer around the program at exe, into
// desktop/build/installer so desktop/build/bin stays the program alone.
function buildInstaller(exe, name, { goos, cgo, tags, ldflags = '' }) {
  const payload = join(desktop, 'installer', 'payload')
  rmSync(payload, { recursive: true, force: true })
  mkdirSync(payload, { recursive: true })
  cpSync(exe, join(payload, basename(exe)))
  const vars = [`-X main.version=${installerVersion()}`]
  if (updatetest) vars.push("-X 'main.name=ArrowLoop Test'", '-X main.id=com.junkerderprovinz.arrowloop.test')
  try {
    run('go', [
      'build', '-tags', tags, '-trimpath', '-buildvcs=false',
      '-ldflags', `-s -w ${ldflags} ${vars.join(' ')}`,
      '-o', join(desktop, 'build', 'installer', name), '.',
    ], { cwd: join(desktop, 'installer'), env: { GOOS: goos, GOARCH: arch, CGO_ENABLED: cgo } })
  } finally {
    rmSync(payload, { recursive: true, force: true })
  }
}

// What an AppImage is packed with, by architecture. Wails and linuxdeploy would
// each download whatever their projects' rolling releases hold that day.
const linuxdeploy = {
  // renovate: datasource=github-release-attachments depName=linuxdeploy/linuxdeploy versioning=regex:^(?<major>1)-alpha-(?<minor>\d+)-(?<patch>\d+)$
  amd64: ['https://github.com/linuxdeploy/linuxdeploy/releases/download/1-alpha-20251107-1/linuxdeploy-x86_64.AppImage', 'c20cd71e3a4e3b80c3483cef793cda3f4e990aca14014d23c544ca3ce1270b4d'],
  // renovate: datasource=github-release-attachments depName=linuxdeploy/linuxdeploy versioning=regex:^(?<major>1)-alpha-(?<minor>\d+)-(?<patch>\d+)$
  arm64: ['https://github.com/linuxdeploy/linuxdeploy/releases/download/1-alpha-20251107-1/linuxdeploy-aarch64.AppImage', '620095110d693282b8ebeb244a95b5e911cf8f65f76c88b4b47d16ae6346fcff'],
}
const appImageRuntime = {
  // renovate: datasource=github-release-attachments depName=AppImage/type2-runtime versioning=regex:^(?<major>20)(?<minor>\d{6})$
  amd64: ['https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-x86_64', '2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d'],
  // renovate: datasource=github-release-attachments depName=AppImage/type2-runtime versioning=regex:^(?<major>20)(?<minor>\d{6})$
  arm64: ['https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-aarch64', '00cbdfcf917cc6c0ff6d3347d59e0ca1f7f45a6df1a428a0d6d8a78664d87444'],
}

// download puts the file at url into dir under its own name, if it has the
// SHA-256 given.
async function download([url, sha256], dir) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url} answered ${res.status}`)
  const body = Buffer.from(await res.arrayBuffer())
  const got = createHash('sha256').update(body).digest('hex')
  if (got !== sha256) throw new Error(`${url} has the SHA-256 ${got}, not ${sha256}`)
  const path = join(dir, basename(url))
  writeFileSync(path, body)
  return path
}

// buildAppImage packs the program at exe with the GTK and WebKitGTK it links
// against into desktop/build/bin, through Wails and linuxdeploy, and removes the
// bare program so the artifact holds the AppImage alone.
async function buildAppImage(exe) {
  const dir = join(desktop, 'build', 'appimage')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const icon = join(dir, 'ArrowLoop.png')
  cpSync(join(desktop, 'build', 'appicon.png'), icon)
  const entry = join(dir, 'com.junkerderprovinz.arrowloop.desktop')
  writeFileSync(entry, [
    '[Desktop Entry]',
    'Type=Application',
    'Name=ArrowLoop',
    'GenericName=File Synchronisation',
    'Comment=Two-way sync that shows you the plan before it moves anything',
    'Exec=ArrowLoop',
    'Icon=ArrowLoop',
    'Terminal=false',
    'Categories=Network;FileTransfer;',
    'Keywords=sync;synchronisation;backup;rclone;cloud;sftp;smb;webdav;nextcloud;s3;',
    'StartupNotify=true',
    '',
  ].join('\n'))
  // Wails takes a linuxdeploy that lies in its build folder instead of
  // downloading one.
  const build = join(dir, 'build')
  mkdirSync(build)
  await download(linuxdeploy[arch], build)
  const runtime = await download(appImageRuntime[arch], dir)
  run('wails3', [
    'generate', 'appimage', '-binary', exe, '-icon', icon, '-desktopfile', entry,
    '-outputdir', bin, '-builddir', build,
  ], { env: { LDAI_RUNTIME_FILE: runtime } })
  rmSync(exe)
  rmSync(dir, { recursive: true, force: true })
}

// The Components card names the installer on Windows and Linux; a Mac gets a
// disk image.
const shipsInstaller = `-X main.pommelPorter=${pommelPorterVersion()}`

console.log(`building ArrowLoop ${stamp}`)

// One fixed string through a shell: Node refuses to spawn npm's .cmd without a
// shell, and deprecates an argument array with one (DEP0190).
const ui = spawnSync('npm run build', { cwd: join(root, 'web'), stdio: 'inherit', shell: true })
if (ui.status !== 0) {
  console.error('the interface did not build, so the app would embed a stale copy')
  process.exit(ui.status ?? 1)
}

rmSync(bin, { recursive: true, force: true })
rmSync(join(desktop, 'build', 'installer'), { recursive: true, force: true })
mkdirSync(bin, { recursive: true })

run('wails3', [
  'update', 'build-assets', '-silent',
  '-name', 'ArrowLoop', '-binaryname', 'ArrowLoop',
  '-config', 'build/config.yml', '-dir', 'build',
  '-productversion', installerVersion(),
])
run('wails3', [
  'generate', 'icons', '-input', 'build/appicon.png',
  '-windowsfilename', 'build/windows/icon.ico', '-macfilename', 'build/darwin/icons.icns',
])

if (process.platform === 'win32') {
  // After Wails' own, which it writes under a language Windows does not read.
  writeWindowsVersion()
  const syso = join(desktop, `wails_windows_${arch}.syso`)
  run('wails3', [
    'generate', 'syso', '-arch', arch, '-icon', 'build/windows/icon.ico',
    '-manifest', 'build/windows/wails.exe.manifest', '-info', 'build/windows/info.json', '-out', syso,
  ])
  const exe = join(bin, 'ArrowLoop.exe')
  try {
    goBuild(exe, { goos: 'windows', goarch: arch, cgo: '0', tags: tags(), ldflags: `-H windowsgui ${shipsInstaller}` })
  } finally {
    // Go links every .syso in the package, and one left behind would end up in
    // the next build for the other architecture.
    rmSync(syso, { force: true })
  }

  if (installer) {
    const installerSyso = join(desktop, 'installer', `installer_windows_${arch}.syso`)
    run('wails3', [
      'generate', 'syso', '-arch', arch, '-icon', 'build/windows/icon.ico',
      '-manifest', 'installer/installer.manifest', '-info', 'build/windows/info.json', '-out', installerSyso,
    ])
    try {
      buildInstaller(exe, `ArrowLoop-${arch}-installer.exe`, { goos: 'windows', cgo: '0', tags: '', ldflags: '-H windowsgui' })
    } finally {
      rmSync(installerSyso, { force: true })
    }
  }
} else if (process.platform === 'darwin') {
  // Both architectures in one binary, so one download serves every Mac. The
  // deployment target matches what Wails' own template builds for.
  const mac = { MACOSX_DEPLOYMENT_TARGET: '12.0', CGO_CFLAGS: '-mmacosx-version-min=12.0', CGO_LDFLAGS: '-mmacosx-version-min=12.0' }
  for (const a of ['amd64', 'arm64']) {
    goBuild(join(bin, `ArrowLoop-${a}`), { goos: 'darwin', goarch: a, cgo: '1', tags: tags(), env: mac })
  }
  const app = join(bin, 'ArrowLoop.app', 'Contents')
  mkdirSync(join(app, 'MacOS'), { recursive: true })
  mkdirSync(join(app, 'Resources'), { recursive: true })
  mkdirSync(join(app, 'Library', 'Sounds'), { recursive: true })
  run('lipo', ['-create', '-output', join(app, 'MacOS', 'ArrowLoop'), join(bin, 'ArrowLoop-amd64'), join(bin, 'ArrowLoop-arm64')])
  rmSync(join(bin, 'ArrowLoop-amd64'))
  rmSync(join(bin, 'ArrowLoop-arm64'))
  cpSync(join(desktop, 'build', 'darwin', 'icons.icns'), join(app, 'Resources', 'icons.icns'))
  cpSync(join(desktop, 'build', 'darwin', 'Info.plist'), join(app, 'Info.plist'))
  // macOS names a wifi only to an app that may use the location, and shows
  // this text when the app asks.
  for (const key of ['NSLocationUsageDescription', 'NSLocationWhenInUseUsageDescription']) {
    run('plutil', ['-replace', key, '-string', 'macOS shows the name of your wifi only to apps that may use your location. ArrowLoop needs it for jobs that run on certain wifis.', join(app, 'Info.plist')])
  }
  cpSync(join(desktop, 'build', 'sounds', 'ArrowLoop.wav'), join(app, 'Library', 'Sounds', 'ArrowLoop.wav'))
  // An ad-hoc signature over the whole bundle, as Wails' own template does:
  // Apple Silicon refuses to start code that carries none.
  run('codesign', ['--force', '--deep', '--sign', '-', join(bin, 'ArrowLoop.app')])
} else {
  // GTK 3 and WebKitGTK 4.1, which every current distribution ships and which
  // the builds before this one already needed.
  goBuild(join(bin, 'ArrowLoop'), { goos: 'linux', goarch: arch, cgo: '1', tags: tags(',gtk3'), ldflags: shipsInstaller })
  if (installer) {
    buildInstaller(join(bin, 'ArrowLoop'), `ArrowLoop-${arch}-installer`, { goos: 'linux', cgo: '1', tags: 'gtk3' })
  }
  if (appimage) {
    await buildAppImage(join(bin, 'ArrowLoop'))
  }
}

console.log(`done: ${stamp}`)
