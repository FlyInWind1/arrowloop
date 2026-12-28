# Troubleshooting

Find the message or the symptom, then follow the steps. For a failed run, open the job and read the reason in its **Runs** card first.

## A job is held {#held}

A safety brake stopped a run that would delete or overwrite too much, or that found a side empty.

1. Open **Anomalies** and read which files are affected.
2. For **Empty side**, check that the drive is plugged in or the share is mounted. Once it is back, the job carries on by itself.
3. If you want the changes, click **Run anyway**. If the files should be as they were before, click **Take back**. See [Answer a held job](safety.md#held).

Only if you sync in a terminal with the command [`arrowloop sync`](reference/cli.md#sync): it cannot ask you and stops. If the change is right, run it once with `-brake-percent 0` when it would delete too much, or with `-change-percent 0` when it would overwrite too much.

## A side does not exist {#missing}

The path is wrong, or a drive or share is not connected.

1. Plug in the drive or mount the share.
2. On **Jobs**, click **More > Edit** on the job and check the folder.
3. Click **Run now**.

A target folder that does not exist yet is fine. The first run creates it.

## A file is left for later {#left}

Open the run and look for **Left for later**. Each file has its reason there.

| Reason | What to do |
|---|---|
| It changed in the last few seconds | Wait for the next run. |
| ArrowLoop may not read it | Give ArrowLoop read access, for example with `chmod u+r`. The container runs as root and can read everything on the server's own disks. If it still fails there, the folder is a network share: check the rights of its user. |
| Another program holds it open | Close the program, or allow administrator rights when Windows asks. |
| Two names differ only in case | Rename one of them. See [Upper and lower case](jobs/conflicts.md#case). |

## The trash cannot be created {#no-trash}

Some servers take no files directly in their topmost folder, such as an SFTP login that owns only its home folder. The run stops before it changes anything.

1. Click **More > Edit** on the job and pick a folder one level further down.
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

1. Click **More > Edit** on the job and go to **Transfer**.
2. Set **Compare files** to **Size only** or **Content only**. See [Comparing](jobs/transfer.md#compare).

If the times are only a few seconds apart, a wider tolerance is enough. Add `"modWindow": "5s"` to the job in the [job file](reference/job-file.md#edit).

If the number of files grows with every run, one side may not tell upper from lower case, and ArrowLoop has not noticed. [Upper and lower case](jobs/conflicts.md#case) says how to fix it.

## A job has not run for days {#idle}

Its runs fail, or nothing starts it.

1. Open the job. If its last runs failed, follow the reason shown there.
2. If the job is paused, click **More > Resume** on it. The switch **Pause automatic runs** under **Settings > Sync** has to be off too.
3. Check the schedule. If ArrowLoop runs in a container, the container's time zone counts. If it is wrong, give the container the [variable](installing/docker.md#variables) `TZ`, for example with the value `Europe/Berlin`, and create it anew. With Docker Compose, `docker compose up -d` does that.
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
2. Compare it with your server's. The easiest way is to open the server's address in a browser, click the symbol left of the address and look at the certificate. Or run `openssl x509 -noout -fingerprint -sha256 -in cert.pem` on the server, where `cert.pem` is its certificate file.
3. If they match, click **Trust this certificate** and save.

!!! warning
    If the fingerprint differs from your server's, do not trust it. Someone may be listening in between.

For any other target, the machine that runs ArrowLoop has to trust the certificate. Download it as a file from your server, where it is usually in the settings under "Certificate". If you signed it with a certificate authority (CA) of your own, take the certificate of that authority. Then install the file like this:

=== "Container"

    Mount a folder with the certificate, name it in `SSL_CERT_DIR` and create the container again. This is how it looks with `docker run`. In the `compose.yaml`, the first part goes under `volumes:` and the second under `environment:`, on Unraid you add them in the template as a path and a variable.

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

To make ArrowLoop forget the password, stop it and delete the file `rclone-password`. It is [in the same folder as `arrowloop.json`](reference/job-file.md#where). Delete nothing else there, because `rclone.conf` holds your targets. At the next start ArrowLoop asks for the password again.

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

## An update is missing its signature {#unsigned}

The desktop app found a new version that does not carry ArrowLoop's signature. It may not come from the project, so your version stays.

1. Do not install the new version by hand either.
2. Try **Check for updates** again the next day, in case something went wrong with the release.
3. If the message stays, [tell us](#report).

## Start a job over {#start-over}

Each job remembers how both sides looked after the last sync. A copy has the same settings but none of that memory. So replace the job with its copy.

1. On **Jobs**, click **More > Duplicate** on the job and save the copy. It starts out paused.
2. Open the copy's [preview](jobs/preview.md) and check what its first run would do.
3. On the old job, click **More > Remove**, or **Delete** on the phone. Your files stay on both sides.
4. On the copy, click **More > Resume**.

!!! warning
    To the first run every file is new. With **Both ways**, a file you deleted on only one side since the last run therefore comes back. A file that differs between the two sides becomes a [conflict](jobs/conflicts.md).

The copy does not take over [commands before and after the run](reference/commands.md). If another job starts the old one, pick the copy there under [**Then start**](jobs/schedule.md#chain).

## Still stuck? {#report}

1. Open **Settings > Info** and click **Bug report** in the **Help** card. It downloads a ZIP without passwords or keys.
2. Open a [GitHub issue](https://github.com/junkerderprovinz/arrowloop/issues), describe what happened and attach the ZIP.
3. If the container restarted by itself, add the end of its log.

![The Help card on the Info page, with Bug report on the right.](assets/screenshots/info.webp)
