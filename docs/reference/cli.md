# Command line

Run jobs from a terminal, a script or a timer. The container, the desktop app and the [single program](../installing.md#binary) `arrowloop` know the same commands.

| Command | What it does |
|---|---|
| [`run`](#run) | Runs one job. |
| [`run-due`](#run-due) | Runs every job that is due, then exits. |
| [`jobs`](#jobs), [`history`](#history) | Show the jobs and what their runs did. |
| [`sync`](#sync) | Syncs two folders once, without a job. |
| [`web`, `daemon`](#web) | Keep running and follow the schedules, with or without the interface. |
| [`service`](#service) | Prints how to start ArrowLoop with the system. |
| [`hash-password`](#hash-password), [`allow-host`](#allow-host), [`unseal`](#unseal) | Password, host names and encrypted files. |
| `version` | Prints the version. |

Add `-h` to a command and it explains its options.

## Where to run it {#where}

| Installed as | Run |
|---|---|
| Container | `docker exec arrowloop arrowloop jobs -config /config/arrowloop.json` |
| Windows app | `"C:\Program Files\ArrowLoop\ArrowLoop.exe" jobs` |
| Linux app | `~/.local/share/com.junkerderprovinz.arrowloop/ArrowLoop jobs` |
| Flatpak | `flatpak run io.github.junkerderprovinz.arrowloop jobs` |
| macOS app | `/Applications/ArrowLoop.app/Contents/MacOS/ArrowLoop jobs` |
| Single program, built yourself | `./arrowloop jobs -config arrowloop.json` |

The examples further down only say `arrowloop`. Replace that with the way your installation is run, so in the container with `docker exec arrowloop arrowloop`. If a command asks for a password, write `docker exec -it arrowloop arrowloop` so you can type it. For the portable version and the AppImage, use the path of the file.

`-config` says which [job file](job-file.md#where) to use. In the container, always write `-config /config/arrowloop.json`. The desktop app finds its own file, so leave `-config` out there.

??? note "Windows: PowerShell and waiting for a result"
    The line in the table is for the Command Prompt (cmd), which does not wait for the result. To make it wait, use `start /wait "" "C:\Program Files\ArrowLoop\ArrowLoop.exe" jobs`. In PowerShell, write `& "C:\Program Files\ArrowLoop\ArrowLoop.exe" jobs | Out-Host`.

A job with a [paired device](../devices/pairing.md) on one side does not run from the command line. The container, the desktop app and the phone app run it.

## run {#run}

Runs one job at once, whatever its schedule says. A name with spaces goes in quotation marks, such as `"Photos to NAS"`.

```bash
arrowloop run -config arrowloop.json Photos
```

## run-due {#run-due}

Runs every job whose turn has come, one after another. Use it when ArrowLoop is not open all the time and your system should start it at set times.

```bash
arrowloop run-due -config arrowloop.json
```

It leaves out paused jobs, jobs without a schedule and jobs that are running already. It also starts nothing while [automatic runs are paused](../jobs/list.md#pause) or while the Windows app is set to [wait on battery or on a metered connection](../installing/desktop.md#power). The examples start it every 15 minutes. If a job has to run more often, start the command more often too.

=== "cron"

    On Linux, open the list of timed tasks with `crontab -e` and add this line:

    ```sh
    */15 * * * * $HOME/.local/share/com.junkerderprovinz.arrowloop/ArrowLoop run-due
    ```

=== "Windows Task Scheduler"

    Run this once in the Command Prompt:

    ```bat
    schtasks /Create /TN "ArrowLoop run-due" /SC MINUTE /MO 15 /TR "\"C:\Program Files\ArrowLoop\ArrowLoop.exe\" run-due"
    ```

=== "systemd"

    Create these two files:

    `~/.config/systemd/user/arrowloop-run-due.service`:

    ```ini
    [Service]
    Type=oneshot
    ExecStart=%h/.local/share/com.junkerderprovinz.arrowloop/ArrowLoop run-due
    ```

    `~/.config/systemd/user/arrowloop-run-due.timer`:

    ```ini
    [Timer]
    OnCalendar=*:0/15
    Persistent=true

    [Install]
    WantedBy=timers.target
    ```

    Switch it on with `systemctl --user enable --now arrowloop-run-due.timer`.

The command ends with a number that tells a script how it went:

| Exit code | Meaning |
|---|---|
| `0` | Every due job worked or was skipped, or nothing was due. |
| `1` | At least one job failed. |
| `2` | The command was typed wrong. |
| `130`, `143` | It was stopped. |

## jobs {#jobs}

Lists every job with its schedule, its sides and when it last succeeded.

```bash
arrowloop jobs -config arrowloop.json
```

## history {#history}

Shows the last 20 runs. `-job` picks one job, `-limit` changes the number.

```bash
arrowloop history -config arrowloop.json -job Photos -limit 50
```

## sync {#sync}

Syncs two folders in both directions, without a job. With `-dry-run` it only shows what it would do.

```bash
arrowloop sync -left /data/Photos -right nas:backup/Photos -state photos.db -dry-run
```

Keep the `-state` file for the next time. In a container, put it in `/config`, as in `-state /config/photos.db`, or it is gone after the next update. It holds how both sides looked after the last sync.

| Option | Default | What it does |
|---|---|---|
| `-include`, `-exclude` | none | A [pattern](../jobs/files.md) to take or leave out. Can be repeated. |
| `-no-default-excludes` | off | Takes [half-written files](../safety.md#default-excludes) too. |
| `-brake-percent`, `-change-percent` | `50` | Stop a run that would delete or overwrite more than this percentage of the files. `0` is off. |
| `-brake-floor` | `10` | The run may always delete or overwrite this many files. |
| `-quiet-period` | `5s` | How long a file must stay unchanged. |
| `-compare-by` | `auto` | `auto`, `size`, `content` or `name`. |
| `-mod-window` | `2s` | How far file times may differ. |
| `-transfers` | `4` | Files at once. |
| `-bwlimit` | none | Speed limit, such as `1M`. |
| `-empty-dirs`, `-links`, `-metadata` | off | Carry empty folders, symbolic links, permissions. |
| `-v` | off | Shows more. |

`sync` always stops when a side is empty that held files before.

## web and daemon {#web}

`web` serves the interface and follows the schedules. `daemon` follows the schedules without an interface.

```bash
arrowloop web -config arrowloop.json -addr 0.0.0.0:8422
arrowloop daemon -config arrowloop.json
```

Without `-addr`, only this computer reaches the interface, at `http://127.0.0.1:8422`.

!!! warning
    Set a [password](../settings/security.md#password) before you open it to your network. Without one, anyone who reaches it can run jobs that delete files.

`web -no-schedule` serves the interface only. `daemon -keep-history 720h` keeps runs for 30 days, whatever the job file says.

## service {#service}

Shows how to set up ArrowLoop as a service that starts with the system. The command itself changes nothing.

```bash
arrowloop service -config /etc/arrowloop/arrowloop.json
```

1. Save the text it prints as a file in the place named above it. On Windows there is no file.
2. Run the command printed under `Then run:`, on Windows as administrator.

- **Linux**: run `sudo loginctl enable-linger $USER`, or the service stops when you log out.
- **macOS**: allow access to your folders when macOS asks, or the jobs fail.
- **Windows**: the service does not see mapped drives. Use `//nas/share` instead of `Z:`.

!!! warning
    On Windows the service has full rights over the computer. Keep the program and the job file where only administrators can change them.

## hash-password {#hash-password}

Asks for a password and prints the value for the variable `ARROWLOOP_PASSWORD_HASH`, which you enter in the [container's settings](../installing/docker.md#password).

```bash
arrowloop hash-password -config /config/arrowloop.json
```

## allow-host {#allow-host}

Lets ArrowLoop open under one more name while it has no password. See [Names](../settings/security.md#names).

```bash
arrowloop allow-host -config /config/arrowloop.json files.example.com
```

## unseal {#unseal}

While a password is set, ArrowLoop encrypts its files. This prints the job file readable and leaves the original encrypted. `> readable.json` saves what it prints as a file.

```bash
arrowloop unseal -config /config/arrowloop.json > readable.json
```

The command for each installation is under [job file](job-file.md#readable).

On another computer it asks for the password or one of the five codes from the [Encryption card](../settings/security.md#encryption). Such a code works only once.

!!! warning
    The readable file can hold passwords and tokens. Delete it when you are done.
