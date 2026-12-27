# Troubleshooting

Find the message or the symptom, then follow the steps. For a failed run, open the job and read the reason in its **Runs** card first.

## A job is held {#held}

A safety brake stopped a run that would delete or overwrite too much, or that found a side empty.

1. Open **Anomalies** and read which files are affected.
2. For **Empty side**, check that the drive is plugged in or the share is mounted. Once it is back, the job carries on by itself.
3. Otherwise click **Run anyway** or **Take back**. See [Answer a held job](safety.md#held).

The command `arrowloop sync` has nobody to ask. If the change is right, run it once with `-brake-percent 0` or `-change-percent 0`.

## A side does not exist {#missing}

The path is wrong, or a drive or share is not connected.

1. Plug in the drive or mount the share.
2. Check the folder in the job's settings.
3. Click **Run now**.

A target folder that does not exist yet is fine. The first run creates it.

## A file is left for later {#left}

Open the run and look for **Left for later**. Each file has its reason there.

| Reason | What to do |
|---|---|
| It changed in the last few seconds | Wait for the next run. |
| ArrowLoop may not read it | Give ArrowLoop read access, for example with `chmod u+r`. In a container, see [permissions](installing/docker.md#permissions). |
| Another program holds it open | Close the program, or allow administrator rights when Windows asks. |
| Two names differ only in case | Rename one of them. See [Upper and lower case](jobs/conflicts.md#case). |

## The trash cannot be created {#no-trash}

Some servers take no files directly in their topmost folder, such as an SFTP login that owns only its home folder. The run stops before it changes anything.

1. In the job's settings, pick a folder one level further down.
2. Click **Run now**.

## A run fails because a file was left twice {#left-twice}

The same file could not be copied in two runs in a row.

1. Open the run and read the reason next to the file.
2. If ArrowLoop should copy the file, give it access.
3. If not, [exclude it](jobs/files.md#exclude), or switch on **Ignore files ArrowLoop may not access** on the job's **Transfer** tab.

A file that a program writes to all the time, such as a log, fails the run after an hour. Exclude it.

## A file never arrives {#never}

The job leaves the file out.

1. Check **Inclusions** and **Exclusions** on the **Which files** tab.
2. Check the [names left out by default](safety.md#default-excludes), such as `*.tmp`.
3. For a symbolic link, switch on **Keep symbolic links**. See [Links](jobs/files.md#links).

## The same files are copied on every run {#again}

One side reports times that change by themselves, or rounds them.

1. Open the job's settings and go to **Transfer**.
2. Set **Compare files** to **Size only** or **Content only**. See [Comparing](jobs/transfer.md#compare).

If the times are only a few seconds apart, a wider tolerance in the job file is enough: `"modWindow": "5s"`.

If the number of files grows with every run, one side may not tell upper from lower case although it says so. A Windows share mounted on Linux does that. Set `"foldCase": true` in the [job file](reference/job-file.md#fields).

## A job has not run for days {#idle}

Its runs fail, or nothing starts it.

1. Open the job. If its last runs failed, follow the reason shown there.
2. Check that the job is not paused, and that **Pause automatic runs** is off under **Settings > Sync**.
3. Check the schedule. In a container it follows the container's time zone, so set `TZ`, for example `TZ=Europe/Berlin`.
4. If the job is limited to certain wifis, check them under **Network** on the **Transfer** tab.

## The FTP server says too many logins {#ftp}

The server lets only a few logins in at once, so the connection test works and a run fails. ArrowLoop already tries again with fewer connections.

1. Close other programs that are connected to the server.
2. Raise the limit in the server app, if it has one.
3. Open the target, go to **Other settings** and set **Simultaneous connections** to `2`.

## The certificate is not trusted {#certificate}

Your server uses a certificate that no known authority signed, which is common for a server at home.

For a WebDAV target such as Nextcloud:

1. Open the target and test it. ArrowLoop shows the certificate's **SHA-256 fingerprint**.
2. Compare it with your server's, for example with `openssl x509 -noout -fingerprint -sha256 -in cert.pem`.
3. If they match, click **Trust this certificate** and save.

!!! warning
    If the fingerprint differs from your server's, do not trust it. Someone may be listening in between.

For any other target, install the certificate of your own authority on the machine that runs ArrowLoop:

=== "Container"

    Mount a folder with the certificate and name it in `SSL_CERT_DIR`, then restart the container:

    ```bash
    -v /mnt/user/appdata/certs:/certs:ro -e SSL_CERT_DIR=/certs
    ```

=== "Windows"

    Import it into **Trusted Root Certification Authorities**, then restart ArrowLoop.

=== "macOS"

    Add it to the System keychain and set it to **Always Trust**, then restart ArrowLoop.

=== "Debian and Ubuntu"

    Copy the `.crt` file to `/usr/local/share/ca-certificates/`, run `sudo update-ca-certificates` and restart ArrowLoop.

=== "Android"

    Open Android's settings, search for "CA certificate" and install the file. Then return to ArrowLoop and test the target again.

## ArrowLoop asks for the password of your targets {#rclone-password}

Your `rclone.conf` is locked with a password of its own, set with `rclone config`.

1. Enter that password once. ArrowLoop keeps it encrypted and your jobs start.
2. If you would rather not have it kept, set the variable `RCLONE_CONFIG_PASS` instead.

To make ArrowLoop forget the password, delete the file `rclone-password` beside `arrowloop.json`.

## The container restarts over and over {#restarts}

ArrowLoop stops while it starts.

1. Open the container log.
2. Read the last line before the next start. It says why.

A start that worked ends with a green line that contains `IS READY`.

## The page stays empty {#empty}

1. Reload the page.
2. Check that ArrowLoop answers. A sign-in error counts as an answer:

    ```bash
    curl http://127.0.0.1:8422/api/jobs
    ```

3. If nothing answers, look at the log of the container or the service.

## The Linux app's window stays empty {#linux-window}

This can happen with an NVIDIA graphics card. Start the app from a terminal like this. The window is slower then, but it shows up.

- Flatpak:

    ```bash
    flatpak run --env=WEBKIT_DISABLE_DMABUF_RENDERER=1 io.github.junkerderprovinz.arrowloop
    ```

- Any other install: put `WEBKIT_DISABLE_DMABUF_RENDERER=1` in front of the command that starts ArrowLoop.

If that helps, please [open an issue](https://github.com/junkerderprovinz/arrowloop/issues/new/choose) and name your graphics card.

## Start a job over {#start-over}

Each job keeps a record of what both sides last agreed on. Without it, the next run treats every file as new: it copies what differs and carries over no earlier deletion.

1. Pause the job and stop ArrowLoop.
2. Delete the job's database. Its path is in the job's `state` field, usually `state/<id>.db` beside `arrowloop.json`.
3. Start ArrowLoop and open the job's [preview](jobs/preview.md) before you run it.

## Still stuck? {#report}

1. Open **Settings > Info** and click **Bug report** in the **Help** card. It downloads a ZIP without passwords or keys.
2. Open a [GitHub issue](https://github.com/junkerderprovinz/arrowloop/issues), describe what happened and attach the ZIP.
3. If the container restarted by itself, add the end of its log.

![The Help card on the Info page, with Bug report on the right.](assets/screenshots/info.webp)
