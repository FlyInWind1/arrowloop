<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.png">
    <img src=".github/assets/banner.png" alt="ArrowLoop" width="100%">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/junkerderprovinz/arrowloop/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/junkerderprovinz/arrowloop/ci.yml?branch=main&label=Build&style=for-the-badge&logo=githubactions&logoColor=white" alt="Build" height="36"></a>&nbsp;
  <a href="https://github.com/junkerderprovinz/arrowloop/actions/workflows/container.yml"><img src="https://img.shields.io/github/actions/workflow/status/junkerderprovinz/arrowloop/container.yml?branch=main&label=Container&style=for-the-badge&logo=githubactions&logoColor=white" alt="Container" height="36"></a>&nbsp;
  <a href="https://hub.docker.com/r/junkerderprovinz/arrowloop"><img src="https://img.shields.io/docker/pulls/junkerderprovinz/arrowloop?style=for-the-badge&logo=docker&logoColor=white&label=Pulls&color=1d99f3" alt="Docker Pulls" height="36"></a>&nbsp;
  <a href="https://github.com/junkerderprovinz/arrowloop/pkgs/container/arrowloop"><img src="https://img.shields.io/badge/Arch-amd64%20%7C%20arm64-success?style=for-the-badge&logo=linux&logoColor=white" alt="Arch" height="36"></a>&nbsp;
  <a href="https://rclone.org"><img src="https://img.shields.io/badge/Backends-rclone-3f79b7?style=for-the-badge&logoColor=white" alt="rclone" height="36"></a>&nbsp;
  <a href="https://go.dev"><img src="https://img.shields.io/badge/Language-Go-00ADD8?style=for-the-badge&logo=go&logoColor=white" alt="Go" height="36"></a>&nbsp;
  <a href="https://react.dev"><img src="https://img.shields.io/badge/Framework-React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React" height="36"></a>&nbsp;
  <a href="https://wails.io"><img src="https://img.shields.io/badge/Desktop-Wails-DF0000?style=for-the-badge&logo=wails&logoColor=white" alt="Wails" height="36"></a>&nbsp;
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-blue?style=for-the-badge&logo=gnu&logoColor=white" alt="License: AGPL-3.0" height="36"></a>&nbsp;
  <a href="https://junkerderprovinz.github.io/arrowloop/"><img src="https://img.shields.io/badge/Docs-online-526CFE?style=for-the-badge&logo=materialformkdocs&logoColor=white" alt="Documentation" height="36"></a>
</p>

<br>

<p align="center">
<b>Two-way file sync that shows you the plan before it moves anything.</b><br>
<br>
ArrowLoop keeps two folders in step, say a NAS share and a laptop, or a phone and a WebDAV cloud. It remembers what both sides last agreed on, lists every change before a run, and stops rather than delete more than it should.
</p>

<!-- docs-button: written by scripts/gen_download_buttons.py -->
<p align="center">
  <a href="https://junkerderprovinz.github.io/arrowloop/"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(-23.082,-20.153,1056.444,285.606))" alt="Read the documentation" width="200.773" height="54.278"></a>
</p>
<!-- /docs-button -->

<br>

<p><a id="table-of-contents" href="#table-of-contents"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/sections/table-of-contents-dark.svg"><img src=".github/assets/sections/table-of-contents.svg" alt="Table of Contents" width="100%"></picture></a></p>

