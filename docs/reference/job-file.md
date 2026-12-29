# The job file

Every job and every setting is stored in one file, `arrowloop.json`. You rarely need to open it, because the interface writes the same file. A few settings exist only here.

## Where the file lies {#where}

| Installation | File |
|---|---|
| Container | `/config/arrowloop.json`. On the server it is in the folder you mounted as `/config`, on Unraid in `/mnt/user/appdata/arrowloop`. |
| Windows | `%APPDATA%\ArrowLoop\arrowloop.json` |
| Linux | `~/.config/ArrowLoop/arrowloop.json` |
| Flatpak | `~/.var/app/io.github.junkerderprovinz.arrowloop/config/ArrowLoop/arrowloop.json` |
| macOS | `~/Library/Application Support/ArrowLoop/arrowloop.json` |
| Single program, built yourself | The file you name with `-config` when you start it. |
| Android | Inside the app, out of reach. Change jobs in the app. |

`~` stands for your home folder. You can paste the Windows path into the address bar of File Explorer as it is written here.

## A readable copy when a password is set {#readable}

With a password, the file is encrypted. In a terminal, run the command for your installation. It uses [`unseal`](cli.md#unseal). The container has to be running for this.

| Installation | Command |
|---|---|
| Container | `docker exec arrowloop arrowloop unseal -config /config/arrowloop.json > readable.json` |
| Windows | `"C:\Program Files\ArrowLoop\ArrowLoop.exe" unseal > readable.json` |
| Linux | `~/.local/share/com.junkerderprovinz.arrowloop/ArrowLoop unseal > readable.json` |
| Flatpak | `flatpak run io.github.junkerderprovinz.arrowloop unseal > readable.json` |
| macOS | `/Applications/ArrowLoop.app/Contents/MacOS/ArrowLoop unseal > readable.json` |

The copy `readable.json` is in the folder the terminal is in. On Windows, use the Command Prompt, because Windows PowerShell saves the copy in a format ArrowLoop cannot read.

The copy can hold passwords. Delete it when you no longer need it.

## Edit the file {#edit}

1. If a password is set, get the [readable copy](#readable) first.
2. Quit ArrowLoop, in the tray too. Stop the container with `docker stop arrowloop`.
3. Make a backup copy of `arrowloop.json`.
4. Open `arrowloop.json` in a text editor and make your change. With a password, change `readable.json` instead and replace `arrowloop.json` with it.
5. Start ArrowLoop. It checks the file. If there is a mistake, it does not start and names the first one: in the container in the log (`docker logs arrowloop`), on the desktop in `errors.log` beside the job file, on Windows also in a window. With a password, it encrypts the file again.

Mind the commas and quotation marks. Comments are not allowed.

Write folders on the computer with their full path, on Windows with `/`, as in `D:/Photos`. In a container, use the path inside it, so `/data/Photos` and not `/mnt/user/Photos`. Only `state`, `history` and the backup folder can have a short path such as `state/photos.db`. It counts from the folder the job file is in.

## A complete example {#example}

Two jobs in one group. Photos go to the NAS every night, and once that has worked, the NAS copy goes on to a cloud. The phone gets a message when a run fails.

```json
{
  "parallelJobs": 1,
  "bwlimit": "08:00,2M 22:00,off",
  "groups": [
    { "id": "backup", "name": "Backup", "color": "teal" }
  ],
  "excludeSets": {
    "junk": ["Thumbs.db", ".DS_Store", "**/.thumbnails/**"]
  },
  "notify": {
    "channels": [
      {
        "id": "phone",
        "kind": "ntfy",
        "name": "Phone",
        "enabled": true,
        "on": "failure",
        "ntfy": { "url": "https://ntfy.sh/my-own-topic" }
      }
    ]
  },
  "jobs": [
    {
      "name": "Photos to NAS",
      "group": "backup",
      "left": "D:/Photos",
      "right": "nas:backup/Photos",
      "state": "state/photos-nas.db",
      "direction": "leftToRight",
      "mode": "mirror",
      "schedule": "0 2 * * *",
      "excludeSets": ["junk"],
      "keepVersions": 5,
      "brakePercent": 30,
      "emptyGuard": true,
      "then": "Photos to cloud"
    },
    {
      "name": "Photos to cloud",
      "group": "backup",
      "left": "nas:backup/Photos",
      "right": "cloud:Photos",
      "state": "state/photos-cloud.db",
      "direction": "leftToRight",
      "include": ["/2025/", "/2026/"]
    }
  ]
}
```

A longer one is [arrowloop.example.json](https://github.com/junkerderprovinz/arrowloop/blob/main/arrowloop.example.json).

## Fields of a job {#fields}

Only `name`, `left`, `right` and `state` are required. Leave out what you do not need.

Times are written in quotes as `"30s"`, `"5m"` or `"10h"`, for example `"quietPeriod": "30s"`. There is no unit for days.

### Name and sides {#sides}

| Field | Default | What it does |
|---|---|---|
| `name` | required | The name in every list. Two jobs cannot share one. |
| `left`, `right` | required | The two sides: a folder, or `ID:folder` for a side on a [target](../storage/targets.md), such as `nas:backup/Photos`. To see the ID, open **Settings > Targets** and click **Edit** on the target. It is called **rclone remote ID** there. |
| `state` | required | The database that holds how both sides looked after the last sync. Each job needs its own. |
| `id` | given by ArrowLoop | Links the job to its history. Leave it as it is. |
| `created` | given by ArrowLoop | When the job was made. |
| `disabled` | `false` | Pauses the job. You can still start it by hand. |
| `group` | none | The `id` of its group. |
| `color` | none | `red`, `orange`, `sunflower`, `green`, `teal`, `blue`, `purple`, `magenta` or a colour such as `#3388cc`. |

### Direction {#direction}

| Field | Default | What it does |
|---|---|---|
| `direction` | `both` | `both` (Both ways), `leftToRight` (Only to the right) or `rightToLeft` (Only to the left). Any other value counts as `both`. |
| `mode` | `sync` | What a one-way job does: `sync` (Copy only), `once` (Copy once), `mirror` (Mirror) or `move` (Move). With `both`, leave the field out. See [Direction and mode](../jobs/modes.md). |
| `minAgeDays` | `0` | Holds back files younger than this many days. Only for one-way jobs. See [Hold back new files](../jobs/modes.md#hold-back). |

### When it runs {#when}

| Field | Default | What it does |
|---|---|---|
| `schedule` | none | A cron expression (minute, hour, day, month, weekday): `0 3 * * *` means every day at 03:00. Or `@daily` or `@every 2h`. Without a schedule, the job runs only when you start it. |
| `watch` | `false` | Runs the job when a local side changes. Needs a `schedule` too. See [Real time](../jobs/schedule.md#watch). |
| `watchSettle` | `2s` | How long nothing may change before a watched run starts. |
| `quietPeriod` | `5s` | How long a file must stay unchanged before it is copied. `0s` is off. |
| `runAtStart` | `false` | `true` runs the job at every program start, `"due"` only if it missed its turn. See [At program start](../jobs/schedule.md#start). |
| `then` | none | The name or `id` of the job that starts after a good run. See [Chains](../jobs/schedule.md#chain). |

### Which files {#files}

| Field | Default | What it does |
|---|---|---|
| `include` | none | Patterns. The job takes only what they match. See [Take only certain folders](../jobs/files.md#include). |
| `includeSets` | none | Names of [shared lists](../jobs/files.md#shared-lists) added to `include`. |
| `exclude` | none | Patterns the job leaves alone. See [Exclude](../jobs/files.md#exclude). |
| `excludeSets` | none | Names of shared lists added to `exclude`. |
| `noDefaultExcludes` | `false` | Takes the [names left out by default](../safety.md#default-excludes) too. File only. |
| `emptyDirs` | `false` | Carries empty folders. |
| `links` | `false` | Keeps symbolic links as links. See [Links](../jobs/files.md#links). |
| `metadata` | `false` | Carries permissions and ownership where both sides can store them. |
| `foldCase` | asks both sides | `true` treats `A.jpg` and `a.jpg` as one file, `false` as two. File only. See [Upper and lower case](../jobs/conflicts.md#case). |

### Deleted and replaced files {#deleted}

| Field | Default | What it does |
|---|---|---|
| `noTrash` | `false` | `true` deletes for good, without the trash. |
| `keepVersions` | `0` | Keeps this many old versions of a file that a run overwrites. See [Old versions](../jobs/trash.md#versions). |
| `newerWins` | `false` | The newer version wins a conflict and the other goes to the trash. |
| `confirmDeletes` | `false` | Deletions wait for your mark in the preview. See [Confirm deletions](../safety.md#confirm). |
| `brakePercent` | `50` | Stops a run that would delete more than this percentage of the files. `0` is off. |
| `changePercent` | `50` | Stops a run that would overwrite more than this percentage of the files. `0` is off. |
| `brakeFloor` | `10` | A run may always delete or overwrite this many files. The percentages count only above that. |
| `emptyGuard` | `true` | Stops a run when a side is empty that held files before. |

!!! warning "Brakes start differently in the interface"
    A job you create in the interface starts with the brakes at `0` and the guard at `false`. A job in the file that leaves these fields out has the values above. See [Safety brakes](../safety.md#brakes).

### Transfer {#transfer}

| Field | Default | What it does |
|---|---|---|
| `transfers` | `4` | How many files are copied at once. |
| `compareBy` | `auto` | How a change is noticed: `auto`, `size`, `content` or `name`. See [Comparing](../jobs/transfer.md#compare). |
| `modWindow` | `2s` | How far two file times may differ and still count as equal. |
| `reconnectFor` | `3m` | How long a run waits for a lost connection, from `5s` to `100h`. See [Lost connection](../jobs/transfer.md#connection). |
| `ignoreDenied` | `false` | Files ArrowLoop may not access do not fail a run. |
| `checkAfterRun` | `false` | Compares both sides again after each run. See [Check after a run](../jobs/transfer.md#check). |
| `reportOnly` | `false` | Scheduled runs only write down what they would do. A run you start by hand applies it. File only. |

### Network {#network}

| Field | Default | What it does |
|---|---|---|
| `vpn` | none | The id of the [VPN](../storage/vpn.md) the job goes through, such as `mullvad` or `custom`. |
| `wifis` | any | Names of the only wifis on which timed runs start. For the phone and the desktop app. |
| `noMobile` | `false` | No timed runs on mobile data. For the phone. |
| `noRoaming` | `false` | No timed runs while roaming. For the phone. |

### Commands {#commands}

| Field | Default | What it does |
|---|---|---|
| `before`, `after` | none | A command before and after each run. File only. See [Commands](commands.md). |

## Fields for all jobs {#global}

These stand beside `jobs`, outside the single jobs. A dot in a name means the second field sits inside the first: `retry.attempts` is written as `"retry": { "attempts": 3 }`.

| Field | Default | What it does |
|---|---|---|
| `parallelJobs` | `1` | How many jobs run at the same time. |
| `bwlimit` | none | Speed limit for all jobs together: `1M` for one megabyte per second, or a timetable such as `08:00,512k 19:00,off`. |
| `pauseAutomatic` | `false` | Pauses every automatic run. |
| `groups` | none | The groups, each with `id`, `name` and `color`. |
| `excludeSets` | none | The shared lists, each a name with its patterns. Jobs include or exclude them. |
| `keepJobOrder` | `false` | Lists the jobs in the order of the file instead of by name. |
| `history` | `history.db` | Where the run log lies. Changes at the next start. |
| `historyKeep` | 90 days | How long runs are kept, in hours: `720h` is 30 days. `0` keeps all. |
| `retry.attempts` | `3` | Further tries after a failed scheduled run. When they are used up, a phone that could not reach its server asks again every hour. |
| `retry.wait` | `5m` | The wait before the first further try. It doubles each time, up to six hours. |
| `notify.channels` | none | Where messages go. See [Notifications](../settings/notifications.md). |
| `anomalies.off` | `false` | Turns off the notes and the Anomalies page. |
| `anomalies.failingAfter` | `3` | Failed runs in a row before a note. `0` is off. |
| `anomalies.overdueDays` | `2` | Days a scheduled run may be late before a note. `0` is off. |
| `anomalies.unusual` | `true` | Makes a note about unusual runs. |
| `anomalies.notifyHeld` | `true` | Sends a message when a brake holds a job. |
| `anomalies.notifyNotes` | `false` | Sends a message for the notes too. |
| `autoCheck.off` | `false` | Turns off the [monthly check](../safety.md#monthly-check). |
| `autoBackup.off` | `false` | Turns off the [automatic backups](../settings/backup.md). |
| `autoBackup.everyDays` | `1` | Days between two backups, up to 365. |
| `autoBackup.at` | `03:00` | The time of day. |
| `autoBackup.keep` | `7` | How many backups stay, up to 1000. |
| `autoBackup.folder` | `backups` | The backup folder. |
| `autoBackup.credentials` | `true` | Puts the sign-ins of your targets into backups. Works only with a password set. |
| `updateCheck` | `false` | A container asks once a day whether a new release is out. |
| `allowedHosts` | none | Names under which ArrowLoop opens without a password. See [Security](../settings/security.md#names). |
| `shares` | none | Folders you share with paired devices. Set them in the interface. |
| `language`, `speedUnit` | none | Display settings of the phone app. |

## What happens with a mistake {#mistakes}

ArrowLoop checks the whole file when it starts.

| Mistake | What happens |
|---|---|
| A misspelled field, such as `"excludes"` | ArrowLoop does not start and names the field. |
| A wrong value, such as a broken schedule or an unknown `mode` | ArrowLoop does not start and names the job. |
| A job that cannot work, such as `mirror` in both directions or two sides that are the same folder | Only this job fails, with the reason. The others run. |
| `retry.wait` or `historyKeep` cannot be read | The default counts. |

Settings that only older versions had are ignored.
