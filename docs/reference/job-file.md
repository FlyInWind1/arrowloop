# The job file

Every job and every setting is stored in one file, `arrowloop.json`. You rarely need to open it, because the interface writes the same file. A few settings exist only here.

## Where the file lies {#where}

| System | File |
|---|---|
| Container | `/config/arrowloop.json` |
| Windows | `%APPDATA%\ArrowLoop\arrowloop.json` |
| Linux | `~/.config/ArrowLoop/arrowloop.json` |
| Flatpak | `~/.var/app/io.github.junkerderprovinz.arrowloop/config/ArrowLoop/arrowloop.json` |
| macOS | `~/Library/Application Support/ArrowLoop/arrowloop.json` |
| Android | Inside the app, out of reach. Change jobs in the app. |

## Edit the file {#edit}

1. Stop ArrowLoop and make a copy of the file.
2. Open it in a text editor and make your change.
3. Start ArrowLoop. It checks the file and names the first mistake it finds.

While a password is set, the file is encrypted. Print it readable first with [`arrowloop unseal`](cli.md#unseal), change that copy and put it in place of the encrypted file. ArrowLoop encrypts it again at the next start.

Paths in the file are relative to the folder the file is in. JSON has no comments, and on Windows a path is written with `/`, as in `D:/Photos`.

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

Times are written as `30s`, `5m` or `10h`. There is no unit for days.

### Name and sides {#sides}

| Field | Default | What it does |
|---|---|---|
| `name` | required | The name in every list. Two jobs cannot share one. |
| `left`, `right` | required | The two sides: a folder, or `target:folder` for a side on a [target](../storage/targets.md). The target's id is its section in `rclone.conf`. |
| `state` | required | The database with what both sides last agreed on. Each job needs its own. |
| `id` | given by ArrowLoop | Links the job to its history. Leave it as it is. |
| `created` | given by ArrowLoop | When the job was made. |
| `disabled` | `false` | Pauses the job. You can still start it by hand. |
| `group` | none | The `id` of its group. |
| `color` | none | `red`, `orange`, `sunflower`, `green`, `teal`, `blue`, `purple`, `magenta` or a colour such as `#3388cc`. |

### Direction {#direction}

| Field | Default | What it does |
|---|---|---|
| `direction` | `both` | `both`, `leftToRight` or `rightToLeft`. Any other value counts as `both`. |
| `mode` | `sync` | `sync` (Copy only), `once`, `mirror` or `move`. All but `sync` need a one-way direction. See [Direction and mode](../jobs/modes.md). |
| `minAgeDays` | `0` | Holds back files younger than this many days. Only for one-way jobs. See [Hold back new files](../jobs/modes.md#hold-back). |

### When it runs {#when}

| Field | Default | What it does |
|---|---|---|
| `schedule` | none | A cron expression such as `0 3 * * *`, or `@daily` or `@every 2h`. Without one, the job runs only when you start it. |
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
| `keepVersions` | `0` | Keeps this many old versions of a file that a run overwrites. File only. See [Old versions](../jobs/trash.md#versions). |
| `newerWins` | `false` | The newer version wins a conflict and the other goes to the trash. |
| `confirmDeletes` | `false` | Deletions wait for your mark in the preview. See [Confirm deletions](../safety.md#confirm). |
| `brakePercent` | `50` | Stops a run that would delete more than this share. `0` is off. |
| `changePercent` | `50` | Stops a run that would overwrite more than this share. `0` is off. |
| `brakeFloor` | `10` | Both brakes stay quiet below this many files. |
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

These stand at the top of the file, beside `jobs`.

| Field | Default | What it does |
|---|---|---|
| `parallelJobs` | `1` | How many jobs run at the same time. |
| `bwlimit` | none | Speed limit for all jobs together: `1M`, or a timetable such as `08:00,512k 19:00,off`. |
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
