# Configuring a job

A shell history is not a place to keep jobs. Somebody with a photo folder, a
documents folder and a server backup has three of them, each with its own
schedule, its own filters and its own idea of what may be deleted, so everything
past `arrowloop sync` works from a configuration file.

Jobs live in `arrowloop.json`. The Jobs page in the interface writes the same
file, through the same validator, so neither way can produce something the other
refuses. A complete example is
[arrowloop.example.json](https://github.com/junkerderprovinz/arrowloop/blob/main/arrowloop.example.json).

```json
{
  "bwlimit": "",
  "parallelJobs": 1,
  "notify": {
    "channels": [
      { "id": "room", "kind": "matrix", "enabled": true,
        "matrix": { "homeserver": "https://matrix.example.org", "room": "!abc:example.org", "token": "syt_..." } }
    ]
  },
  "jobs": [
    {
      "name": "photos",
      "left": "/data/Photos",
      "right": "sftp:backup/photos",
      "state": "state/photos.db",
      "schedule": "*/15 * * * *",
      "watch": true,
      "exclude": ["*.xmp", "**/.thumbnails/**"],
      "emptyDirs": true
    }
  ]
}
```

Everything is checked when the file is read, including cron expressions,
durations and **misspelled field names**. A program that runs unattended has to
fail on a typo when it starts, not at three in the morning on the one job that
mattered. JSON normally ignores a field it does not recognise, so `"excludes"`
instead of `"exclude"` would leave the filter empty and sync exactly the files
you thought you had excluded; an unknown field is refused instead. The one
exception is a retired field that older versions wrote, such as `firstRun`,
which is dropped rather than refused. Two engine-wide durations, `retry.wait`
and `historyKeep`, fall back to their defaults instead, so a typo there cannot
switch off retries or the trimming of the run log.

Paths resolve against the file itself, not against whatever directory a service
manager happened to start the process in.

## Per job

| Field | Default | What it does |
|---|---|---|
| `id` | given at load | Stays with the job for good. The run log, the safety brakes and what the job has learned are kept under it, so a renamed job keeps all of them. ArrowLoop writes one for every job that lacks it; leave it as it is. |
| `name` | required | How the job is asked for and how it shows in every list. Two jobs cannot share one, and it can change at any time. |
| `left`, `right` | required | A local path or any rclone remote. Which is which makes no difference to the engine. Both naming one place is refused, also through a symlink, an alias or two remotes set up for the same server, bucket or drive. A side on a target is written `id:folder`, where `id` is the target's section in `rclone.conf`. A new target gets a random id, and an id never changes, so renaming the target on **Targets** leaves every job's side as it is. |
| `state` | required | Where this job remembers what the two sides agreed on. |
| `direction` | both ways | `leftToRight` or `rightToLeft` makes one side the source and never writes to it. Anything else, including an empty field, is both ways. |
| `mode` | `sync` | What a one-way job does beyond copying: `sync`, `once`, `mirror` or `move`. All but `sync` need a one-way `direction`; see [Copy only, copy once, mirror or move](#copy-only-mirror-or-move). |
| `minAgeDays` | `0` | Keep a file on the source of a one-way job until it is this many days old. `0` sends every file. Needs a one-way `direction`; see [Waiting until a file is old enough](#waiting-until-a-file-is-old-enough). |
| `schedule` | none | A cron expression. Left out or written as `""`, the job only runs when somebody asks. |
| `watch` | `false` | Run when a local side changes. Needs a schedule as well; see below. |
| `watchSettle` | `2s` | How long the tree must go quiet before a change counts. |
| `runAtStart` | `false` | `true` runs the job once as soon as the program starts, before waiting for the schedule. `"due"` runs it then only if it is due, as `run-due` decides. Fires once per start and never on a configuration reload. See [Running at start](#running-at-start). |
| `then` | none | The id or name of the job that starts once a run of this one ends well. See [One job after another](#one-job-after-another). |
| `group` | none | The id of the group the job is listed in. See [Groups](#groups). |
| `color` | none | One of the eight row colours or a mixed `#rrggbb`, for the job on the jobs page. See [Groups](#groups). |
| `disabled` | `false` | Keeps the job in the file without running it on its own. It can still be started by hand. |
| `exclude` | none | Globs of paths to leave alone entirely; see [Exclude patterns](#exclude-patterns). |
| `excludeSets` | none | Names of [shared lists](#shared-lists) whose patterns the job keeps out. They are added to `exclude`. |
| `include` | none | Globs of the only files the job takes; see [Include patterns](#include-patterns). |
| `includeSets` | none | Names of [shared lists](#shared-lists) whose patterns the job takes. They are added to `include`. |
| `noDefaultExcludes` | `false` | Also sync half-written files such as `*.part` and Office owner files. |
| `quietPeriod` | `5s` | How long a file must sit unchanged before it is touched. |
| `modWindow` | `2s` | How far modification times may differ and still count as equal. Only applies where a side cannot produce a hash. Where a side keeps no modification times at all, as MEGA, a copy there is checked by its size. |
| `compareBy` | `auto` | What tells a job that a file changed: `auto`, `size`, `content` or `name`; see [Comparing files](#comparing-files). |
| `transfers` | `4` | How many files may be copied at once. |
| `reconnectFor` | `3m` | How long a run waits for a lost connection to a side before it stops, from `5s` to `100h`. See [When the connection drops](#when-the-connection-drops). |
| `emptyDirs` | `false` | Carry folders that hold no files. |
| `metadata` | `false` | Carry permissions, ownership and extended attributes where both sides can. |
| `links` | `false` | Keep symbolic links as links in local folders and on SFTP servers, also between two SFTP servers. A link arrives pointing to the same path, kept exactly as written, so a link to an absolute path or outside the folder points there on the other side too. Other targets store it as a small `.rclonelink` file holding that path. Switched off, a link in a local folder is reported and left alone, and one on an SFTP server arrives as a copy of the file it points to. |
| `keepVersions` | `0` | Keep the last N contents of a file that gets overwritten; see [Keeping old versions](#keeping-old-versions). |
| `foldCase` | ask the backends | `true` treats names that differ only in case as one file, `false` as two; see [Upper and lower case](#upper-and-lower-case). |
| `noTrash` | `false` | Delete outright instead of moving into the side's own trash. See the note below before switching it on. |
| `newerWins` | `false` | Settle a conflict for the version changed last and move the other into the trash, instead of keeping both. Two versions whose times lie within `modWindow` of each other still keep both. Only a job that writes both ways has conflicts. |
| `ignoreDenied` | `false` | Keep a file or folder the job has no permission to read or write from failing a run when it is left for later twice in a row. The file still shows in the run's list with its reason. See [Files without permission](#files-without-permission). |
| `checkAfterRun` | `false` | List both sides again once a run is done and carry what is still to do in one more pass. What still differs after that is left for later by name. See [Checking both sides after a run](#checking-both-sides-after-a-run). |
| `reportOnly` | `false` | Compare on every automatic turn and apply nothing. A run somebody starts by hand still applies. |
| `confirmDeletes` | `false` | Leave every deletion until somebody ticks it in the preview, and carry everything else. See [Confirming deletions](safety.md#confirming-deletions). |
| `brakePercent` | `50` | Hold a run deleting more than this share of known files. `0` switches the brake off. A new job starts with `0`. |
| `changePercent` | `50` | Hold a run overwriting more than this share of known files. `0` switches the brake off. A new job starts with `0`. |
| `brakeFloor` | `10` | Never trip either brake below this many deletions or overwrites. |
| `emptyGuard` | `true` | Hold a run when a side lists nothing although it held files. A new job starts with `false`. |
| `wifis` | none | Names of the only wifi networks the job's timed runs start on. It counts on the phone and in the desktop app, for a job with a side on a target. |
| `noMobile` | `false` | Keep the job's timed runs off mobile data. It counts on the phone. |
| `noRoaming` | `false` | Keep the job's timed runs from starting while roaming. It counts on the phone. |
| `vpn` | none | The VPN of the settings every connection of the job's runs goes through, by its id; see [Through a VPN](#through-a-vpn). |
| `before` | none | A shell command run before every run. If it fails, the run does not start. See below. |
| `after` | none | A shell command run after every run, successful or not. If it fails, the run is marked failed. |

!!! warning "`noTrash` makes a deletion final"
    The trash is what makes the promise at the top of [Safety](safety.md) hold:
    nothing this program does destroys anything by itself. Switching it off
    withdraws that promise for this job, and it also applies to the losing side
    of a conflict, which is the case people forget. What you get back is the
    `.arrowloop` folder never being created, which matters on a share other
    people can see. Reasonable for a folder of downloads. A bad idea for
    documents.

    The field is spelled as the negative so that a configuration written before
    it existed, or one where somebody forgot the line, keeps its trash. In the
    interface the switch reads the other way round and says "keep a bin", since
    a switch labelled with a negative is one people set backwards.

!!! tip "Zero is not the same as leaving it out"
    A job made in the interface has its brakes written out, at `0` and `false`
    until you set them. A job written by hand that leaves `brakePercent`,
    `changePercent` or `emptyGuard` out runs with the value in the table, and so
    does a job from an older version.

!!! note "A one-way job restores, it does not skip"
    Both sides are still compared, because comparing is how the engine knows
    what changed. What the direction decides is what may be done with the
    answer. A file edited on the destination is restored from the source and a
    file deleted there is copied back, so the destination is made to agree.
    Skipping those changes instead would report them again on every run and the
    two sides would drift further apart for ever. What the source never had is
    left alone, since nothing there says it should exist, unless the job's
    `mode` is `mirror`.

## Files without permission

A file the run cannot copy is left for later, and the next run tries again. If
the same file is left for later in two runs in a row, the second run is marked
failed, since retrying did not help and somebody should look. A file that is
still being written gets an hour before that happens.

Some files are meant to stay that way. A program saved with mode `---x--x--x`
can be run by everyone and read by nobody, its owner included, so a job that
carries it fails every second run. `ignoreDenied`, **Ignore files ArrowLoop may
not access** in the job form, leaves such files out of that rule. They are
still left alone and listed in the run with their reason, so you can see what
was not copied. A folder ArrowLoop may not list counts the same way: the run
leaves it alone on both sides and lists it. So does a file that shows up in its
folder and is then reported missing when ArrowLoop opens it, which is how
Android keeps some files of other apps on a memory card. A file left for later for another
reason, such as a full disk, still fails the run, and so does a server that
refuses the SSH key, which is a sign-in problem rather than a file's.

To have the file copied instead, give ArrowLoop read access, for example with
`chmod u+r` on the file. To keep it out of the job altogether, add it to
[`exclude`](#exclude-patterns).

## Checking both sides after a run

A run plans from the listing it takes at its start. A file saved into a side
while the run copies, by a person or by another job that writes into the
folder, is not in that plan, so the run ends without it and the next run picks
it up. A file that was still being written while it was copied waits for the
next run the same way. The run's list names it every time, with the side it
was written on, but it counts as left for later only from the third run in a
row.

`checkAfterRun`, **Check both sides after each run** in the job form, lists
both sides again once a run is done and compares them as a run would. If
anything is still to do, the run does it at once in one more pass, never more
than one. What still differs after that pass is left for later with its path
in the run's list, and the run counts it as left. A file still being written
is not copied a second time and keeps its own line and count. The job then
shows **Needs a look** in the job list and on the overview, with a note that
names the files, until a later check finds the sides matching or the note is
acknowledged. Every run of such a job ends its list with one line about the check: that the
sides match, that one more pass carried what was left, how many files still
differ, or why the check could not be made, such as a safety brake that
refused what it found. On a job that waits for its deletions to be confirmed
the line counts those that are left.

The check reads both sides once more, which takes about as long as the
comparison at the start of a run. A run of changes picked in the preview and an
automatic turn of a job that only reports are not checked.

## When the connection drops

A run that loses the connection to a side does not fail every file in turn.
The other transfers hold while one tries again, and once the connection is
back the run picks up where it broke off. The first pause is 5 seconds, and
each one after it is longer: 10, 20 and 30 seconds, then a minute and more. Past
a minute no pause takes more than a tenth of `reconnectFor`, so a connection that
comes back is not left waiting long. Once `reconnectFor` is up without the
connection the run stops, and its list says so.

The job form has it under **Transfer** as **Wait after a lost connection**. The
default, three minutes, is long enough for a phone to move from one network into
another. A line that drops for hours wants a longer wait, such as `10h`.

A file from an older version that still sets `reconnectTries` and
`reconnectPause` is converted to the wait they added up to.

## Copy only, copy once, mirror or move {#copy-only-mirror-or-move}

`mode` says what a one-way job does beyond copying. The job form offers it as
**Mode**, with **Mirror**, **Move**, **Copy only** and **Copy once**.

`sync`, the default and **Copy only** in the interface, copies what the source
has and removes nothing. A file only the destination has stays there, and a
file deleted on the source keeps its copy on the destination while the record
lets go of it. A file deleted or edited on the destination comes back from the
source on the next run.

`once` sends each file across a single time. After that the destination is
yours: what you delete, move or edit there stays that way, and the destination
may even be emptied between runs. A file goes again only after it changes on
the source. If it was also edited on the destination, the new version takes the
plain name and yours is kept beside it under a conflict name. That suits a
folder you sort photos out of, and several jobs can fill the same one: put them
in a [group](#groups) and run the group.

`mirror` makes the destination an exact copy of the source. A file the source
does not have is deleted there, whether the source deleted it or never had it,
and with `emptyDirs` a folder gone from the source goes too. Each deletion is an
ordinary one: it goes into that side's trash unless the job has `noTrash`, and
it counts towards the mass-delete brake, in case the two sides were set up the
wrong way round. A source that lists no files at all while the destination
holds some is refused, since mirroring it would empty the destination.

`move` copies a file across and then takes it off the source. Both happen as
one action, so the original only leaves once the copy has landed, and it goes
into the source side's trash like every other removal. A file both sides already
hold leaves the source as well, but only when the two checksums match. If both
sides changed a file, the source's version wins, and the destination's is kept
beside it under a conflict name rather than overwritten. A deletion on the
source is not carried over: the destination keeps its copy, as with `sync`.

`once`, `mirror` and `move` all need one side to be the source, so a job that
runs both ways cannot use them and is refused when the file is read. So is any
value other than these four, because two of them delete, and a misspelt one
must not quietly run as a plain copy.

## Waiting until a file is old enough

`minAgeDays` keeps a file on the source of a one-way job until it is that many
days old. The job form offers it as **Hold back new files**, with
**Off**, 7, 30, 60 and 120 days and a number of your own. It is what rclone's
`--min-age` does, and the reason to want it is a phone: a job that moves the
camera folder to a server with `"minAgeDays": 30` leaves last month's photos
on the phone to show and share, and takes each one once it turns 30 days old.

```json
{
  "name": "camera",
  "left": "/storage/emulated/0/DCIM/Camera",
  "right": "nas:photos",
  "state": "state/camera.db",
  "direction": "leftToRight",
  "mode": "move",
  "minAgeDays": 30
}
```

The age is counted from the file's modification time, which for a photo is
when it was taken. A file dated in the future counts as young, as it does in
rclone. Only what goes from the source waits: a copy, a move off the source and
an edit that would overwrite the destination. Deletions on the destination that
`mirror` carries over do not wait, and neither does a rename.

A file that waits is not a file left for later. Waiting is what the job was
asked to do, so the run is not marked as having left work behind, and the
preview counts these files beside the unchanged ones as **Not old enough yet**.

A job that runs both ways cannot have it and is refused when the file is read,
with the reason. Hiding a young file on one side of a two-way job would make it
look deleted there, and the other side would delete its copy. The form shows
the setting only once the job has a direction, and turning a job back to both
ways drops it. A negative number, or more than 36500 days, is refused as well.

## Exclude patterns

Patterns work much like gitignore. Without a slash they match the name at
any depth, so `*.tmp` catches `a/b/c.tmp`, and a plain name such as `Cache`
hides every folder of that name with all it holds, wherever it sits. A pattern
with a wildcard matches the name alone, so a folder called `old.tmp` is still
synced. With a slash a pattern matches the whole path relative to the side's
root, so a leading slash, as in `/notes.txt`, ties a name to the top of the
side. `**` crosses directory separators, `*` and `?` do not, and naming a
directory hides everything under it. A pattern ending in `/**`, such as
`**/Cache/**`, hides the folder it names along with its contents, so a job that
carries empty folders does not recreate it empty on the other side. A trailing
slash names a folder the way it does in gitignore: `Cache/` and `**/Cache/` do
the same as `**/Cache/**`, and `app/cache/` hides only the `cache` folder inside
`app` at the root. Unlike gitignore, a file with exactly that name is hidden as
well.

| Pattern | Hides |
| --- | --- |
| `*.tmp` | every file ending in `.tmp`, at any depth |
| `Thumbs.db` | every file or folder called `Thumbs.db`, at any depth |
| `Cache`, `Cache/`, `**/Cache/**` | every folder called `Cache` with all it holds, at any depth |
| `My Photos/` | every folder called `My Photos`, spaces typed as they are |
| `build/*` | the files directly in the `build` folder at the root. Unlike gitignore, it leaves the subfolders alone |
| `/build/` | the `build` folder at the root with all it holds |
| `logs/*.log` | the `.log` files in the `logs` folder at the root |
| `docs/**/draft.txt` | every `draft.txt` anywhere under `docs` at the root |
| `photo-??.jpg` | `photo-01.jpg` but not `photo-1.jpg` |

In the interface each line of the list is one pattern and blank lines are
dropped. A pattern is read exactly as it is written: a space is a space and
needs no backslash, and a backslash is a character of the name. Paths use `/`
on every system, Windows included. There are no comments: a line starting with
`#` is a pattern like any other, which `#*#` needs to catch the files Emacs
saves while you type.

An exclude hides a path from the job entirely, on both sides and in the record,
which is why adding one never deletes anything; see
[Safety](safety.md#excluding-never-deletes). The names programs use while still
writing are excluded by default, and [Safety](safety.md#default-excludes) lists
them.

## Include patterns

A job with include patterns takes only the files they match. To back up a few
folders from the top of a side, write one line per folder, with a slash at the
start and at the end:

```
/Folder1/
/Folder2/
/.folder3/
```

The job takes those three folders with everything inside them and nothing else.
Upper and lower case have to match the folder's name.

| Pattern | Takes |
| --- | --- |
| `/Folder1/` | the folder `Folder1` at the top, with all its subfolders |
| `Folder1/` | every folder called `Folder1`, at any depth |
| `Folder1/*` | only the files directly in `Folder1`, none from its subfolders |
| `/*` | only the files directly at the top, no folders |
| `/notes.txt` | the file `notes.txt` at the top |
| `*.tar.gz` | every file ending in `.tar.gz`, at any depth |

The rest works as in [Exclude patterns](#exclude-patterns). An exclude still
wins: `"include": ["*.tar.gz"], "exclude": ["old/**"]` leaves the archives under
`old` alone.

A file no pattern matches is left out the same way an excluded one is. It stays
where it is on both sides and never counts as deleted, so narrowing a job later
is safe. With `emptyDirs` on, only the folders a pattern names are carried as
folders of their own. The others appear wherever a file needs them.

## Shared lists

A list of patterns that several jobs need is written once, at the top of the
file under `excludeSets`, and asked for by name. The alternative is the same
twenty lines pasted into every job, drifting apart until two jobs that were
meant to take or ignore the same things quietly stop doing so.

Each job picks a list either to keep its files out, under `excludeSets`, or to
take only its files, under `includeSets`. So one list of photo patterns serves
a job that takes only the photos and another that takes everything else:

```json
{
  "excludeSets": {
    "junk": ["Thumbs.db", ".DS_Store", "**/.thumbnails/**"],
    "photos": ["*.jpg", "*.heic", "*.dng"]
  },
  "jobs": [
    {
      "name": "camera",
      "left": "/data/Camera",
      "right": "sftp:backup/photos",
      "state": "state/camera.db",
      "includeSets": ["photos"],
      "excludeSets": ["junk"]
    },
    {
      "name": "everything else",
      "left": "/data/Camera",
      "right": "sftp:backup/other",
      "state": "state/other.db",
      "excludeSets": ["junk", "photos"]
    }
  ]
}
```

The key at the top is still called `excludeSets`, although its lists serve
both ways, so a file written before `includeSets` existed reads the same as
ever, and an older version still reads a file that uses no include lists.

A list's patterns are added to the job's own `exclude` or `include` rather than
replacing them. A job asking for a list that does not exist is refused when the
file is read, because a filter that silently matches nothing breaks nothing
anybody would notice; it syncs the thing somebody asked it to leave alone. A
job that includes and excludes the same list is refused when it runs.

An empty list never widens a job. A job whose inclusions all come from lists
that are empty takes no files at all, rather than every file as a job without
any include patterns would, and the interface shows a warning on the job until
one of its lists gets a pattern. Without that, emptying a list would turn a job
that moves the photos out of a camera folder into one that moves the whole
folder. In the interface the lists are kept on the **Sync** tile under
**Settings**, on the desktop, in the browser and on the phone. Each list
stands in a box of its own with its patterns and **Delete**, which asks
**Really delete?** and only deletes on the second press. Jobs that used the
list keep its patterns as their own.

### Lists from files

Every `.txt` file in the `lists` folder beside `arrowloop.json` is a shared list
as well, named after the file, so `lists/junk.txt` is the list `junk`. On Unraid
that is `/config/lists`. This is for lists kept outside ArrowLoop, such as the
exclude files of an rsync script, which can then stay where they are and be
linked or copied in.

The file is read the way rsync reads an exclude file (see
[rsync's filter rules](https://download.samba.org/pub/rsync/rsync.1#FILTER_RULES)).
It has one pattern per line. Blank lines and lines starting with `#` or
`;` are skipped, and a leading `- ` is dropped, as rsync does. rsync matches a
name at any depth even when the pattern has a slash, and excluding a folder
takes its contents along, so each line is widened to match the same files:

| In the file | Matches | Becomes |
|---|---|---|
| `node_modules` | the name at any depth, and everything inside a folder of that name | `node_modules`, `**/node_modules/**` |
| `cache/` | folders of that name at any depth with their contents, and a file named exactly `cache` | `**/cache/**` |
| `src/gen` | that path at any depth, not only at the top | `**/src/gen`, `**/src/gen/**` |
| `/build` | `build` at the top of the side | `/build` |

A file that rsync would read differently from any list of patterns is refused
when the configuration is read, with the file and the line in the message: an
include rule (`+ `), a line that is only `!`, and a pattern with `[ ]` sets or a
backslash escape. Lines like those depend on rsync's order of rules or on
syntax ArrowLoop's patterns do not have, and read as plain patterns they would
keep out more or less than the file says, with nothing to show for it. An include rule
belongs in a list of its own, which a job can then include.

A list is defined either in `arrowloop.json` or in a file. The same name in
both places is refused. The files are read when the engine starts and
again before every run and preview once one of them changed, so an edit counts
from the next run on without a restart. A run whose list file no longer reads
fails and says why.

On the **Sync** tile under **Settings** each of these lists has an **Edit**
button, on the desktop, in the browser and on the phone. It opens the file as
it is written, comments and blank lines included. Saving reads every line the
way the engine does and refuses the file with the number of the first line it
cannot use, so the file on disk always loads. A saved list counts from the next
run on.

The settings backup holds `arrowloop.json` and the targets, not the lists, so copy the `lists` folder
along when moving to another machine. A restore whose jobs name a list the new
machine has no file for is refused and leaves the old setup as it was. On the
phone the folder sits in the app's private storage, where it cannot be reached
from outside.

## Keeping old versions

`"keepVersions": 5` keeps the last five contents of a file that a run
overwrites. Before the overwrite, the old file is moved into
`.arrowloop/versions/` on that side, which the scanner skips just as it skips
the trash, so a kept version never travels. If the old file cannot be kept, it
is not overwritten either: the file is postponed and the next run tries again.

Only overwrites are kept. A conflict already keeps both versions, and a rename
only ever lands on a free name. It is off by default, since most trees are never
edited in place and a copy of every overwrite would double them. `1` keeps only
the version about to be overwritten.

It is set in the file only. The interface has no control for it, and
`arrowloop sync` has no flag for it.

## Upper and lower case

Whether a job matches names case-insensitively is read from its two backends:
if either cannot tell `Bild.jpg` from `bild.jpg`, the job folds case on both
ends. [How it decides](decisions.md#when-two-names-are-one-file) explains why it
has to be one answer for the whole job.

A backend can be wrong about itself. A Windows share mounted on Linux reports
itself case-sensitive and is not, and the pair then grows by one file per run.
`"foldCase": true` makes the job treat names that differ only in case as one
file, and `false` as two, whatever the backends say. Leaving it out asks the
backends. The job form does not show it, so it is set in the file.

## Comparing files

A job copies a file again once it has changed, and `compareBy` says what tells
it so. The job form calls it **Compare files**.

- `auto`, **Automatic**, goes by the checksum. Where a side keeps none, it goes
  by the size and the modification time, within `modWindow`.
- `size`, **Size only**, goes by the size. An edit that keeps the size goes
  unnoticed.
- `content`, **Content only**, goes by the checksum, and where a side keeps none
  it reads the file whole on every run. It misses nothing and takes the longest,
  above all with a cloud, which has to send each file for that.
- `name`, **Name only**, leaves a file alone once both sides have it, whatever
  is in it. New files and deletions still travel, edits do not. A **Move** job
  takes a file off the source only if the destination holds the same content.

Leave it at `auto` unless the same files are copied on every run although nobody
touched them. Some storage makes up the modification times it reports, the time
of the listing for example, and then every file looks changed. `size`,
`content` and `name` pay no attention to the times such a side reports.

`newerWins` and `minAgeDays` still go by the times, whichever way you pick. With
a side that reports the current time, `newerWins` always takes that side's
version, and `minAgeDays` never lets a file leave it.

## Watching

`"watch": true` starts a run when a local side changes, instead of waiting for
the next tick. The reason is not latency: a schedule has to list both sides in
full on every tick, which on a large tree or over a network is most of what a
run costs, and watching lets the engine sit still until there is a reason not
to.

It never replaces the schedule, and a watching job without one is refused. Only
a local side can be watched, most remote backends have no way to tell anyone
anything, and a watcher that missed an event has no way to know it did. The
schedule is what eventually notices what the watcher did not.

In the interface, real time is one of the schedules rather than a switch beside
them. Picking **Real time** in the schedule strip sets `"watch": true` and writes
a backstop as well: an hourly schedule, shown beside it and open to change.

Events are collected over a settle window, `watchSettle`, because copying a
folder in produces one event per file and the interesting fact is that something
changed. On Linux and macOS a new folder is watched as it appears, since the
kernel reports on a directory's own entries rather than its whole subtree; on
Windows one watch covers each side's whole tree. The tool's own trash and every
excluded path are ignored, and a job's watcher is muted while the job runs and
for five seconds after, or the engine would spend its life answering its own
writes. A change made while it is muted may still be somebody's, so the job runs
once more when the mute ends. What that run writes starts no further run.

A side whose folder is not there, because its drive is unplugged or the folder
has not been made yet, is left out and the other side is watched meanwhile. The
engine looks again every minute and starts watching the folder once it turns
up, and the same happens to a folder that goes away while watched. The log says
once that a folder is missing and once that it is watched. A watcher that will
not start for any other reason is tried again after a minute, then after twice
as long each time, up to an hour.

On Windows a watch is an open handle on the side's folder, and Windows will not
remove a drive while a handle on it is open. When it asks whether the drive may
go, as **Safely Remove Hardware** does, the engine closes the watch on every
folder on that drive. If the removal is called off, those folders are watched
again at once. Once the drive is plugged back in, the look every minute finds
them and watches them again. While a folder is watched, no folder above it can
be renamed or moved, and Explorer says it is open in another program. To rename
one, switch watching off for that job first by picking a schedule other than
**Real time**, or close ArrowLoop.

## Running at start

`"runAtStart": true` runs the job once as soon as the program starts, before its
schedule is next due.

It exists because of what a schedule cannot say. A machine that was off
overnight missed every turn a daily job had, and the job's next run is tomorrow:
the two sides stay apart for a whole day for no reason other than the clock.
This is also the setting that makes autostart worth switching on, since a
program that starts with the session and then sits there until 03:00 has not
helped anybody who has just turned their computer on.

Three things it does not do. It fires **once per program start**
and never on a configuration reload, so saving one job in the interface does not
set every job in the file running. A `disabled` job does not run, because
disabled has to mean disabled everywhere. And the runs go one after another in
file order rather than all at once, for the same reason ordinary runs are
serialised: they share one uplink and one disk, and a start-up burst is where
that matters most.

### Only when it is due

`"runAtStart": "due"` runs the job at start only if it is due, decided the way
[`run-due`](cli.md#run-due) decides it. A job whose turn came round while the
machine was off runs, and so does a job that has never run. A job that ran this
morning and is next due tonight waits for tonight. A job that failed waits until
its next try is due, and a job without a schedule never runs at start.

This is the one to pick when there are many long jobs on different schedules.
With `true` every one of them runs at each start, one after another, which can
take hours and gets a cloud provider to slow you down. With `"due"` a start only
catches up what the machine missed while it was off.

In the job window both are under **At program start**: **Off**, **Always**
(`true`) and **When due** (`"due"`).

The phone app has no such choice. It wakes every fifteen minutes and whenever
it is opened, and each time it runs whatever is due, so it catches up on its
own. A job that brings `runAtStart` from another machine keeps it when it is
edited on the phone.

## One job after another

```json
{
  "jobs": [
    { "id": "ssd", "name": "SSD to HDD", "left": "/mnt/ssd", "right": "/mnt/hdd", "state": "state/ssd.db", "schedule": "0 2 * * *", "then": "cloud" },
    { "id": "cloud", "name": "HDD to cloud", "left": "/mnt/hdd", "right": "b2:backup", "state": "state/cloud.db" }
  ]
}
```

`then` names the job that starts once a run of this one ends well, by its id
or its name. The job window keeps the id, so renaming the next job does not
break the chain. Here the files go from the SSD to the HDD at two in the
morning, and only once that run has finished without a failure do they go on to
the cloud. The second job needs no schedule of its own.

A run that fails, is stopped, or loses the network on the way ends the chain
there, and the failure is reported as usual. So does a next job that is paused
or no longer there, with a line in the log. A next job that is running already
runs once more when it ends. A job that comes back to itself, on its own or
through others, is refused when the file is read, since that chain would never
stop.

On the phone a wake-up runs the whole chain before the phone goes back to
sleep. In the job window the setting is **Then start**, under **Timing**.

## Groups

```json
{
  "groups": [{ "id": "backup", "name": "Backup", "color": "teal" }],
  "jobs": [
    { "name": "SSD to HDD", "group": "backup", "left": "/mnt/ssd", "right": "/mnt/hdd", "state": "state/ssd.db" },
    { "name": "HDD to cloud", "group": "backup", "left": "/mnt/hdd", "right": "b2:backup", "state": "state/cloud.db" }
  ]
}
```

A group gathers jobs in a card of its own on the jobs page, and under one
heading on the phone. The jobs without a group come first, then each group
with its jobs in the order you gave them. Hold the mouse button or a finger
on a job until it lifts, then carry it into a group's card to put it in that
group, or above the groups' cards to take it out. On the phone, drag it below
a heading or onto it. A folded group opens when a job rests on it for a
moment. A group's card or heading moves the same way and takes its jobs
along. **Move up** and **Move
down** in the menus, and Alt with an arrow key, do the same from the keyboard.
**New group** is in the More menu beside **Add a job** and in the group field
of the job window, and a group's menu changes its name and colour or
deletes it. Deleting a group leaves its jobs, which then stand without one.
The arrow at the start of a group's card folds it away, and each browser remembers
what it folded.

**Run group** runs the group's jobs one after another and stops at the first
run that does not end well. A paused job is passed over, and a job that is
already running is waited for and then run in its turn. Pressing it again
while the group is still going does nothing. Beside it the group
says how many of its jobs last ran well, and shows a failure in its colour.

`color` takes one of `red`, `orange`, `sunflower`, `green`, `teal`, `blue`,
`purple` and `magenta`, the same colours the list gives its rows, so a chosen
one works in light and dark and in every colour mode. A colour mixed in the
picker beside them is written as `#rrggbb` and stays the same in every mode.
A job can have one of
its own, set beside its name and group in the job window, and a job without
one takes its group's. A group has no schedule of its own: give the first job one and
start the others with [Then start](#one-job-after-another).

## A job never overlaps itself

A job set to run every fifteen minutes that takes twenty lets the next turn go
by, with a line in the log saying so. Queueing instead would let a job that is
merely too slow build an unbounded backlog of itself. Jobs run one at a time by
default (`parallelJobs`), because two of them share one uplink and one disk.

## After a failure

```json
"retry": { "attempts": 3, "wait": "5m" }
```

A scheduled job that fails stays due until it succeeds, and `retry` limits how
hard it tries. It gets `attempts` further tries, three by default. The first
waits for `wait`, five minutes by default, and each one after that waits twice
as long as the one before, up to six hours. With the defaults the tries wait
five, ten and twenty minutes, so a nightly job still has the night to finish in.
After the last one the job runs once at each scheduled time, and a success
starts the count again. `0` attempts means no further tries, and a wait that
cannot be read counts as five minutes.

It is one setting for the whole file rather than per job, because how patient
to be after a failure depends on the machine, not on a folder pair. In the
interface it sits on the **Sync** tile under **Settings**, in **Retries**,
with the wait in minutes.

On a computer or in a container the scheduler looks once a minute for a failed
job whose wait is over. On Android the same rule decides what runs when the app
wakes the engine, and without the limit a failed job would run at every
wake-up, spending a night's battery on a remote that is still down.

A phone run that cannot reach its server, such as a NAS at home while the
phone is on mobile data, sends no notification and stays owed. Once the job
has missed its turn by more than **Overdue after** under Anomalies, two days by
default, the phone tells you once that the job cannot reach its server, with
the time of its last sync. After the next run that works, the count starts
again.

## Anomalies

```json
"anomalies": { "off": false, "failingAfter": 3, "overdueDays": 2, "unusual": true, "notifyNotes": false }
```

A run a brake refuses holds its job until somebody answers it; see
[A refused run holds the job](safety.md#a-refused-run-holds-the-job). The brakes
themselves are set per job, with `brakePercent`, `changePercent`, `brakeFloor`
and `emptyGuard`, because what is implausible depends on the folder: a download
folder is emptied on purpose, a photo archive is not. In the interface they are
in the job's settings, under **Safety brakes** on the **Deleted files** tab.

`anomalies` sets the notes that hold nothing. `failingAfter` is how many
failed runs in a row make one, and `overdueDays` how many days late a scheduled
run may be. The days count from the scheduled run that was missed, not from the
last run, so a job that runs once a week is overdue only when its weekly run is
that many days late. `0` switches either off. `unusual` says whether a run far
outside what its job usually does makes a note, which it does unless set to
`false`; see [Unusual runs](safety.md#unusual-runs). `"off": true` switches
all three off together with the Anomalies page. The brakes keep holding then, since they
are set on their own; a held job is answered from its own status, and so are
deletions waiting to be confirmed. `notifyHeld` and `notifyNotes`
say whether a held job and a note are sent where runs report to; a held job is
by default and a note is not. The desktop app also shows them as a notification
of the system. On Windows and macOS it plays ArrowLoop's own sound, which keeps
quiet while Windows does not disturb; on Linux it asks for the warning sound of
the desktop's sound theme.

The findings are kept in `anomalies.json` beside the configuration, a closed
one for thirty days. In the interface they have a page of their own.

## Commands before and after a run

```json
{
  "name": "database",
  "left": "/srv/dump",
  "right": "b2:backup/dump",
  "state": "state/database.db",
  "before": "pg_dump -U app app > /srv/dump/app.sql",
  "after": "/usr/local/bin/report-backup.sh"
}
```

`before` runs before the two sides are compared. It is the place to write a
database dump, stop a service that holds files open, or mount a drive. If it
exits with anything other than zero, the run does not start, and the run record
carries the last lines the command printed, since that is usually where a
script says why it gave up.

`after` runs once the run is over, whether it went well or not, so it can
restart what `before` stopped. It learns how the run went from its environment:

| Variable | What it holds |
|---|---|
| `ARROWLOOP_JOB` | The job's name. Also set for `before`. |
| `ARROWLOOP_LEFT`, `ARROWLOOP_RIGHT` | The two sides as written in the file. Also set for `before`. |
| `ARROWLOOP_RESULT` | `ok`, `failed`, or `stopped` for a run stopped by hand, by Pause or by ArrowLoop quitting. |
| `ARROWLOOP_ERROR` | Why the run failed, empty otherwise. |
| `ARROWLOOP_COPIED`, `ARROWLOOP_MOVED`, `ARROWLOOP_DELETED` | How many files the run copied, moved and deleted. |
| `ARROWLOOP_CONFLICTS`, `ARROWLOOP_SKIPPED` | How many files were in conflict and how many were left for later. |

A command that exits with an error after a successful run marks the run failed,
so a notification goes out for it. The commands run through `sh -c`, or
`cmd /C` on Windows, in the program's working directory. A command may span
several lines, which run one after the other, and the exit code is that of the
last line. On Windows such a command runs as a batch file, so it follows the
rules of a `.cmd` file. A `for` variable is written `%%i` there and `%i` in a
command of one line. Each may take fifteen
minutes; after that it is stopped, because a hanging command would hold its
job's place and every job queued behind it. A command that is stopped, at that
limit or because the run was stopped, takes every program it started with it.
A program that a command which finished cleanly left running in the background,
such as an SSH tunnel, keeps running.

!!! warning "Only the file can set them"
    Anybody who can reach the interface could otherwise run anything on this
    machine, with the rights of the process. So the interface shows the
    commands but cannot set or change them: every save from the interface puts
    back what the file on disk says for a job of the same name. A job created or
    renamed in the interface starts without commands. The interface and the file
    agree on everything else.

    Three target options can start a program as well: `ssh` on SFTP,
    `bearer_token_command` on WebDAV, and `shared_credentials_file` on S3,
    whose file may name one. The same rule holds for them.
    ArrowLoop uses such an option only if a target in `rclone.conf` or an
    `RCLONE_` environment variable sets it. It refuses one that comes from the
    interface or stands in a job's side, and leaves it out when you restore a
    backup.

    A job may read ArrowLoop's own files, so a backup of the whole appdata
    folder works, but it cannot change them. ArrowLoop refuses every write to
    the folder of `arrowloop.json` and to `rclone.conf`, reports each such file
    as left out and carries on with the rest. It recognises them under a second
    path as well, such as `/mnt/user` next to `/mnt/cache` on Unraid. A `cache`
    target does not open if its `db_path` or `chunk_path` would touch them. Keep
    `arrowloop.json` in a folder without data your jobs write to. If it lies in
    your home folder or at the top of a drive, only the two files themselves are
    protected.

## Through a VPN

```json
{
  "name": "nas-at-home",
  "left": "/data/photos",
  "right": "nas:photos",
  "state": "state/nas-at-home.db",
  "vpn": "custom"
}
```

ArrowLoop carries WireGuard tunnels of its own. They run inside the program,
so they need no WireGuard on the machine, no admin rights and no extra
capability in a container. You set them up under **Settings**,
**Integrations**, **VPN**: pick your provider from the tiles and enter what it
asks for, or choose **WireGuard** and paste or upload the `.conf` file of a
server you run, such as a router or a NAS at home. There can be several, such
as two servers of your own or one provider at two locations, and each job
chooses one under **Connection** in its settings, or **No VPN**.

`vpn` holds the id of that VPN: the provider's, such as `mullvad` or `custom`
for a WireGuard server of your own, with `-2`, `-3` and so on after it for a
second and third of one provider. A file from before there could be several
says `true`, which ArrowLoop reads as the VPN that was in use then and writes
back with its id.

A job with `vpn` set brings its tunnel up when its run starts. Jobs on the same
VPN that run at the same time share one tunnel, and the last of them to finish
takes it down, so a tunnel is only up while such a job runs. A job only ever
goes through its own VPN, and everything else of ArrowLoop, including the jobs
without `vpn`, keeps to the machine's own connection. A job whose VPN was
removed fails until it gets another or **No VPN**.

Every connection of such a run goes to a proxy on `127.0.0.1` that dials only
into the tunnel, names included: they resolve through the name servers of the
WireGuard configuration. A run whose tunnel does not come up within 45 seconds
fails with the reason, and nothing is synced over the machine's own
connection. A tunnel that drops in the middle of a run holds its connections
for 30 seconds while WireGuard gets it back, and then they fail.

Precheck, Verify, the trash of a side and the conflict list of such a job go
through the tunnel too, since they read the same sides.

| Target | Through the VPN |
|---|---|
| WebDAV (Nextcloud, ownCloud, OpenCloud), S3, SFTP, FTP, Google Drive, OneDrive, Dropbox, pCloud, Box, B2, MEGA and the other cloud services | yes |
| A folder on this machine | it makes no connection of its own |
| SMB, Swift, Azure Blob and Files, Proton Drive, Storj, HDFS, 1Fichier, ImageKit, filen | no: these keep connections the tunnel cannot carry |
| crypt, compress, chunker, hasher, union, combine and alias on top of another target | no, for now |
| An SFTP target with its own `ssh` command or SOCKS proxy, an FTP target with a SOCKS proxy, IDrive e2, SharePoint | no |

A job whose side cannot go through the VPN is refused at the start of every
run with the side it is about. Nothing is sent.

The VPNs and their logins are kept in `vpn.json` beside the configuration, each login encrypted with
the install's key (see
[What the password encrypts](installing.md#what-the-password-encrypts)),
and they never come back to the interface. The file is not part of `arrowloop.json`, so a settings backup does
not carry a VPN login.

The phone has the same VPN. It runs inside ArrowLoop and needs no root, so
Android's own VPN slot stays free, and only the job's connections go through it.

### Wifi without VPN

On the phone a VPN can let its jobs connect directly on wifi networks you
trust, such as the one at home. The shield button in its row opens **Wifi
without VPN**, where you type a name or tap **Add the current wifi**. A run on
one of those networks connects directly. Anywhere else, on mobile data, and
whenever the phone cannot tell which wifi it is on, it goes through the VPN as
before.

Android names the wifi only to an app with location access while the location
is on. ArrowLoop asks for it when you add the first network, and timed runs
while the app is closed need location all the time. Without it the page says
so, and every run goes through the VPN. Names count exactly, capitals
included, so **Add the current wifi** is the safest way to enter one.

Before a run goes direct, the engine checks that its own traffic leaves from an
address the phone reported for that wifi. A report from before the phone left
home therefore cannot let a run out without its VPN. The list is kept with the
VPN in `vpn.json`. A server, a container or the desktop app cannot tell the
wifi, so their runs always go through the VPN.

!!! tip "Before this, a command did it"
    Bringing `wg-quick` up in `before` and down in `after` works on a machine
    where ArrowLoop may change the network, and it moves the whole machine onto
    the tunnel. The built-in VPN needs neither and carries only the job.

## Every run is written down

The run log keeps successes as well as failures. A crash is loud; the failure
worth guarding against is a job that has been failing quietly since Tuesday
because a path changed. That is also why `arrowloop jobs` shows when each job
last succeeded rather than when it last ran; see
[the command line](cli.md#jobs).

A machine nobody looks at keeps writing records, and a watching job writes one
per change, so the program trims the log as it starts and then once a day,
counted from the last trim, so neither a restart nor a saved setting puts it
off. A record is kept for ninety days unless `historyKeep` says otherwise, as a
duration in hours such as `"720h"` for thirty days, since there is no unit for
days. `"0"` keeps every record. A value that cannot be read counts as ninety
days, so a typo never switches trimming off. Each job keeps its newest run
however old it is, along with its newest success and its newest stopped run,
since its schedule is worked out from them. When a trim leaves a quarter of the
file empty, the file is rewritten to give that room back to the disk.
`arrowloop daemon` keeps records as long as its `-keep-history` flag says, if
it is given one.

## Whole file

| Field | Default | What it does |
|---|---|---|
| `bwlimit` | none | rclone syntax, `1M` or a timetable like `08:00,512k 19:00,off`. |
| `parallelJobs` | `1` | How many jobs may run at once. |
| `pauseAutomatic` | `false` | Holds every automatic run: schedules, watching, retries, catch-up runs, runs at start and requests from other apps. A run already going finishes, a job started by hand still runs, and each job keeps its own pause. |
| `history` | beside the file | Where run records go. A change takes effect the next time the program starts. |
| `historyKeep` | ninety days | How long a run record is kept, such as `"720h"`. `"0"` keeps every record; see [Every run is written down](#every-run-is-written-down). |
| `notify.channels` | none | Where messages go, one entry per channel: Discord, Slack, ntfy, Gotify, Matrix, mail, Apprise, Shoutrrr, a webhook of your own or Healthchecks.io; see [Notifications](#notifications). |
| `retry.attempts` | `3` | How many further tries a failed scheduled run gets before the job waits for its next scheduled time. `0` means none; see [After a failure](#after-a-failure). |
| `retry.wait` | `5m` | How long to wait before the first further try. Each try after that waits twice as long, up to six hours. |
| `anomalies.failingAfter` | `3` | How many failed runs in a row make a note. `0` means never; see [Anomalies](#anomalies). |
| `anomalies.off` | `false` | Switch the notes and the Anomalies page off. The brakes keep holding. |
| `anomalies.unusual` | `true` | Note a run far outside what its job usually does; see [Unusual runs](safety.md#unusual-runs). |
| `anomalies.overdueDays` | `2` | How many days late a scheduled run may be, counted from the run that was missed, before it makes a note. `0` means never. |
| `anomalies.notifyHeld` | `true` | Report a job a brake holds where runs report to. |
| `anomalies.notifyNotes` | `false` | Report the notes there as well. |
| `excludeSets` | none | Named lists of patterns that jobs include or exclude; see [Shared lists](#shared-lists). |
| `keepJobOrder` | `false` | List the jobs in the order they stand in `jobs` rather than by name. The interface sets it the first time a job is moved, and a new job goes to the end. |
| `autoBackup.off` | `false` | Switch the automatic backups off; see [Automatic backups](#automatic-backups). |
| `autoBackup.everyDays` | `1` | How many days pass between two automatic backups, up to 365. |
| `autoBackup.at` | `03:00` | The time of day an automatic backup is due, as `HH:MM` on the engine's clock. |
| `autoBackup.keep` | `7` | How many automatic backups stay in the folder, up to 1000. |
| `autoBackup.folder` | `backups` beside the file | Where the automatic backups go. A relative path is relative to the file. |

!!! note "The bandwidth limit is not per job"
    rclone's token bucket is process-wide, so a per-job limit would be a promise
    the mechanism underneath cannot keep. Two jobs on one machine share one
    uplink either way.

    The limit is checked when the file is read, like everything else, and a
    limit saved on the **General** tile applies to the running process at
    once. Everything else is per job, and each job gets its own copy of rclone's
    settings, so a job asking for eight transfers does not change what another
    job is doing.

    A program that shapes the traffic itself can change the limit of the
    running process with `POST /api/bwlimit` and a body such as
    `{"rate":"1M:512k"}`, upload before download, sent with an API token for
    everything. That limit is not saved: it lasts until ArrowLoop restarts or
    the limit in the settings changes, and a timetable there moves it on at its
    next slot. A body of `{}` only reads the limit in force. The answer is the
    one from rclone's
    [core/bwlimit](https://rclone.org/rc/#core-bwlimit), with the limits in
    bytes per second and `-1` for none.

## Notifications

```json
"notify": {
  "channels": [
    { "id": "phone", "kind": "ntfy", "name": "Phone", "enabled": true, "on": "failure",
      "ntfy": { "url": "https://ntfy.sh/my-arrowloop-topic" } },
    { "id": "room", "kind": "matrix", "enabled": true, "on": "failure",
      "matrix": { "homeserver": "https://matrix.example.org", "room": "!abc:example.org", "token": "syt_..." } },
    { "id": "mail", "kind": "smtp", "enabled": true, "on": "always",
      "smtp": { "host": "mail.example.org", "port": 587, "tls": "starttls", "username": "arrowloop", "password": "...",
                "from": "arrowloop@example.org", "to": "me@example.org, backup@example.org" } },
    { "id": "checks", "kind": "healthchecks", "enabled": true,
      "healthchecks": { "url": "https://hc-ping.com/<uuid>", "byKey": { "photos": "https://hc-ping.com/<another uuid>" } } }
  ]
}
```

`channels` is a list, so there can be as many as you like, two Discord
channels or a mail for every run beside an ntfy push for the failures. Each
entry has an `id` of its own, a `kind`, an optional `name` the card and the log
show, an `enabled` switch that turns it off and keeps what it holds, and the
block of its service under the same name as `kind`.

`on` says what a channel gets: `never`, `failure` or `always`. The default is
`failure`, because a tool that announces every successful sync teaches you to
ignore it, and then the one message that mattered is ignored with the rest. A
failed run counts as a failure. A job a brake holds counts as one too and is
reported unless `anomalies.notifyHeld` is `false`. The notes about a job that
keeps failing, a job that is overdue and an unusual run go out as a warning,
which a channel set to `failure` carries, when `anomalies.notifyNotes` is
`true`.

| `kind` | Block | What it sends |
|---|---|---|
| `discord` | `discord.url` | An embed in the channel the webhook address belongs to, coloured by how good or bad the news is. |
| `slack` | `slack.url` | A `text` to an incoming webhook. |
| `ntfy` | `ntfy.url`, `ntfy.token` | The message to the topic's address with a title, `high` priority for a failure and `urgent` for a brake against bulk overwrites. The token is only needed for a topic that asks for one. |
| `gotify` | `gotify.url`, `gotify.token`, `gotify.priorityFailure`, `gotify.prioritySuccess` | A message to the server, priority 8 for bad news and 5 otherwise unless set. The token can also sit in the address as `?token=`. |
| `matrix` | `matrix.homeserver`, `matrix.room`, `matrix.token` | A message in the room, posted as the account the token belongs to. The account has to be in the room, and the room can be given as an `#alias`. |
| `smtp` | `smtp.host`, `smtp.port`, `smtp.tls`, `smtp.username`, `smtp.password`, `smtp.from`, `smtp.to` | A plain-text mail. `tls` is `starttls` (the default, port 587), `tls` for a connection encrypted from the start (port 465) or `none`. Under `starttls` a server that does not offer STARTTLS is refused rather than sent the password in clear. `to` takes several addresses separated by commas or semicolons, and ArrowLoop logs in only when `username` is set. |
| `apprise` | `apprise.url`, `apprise.tags`, `apprise.urls` | A POST to an [Apprise API](https://github.com/caronc/apprise-api) server you run. With a key in `url`, it goes to whatever that key is set up for, and `tags` limits a shared key to some of its targets. With `urls`, such as `tgram://...` or `pover://...`, `url` is the server's `/notify` without a key, and Telegram, Pushover and the other services Apprise knows work without a key on the server. |
| `shoutrrr` | `shoutrrr.urls` | A message through [Shoutrrr](https://github.com/nicholas-fedor/shoutrrr), which reaches Telegram, Pushover, Teams and over twenty other services from ArrowLoop itself, with no server of its own. `urls` takes one address per service, such as `telegram://token@telegram?chats=@channel` or `pushover://shoutrrr:token@userkey`. The card takes them in one field, separated by spaces. |
| `webhook` | `webhook.url`, `webhook.method`, `webhook.headers`, `webhook.body` | A request of your own: `POST` (the default), `PUT` or `GET`, with the headers and the body as written. `%%title%%`, `%%body%%`, `%%ok%%`, `%%event%%`, `%%severity%%`, `%%time%%` and `%%link%%` are filled in, escaped for where they stand. A new webhook on the card starts with `{"subject":"%%title%%","body":"%%body%%","ok":%%ok%%}`. |
| `healthchecks` | `healthchecks.url`, `healthchecks.byKey` | A ping to `<url>/start` when a run begins, then `<url>` when it succeeds or `<url>/fail` when it does not, with the run's summary as the body. `byKey` gives a job its own check, by job name; every other job pings `url`. `on` counts only as `never`, which keeps the check quiet. Any server that speaks the same protocol works. |

A job held by a brake has not synced, so its check gets `/fail`, and so does a
run whose drive went missing after the start was pinged. A drive that is
missing before anything starts is no run, and the check hears nothing; it goes
late on its own schedule if that keeps happening. A check under `byKey` follows
the name, so a renamed job pings the shared check until its entry is renamed
too.

Every attempt is limited to fifteen seconds (`timeoutSeconds`, up to 60), and a
message a second try could still deliver, after a refused connection, a
timeout, a 429 or a 5xx, is tried three times (`attempts`, up to 5) with a
pause in between. Shoutrrr does not say which of its failures another try could fix, so every address of a Shoutrrr channel that failed is tried again, and only that one, so the others do not get the message twice. The channels are sent to at the same time, and a failure at
one does not stop the others. A message that cannot be delivered is written to
the log and changes nothing about the run. The log names the channel and says
what went wrong, but never the address or a token. A password written into an
address in a run's error, such as `sftp://user:secret@host`, is replaced by
`***` before the message leaves. A channel switched on but missing something,
such as an address, sends nothing, and the log says so when the settings are
loaded.

Every token and password, every header value and every address that is its own
key (a webhook, Discord, Slack, ntfy, Gotify, an Apprise key or its `urls`,
every Shoutrrr address, every Healthchecks check) stay on the server. The Notifications card on
**Safety net** shows them as **Saved** with **Change**; the settings API and the
bug report hand out `********` in their place, and saving the page back keeps
what is stored. A token or password is put back only beside the server it was
saved for, so whoever changes the address has to type it again. Every channel
on the card has **Send a test**, which sends through that channel as the card
shows it, saved or not, ignoring `on` and the channel's switch, and says why
when it fails. The phone reports runs through Android's own notifications and
sends through none of these channels.

A file from before the channel list holds one block per service under `notify`
(`webhook` with `webhookFormat`, `matrix`, `smtp`, `apprise`, `healthchecks`
with `jobs`, and `on` or `onSuccess`). ArrowLoop reads it into channels when it
starts, keeps everything that was set up, and writes `channels` into the file.
The older keys stay beside it, so going back to an older version loses nothing;
a later version removes them. A backup in the older shape is restored the same
way.

!!! note "No Unraid notifications"
    Unraid's own notifications come from its notify script, a PHP script that
    reads the host's configuration and runs the host's mail and agent setup. A
    container cannot run it. Writing notification files into the host's
    `/tmp/notifications` through a mount would skip the agents and the mail
    Unraid is set up for, and the Unraid API needs an API key, which is a
    credential for the host. Apprise, Shoutrrr or ntfy reach the same phone
    without either.

## Status for dashboards

A dashboard such as Homepage or Homarr reads how ArrowLoop is doing from
`/api/fortress/v1/status` and what its runs did from `/api/fortress/v1/log`,
the same two addresses every app of the family answers on. Once a password is
set, both need an API token that reads the status and log, made under
**Settings**, **Security**, **API tokens** and sent as
`Authorization: Bearer <token>`. Such a token opens these two addresses and
nothing else. It is shown once when it is made; ArrowLoop keeps only a
fingerprint of it in `signin.json`. Read tokens from older versions keep
working as tokens of this kind. Without a password the whole interface is
open, these two addresses with it.

The status names the jobs that need you (a job a brake holds, the notes, a last
run that failed or left files for later), the runs in progress with how far
they got, and when each scheduled job runs next. A run of a mirror or a move
job says that a restart should wait for it. The log has one entry per stored
run, oldest first, and pages with `?after=<cursor>&limit=<n>`. Both answer in
the language `lang` or the `Accept-Language` header asks for.

## The settings tiles

The settings at the top of the file have a place in the interface as well as in
the file, each on a tile under **Settings**. The bandwidth limit, how many jobs
may run at once and where the run log lives are on **General**. What happens
after a failure and the shared lists are on **Sync**, the anomaly notes and who
gets told on **Safety net**. How long a run is kept, `historyKeep`, is on
**General** in days.

Every job carries its own values. A new job starts from the values the engine
uses for a setting a job leaves out: both ways, no schedule, a quiet period of
5 seconds, a modification window of 2 seconds and 4 transfers. The brakes are
the exception: a new job has them off.

A file from a version that still had a `defaults` block is converted when it is
read: each value in the block is written into every job that leaves it unset,
so every job runs as before, and the block is removed. The file as it was goes
into the [automatic backups](#automatic-backups) first.

## Backup and restore

**Settings backup**, on the **General** tile under **Settings**, has two
buttons. **Export settings** saves every job, every setting and every target to
a single JSON file, and **Import settings** reads one back, so a new machine is one restore
away. The phone's card has the same pair as **Export** and **Import**. It writes to
Downloads unless another folder is typed or chosen with **Choose a folder**, and
**Choose a file to import** opens Android's own file picker, which also reaches
the files in a cloud app.

While a [password](installing.md#a-password-for-the-interface) is set, the whole
file is encrypted with [age](https://age-encryption.org) and holds the targets
with their passwords and keys too. Importing it asks for the password that was
set when the file was made, and a wrong one changes nothing. Changing the
password later does not change files you already have.

Without a password the file holds the jobs and settings in plain text and
leaves the targets out, since `rclone.conf` obscures some of their passwords
and encrypts none. The notification secrets are in it, so keep such a file
where only you reach it.

A file from an older version imports as before, with the password it was made
with if it has one. Such a file also carries the key of the old install. ArrowLoop puts it
into `app.key.restored`, and the next start takes it over if nothing here was
made with the key in use yet, so a pairing, a VPN login or a sign-in copied over
from the old install opens again. Otherwise the file stays for whoever needs it.

The targets from the file go back into `rclone.conf` right away. Each one
replaces a target of the same name whole, and a target the file does not name
stays as it is.

Importing replaces everything and asks first, with the file's name in the
question, because the one thing nobody can do afterwards is get the old setup
back. The imported file is checked like every other write, so a file the
program would refuse leaves the old setup in place. Like every save from the
interface, it keeps the `before` and `after` commands the file on disk has for a
job of the same name and gives every other job none. The password, two-factor
authentication, the passkeys and the API tokens live in `signin.json` and are
not part of the backup.

### Automatic backups

**Automatic backups**, the card below, keeps copies of `arrowloop.json` without
anybody having to think of it. It is on from the start: every night at 03:00
the engine looks at the file and, if it changed since the newest copy, writes a
new one into the `backups` folder beside it, named after the moment it was
made, such as `arrowloop-auto-20261107-031500.json`. A file that has not
changed is not copied again, so the copies reach back as far as the edits do.
Right before an import replaces everything, or one from FolderSync or
luckyBackup adds to it, the engine keeps the setup as it was the same way,
whatever the day's copy did. If that copy fails, the import still goes ahead
and the card shows the failure.

**Days between backups**, **Time of day**, **Backups to keep** and **Backup
folder** set how often, when, how many and where. **Choose a folder** beside the
folder opens the folder picker on the machine the engine runs on. The days are counted on the
calendar and the time is read off the clock of the machine the engine runs on,
the same way the jobs' schedules read it, so a backup stays at its time when
the clocks change for summer. A computer or phone that is off or asleep at that
time makes the backup as soon as it is back, once, and the next one comes at
the usual time again. Once there are more copies than you keep, the oldest
goes. Only files named like the engine's own copies are ever removed, so an
export you save in the same folder stays. A folder the engine cannot write to is
refused when you enter it, and a backup that fails later is shown on the card
and tried again an hour after.

With a password set, each copy is encrypted like the file **Export settings**
saves and holds the targets too. ArrowLoop keeps only what it needs to lock the
copies, so it can't open them itself: to put one back, choose it with **Import
settings** and enter the password that was set when it was made. When you set
your first password, ArrowLoop encrypts the copies already in the folder as
well.

Without a password a copy is the file byte for byte and leaves the targets out.
It carries the notification secrets and is written readable by the account
running ArrowLoop alone. On a phone, a folder in Download or Documents can be
read by other apps with access to all files.

The password itself, the sign-in and the install's key are in no copy.
**Latest backup** shows when the newest one was made. The phone app has the same
card under **Settings**. On the phone the copies stay inside the app unless you
choose a folder in Download or Documents, which needs access to all files.

### Moving over from FolderSync or luckyBackup

The same **Import settings** button takes two files from other programs and
tells them apart by what is in them:

- **FolderSync**: the zip that **Backup database** under Settings writes into
  FolderSync's backup folder, named like `2026-11-29_23-57 - foldersync.db.zip`,
  or the `foldersync.db` inside it. Every edition of FolderSync can make it.
  Leave the password empty when you make the backup: one with a password is
  encrypted, and ArrowLoop asks for a new one without. The JSON file that
  **Export configuration** under Settings › Advanced writes, which FolderSync's
  documentation lists for the Business edition, works too.
- **luckyBackup**: a `.profile` file from `~/.luckyBackup/profiles/`. A profile
  from before luckyBackup 0.4.2 is binary; open it in a newer luckyBackup and
  save it once.

Nothing is replaced. Before anything is saved, a window lists the jobs and
targets that would be added, what still has to be filled in, and every setting
that stays behind because ArrowLoop has nothing like it, quoted as the file
spells it so it can be found there. A name that is already taken gets a number.

| From | Becomes |
|---|---|
| FolderSync folder pair, luckyBackup task | a job; one-way or two-way as before |
| FolderSync account | a target: SFTP, FTP, SMB, WebDAV (Nextcloud, ownCloud), S3, Dropbox, Google Drive, OneDrive, pCloud, Box, Yandex, HiDrive, Koofr, MEGA, Proton Drive, Google Cloud Storage; the phone's own storage stays a folder |
| luckyBackup SSH destination or source | an SFTP target with the host, user, port and key file |
| FolderSync sync interval, or a schedule in standard cron | the job's schedule |
| FolderSync instant sync, folder monitoring | watching, with an hourly schedule behind it |
| FolderSync "delete after sync", move mode | mode `move` |
| FolderSync deletions on a one-way pair, luckyBackup "delete files on the destination" | mode `mirror` |
| FolderSync "overwrite oldest" on a conflict | `newerWins` |
| FolderSync name and folder filters, luckyBackup excludes and its exclude check boxes | `exclude` patterns, or `include` patterns for a FolderSync include filter |
| luckyBackup snapshots | `keepVersions`, one fewer than the snapshots |

No password, key passphrase, secret key or token is carried over, even where
the file holds one. Each target that needs one is named in the window, and is
filled in or signed in again on **Targets**. Every imported job arrives paused,
since its folders come from another machine; look over each one and resume it.
luckyBackup keeps its schedule in cron, outside the profile, so its jobs arrive
without one and run only when asked until they are given one.

What stays behind includes FolderSync's webhooks, notifications, network and
charging conditions, time-stamped backup folders, include filters and filters
by size, age or regular expression, and luckyBackup's commands before and after
a task, include lists, extra rsync options and rsync daemon modules. The
commands stay behind because ArrowLoop runs a command only when it is written
into `arrowloop.json` by hand.

## Services that sign in through a browser

Every backend rclone ships is compiled in. The services that only sign in
through a browser, such as OneDrive, Google Drive and Dropbox, take a token made
once with `rclone authorize`, because the engine often runs on a machine that
has no browser to open.

Run `rclone authorize "<backend>"` on a computer that has a browser. It opens
the provider's sign-in page and prints a token when you are done; paste that
whole line into the token field when you add the service with **Connect
storage and clouds** on **Targets**. The
client id and secret below it are optional and only matter if you registered
your own application with the provider.