1. [Download](#1-download)
2. [Support](#2-support)
3. [What it looks like](#3-what-it-looks-like)
4. [What it does](#4-what-it-does)
5. [How it compares](#5-how-it-compares)
6. [Getting started](#6-getting-started)
7. [Documentation](#7-documentation)
8. [How AI is used here](#8-how-ai-is-used-here)

<br>

<p><a id="1-download" href="#1-download"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/sections/1-download-dark.svg"><img src=".github/assets/sections/1-download.svg" alt="1. Download" width="100%"></picture></a></p>

<!-- download-buttons: written by scripts/gen_download_buttons.py -->
<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/sections/group-server-dark.svg"><img src=".github/assets/sections/group-server.svg" alt="Server" width="100%"></picture>
</p>
<p align="center">
  <a href="https://ca.unraid.net/apps/arrowloop-04rvnbl1yv3wn1"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(1059.918,-20.153,888.064,285.606))" alt="Install from Unraid&#x27;s Community Applications" width="168.773" height="54.278"></a>
  <a href="https://mos-official.net/apps.html?search=ArrowLoop"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(1973.918,-20.153,888.064,285.606))" alt="Install from the MOS Hub" width="168.773" height="54.278"></a>
  <a href="https://github.com/junkerderprovinz/zimaos-apps#install"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(2887.918,-20.153,888.064,285.606))" alt="Install from the ZimaOS and CasaOS store" width="168.773" height="54.278"></a>
  <a href="https://github.com/junkerderprovinz/umbrel-apps#install"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(3801.918,-20.153,888.064,285.606))" alt="Install from the umbrelOS community app store" width="168.773" height="54.278"></a>
  <br>
  <a href="https://apps.truenas.com/catalog/arrowloop_community/"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(4715.918,-20.153,888.064,285.606))" alt="Install from the TrueNAS app catalog" width="168.773" height="54.278"></a>
  <a href="#proxmox-ve"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(5629.918,-20.153,888.064,285.606))" alt="Run it on Proxmox VE" width="168.773" height="54.278"></a>
  <a href="#synology"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(6543.918,-20.153,888.064,285.606))" alt="Run it on a Synology NAS" width="168.773" height="54.278"></a>
  <a href="#qnap"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(7457.918,-20.153,888.064,285.606))" alt="Run it on a QNAP NAS" width="168.773" height="54.278"></a>
  <br>
  <a href="#ugreen"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(8371.918,-20.153,888.064,285.606))" alt="Run it on a UGREEN NAS" width="168.773" height="54.278"></a>
  <a href="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/compose.yaml"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(9285.918,-20.153,888.064,285.606))" alt="Download the docker-compose file" width="168.773" height="54.278"></a>
  <a href="https://github.com/junkerderprovinz/arrowloop/releases/latest"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(10199.918,-20.153,888.064,285.606))" alt="Download the source archive" width="168.773" height="54.278"></a>
</p>
<br>
<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/sections/group-desktop-dark.svg"><img src=".github/assets/sections/group-desktop.svg" alt="Desktop" width="100%"></picture>
</p>
<p align="center">
  <a href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-windows-amd64-installer.exe"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(11113.918,-20.153,864.982,285.606))" alt="Download for Windows" width="164.387" height="54.278"></a><a href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-windows-arm64-installer.exe"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(12051,-20.153,480.865,285.606))" alt="Download for Windows on ARM" width="91.387" height="54.278"></a>
  <a href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-macos-universal.dmg"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(12557.918,-20.153,864.982,285.606))" alt="Download for macOS on Apple silicon or Intel" width="164.387" height="54.278"></a><a href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-macos-universal.zip"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(13495,-20.153,480.865,285.606))" alt="Download the macOS app as a zip" width="91.387" height="54.278"></a>
  <a href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-amd64-installer"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(14001.918,-20.153,864.982,285.606))" alt="Download for Linux" width="164.387" height="54.278"></a><a href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-arm64-installer"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(14939,-20.153,480.865,285.606))" alt="Download for Linux on ARM" width="91.387" height="54.278"></a>
  <br>
  <a href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-amd64.AppImage"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(15445.918,-20.153,864.982,285.606))" alt="Download the AppImage" width="164.387" height="54.278"></a><a href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-arm64.AppImage"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(16383,-20.153,480.865,285.606))" alt="Download the AppImage for ARM" width="91.387" height="54.278"></a>
  <a href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-amd64.flatpak"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(16889.918,-20.153,864.982,285.606))" alt="Download the Flatpak" width="164.387" height="54.278"></a><a href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-arm64.flatpak"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(17827,-20.153,480.865,285.606))" alt="Download the Flatpak for ARM" width="91.387" height="54.278"></a>
