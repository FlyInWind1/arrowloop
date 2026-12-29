# Safety

What ArrowLoop does to keep your files, and what you can switch on to make it more careful.

## What protects your files {#protects}

These hold for every job from the start:

- **Trash**: a deleted file moves to `.arrowloop/trash` on its own side, and you can [bring it back](jobs/trash.md).
- **Conflicts keep both**: a file changed on both sides stays in [both versions](jobs/conflicts.md).
- **The first run of a two-way job only adds**: it copies what is missing on each side and deletes nothing. **Mirror** deletes from the first run on, see [Modes](jobs/modes.md#mirror).
- **Excluding never deletes**: a file you [exclude](jobs/files.md#exclude) stays where it is on both sides.
- **Half-written files wait**: a file is ready after 5 seconds without a change.
- **Room is checked**: a scheduled run that would not fit stops before the first copy.

!!! warning
    With **Keep a trash on each side** switched off, a deleted file is gone for good. So is the older version if the job [lets the newer one win a conflict](jobs/conflicts.md#newer).

## Switch on the safety brakes {#brakes}

A brake stops a run that would do far too much and asks you first. A new job starts without them.

1. On **Jobs**, click **More > Edit** on the job.
2. On the **Deleted files** tab, go to **Safety brakes**.
3. Set the brakes you want, for example `50` for both percentages. `0` is off.
4. Click **Save**.

![The Deleted files tab of a job with the trash switch and the safety brakes.](assets/screenshots/tab-deleted.webp)

| Setting | Stops a run that |
|---|---|
| **Mass-delete brake** | would delete more than this share of the known files. |
| **Mass-change brake** | would overwrite more than this share, as after something encrypted your files. |
| **Guard against an empty side** | finds a side empty that held files before. |

A run that would delete 10 files or fewer is never stopped by the mass-delete brake. The same goes for overwriting and the mass-change brake. **Brake only above this many files** changes the number 10.

!!! tip "Switch on the guard for drives and network shares"
    An unplugged drive can look like an empty folder. Without the guard, a run could delete everything on the other side.

Example: a job knows 1,000 photos and its mass-delete brake is at 50 %. A run that would delete 600 stops, one that would delete 40 goes through.

Only if you write jobs [as a file](reference/job-file.md#fields): `"brakePercent": 50`, `"changePercent": 50`, `"brakeFloor": 10`, `"emptyGuard": true`. If you leave them out, these values apply.

## Answer a held job {#held}

A brake holds the job until you answer. Your other jobs keep running.

1. Open **Anomalies** and click **Show more** on the job to see the files.
2. Pick an answer:

| Answer | What happens |
|---|---|
| **Run anyway** | The change runs as shown. If more has changed since, the job is held again. |
| **Take back** | The files are copied back from the other side. Nothing is deleted. Whatever gets overwritten is kept as an [old version](jobs/trash.md#versions) in the folder `.arrowloop/versions`. |

If the cause goes away, such as a drive you plug in again, the job carries on by itself.

!!! warning
    For an empty side, **Take back** copies everything onto it. Check first that it is the right folder and that it is connected.

## Confirm deletions yourself {#confirm}

No deletion runs until you say so. Everything else runs as usual.

1. In the job's settings, open **Deleted files** and switch on **Confirm deletions first**.
2. When the job gets a note that deletions wait, open its [preview](jobs/preview.md).
3. Tick the deletions that should go ahead and click the run button. It keeps count and reads, for example, **Run 3 of 5**.

What you leave unticked keeps waiting. Files that a [Move](jobs/modes.md#move) job takes off its source do not wait. While **Confirm deletions first** is on, the mass-delete brake is off.

Only if you write jobs [as a file](reference/job-file.md#fields): `"confirmDeletes": true`

## Read the Anomalies page {#findings}

![The Anomalies page with one held job and one note.](assets/screenshots/anomalies.webp)

| Finding | What it means |
|---|---|
| **Mass deletion**, **Mass change**, **Empty side** | A brake holds the job, see [above](#held). |
| **Deletions waiting** | Deletions wait for your mark in the preview. |
| **Failing repeatedly** | Three runs in a row failed. |
| **Overdue** | A scheduled run is more than two days late. |
| **Unusual run** | A run deleted, copied or took far more than usual for this job. |
| **Sides still differ** | The [check after a run](jobs/transfer.md#check) found files that differ. |
| **Damaged files** | The [monthly check](#monthly-check) found files that are damaged or cannot be read. |

**Acknowledge** closes a note. It comes back only after its cause has gone and returned.

ArrowLoop judges what is unusual after ten successful runs of a job. **Learning progress** shows how far each job is.

You change the limits under **Settings > Safety net**. Switching **Anomalies** off there hides the page and the notes. The brakes keep working, and so does the monthly check.

![The Anomalies card in the settings with its limits and what gets reported.](assets/screenshots/safety-settings.webp)

## Find damaged files {#monthly-check}

A disk can damage a file without anyone noticing: its size and time stay the same, so no run sees a difference. That is why ArrowLoop reads all files of a job every 30 days and compares the two copies. The first check comes about a day after the first run of the job.

A check only reads, it never changes a file. It starts when nothing else runs, and a run interrupts it. Afterwards it goes on where it stopped. Jobs that you paused or that a [brake](#brakes) holds are left out. A phone checks only while it charges and is on Wi-Fi.

Nothing is downloaded from a cloud for this. Many clouds give a checksum for each file, a fingerprint of its content, and ArrowLoop compares that. For files without a checksum it only compares size and time. If a file is damaged but its size and time are the same, the check misses it there. The job's page shows under **Check** how many files were compared by size and time only.

If something is wrong, you get a message, and **Damaged files** appears on the **Anomalies** page. If many files are affected or cannot be read, the disk they are on may be failing. Save your files to another disk first. Then repair them one by one:

1. Click **Show more** to see which copy of which file is affected.
2. Open both copies of the file in their folders to be sure which one is good.
3. Copy the good one over the other. Do not delete the damaged one, because the next run may pass the deletion on and delete the good one too.
4. Click **Acknowledge**. The next check in a month looks at all files again.

!!! note "Files that change without a new time"
    Some programs keep the old time when they change a file, for example VeraCrypt with its containers. The check then reports the changed copy as damaged, although it is the newer one. Open both copies and look which one has your latest changes. That is the one to keep.

To switch the check off, open **Settings > Safety net** and turn off the switch **Check files every month** on the **Anomalies** card.

## Names left out by default {#default-excludes}

No job takes half-written files or Android's own trash:

```text
~$*   .~lock.*#   *.tmp   *.temp   *.part   *.partial   *.crdownload   *.download   .pending-*   .trashed-*
```

To sync them anyway, [edit the job file](reference/job-file.md#edit) and add the line `"noDefaultExcludes": true,` right below the job's `name`.

## When something is interrupted {#interrupted}

- **ArrowLoop or the computer stops**: finished files are noted, and the next run does the rest.
- **One file fails**: the run goes on, and the next run tries the file again.
- **The connection drops**: the run waits and picks up where it stopped, see [Lost connection](jobs/transfer.md#connection).
- **A file is open in another program on Windows**: ArrowLoop copies it from a shadow copy, a snapshot of the drive that Windows makes for this. The desktop app asks for administrator rights once per run, or not at all with **Copy open files without asking** under **Settings > General**.

!!! note "Databases"
    A copy of an open database can be incomplete. Let a [command before the run](reference/commands.md) save the database to a file of its own and sync that file.

To see whether both sides really match, click **More > Check this job**. It changes nothing.
