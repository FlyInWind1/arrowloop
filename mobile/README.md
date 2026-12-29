# ArrowLoop for Android

A real mobile app, not the desktop interface in a window. React Native, native
screens, and the engine running beside them on the phone.

## Why this and not a WebView

There was a WebView shell before this, and on a phone it was the desktop
program in a window rather than an app. The number behind that: the web
interface carries **ten** responsive classes in the entire application.

Two routes out, each with a cost. One interface that grows a phone layout, or a
second interface built and then maintained alongside the first. This is the
second one.

## How this differs from KnightLoader's app, which is not a detail

KnightLoader's mobile app is a **companion**: it runs no engine and talks to a
server somewhere else, the way My.JDownloader's app is a client of a
JDownloader rather than a second one.

This one **hosts** the engine. Syncing a phone's own photos is the point of
being on a phone at all, so the engine runs here, and the screens talk to it on
loopback, at a port the system picks for each start. It is the same REST API the
web interface uses and not a second one. Starting and supervising that process stays in Kotlin,
because none of it is expressible in JavaScript.

## The shape

```
App.tsx            three tabs, and the waiting screen before the engine answers
src/api.ts         the engine's REST API and its event stream
src/engine.ts      the bridge to Kotlin: start, stop, log, storage
src/theme.ts       GlimStone's colours, copied from web/src/tokens.css
src/ui.tsx         the four primitives every screen is built from
src/useEngine.ts   starting the engine and knowing when it answers
src/screens/       Jobs, History, Settings
native/            the Kotlin the plugin copies into the generated project
plugins/           what turns a stock Expo project into this one
```

**Three tabs, and the count is the design.** The desktop has jobs, targets,
history and settings across three sub-tabs, because a desk is where a sync is
built. A phone is where it is watched: is it running, did it work, does it have
the access it needs. Everything else would be a form nobody wants to fill in
with a thumb.

## android/ is generated, never committed

`expo prebuild` writes it from `app.json` and the plugins, so nothing in it can
be a hand edit - that would be gone the next time anybody ran `--clean`.
`plugins/withEngine.js` is the version of those edits which survives, and it
applies the same way on a laptop as in CI instead of living in one workflow's
sed. It does five things, each with its reason written beside it: the Kotlin
sources and their resources, registering the package, the service and the
loopback exception, the packaging that lets a 79 MB binary be executed rather
than loaded, and one stable signing key.

## Building it

This needs a JDK 17 to 21. React Native's CMake step fails on JDK 25 over
restricted-method warnings, so set `JAVA_HOME` to such a JDK for this build
rather than relying on whichever Java is the default; the generated
`build.gradle` stops early and names the Java Gradle found if it is newer
than 21.

The APK on the release page is the one F-Droid rebuilds and checks, so it is
built the way F-Droid's recipe builds it: `sh tools/build_like_fdroid.sh` after
`npm ci` builds the Expo modules from source and has every module target
Java 21, which takes a JDK 21. CI also builds in F-Droid's paths
(`/home/vagrant/build/arrowloop.halleluja.design`, Gradle's home in
`/home/vagrant/.gradle`, the SDK in `/opt/android-sdk`), since the native
libraries keep them in their build IDs. A build of your own can skip all of it.

```sh
cd mobile
npm ci
# the engine, into mobile/native/jniLibs/<abi>/libarrowloop.so
npx expo prebuild --platform android --clean
cd android
JAVA_HOME=/path/to/jdk-21 ./gradlew assembleRelease
```

On Windows, in PowerShell:

```powershell
$env:JAVA_HOME = "C:\path\to\jdk-21"
.\gradlew.bat assembleRelease
```

**Release, not debug.** A React Native debug build expects Metro to hand it the
JavaScript at runtime; installed on a phone with no Metro it shows a red screen
saying "Unable to load script". The release build packages the bundle into the
APK, which is what makes it a program somebody can be given. `.github/workflows/
mobile.yml` does all of this.

## Signing

Two keys. Every build that is not a release signs with the debug key at
`debug.keystore` in this folder, pointed at by the plugin. Stable
across builds, which is what makes an update an update: Gradle otherwise signs
with whatever debug keystore it finds in the builder's home directory and
creates one if there is none, so every CI build carried a different key - and
to Android a different signing key is a different app. Every update refused
with `INSTALL_FAILED_UPDATE_INCOMPATIBLE: signatures do not match`, which the
phone reports as "conflicts with an existing package".

It is public, and therefore fit for installing on your own devices and nothing
else.

The APKs a release publishes carry the release key. It lives in the repository
secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`,
`ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`), never here. On a release tag the
`sign` job of `mobile.yml` replaces the debug signature, away from all npm and
Gradle code. It then reads the certificate out of each finished APK and fails
on any other. A dispatched run with `signed` ticked does the same on a branch
and publishes nothing. A phone with a debug build on it has to uninstall that
once before a release build will install, because to Android two keys are two
apps.

## What the emulator can and cannot tell you

[StrawDroid](https://github.com/junkerderprovinz/strawdroid) runs the app itself perfectly well - the screens, the bridge,
the log. What it cannot do is run the engine, in either architecture and for
two unrelated reasons:

- The **x86_64** engine dies with `SIGSYS`. `modernc.org/sqlite` opens its
  database, calls `lstat`, and `modernc.org/libc` issues that as raw syscall 6
  on amd64 - which Android's seccomp filter forbids, because bionic has never
  used the legacy stat calls. arm64 cannot hit this: those syscalls do not
  exist there at all.
- The **arm64** engine dies with `SIGSEGV` inside `ndk_translation`, which
  covers code the Android runtime loads rather than an arm64 ELF a process
  execs for itself. Proven with a two-line Go program that does nothing but
  print: same signal.

So a phone is the only place the engine can be judged, and it works there.
