# Desktop app

The desktop app runs on Windows, macOS and Linux. It opens in a window of its own and syncs for as long as it is running.

## Windows {#windows}

1. Download the [installer](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-windows-amd64-installer.exe). For an ARM processor, such as a Snapdragon laptop, take the [ARM installer](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-windows-arm64-installer.exe).
2. Start it. If Windows shows a blue warning, click **More info**, then **Run anyway**. The warning comes because the file has no certificate that Windows knows.
3. Allow it to make changes when Windows asks. This needs an administrator.
4. Pick the language, the folder and the shortcuts, then click **Install**.

ArrowLoop is then there for everyone on the computer. Each person has their own jobs and settings, in `%APPDATA%\ArrowLoop`. Uninstalling leaves them in place.

The [portable version](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-windows-amd64-portable.exe) ([ARM](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-windows-arm64-portable.exe)) needs no installation and runs from any folder.

??? note "Install without a window"
    `arrowloop-windows-amd64-installer.exe /S` installs silently. Add `/D=D:\Apps\ArrowLoop` to pick the folder. **Copy open files without asking** only works when nobody but administrators can change that folder, as in Program Files. In a folder you made yourself, such as this one, it stays off.

## macOS {#macos}

1. Download the [disk image](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-macos-universal.dmg). It fits Apple silicon and Intel.
2. Open it and drag ArrowLoop into the Applications folder in the Finder.
3. Open ArrowLoop. macOS blocks it, because the app is not signed by a registered developer.
4. Open **System Settings > Privacy & Security**, scroll down and click **Open Anyway**. You do this once.

## Linux {#linux}

| Take | When | Get it |
|---|---|---|
| Installer | You want it in the app menu, for you alone | [Intel/AMD](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-amd64-installer), [ARM](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-arm64-installer) |
| Flatpak | You want updates through your software centre | [See below](#flatpak) |
| AppImage | You want one file that brings everything along | [Intel/AMD](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-amd64.AppImage), [ARM](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-arm64.AppImage) |
| Single file | You want to start the bare program | [Intel/AMD](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-amd64), [ARM](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-arm64) |

Open a terminal in the folder with the downloaded file. Enter these two lines there, with the name of your file. The first makes the file executable, the second starts it:

```sh
chmod +x arrowloop-linux-amd64-installer
./arrowloop-linux-amd64-installer
```

The installer and the single file need WebKitGTK 4.1, on Debian and Ubuntu the package `libwebkit2gtk-4.1-0`. The AppImage starts on Ubuntu 22.04 and newer distributions. If you used the installer, remove ArrowLoop by right-clicking it in the app menu and choosing **Uninstall**.

### Flatpak {#flatpak}

```sh
flatpak remote-add --user --if-not-exists junkerderprovinz https://junkerderprovinz.github.io/flatpak/junkerderprovinz.flatpakrepo
flatpak install --user junkerderprovinz io.github.junkerderprovinz.arrowloop
```

The [Flatpak page](https://junkerderprovinz.github.io/flatpak/) has a button that does the same.

ArrowLoop reaches your home folder, `/media`, `/run/media` and `/mnt`. Allow any other folder like this:

```sh
flatpak override --user --filesystem=/srv/data io.github.junkerderprovinz.arrowloop
```

[Commands before and after a run](../reference/commands.md) run inside the Flatpak and don't see the programs of your system.

### Arch Linux and NixOS {#arch-nixos}

- **Arch Linux:** install WebKitGTK with `sudo pacman -S webkit2gtk-4.1`, then use the installer or the single file.
- **NixOS:** the single file does not start there. Add `services.flatpak.enable = true;` to your configuration, rebuild and use the Flatpak. The [container](docker.md) works too.

## Keep it running for your schedules {#autostart}

Closing the window quits ArrowLoop, and scheduled jobs then wait. To keep them running:

1. Open **Settings > General** and go to **This computer**.
2. Switch on **Start with the system**. ArrowLoop then starts without a window when you sign in. You find it as a small [icon beside the clock](#tray), in the notification area.
3. Switch on **Close to the notification area**. The X then only hides the window.

To run a job as soon as ArrowLoop starts, see [When a job runs](../jobs/schedule.md#start).

## Wait on battery or a metered connection {#power}

On Windows, **Settings > General > This computer** has two more switches:

- **Wait while on battery**: timed runs wait until the laptop is plugged in.
- **Wait on a metered connection**: timed runs wait while Windows lists the connection as metered. If it doesn't do that for your phone's hotspot, open **Settings > Network & internet** in Windows, click the properties of the network and switch on **Metered connection**.

A run you start yourself goes ahead in both cases.

## The icon in the notification area {#tray}

Click the icon to see what is running and the last runs. Double-click it to open ArrowLoop. A right click offers:

| Entry | What it does |
|---|---|
| **Open** | Opens the window. |
| **Force sync** | Starts all jobs right away, even after **Pause sync**. Only jobs you paused one by one stay off. |
| **Pause sync** | Stops running jobs and holds scheduled ones until you click **Resume sync**, also after a restart. |
| **Quit** | Ends ArrowLoop. |

## Updates {#updates}

ArrowLoop updates itself, except as a Flatpak. See [Updates](../installing.md#updates). If it closes with an error, the reason is in `errors.log` next to your settings.