</p>
<br>
<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/sections/group-android-dark.svg"><img src=".github/assets/sections/group-android.svg" alt="Android" width="100%"></picture>
</p>
<p align="center">
  <a href="https://play.google.com/store/apps/details?id=arrowloop.halleluja.design"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(18333.918,-20.153,888.064,285.606))" alt="Get it on Google Play" width="168.773" height="54.278"></a>
  <a href="https://f-droid.org/packages/arrowloop.halleluja.design/"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(19247.918,-20.153,888.064,285.606))" alt="Get it on F-Droid" width="168.773" height="54.278"></a>
  <a href="https://apps.obtainium.imranr.dev/redirect?r=obtainium://app/%7B%22id%22%3A%22arrowloop.halleluja.design%22%2C%22url%22%3A%22https%3A%2F%2Fgithub.com%2Fjunkerderprovinz%2Farrowloop%22%2C%22author%22%3A%22junkerderprovinz%22%2C%22name%22%3A%22ArrowLoop%22%2C%22additionalSettings%22%3A%22%7B%5C%22apkFilterRegEx%5C%22%3A%5C%22arm64%5C%22%7D%22%7D"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(20161.918,-20.153,888.064,285.606))" alt="Get it on Obtainium" width="168.773" height="54.278"></a>
  <a href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-android-arm64.apk"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(21075.918,-20.153,888.064,285.606))" alt="Download the Android app" width="168.773" height="54.278"></a>
</p>
<!-- /download-buttons -->

<br>

<p><a id="2-support" href="#2-support"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/sections/2-support-dark.svg"><img src=".github/assets/sections/2-support.svg" alt="2. Support" width="100%"></picture></a></p>

<p align="center">
A one-knight job: I build it, keep it running, work through the issues and add what people ask for, until nothing is missing. It is free, with no accounts, no telemetry, no ads and no paid tier. No asterisk anywhere. Nothing readable ever leaves your own walls. Forged on evenings and weekends, with heart and stubbornness.
</p>

<p align="center">
If it has earned a place on your server or computer, toss a coin to your knight: it helps cover the costs and keeps the project alive. It also makes this knight's heart beat a little faster. Three ways below, whichever suits you.
</p>

<!-- give-buttons: written by scripts/gen_download_buttons.py -->
<p align="center">
  <a href="https://buymeacoffee.com/junkerderprovinz"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(21989.918,-20.153,888.064,285.606))" alt="Buy me a coffee" width="168.773" height="54.278"></a>
  <a href="https://www.paypal.com/donate/?hosted_button_id=76FVV52TKXTUS"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(22903.918,-20.153,888.064,285.606))" alt="PayPal" width="168.773" height="54.278"></a>
  <a href="https://junkerderprovinz.github.io/junkerderprovinz/"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/download-buttons/buttons.svg?v=ef440a161bc5#svgView(viewBox(23817.918,-20.153,888.064,285.606))" alt="Donate with crypto" width="168.773" height="54.278"></a>
</p>
<!-- /give-buttons -->

<br>

<p><a id="3-what-it-looks-like" href="#3-what-it-looks-like"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/sections/3-what-it-looks-like-dark.svg"><img src=".github/assets/sections/3-what-it-looks-like.svg" alt="3. What it looks like" width="100%"></picture></a></p>

The files, folders and servers in these pictures are made up. The desktop app looks just like the web interface.

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/screenshots/container.png"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/screenshots/container-light.png" alt="The web interface in a browser, listing four jobs with their last runs" width="100%"></picture>
</p>

### Every job on one page

See when each job runs next and how its last ten runs went. One click starts it right away.

<br>

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/screenshots/desktop.png"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/screenshots/desktop-light.png" alt="The preview of a run: copies in both directions, a conflict and a deletion" width="100%"></picture>
</p>

### See every move before it happens

The preview puts both sides next to each other and shows for every file which way it goes. If a file changed on both sides, you choose which one stays, or keep both.

<br>

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/screenshots/android.png"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/screenshots/android-light.png" alt="The Android app showing its jobs, the preview of a run and the storage targets" width="100%"></picture>
</p>

### The whole thing on your phone

The Android app syncs the folders on your phone by itself, with the same preview and the same choice of clouds and servers.

<br>

<p><a id="4-what-it-does" href="#4-what-it-does"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/sections/4-what-it-does-dark.svg"><img src=".github/assets/sections/4-what-it-does.svg" alt="4. What it does" width="100%"></picture></a></p>

