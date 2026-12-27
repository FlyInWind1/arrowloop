# Command line

Run jobs from a terminal, a script or a timer. The `arrowloop` program, the container and the desktop app know the same commands.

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

`-config` names the [job file](job-file.md). Without it, `arrowloop` takes `arrowloop.json` in the current folder, and the desktop app takes its own. Every command explains its options with `-h`.

## Where to run it {#where}

| Installed as | Run |
|---|---|
| Container | `docker exec arrowloop arrowloop jobs -config /config/arrowloop.json` |
| Windows app | `"C:\Program Files\ArrowLoop\ArrowLoop.exe" jobs` |
| Linux app | `~/.local/share/com.junkerderprovinz.arrowloop/ArrowLoop jobs` |
| Flatpak | `flatpak run io.github.junkerderprovinz.arrowloop jobs` |
| macOS app | `/Applications/ArrowLoop.app/Contents/MacOS/ArrowLoop jobs` |

??? note "Windows does not wait for the app"
    The prompt comes back at once. To wait for the result, use `start /wait "" "C:\Program Files\ArrowLoop\ArrowLoop.exe" jobs` in cmd. In PowerShell, add `| Out-Host`.

A job with a [paired device](../devices/pairing.md) on one side runs only in the open app, the web interface or the container.

## run {#run}

Runs one job at once, whatever its schedule says.

```bash
arrowloop run -config arrowloop.json Photos
```

## run-due {#run-due}

Runs every job whose turn has come, one after another. Use it when cron or a timer starts ArrowLoop instead of leaving it open.

```bash
arrowloop run-due -config arrowloop.json
```

It leaves out paused jobs, jobs without a schedule and jobs that are running already. Start it at least as often as your most frequent job.

=== "cron"

    ```sh
    */15 * * * * $HOME/.local/share/com.junkerderprovinz.arrowloop/ArrowLoop run-due
    ```

=== "Windows Task Scheduler"

    ```bat
    schtasks /Create /TN "ArrowLoop run-due" /SC MINUTE /MO 15 /TR "\"C:\Program Files\ArrowLoop\ArrowLoop.exe\" run-due"
    ```

=== "systemd"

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

Keep the `-state` file for the next time. It holds what both sides last agreed on.

| Option | Default | What it does |
|---|---|---|
| `-include`, `-exclude` | none | A [pattern](../jobs/files.md) to take or leave out. Can be repeated. |
| `-no-default-excludes` | off | Takes [half-written files](../safety.md#default-excludes) too. |
| `-brake-percent`, `-change-percent` | `50` | Stop a run that would delete or overwrite more than this share. `0` is off. |
| `-brake-floor` | `10` | No brake below this many files. |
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

Prints the file and the command that start ArrowLoop with Linux, macOS or Windows. It installs nothing.

```bash
arrowloop service -config /etc/arrowloop/arrowloop.json
```

- **Linux**: run `sudo loginctl enable-linger $USER`, or the service stops when you log out.
- **macOS**: allow access to your folders when macOS asks, or the jobs fail.
- **Windows**: the service does not see mapped drives. Use `//nas/share` instead of `Z:`.

!!! warning
    On Windows the service has full rights over the computer. Keep the program and the job file where only administrators can change them.

## hash-password {#hash-password}

Asks for a password and prints the value for the variable `ARROWLOOP_PASSWORD_HASH`, which sets the password from outside. See [Security](../settings/security.md#password).

```bash
arrowloop hash-password -config /config/arrowloop.json
```

## allow-host {#allow-host}

Lets ArrowLoop open under one more name while it has no password. See [Names](../settings/security.md#names).

```bash
arrowloop allow-host -config /config/arrowloop.json files.example.com
```

## unseal {#unseal}

While a password is set, ArrowLoop encrypts its files. This prints one readable and leaves the original encrypted.

```bash
arrowloop unseal -config /config/arrowloop.json > readable.json
```

On another computer it asks for the password or a recovery code. A recovery code works only once.

!!! warning
    The readable file can hold passwords and tokens. Delete it when you are done.
