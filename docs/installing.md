# Installing

## As a container

```bash
docker run -d --name arrowloop -p 8422:8422 \
  -v /mnt/user/appdata/arrowloop:/config \
  -v /mnt/user:/data \
  junkerderprovinz/arrowloop:latest
```

`/config` holds `arrowloop.json`, one state database per job, and the run log.

!!! danger "/config has to survive the container"
    Those state databases are what let the engine tell a new file from a deleted
    one. Lose them and every job forgets what the two sides agreed on and treats
    every file on both sides as new: nothing is destroyed, but a great deal is
    copied, and a deletion made while the record was missing is propagated to
    nobody.

A first start on an empty `/config` writes a starter configuration with no
jobs, so the interface comes up and can be edited rather than
crash-looping on a missing file.

### Permissions of copied files

The container runs as root, so the file-creation mask decides who may change
what it copies. The image uses `000`, which leaves files and folders writable
for the share's owner, as an Unraid share expects. `ARROWLOOP_UMASK` sets
another mask, and so does the standard `UMASK` that platforms such as TrueNAS
pass to every app. When both are set, `ARROWLOOP_UMASK` wins. `022` makes the
copies read-only for everyone but root.

### A password for the interface

A password is optional, and ArrowLoop works the same with or without one.
Without it, anyone who reaches port 8422 can do everything the interface
offers: start a job that deletes files, download or restore the settings
backup, empty the trash for good. That is fine on a network where you trust
everybody who can get to the port, and the interface says so on the
**Security** tile. You don't have to open the port for access from outside
either: [paired devices](#between-paired-devices) reach each other through the
relay, wherever they are.

A password puts every page but the sign-in behind it, and it encrypts what
ArrowLoop keeps (see [What the password encrypts](#what-the-password-encrypts)).
Set one under
**Settings**, **Security**, or from outside with `ARROWLOOP_PASSWORD_HASH`
(see [The environment variable](#the-environment-variable)). Any length is
accepted, and below twelve characters the form suggests a longer one. A
sign-in lasts 30 days, or 7 days without a visit, and it survives a restart
of the container. The **Sessions** card lists every browser that is signed in
and signs any of them out. Over plain HTTP the session cookie crosses the wire
in clear, so a machine reachable from outside wants TLS in front of it either
way; see [The interface](interface.md#who-can-reach-it).

With or without a password, the interface refuses a change that a page from
another site started, and any change not sent as JSON, which is what a page
elsewhere could send without the browser asking first. The settings never hand
out a notification token, password or secret address.

The **Security** tile holds the rest of the sign-in, one card each:

- **Sign-in**: with **Require sign-in** off, everyone on your network opens
  ArrowLoop without a password, while everything it keeps stays encrypted. You
  still need the password to open a backup or to move to another machine. The
  cards for the password and the passkeys come back with the sign-in.
- **Encryption**: whether everything is encrypted, and your recovery codes.
- **Two-factor authentication**: six digits from an authenticator app on top
  of the password. Setting it up shows ten recovery codes once, and each of
  them signs in a single time in place of a code.
- **Passkeys**: a key on a phone, a laptop or a security stick. The browser
  offers it right in the password field. A passkey belongs to one address, so
  ArrowLoop needs to know its own: set `ARROWLOOP_PUBLIC_URL` to the address
  you open it at through your reverse proxy, such as
  `https://arrowloop.example.com`. Browsers offer passkeys only over HTTPS
  with a certificate they trust, so on `http://192.168.1.5:8422` the card
  explains why it cannot.
- **API tokens**: for a dashboard or a script. A token that reads the status
  and log opens only what a dashboard asks for (see
  [Status for dashboards](configuration.md#status-for-dashboards)), a token
  for everything opens the whole API. A token is shown once and lasts 90 days
  unless you choose otherwise.
- **Sign-in services**: this card shows only if you already sign in through an
  OpenID Connect service such as Pocket ID, so that you can test it, turn it
  off or remove it. Who may sign in is decided at the service, so keep
  self-registration off there.
- **Password check on changes**: a new passkey or token, and showing the
  pairing phrase, want a sign-in from the last ten minutes. With the check on,
  ArrowLoop asks for your password instead of signing you out.

The sign-in is kept in `/config/signin.json`, readable by its owner only and
encrypted with the install's key, and never in `arrowloop.json`. A settings
backup therefore leaves it out, and restoring an old one changes nothing about
who can sign in. On the first start of this version, ArrowLoop takes over
what older versions kept in `/config/security.json`: the password, two-factor
authentication with its recovery codes, the passkeys and the read tokens,
which become API tokens that read the status and log. Nobody has to sign in
again for it, apart from the sign-in a restart always cost before.

#### What the password encrypts

While a password is set, ArrowLoop encrypts its jobs, targets, settings,
history and file lists in `/config`, and its backups. Whoever copies the
folder can read none of it. The text files in `/config/lists` stay as you
wrote them, since you edit them yourself.

ArrowLoop opens the files by itself on the machine it runs on, so scheduled
jobs start after a restart without anyone signing in. For that, the install's
key lies in `/config/key.json`, sealed to your password, to your recovery codes
and to the machine: to the identifier of its mainboard, or to those of its
disks where the mainboard has none. If the container can read neither, the key
stays readable in the file and the **Encryption** card says so.

On another machine, ArrowLoop asks once for the password or a recovery code
before it starts. The **Encryption** card creates five recovery codes and shows
them once, to copy or to save as a file. Each works a single time, and creating
new ones replaces the old.

After an update from an older version nothing is encrypted until you have
signed in with your password once, because ArrowLoop does not know it before
that. The same goes for a password set with `ARROWLOOP_PASSWORD_HASH`. The key
of the older version, from `ARROWLOOP_APP_KEY` or `/config/app.key`, moves into
`key.json` at the first start. The variable has no effect after that, so you
can remove it.

To read or edit an encrypted file yourself, print it with
[`arrowloop unseal`](cli.md#unseal).

#### A forgotten password

At the foot of the sign-in form, **Forgot password?** has ArrowLoop write a
one-time code into its log: on Unraid under Docker, ArrowLoop, Logs, elsewhere
with `docker logs arrowloop`. The code stands on its own between the other
lines, in yellow. Type it and a new password on the same page. The code is
valid for ten minutes, and asking again within a minute writes nothing new, so
the code you are typing stays good. Wrong codes from anywhere make the next
try wait a little longer. The reset ends every session and token and takes
two-factor authentication and every passkey with it, since any of them could
belong to whoever made the reset necessary, and the page says what went. A
sign-in service waits until a new test sign-in works.

Whoever can read that log can reset the password this way: root on the host,
but also a log viewer such as Dozzle, any container given the Docker socket,
even read only, and any log shipper that forwards container output. If any of
those is less trusted than you, set the password with `ARROWLOOP_PASSWORD_HASH`
instead, which a code from the log cannot replace.

#### The environment variable

`ARROWLOOP_PASSWORD_HASH` still works, and it wins over the password set in the
interface, which then shows where the password comes from and offers neither a
form for it nor **Forgot password?**. A new hash signs out every browser at
the next start. The hash is made under the install's key, so make it in the
running container and hand the result back:

```bash
docker exec -it arrowloop arrowloop hash-password -config /config/arrowloop.json

docker run -d --name arrowloop -p 8422:8422 \
  -e ARROWLOOP_PASSWORD_HASH='argon2id$19456$2$1$...' \
  ...
```

The single quotes matter: the hash is full of `$`, which a shell would otherwise
read as variables. In a Compose file, write every `$` as `$$`. A bcrypt hash,
as older versions printed and many other tools make, is still accepted.

#### Behind a reverse proxy

Wrong passwords slow down the next try, counted for the address they come
from and for the password itself, so a stranger guessing makes you wait a
little but never locks you out. Behind a reverse proxy every request comes
from the proxy. Set `ARROWLOOP_TRUSTED_PROXIES` to the proxy's address, and
the count goes against the address the proxy reports in `X-Forwarded-For`
instead. Several entries are separated by commas. List only proxies you run:
a machine on that list could claim a new address for every guess. No header
from a proxy ever signs anyone in.

When the proxy runs in another container, put the two on a Docker network of
their own, give the proxy a fixed address there, and list that one address.
Do not list a range such as `172.17.0.0/16` for Docker's default bridge. It
includes the bridge's gateway, `172.17.0.1`, and connections that Docker's own
proxy relays to a published port arrive from that address, so anybody reaching
the port that way could choose the address their guesses count against.

If the authenticator app and the recovery codes are both gone and the log is
out of reach, stop the container and delete `/config/signin.json` and
`/config/security.json`. That removes the password, two-factor
authentication, the passkeys, the tokens and the sign-in services together. A
damaged `signin.json` stops the container from starting rather than letting it
come up without a password; the log names the file, and deleting both files
has the same effect.

### Opening it under a name of your own

While nobody has to sign in, because no password is set or **Require sign-in**
is off, ArrowLoop opens under these addresses without asking:

- its IP address, and `localhost`
- a name without a dot, such as `tower`
- names ending in `.local`, `.lan`, `.home`, `.home.arpa`, `.internal`,
  `.localdomain`, `.fritz.box` or `.ts.net`

Under any other name, such as `files.example.com`, it asks once. The page then
says that ArrowLoop doesn't know the name yet. Open ArrowLoop at its IP address
and press **Allow** in the notice on the **Overview**, and the page under your
name goes on by itself. The list is on the **Security** tile under **Allowed
names**, where you can also add a name by hand or remove one.

A website can point its own name at an address in your home network, and your
browser then treats ArrowLoop as part of that website. Asking about the name
keeps such a site out. With a password it has nothing to gain, so ArrowLoop
opens under every name and asks for the password instead. A request with a
valid API token gets through under any name too, and paired devices never ask.

If you only reach ArrowLoop through a proxy, allow the name from the command
line. The running container picks it up at once:

```bash
docker exec arrowloop arrowloop allow-host files.example.com
```

ArrowLoop goes by the `Host` header alone and ignores `X-Forwarded-Host`, which
any client can send. Most proxies pass the name from the browser on, and Caddy
and Traefik do so by default. One that puts its own target there instead, as
nginx does without `proxy_set_header Host $host`, shows ArrowLoop an IP address
or a container's name, so ArrowLoop never asks and the check protects nobody
behind that proxy. Pass the name on, or let the proxy ask who the visitor is.

### Jobs from other programs

A file manager such as CannonCommander can hand a pair of folders over as a new
job. Give the container a long random token in `ARROWLOOP_API_TOKEN`, for
example what `openssl rand -hex 32` prints, and enter the same token in the
other program. It sends the token in the `X-ArrowLoop-Token` header and adds a
job with `POST /api/jobs`:

```bash
curl -X POST http://tower:8422/api/jobs \
  -H 'Content-Type: application/json' \
  -H 'X-ArrowLoop-Token: <token>' \
  -d '{"name":"Filme nach Backup","left":"/data/Filme","right":"/data/Backup/Filme","direction":"leftToRight","mode":"mirror","schedule":"0 3 * * *"}'
```

The job takes the same fields as one in `arrowloop.json`. Without a `state`, it
gets `state/<name>.db`. A request with a name that is taken gets a 409, and
the job of that name stays as it is. `before` and `after` are dropped, as with
every save from the interface. The token opens only the job list and this one
route, never the settings or the trash, and a request with a wrong token is
refused even on an install without a password. A job added this way runs on its
schedule like any other, and a mirror deletes at its destination, so keep the
token as safe as the password.

### On Unraid

ArrowLoop is in [Community Applications](https://ca.unraid.net/apps/arrowloop-04rvnbl1yv3wn1):
search for ArrowLoop in the Apps tab and install it from there. The same
template is
[`arrowloop.xml`](https://github.com/junkerderprovinz/unraid-apps/blob/main/arrowloop/arrowloop.xml)
in the unraid-apps catalog;
dropped into `/boot/config/plugins/dockerMan/templates-user/` it appears in the
Docker tab's Add Container list, with every field editable. Most installs
set the password in the interface; the template's masked password hash field
is the environment variable above, and its text says how to fill it from the
container's console.

Mount the data path read-write. A two-way job writes to both sides by
definition, and a read-only mount produces a job that fails on every run for a
reason that reads like a bug.

### On TrueNAS

ArrowLoop is in the TrueNAS
[app catalog](https://apps.truenas.com/catalog/arrowloop_community/): open
Apps, then Discover Apps, and search for ArrowLoop.

## As a desktop application

Windows, Linux and macOS builds are on the
[releases page](https://github.com/junkerderprovinz/arrowloop/releases), and
the [download links](index.md#download) always fetch the newest. Windows
and Linux get an **installer**. On Windows it gives ArrowLoop an entry under
Apps and installs it for all users under `C:\Program Files\ArrowLoop`, or in
another folder you pick. It asks for an administrator once, while it installs;
later updates ask nobody (see [Updates](#updates)). Two switches decide on a
Start menu entry and a desktop shortcut, both on at first, and both go to every
user on the computer. The next install, silent or not, starts from your answer
and removes a shortcut you left out. `installer.exe /S` installs without a
window, and `/D=<folder>` picks the folder for it.

The installer's first page also asks for a language. ArrowLoop opens in that
language the first time, for everyone on the computer, until somebody picks
another one inside the app.

The installer also cleans up after older versions. The copy 1.2.0 installed for
you alone under `AppData\Local\Programs` goes, with its shortcuts and its entry
under Apps, and so does an installation for all users from 1.1.0 or earlier. It
never touches your settings and jobs in `%APPDATA%\ArrowLoop`. A 1.2.0
installation that you leave alone keeps updating itself where it is; running
the new installer once moves it.

The installer asks a running ArrowLoop to quit, as Quit in the tray menu would,
so a sync under way stops cleanly. Its last page can start the new version as
the person signed in, and a copy that sat in the tray comes back there. A
computer with an ARM processor, such as a Snapdragon laptop, takes the one
named `windows-arm64`; the `amd64` installer would run there too, but through
emulation and slower. The `portable.exe` beside it is the same program, run
from wherever you put it.

Linux gets the program as a single file, `linux-amd64` for an Intel or AMD
processor and `linux-arm64` for a 64-bit ARM one, and an installer for each.
It needs WebKitGTK 4.1 (`libwebkit2gtk-4.1-0` on Debian and Ubuntu) for its
window; the [AppImage](#as-an-appimage) and the [Flatpak](#as-a-flatpak) bring
their own. The installer is for you alone and asks for no password. It puts
ArrowLoop in `~/.local/share/com.junkerderprovinz.arrowloop` and adds it to the
application menu, with a desktop icon if you want one. Right-clicking the menu
entry offers to uninstall it. That copy updates itself like the single file.
Make the download executable first
(`chmod +x arrowloop-linux-amd64-installer`).

It is not a client talking to a server. The scheduler, the run log and the API
all live in the same process, and the window is a webview pointed at them.
Nothing listens on the network at all, which is the difference between a desktop
application and a server nobody asked to run.

The schedules run for as long as the window is open. For a machine that should
sync while nobody is looking, use `arrowloop daemon` and `arrowloop service`
instead; see [the command line](cli.md). To sync on schedule without keeping the
app open at all, let cron, Task Scheduler or a systemd timer start
`ArrowLoop run-due` now and then, which runs whatever is due and exits; see
[from the desktop app](cli.md#from-the-desktop-app).

The window has no sign-in, but you can set a password for it under
**Settings**, **Security**. While it is set, ArrowLoop encrypts everything it
keeps, as [described above](#what-the-password-encrypts), and asks for the
password only when you change it, open a backup or move to another machine.

The install's key lies in `key.json` beside the configuration, and what opens it
is in the system's key store: Credential Manager on Windows, the Keychain on
macOS and the Secret Service (GNOME Keyring, KWallet) on Linux. An older
version's key is taken over at the next start. Where no key store answers, such
as on a Linux desktop without one, the key stays readable in the file and the
log says so. If you move the folder to another computer or user account,
ArrowLoop asks once for the password or a recovery code. Without a password it
can't open the folder there, so set one before you move.

### As a Flatpak

Add the Flatpak repository once, and new versions come through
`flatpak update` or your software centre like your other Flatpaks:

```sh
flatpak remote-add --user --if-not-exists junkerderprovinz https://junkerderprovinz.github.io/flatpak/junkerderprovinz.flatpakrepo
flatpak install junkerderprovinz io.github.junkerderprovinz.arrowloop
```

[Its page](https://junkerderprovinz.github.io/flatpak/) has an Install button
that does both in your software centre. Each release carries the same thing as
`arrowloop.flatpakref`, and one command does both in a terminal:

```sh
flatpak install --user --from https://junkerderprovinz.github.io/flatpak/io.github.junkerderprovinz.arrowloop.flatpakref
```

Each release also carries `arrowloop-linux-amd64.flatpak` and
`arrowloop-linux-arm64.flatpak`, for a machine that cannot reach the repository
while installing. Open the file with your software centre, or install it in a
terminal:

```sh
flatpak install --user arrowloop-linux-amd64.flatpak
```

The Flatpak brings its own WebKitGTK and pulls the GNOME runtime from Flathub,
so nothing else needs installing. It never replaces itself, and the Info tile
says so where the other copies show **Update automatically**. A copy from the
file knows the repository too and updates from it the same way. Its settings
and jobs live in
`~/.var/app/io.github.junkerderprovinz.arrowloop/config/ArrowLoop`.

The sandbox lets ArrowLoop reach your home folder, `/media`, `/run/media` and
`/mnt`, which covers your own files and most drives and network shares. A folder
anywhere else needs one command before a job can sync it:

```sh
flatpak override --user --filesystem=/srv/data io.github.junkerderprovinz.arrowloop
```

[Commands before and after a run](configuration.md#commands-before-and-after-a-run)
run inside the sandbox too, so they find the tools the Flatpak ships rather than
the ones on your system.

### As an AppImage

Each release also carries `arrowloop-linux-amd64.AppImage` and
`arrowloop-linux-arm64.AppImage`. An AppImage packs the program together with
GTK and WebKitGTK into one file, so it does not depend on the WebKitGTK your
distribution ships. It starts on Ubuntu 22.04 and on newer distributions. Make
it executable and start it:

```sh
chmod +x arrowloop-linux-amd64.AppImage
./arrowloop-linux-amd64.AppImage
```

It runs from wherever you keep it and updates itself like the single file: the
new version takes the AppImage's place in its folder and starts next time.
Settings and jobs live in `~/.config/ArrowLoop`, the same as the single file's,
so you can move between the two.

### On Arch Linux and NixOS

On Arch Linux the single file and the installer work once WebKitGTK is
installed:

```sh
sudo pacman -S webkit2gtk-4.1
```

NixOS keeps its libraries in the Nix store, not where the single file looks for
them, so the file does not start there. The Flatpak does: add
`services.flatpak.enable = true;` to your configuration, rebuild, and install
the file as shown above. The [container](#as-a-container) runs on NixOS too.

### Starting with the system

**Start with the system**, on the **General** tile under Settings, registers
ArrowLoop to start when you sign in. It is a **per-user** entry (a value under `HKCU` on Windows, a
`.desktop` file under `~/.config/autostart` on Linux, a LaunchAgent in your own
Library on macOS), so it needs no administrator rights and affects nobody else on
the machine. The Flatpak asks the desktop for it through the Background portal,
which writes the entry for it, and GNOME may ask you once to allow it.

Started this way, ArrowLoop stays in the notification area, because nobody is
waiting for a window when the session starts. It also comes back there after
something outside ended it while its window was in the notification area, as an
update does. Starting it by hand opens the window, and so does every start after
you quit it.

The switch reads its state back from the system rather than from a settings file,
so removing the entry with the Task Manager's own Startup tab turns the switch
off too, instead of leaving it claiming something that has stopped being true.

Autostart on its own only gets the program running. A job that should sync
*because* the machine just came on wants `runAtStart` as well, or it will sit
there until its schedule is next due. **When due** runs it only if its turn came
round while the machine was off. See
[the configuration reference](configuration.md#running-at-start).

### The notification area

It puts an icon in the notification area. A click on it opens a small window
beside the icon with what is running now, the last five runs, and buttons to
pause, to sync everything and to open ArrowLoop. A second click or a click
elsewhere closes it, and a double click opens the main window. The right-click
menu has:

- **Open**, which brings the main window back.
- **Force sync**, which starts every job straight away, as if you had started
  each one by hand, so no pause and no battery setting holds it.
- **Pause sync** or **Resume sync**. A pause holds every scheduled and watching
  run until you resume, stops the runs already going, and stays after a
  restart. The icon turns grey with a pause badge while it lasts.
- **Quit**.

The menu and the small window speak the language the interface is set to.

The **This computer** card on the General tile decides what the window buttons
do: whether closing quits or
hides, and whether minimising goes to the taskbar or to the notification area.
Closing quits by default, because a close button that quietly leaves a program
running is the kind of surprise somebody finds a week later. Both choices switch
off together with the icon, since a window that hides with nothing left to bring
it back is gone. Switching the icon off or on applies at once.

Hiding the window closes it for real, along with the browser engine that draws
it. A copy waiting in the notification area holds only the sync engine, about
50 MB on Windows rather than close to 500 MB with a hidden window, and the icon
builds a fresh window when you open it, which takes under a second.

Starting it a second time does not start a second copy. It brings the running
window back, which is what a second double-click means when the first one is
sitting in the notification area.

The shell is Wails v3, whose own notification area icon can carry a window. The
icon is built at startup around the same PNG the window uses rather than
committed as a second file, because a second file is one more thing to update
when the logo changes, and forgetting it leaves the window and the notification
area with different marks.

Of the three desktop builds, only the Windows one is tested by hand; the macOS
and Linux builds are compiled but untested.

### Updates

The desktop app updates itself from GitHub. It asks for the newest release,
downloads the file for your system in the background and checks it against the
release's `checksums.txt`. The new version starts the next time you start
ArrowLoop, so a sync that is running is never cut off, and a note in the corner
of the window says when it is ready. Pre-releases are never installed.
**Update automatically**, in the Version card on the Info tile under Settings,
turns this off; it is on from the start. Once **Check for updates** has found a
newer release, **Update now** fetches it, puts it in place and restarts
ArrowLoop into it. When a new version already waits for the next start, the
card and the note in the corner offer **Restart now** instead. A restart stops
a running sync the way quitting does, and its next run picks up where it ended.

A container cannot replace itself and is updated the way it was deployed, so
there **Update automatically** stays greyed out. The switch beside it reads
**Check for updates automatically**, is off from the start and only reports: switched on, the container asks GitHub once a day for a newer
release, names it in the Version card and writes it to its log. The phone
updates through its store or a new APK, and the Flatpak through Flatpak (see
[As a Flatpak](#as-a-flatpak)). Neither shows the switch.

**The installed copy** on Windows cannot replace itself, since no user may
write to its folder. A scheduled task named **ArrowLoop Update** does it instead,
once a day and five minutes after the computer starts, whether ArrowLoop is
open or not. **Update now** starts that task at once, waits for it and restarts
ArrowLoop into the new version. After the task's first run, anyone signed in
at the computer may start it. Until then, Windows asks for administrator
rights instead. The task replaces
`ArrowLoop.exe`, sets the version shown under Apps and writes what it did, or
why it did not, to `%ProgramData%\ArrowLoop\update.log`.
There is one installation, so the switch applies to everyone on the computer:
it lives in `%ProgramData%\ArrowLoop\settings.json`, which every user may
change, and the task skips its run while it is off. **Update now** still works
while it is off: it writes the time of the click into that file, and the task
honours that request once, as long as it is less than ten minutes old. An open
window notices within a few minutes when the task has put a new version in
place and shows the note. The replaced program waits beside the new one as `ArrowLoop.exe.old`
until ArrowLoop starts again and has the task remove it, or until the next
daily run.

**A portable copy**, such as the `arrowloop-windows-amd64-portable.exe` from the
releases page, updates itself while it runs: a minute after it starts and once
a day after that, in its own folder, and it stays portable. The app on macOS
and Linux does the same, and an AppImage replaces its own file. A folder it cannot write to, or a macOS app your
account cannot change, stays as it is. Its log is `update.log` beside the
configuration file.

When ArrowLoop has to close because of an error, it writes the reason to
`errors.log` beside the configuration file, which is in `%AppData%\ArrowLoop` on
Windows. There it also shows the reason in a message.

#### Why the task runs as SYSTEM

Program Files belongs to the administrators. A program that replaces itself
there without asking anyone needs an account that may write there, and a
scheduled task under the system account is how Windows provides one; Firefox's
maintenance service and Chrome's updater task work the same way. The task
writes to three places and nowhere else: the installation folder, usually
`C:\Program Files\ArrowLoop`; the entry under Apps, in
`HKLM\Software\Microsoft\Windows\CurrentVersion\Uninstall\ArrowLoop`; and
`%ProgramData%\ArrowLoop`, for its log. It reads nothing from any user's
profile. The folder under ProgramData belongs to the administrators, and only
`settings.json` in it is open to other users. If the installer cannot set the
folder up that way, it sets up no task. The installer gives the installation
folder the same rights as Program Files. Together that leaves no file a user
could swap for one the system account would run or write to.

You can install into another folder too. Many second drives let everyone
rename what sits at their top, and whoever can rename a folder above the
installation can swap it. On such a drive the task runs as the person who
installed ArrowLoop, without administrator rights, and that person may change
the installation folder. Updates arrive the same way; only the version under
Apps stays at the one first installed. The task downloads only from GitHub over
HTTPS and installs a file only when it matches `checksums.txt`.

#### Uninstalling

Apps, ArrowLoop, Uninstall asks for an administrator and removes the program,
its shortcuts and its entry, the scheduled task and `%ProgramData%\ArrowLoop`
with the switch and the log. The webview cache of the person uninstalling goes
as well. Every user's settings and jobs in `%APPDATA%\ArrowLoop` stay, so a
later install picks them up.

#### Trying it locally

A build from source is not a release and never updates itself. Only a build of a
version tag, stamped by `scripts/desktop.mjs` as the release workflow makes it,
does. Built with `-tags updatetest`, the app reads `ARROWLOOP_UPDATE_API`, a
stand-in for `https://api.github.com`, and `ARROWLOOP_UPDATE_DELAY`, the wait
before the first check (such as `15s`), so the whole path can be tried locally.
`node scripts/desktop.mjs --installer --updatetest` builds an installer for
such a build. It installs as **ArrowLoop Test**, with a task and a folder under
ProgramData of that name, beside a real installation. Its task starts without
your environment and reads the stand-in's address from `updatetest-api` in
`%ProgramData%\ArrowLoop Test`. Release builds leave the tag out, so nothing on
the computer can change where an update comes from.

!!! note "The builds are not signed"
    Windows shows its blue warning on first start (More info, then Run anyway),
    and macOS needs a right-click and Open the first time. That is a deliberate
    trade for now: a certificate is a recurring cost, and it is worth paying
    once there are users to pay it for. For the same reason an update is
    checked only against the release's `checksums.txt`, which proves the file
    is the one the release published, not who built it.

## On Android

The Android app runs the engine on the phone itself, so the phone's own files
can take part in a job. Every release carries the `arm64` APK,
[`arrowloop-android-arm64.apk`](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-android-arm64.apk),
which is what phones run. Older phones with a 32-bit ARM processor take
[`arrowloop-android-armv7.apk`](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-android-armv7.apk),
and Chromebooks with an Intel or AMD processor and the Android emulator take
[`arrowloop-android-x86_64.apk`](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-android-x86_64.apk).

The APK is signed with the project's own key, so a later release installs over
an earlier one. An APK from an ordinary CI run carries the public debug key
instead, and has to be uninstalled before a release can be installed over it.

The app seals the install's key with a key the Android Keystore never hands
out, so a copy of the app's files opens neither the pairing nor the VPN logins.

What the app keeps on the phone and what it sends where is in the
[privacy policy](https://github.com/junkerderprovinz/arrowloop/blob/main/PRIVACY.md).

### From the phone to a computer

When ArrowLoop runs on the computer too, the shortest way is to
[pair](interface.md#pairing) the two and share a folder, as
[Between paired devices](#between-paired-devices) describes. Without
ArrowLoop there, the phone syncs with the computer the way it syncs with any
server: the computer is a target.

1. Let the computer take connections. On Linux, install and start the SSH
   server, `openssh-server` on most distributions. On a Mac, switch on
   **Remote Login** under System Settings, General, Sharing. On Windows,
   share a folder, or add the optional OpenSSH Server feature.
2. On the phone, open **More**, **Targets**, **Connect storage and clouds**
   and pick **SFTP**, or **SMB / Windows share** for a shared folder. The host
   is the computer's address on your network, and the user and password are
   the ones you sign in to the computer with.
3. Create a job with a folder on the phone on one side and that target on
   the other.

Away from home, the phone reaches the computer once both are in one private
network, as [Syncing between two places over the internet](#syncing-between-two-places-over-the-internet)
describes.

## Between paired devices

Two paired ArrowLoops sync with each other's folders without SSH, a network
share or a cloud in between. One device shares a folder, and the other uses it
as a target. A server, the desktop app and the phone app all work both ways.

1. On the device that holds the folder, open the **Pairing** tile in the
   settings, or **Pairing** on the phone, and click **Share a folder** on the
   **Shared folders** card. Give it the name the other devices see, pick the
   folder and choose **Read only** or **Read and write**. Read only lets the
   others copy from the folder, and read and write lets them change and delete
   what is in it as well.
2. On the other device, open **Targets**, **Connect storage and clouds**, pick
   **Paired device**, then the device and one of the folders it shares.
3. Create a job with a folder on this device on one side and that target on
   the other.

Such a job runs only in the open app, the web interface or the container,
which hold the group. Started by a command such as `run`, `run-due` or
`daemon`, it fails and says so. A service made from `arrowloop service` runs
the daemon, so it is one of them.

The device that shares decides what the others may do. It checks every
request against its own list, a read-only folder refuses every change, and a
path that leads out of the folder, by `..` or by a link, is refused.
**Stop sharing** ends it at once, and the targets that used the folder stop
working, while the folder itself keeps everything in it.

The files go directly when the two devices reach each other: on one network,
or in one private network such as Tailscale, NetBird, WireGuard or Yggdrasil,
as [Syncing between two places over the internet](#syncing-between-two-places-over-the-internet)
describes. Otherwise they go through the relay of the pairing. Either way they
are sealed with the keys of the two devices, so a relay can see how much
passes and when, but cannot read the files. ParleyPort, the relay the project
runs, carries up to 5 MB/s and 2 GB a day for each group, the instances paired with the same twelve
words. The relay card and the Paired device target say so too. A relay of your
own, or an ArrowLoop instance that serves the relay, sets no limit.

Once it is in a group, the desktop app and the phone app listen on port 8423
for the group's calls and nothing else, on a free port when another program
holds that one. Windows may ask once whether ArrowLoop may take connections.
Allowing it on private networks keeps the files on the direct way, and without
it they take the relay. A job whose other device is switched off or out of
reach fails and says so, and the next run that gets through catches up.

## As a single binary

```bash
go build ./cmd/arrowloop
```

The result needs nothing else installed. It carries the interface, the engine
and every storage backend it supports.

## Syncing between two places over the internet

Two [paired devices](#between-paired-devices) find each other through the
relay of the pairing wherever they are, so syncing between them over the
internet needs nothing more. Through the project relay the files are held to
its daily limit, and one of the private networks below lets them go directly,
which is faster and has no limit.

ArrowLoop connects to a server or share that is not a paired device itself,
over SFTP, SMB or WebDAV, and there is no account to sign in to, so a laptop
away from home reaches the server at home only if that server can be reached.
Opening its SSH port to the internet is the way not to do that. Put both
machines in one network that reaches across the internet instead:

- **Tailscale** is the quickest. Install it on both machines and they reach
  each other by name, from anywhere, with no port forwarded. It needs a
  Tailscale account, its coordination servers introduce the machines, and its
  relays carry the traffic when no direct path exists. That is the same trade
  Syncthing and Resilio make, taken once for every program rather than per
  program. [Headscale](https://github.com/juanfont/headscale) runs the
  coordination on your own server.
- **NetBird** works like Tailscale, on WireGuard with a coordination server
  that introduces the machines, and that server is open source and runs on
  your own machine as well.
- **WireGuard** on its own needs nobody else's server, but one UDP port
  forwarded on the router at home.
- **[Yggdrasil](https://yggdrasil-network.github.io/)** needs neither an
  account, a coordination server nor a forwarded port. Each machine connects
  out to peers you choose or public ones and gets a fixed IPv6 address made
  from its own key, in `200::/7`. Paired devices tell each other their
  Yggdrasil address over the relay on their own, so between them nothing has
  to be entered. Every machine on Yggdrasil can reach the open ports of every
  other, so let the firewall take only what you use on its interface, such as
  8423 for ArrowLoop, and SSH only from the phone's Yggdrasil address. On
  Android the
  [Yggdrasil app](https://f-droid.org/packages/eu.neilalexander.yggdrasil/)
  runs as the phone's VPN, so it cannot run beside another VPN app.

Then add the server in ArrowLoop as usual, under Targets, Add a server or
share, with its name or address inside that network as the host. With
Tailscale or NetBird that is the machine name it shows (`server` or
`server.your-tailnet.ts.net`), with WireGuard the address the tunnel gives it,
and with Yggdrasil the address `yggdrasilctl getSelf` shows on the computer,
such as `200:1234::1`.
A job between the laptop and that target then runs the same at home and away.
While the laptop has no connection, its scheduled runs fail and say so, and
the next one that gets through catches up.
