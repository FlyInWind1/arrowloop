# Installing

ArrowLoop runs on a server, on a computer and on an Android phone. One of them is enough to sync folders, network shares and clouds.

## Pick your version {#versions}

| You have | Take | Good to know |
|---|---|---|
| A NAS or a server with Docker, Unraid or TrueNAS | [The container](installing/docker.md) | Runs around the clock, you open it in a browser |
| A Windows, macOS or Linux computer | [The desktop app](installing/desktop.md) | Syncs while the app is running |
| An Android phone | [The Android app](installing/android.md) | Syncs the phone's own photos and folders |
| A server without Docker | [The single binary](#binary) | You build it yourself |

For example, a NAS that collects the photos of a phone needs only the Android app, with the NAS as its target. If you put ArrowLoop on both, you can [pair them](devices/pairing.md) and need no network share.

## First start {#first-start}

1. Open ArrowLoop. The container answers at port 8422, such as `http://192.168.1.10:8422`.
2. The welcome page leads you to [your first job](first-job.md).
3. If you have a backup from another ArrowLoop, click **Restore settings** instead. See [Backup](settings/backup.md).

!!! warning "Everyone who reaches the container can use it"
    A password is optional. Without one, keep the port inside your own network, or [set a password](settings/security.md#password).

## Updates {#updates}

| Version | How it updates |
|---|---|
| Container | The way you installed it: `docker compose pull`, then `docker compose up -d`, or the update button of your NAS |
| Windows, macOS, Linux installer, single file, AppImage | By itself, once a day |
| Flatpak | `flatpak update` or your software centre |
| Android | Google Play, F-Droid or a new APK |

The desktop app downloads a new version in the background and uses it from the next start. To get it right away, open **Settings > Info** and click **Check for updates**, then **Update now**. ArrowLoop restarts by itself when the new version is in place. **Update automatically** on the same page turns the daily check off.

In a container, **Check for updates** tells you whether there is a new version. You install it from outside, as in the table.

## The single binary {#binary}

You need Git, Go 1.27 and Node.js 24.

```bash
git clone https://github.com/junkerderprovinz/arrowloop
cd arrowloop
npm --prefix web ci
npm --prefix web run build
go build ./cmd/arrowloop
./arrowloop web -config ./arrowloop.json
```

Open `http://127.0.0.1:8422` on the same machine. The file needs nothing else installed. To start it as a service, see [Command line](reference/cli.md).
