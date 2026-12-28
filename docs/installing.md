# Installing

ArrowLoop runs on a server, on a computer and on an Android phone. One of them is enough to sync folders, network shares and clouds.

## Pick your version {#versions}

| You have | Take | Good to know |
|---|---|---|
| A NAS or a server with Docker, Unraid or TrueNAS | [The container](installing/docker.md) | Runs around the clock, you open it in a browser |
| A Windows, macOS or Linux computer | [The desktop app](installing/desktop.md) | Syncs while the app is running |
| An Android phone | [The Android app](installing/android.md) | Syncs the phone's own photos and folders |
| A server without Docker | [The single binary](#binary) | No ready download, you build it from the source code |

If your NAS should only collect the photos of your phone, the Android app on the phone is enough, with the NAS as its target. If ArrowLoop runs on both, you can [pair them](devices/pairing.md) and need no network share.

## First start {#first-start}

1. Open ArrowLoop. For the container, enter the address of your server with `:8422` after it in a browser, such as `http://192.168.1.10:8422`.
2. The welcome page leads you to [your first job](first-job.md).
3. If you have a backup from another ArrowLoop, click **Restore settings** instead. See [Backup](settings/backup.md).

!!! warning "Everyone who reaches the container can use it"
    A password is optional. Without one, ArrowLoop should be reachable only in your home network. So don't set up port forwarding for it in your router, or [set a password](settings/security.md#password).

## Updates {#updates}

| Version | How it updates |
|---|---|
| Container | On the server, in the folder with the `compose.yaml`: `docker compose pull`, then `docker compose up -d`. Or the update button of your NAS. |
| Windows, macOS, Linux installer, single file, AppImage | By itself, once a day |
| Flatpak | `flatpak update` or your software centre |
| Android | Google Play, F-Droid or a new APK |

The desktop app downloads a new version in the background and uses it from the next start. To get it right away, open **Settings > Info** and click **Check for updates**, then **Update now**. ArrowLoop restarts by itself when the new version is in place. To stop the daily check, switch off **Update automatically** on the same page.

Every release of ArrowLoop carries a signature, and the desktop app installs only versions that have it. If it is missing, ArrowLoop keeps your version and tells you when you click **Update now**. See [An update is missing its signature](troubleshooting.md#unsigned).

In a container, **Check for updates** tells you whether there is a new version. You can't install it in ArrowLoop itself, only the way the table says.

## The single binary {#binary}

For a server without Docker, you build the program from the source code. Install Git, Go 1.27 and Node.js 24 for that, then enter this in a terminal:

```bash
git clone https://github.com/junkerderprovinz/arrowloop
cd arrowloop
npm --prefix web ci
npm --prefix web run build
go build ./cmd/arrowloop
./arrowloop web -config ./arrowloop.json
```

Open `http://127.0.0.1:8422` on the same machine. If it has no screen, start ArrowLoop with `-addr 0.0.0.0:8422` and open the machine's IP address from your computer, such as `http://192.168.1.10:8422`. The first thing to do there is to set a [password](settings/security.md#password). The finished program is the file `arrowloop`. It runs without Git, Go and Node.js. To start it as a service, see [Command line](reference/cli.md).