- **Two-way, with a memory.** A state database per job tells a new file from a deleted one, so nothing deleted comes back and nothing new disappears. [How it decides](https://junkerderprovinz.github.io/arrowloop/reference/decisions/)
- **A plan before every run.** The preview lists every copy, deletion and conflict. Untick a row and that file stays exactly as it is. [The preview](https://junkerderprovinz.github.io/arrowloop/jobs/preview/)
- **Brakes instead of surprises.** Deletions go to a trash, and a job can wait until you confirm them. Switch on its brakes and a run stops when it would delete too much or finds a side suddenly empty. A crash at any step can be picked up again. [Safety](https://junkerderprovinz.github.io/arrowloop/safety/)
- **Over 60 clouds and servers.** Every rclone backend is built in: SMB, SFTP, S3, WebDAV, Nextcloud, OneDrive, Google Drive and the rest. [Connecting storage](https://junkerderprovinz.github.io/arrowloop/storage/targets/)
- **Runs on its own.** Schedules, real-time watching, notifications on as many channels as you like and a run log that writes down every run. [When a job runs](https://junkerderprovinz.github.io/arrowloop/jobs/schedule/)
- **Plays well with your other apps.** Pair your instances, or join a fortress with one phrase, and your other apps can see and start your jobs or back up the settings, each with a switch of its own. [Pairing](https://junkerderprovinz.github.io/arrowloop/devices/pairing/)
- **Wherever you need it.** A Docker container for your server or Unraid, a desktop app for Windows, macOS and Linux, and an Android app that runs the engine on the phone. [Installing](https://junkerderprovinz.github.io/arrowloop/installing/)

<br>

<p><a id="5-how-it-compares" href="#5-how-it-compares"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/sections/5-how-it-compares-dark.svg"><img src=".github/assets/sections/5-how-it-compares.svg" alt="5. How it compares" width="100%"></picture></a></p>

[GoodSync](https://www.goodsync.com) is the tool ArrowLoop was built to replace. [FreeFileSync](https://freefilesync.org), [Syncovery](https://www.syncovery.com) and [SyncBack](https://www.2brightsparks.com/syncback/) work the same way, a job you run or schedule, and are desktop programs first. [Syncthing](https://syncthing.net) and [Resilio Sync](https://www.resilio.com/sync/) keep folders identical between devices in real time, with nothing to review before it happens. [Unison](https://github.com/bcpierce00/unison) and [rclone bisync](https://rclone.org/bisync/) are two-way sync for the command line. [FolderSync](https://foldersync.io) is a sync app for Android that also comes as a desktop program, and [luckyBackup](https://luckybackup.sourceforge.net) is an rsync front end for backups on Linux. ArrowLoop takes GoodSync's way of working and rclone's reach, runs as a container or a desktop app, and keeps a record of what both sides last agreed on.

<!-- comparison-table: written by .github/assets/gen-comparison-table.mjs -->
<p><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/comparison/comparison-dark.svg"><img src="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/.github/assets/comparison/comparison.svg" alt="ArrowLoop compared with ten other sync tools on 24 points. It has 22 of them and lacks two: sending only the changed part of a file, and an iOS app. Syncovery comes closest with 15, then GoodSync with 14. The same table follows as text." width="100%"></picture></p>

Checked against each project's own documentation in September 2026, FolderSync and luckyBackup in November 2026.

<details>
<summary>The table as text</summary>

| | **ArrowLoop** | GoodSync | FreeFileSync | Syncthing | Resilio | bisync | Unison | Syncovery | SyncBack | FolderSync | luckyBackup |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| Every change shown before the run, single ones can be dropped | ✅ | ✅ | ✅ | ❌ | ❓ Not mentioned in the Sync docs. | ❌ | ✅ | ✅ | ✅ | ⚠️ Analyze shows the changes, dropping single ones is not documented. | ❌ |
| Brake on a run that deletes too much | ✅ | ⚠️ Only on automatic two-way runs that change over half the files. | ⚠️ Warns when over half the items differ, the limit is fixed. | ❌ | ❓ Not mentioned in the Sync docs. | ✅ | ⚠️ Only asks when a whole replica has been deleted. | ✅ | ⚠️ The default threshold is 100%, so it stops only a total wipe. | ❌ No delete limit, it only deletes files it synced itself. | ❌ |
| An empty or unmounted side is refused | ✅ | ⚠️ Stops on a missing folder, nothing documented for an empty one. | ⚠️ A missing folder stops the run, an empty one does not. | ✅ | ⚠️ Stops on a missing folder, not on an emptied one. | ✅ | ✅ | ✅ | ⚠️ Recreates a missing folder, only the delete warning stops a wipe. | ❌ | ✅ |
| Deletions go to a trash by default | ✅ | ✅ | ✅ | ⚠️ Versioning is off until you set it per folder. | ✅ | ⚠️ Only with the backup-dir flags or a backend's own trash. | ⚠️ Keeps backups only when the backup preference is set. | ✅ | ⚠️ Versioning is opt-in and only in SE and Pro. | ⚠️ Only where the target service has its own trash. | ⚠️ Keeps deleted files only with more than one snapshot. |
| An edit on both sides keeps both versions by itself | ✅ | ⚠️ Only with the Rename Losing File option, off by default. | ❌ Leaves the conflict unsynced until you pick a side. | ✅ | ⚠️ The newest version wins, the other goes to the Archive. | ✅ | ⚠️ Keeps a copy only with copyonconflict, off by default. | ⚠️ Keeping both is a SmartTracking option you switch on first. | ❌ | ❌ | ❌ |
| Cloud and server targets without a mount | ✅ | ✅ | ⚠️ Only SFTP, FTP and Google Drive are built in. | ❌ | ❌ | ✅ | ⚠️ Only over SSH or a socket to a host running Unison. | ✅ | ✅ | ✅ | ⚠️ Only rsync over SSH or an rsync daemon. |
| Encryption at the destination | ✅ | ⚠️ Off by default, set for each side of a job. | ❌ | ⚠️ Untrusted encrypted devices are still marked beta. | ✅ | ✅ | ❌ | ✅ | ✅ | ⚠️ Only for one-way folder pairs, set when the pair is created. | ❌ |
| Sends only the changed part of a file | ❌ | ⚠️ Only between two devices running GoodSync Connect. | ❌ | ✅ | ✅ | ❌ | ✅ | ✅ | ⚠️ Only in the paid SE and Pro editions. | ❓ Not mentioned in the docs. | ✅ |
| Copies files another program holds open | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ | ❌ | ❓ Not in the manual, only the old Windows port lists VSS. |
| Built-in schedule | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ⚠️ Repeats on an interval while it runs, text interface only. | ✅ | ✅ | ⚠️ The free desktop edition only syncs by hand. | ✅ |
| Real-time watching | ✅ | ✅ | ⚠️ Only through the separate RealTimeSync tool. | ✅ | ✅ | ❌ | ✅ | ⚠️ Only in the Professional and Premium editions. | ✅ | ⚠️ Only for local device folders, and only with a schedule. | ❌ |
| Scripts before and after a run | ✅ | ✅ | ⚠️ Only a command after the run, none before it. | ❌ | ❓ Not mentioned in the Sync docs. | ❌ | ❌ | ✅ | ✅ | ⚠️ Only webhooks in the paid edition, no local scripts. | ✅ |
| Notification when a run fails | ✅ | ✅ | ⚠️ Email reports only in the Donation Edition. | ⚠️ Errors show only in the web GUI or event API. | ⚠️ Desktop pop-ups only, on Linux only inside the web UI. | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ |
| Device to device over the internet, no port forwarding | ✅ | ✅ | ❌ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Official container image | ✅ | ❌ | ❌ | ✅ | ⚠️ The official image stays at 2.8.1, Docker support is deprecated. | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Web interface | ✅ | ⚠️ A browser interface is documented only for the Linux version. | ❌ | ✅ | ⚠️ Only the Linux and NAS builds have the web UI. | ❌ | ❌ | ⚠️ Only in Professional and Premium, on Windows and Linux. | ❌ | ❌ | ❌ |
| Desktop app | ✅ | ✅ | ✅ | ⚠️ A browser GUI, desktop wrappers are mostly community projects. | ✅ | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Windows, macOS and Linux | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ | ⚠️ Windows and macOS only as old community builds. |
| Android | ✅ | ✅ | ❌ | ⚠️ The official app ended in 2024, community forks remain. | ✅ | ⚠️ Android builds exist only as test builds. | ❌ | ❌ | ⚠️ Only as a SyncBack Touch target for the paid SE or Pro. | ✅ | ❌ |
| iOS | ❌ | ✅ | ❌ | ⚠️ Only third-party apps such as Möbius Sync or Synctrain. | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| No account | ✅ | ❌ | ✅ | ✅ | ⚠️ Sync 3 needs a free license you register for by email. | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Open source | ✅ | ❌ | ⚠️ The source is GPL, the Donation Edition's extras are closed. | ✅ | ❌ | ✅ | ✅ | ❌ | ❌ | ❌ | ✅ |
| Free, with every feature | ✅ | ❌ | ⚠️ Email reports, parallel copying and auto-update need a donation. | ✅ | ⚠️ Free for non-commercial use only. | ✅ | ✅ | ❌ | ⚠️ SyncBackFree lacks versioning, real-time sync and delta copy. | ⚠️ Ads in the free Android app, two folder pairs on desktop. | ✅ |
| Past 1.0 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ |

✅ yes · ⚠️ with a catch: off by default, a paid edition, one platform only or a community build · ❌ no · ❓ undocumented.

</details>
<!-- /comparison-table -->

ArrowLoop connects to a server or a cloud itself, so those files never go through a relay. Between paired devices the files go directly when the two reach each other and through the relay of the pairing otherwise, sealed so that the relay cannot read them. Paired devices find each other through the relay of the pairing wherever they are. A server or share at home that is not a paired device needs both machines in one private network, as [Sync between two places](https://junkerderprovinz.github.io/arrowloop/devices/pairing/#relay) describes.

<br>

<p><a id="6-getting-started" href="#6-getting-started"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/sections/6-getting-started-dark.svg"><img src=".github/assets/sections/6-getting-started.svg" alt="6. Getting started" width="100%"></picture></a></p>

On a server, one container is enough:

```sh
docker run -d --name arrowloop -p 8422:8422 \
  -v /path/to/config:/config \
  -v /path/to/data:/data \
  junkerderprovinz/arrowloop:latest
```

Then open port 8422 in a browser and add your first job. On Unraid, install it from [Community Applications](https://ca.unraid.net/apps/arrowloop-04rvnbl1yv3wn1) instead. The desktop and Android apps are the download buttons above. A password is optional. Without one, everyone who reaches port 8422 can do everything you can, so keep the port inside your own network. You don't have to open it for access from outside, because paired devices find each other through the relay. Passwords, reverse proxies and updates are in the [installation guide](https://junkerderprovinz.github.io/arrowloop/installing/).

### Other Docker hosts

[compose.yaml](compose.yaml) runs ArrowLoop on any Linux server with Docker. Put it in a folder of its own, point the folders under `volumes` at your files and start it with `docker compose up -d`. The folders are created next to the file.

- **TrueNAS:** open Apps, then Discover Apps, search for ArrowLoop and install it from the [app catalog](https://apps.truenas.com/catalog/arrowloop_community/).
- **Synology:** see [Synology](#synology) below.
- **QNAP:** see [QNAP](#qnap) below.
- **UGREEN:** see [UGREEN](#ugreen) below.
- **Proxmox:** see [Proxmox VE](#proxmox-ve) below.
- **MOS:** install ArrowLoop from the [MOS Hub](https://mos-official.net/apps.html?search=ArrowLoop).
- **ZimaOS and CasaOS:** add the [community store](https://github.com/junkerderprovinz/zimaos-apps#install) and install ArrowLoop from it.
- **umbrelOS:** add the [community app store](https://github.com/junkerderprovinz/umbrel-apps#install) and install ArrowLoop from it.

### Proxmox VE

ArrowLoop runs on Proxmox VE 9.2 in three ways, all tested there. The lightest is a script that installs ArrowLoop right in a Debian container. Without the Docker layer it needs less memory and disk, and Proxmox backs it up together with its container. Run it in the shell of the Proxmox host:

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/junkerderprovinz/proxmox-apps/main/ct/arrowloop.sh)"
```

To update later, run `update` in the container's console.

From the image, Proxmox 9.1 and newer turn the container image into a container of its own. Without the Docker layer, ArrowLoop needs less memory and disk, and Proxmox backs it up together with its container. Its data stays in folders under `/srv/arrowloop` on the host. Proxmox still calls this a technology preview.

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/junkerderprovinz/proxmox-apps/main/image.sh) install arrowloop
```

To update, run the same line with `update` in place of `install`. It replaces the container and keeps the folders and the address.

Docker works just as well, nothing is wrong with it. Create a container with Docker using the Community Scripts and start the compose file in it, as under [Other Docker hosts](#other-docker-hosts):

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/community-scripts/ProxmoxVE/main/ct/docker.sh)"
```

For a virtual machine instead, take `vm/docker-vm.sh` from the same place.

### Synology

In Container Manager (DSM 7.2 or newer), open **Project** and click **Create**. Pick a folder for ArrowLoop and upload [compose.yaml](compose.yaml). Container Manager does not create missing folders, so create the ones the file names under `volumes` in File Station first.

### QNAP

In Container Station, open **Applications** and click **Create**. Paste [compose.yaml](compose.yaml) and point the folders under `volumes` at a share, for example `/share/Container/arrowloop`.

### UGREEN

In the Docker app of UGOS Pro, open **Project** and click **Create**. Pick a folder for ArrowLoop and paste [compose.yaml](compose.yaml).

<sub>The Synology logo is a trademark of Synology Inc. and the QNAP logo a trademark of QNAP Systems, Inc., both registered in Taiwan and other regions.</sub>

<br>

<p><a id="7-documentation" href="#7-documentation"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/sections/7-documentation-dark.svg"><img src=".github/assets/sections/7-documentation.svg" alt="7. Documentation" width="100%"></picture></a></p>

The [documentation](https://junkerderprovinz.github.io/arrowloop/) has the details this page leaves out:

- [Your first job](https://junkerderprovinz.github.io/arrowloop/first-job/): from the empty list to the first run, step by step
- [Installing](https://junkerderprovinz.github.io/arrowloop/installing/): container, Unraid, desktop, Android and the single binary
- [Jobs](https://junkerderprovinz.github.io/arrowloop/jobs/list/): the preview, modes, schedules, patterns for files, conflicts, trash and history
- [Storage](https://junkerderprovinz.github.io/arrowloop/storage/targets/): servers and clouds, encryption, drives you plug in and VPNs
- [Your other devices](https://junkerderprovinz.github.io/arrowloop/devices/pairing/): pairing, remote control and the phone app
- [Safety](https://junkerderprovinz.github.io/arrowloop/safety/): the trash, the brakes, half-written files and crashes
- [How it compares](https://junkerderprovinz.github.io/arrowloop/comparison/): against GoodSync, FreeFileSync, Syncthing, rclone bisync and others
- [Command line](https://junkerderprovinz.github.io/arrowloop/reference/cli/): sync, jobs, web, daemon and service
- [The job file](https://junkerderprovinz.github.io/arrowloop/reference/job-file/): every field, for setups you write by hand
- [How it decides](https://junkerderprovinz.github.io/arrowloop/reference/decisions/): the decision table, renames, case and Unicode
- [How it is tested](https://junkerderprovinz.github.io/arrowloop/reference/testing/): the convergence test, broken guards and CI on three systems
- [When something goes wrong](https://junkerderprovinz.github.io/arrowloop/troubleshooting/): refused runs, files that keep copying and a container that restarts

<br>

<p><a id="8-how-ai-is-used-here" href="#8-how-ai-is-used-here"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/sections/8-how-ai-is-used-here-dark.svg"><img src=".github/assets/sections/8-how-ai-is-used-here.svg" alt="8. How AI is used here" width="100%"></picture></a></p>

One knight builds this, and AI is one of the tools I work with, the same way I work with an editor or a compiler. It helps me write code and documentation and it checks my work, and that saves me a good many evenings. It does not make the decisions, though. I read and understand everything before it ships, and if something here breaks, that is on me and not on the tool.

You do not have to take my word for it. The code is open and every release note is written by hand. The issue tracker shows how problems actually get handled, including the ones I got wrong the first time. If you find something that is not right, open an issue and I will look at it.

<br>

Questions, bugs, ideas or feature requests? Please [open a GitHub issue](https://github.com/junkerderprovinz/arrowloop/issues).

Reporting something that went wrong is worth as much. A two-way sync meets
filesystems, network shares and timing that no test suite can reach on its own,
and the bugs that matter here are the quiet ones. If a run did something you did
not expect, open an [issue](https://github.com/junkerderprovinz/arrowloop/issues)
with the run's own log line: it names the job, the file and the reason.
