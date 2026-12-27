# Safety

What ArrowLoop does to keep your files, and what you can switch on to make it more careful.

## What protects your files {#protects}

These hold for every job from the start:

- **Trash**: a deleted file moves to `.arrowloop/trash` on its own side, and you can [bring it back](jobs/trash.md).
- **Conflicts keep both**: a file changed on both sides stays in [both versions](jobs/conflicts.md).
- **The first run only adds**: a two-way job with no history copies what is missing on each side and deletes nothing.
- **Excluding never deletes**: a file you [exclude](jobs/files.md#exclude) stays where it is on both sides.
- **Half-written files wait**: a file is ready after 5 seconds without a change.
- **Room is checked**: a scheduled run that would not fit stops before the first copy.

!!! warning
    With **Keep a trash on each side** switched off, a deleted file is gone for good. So is the version that loses a conflict.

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

Below 10 files both percentages stay quiet. **Below this many files, no brake** changes that number.

!!! tip "Switch on the guard for drives and network shares"
    An unplugged drive can look like an empty folder. Without the guard, a run could delete everything on the other side.

Example: a job knows 1,000 photos and its mass-delete brake is at 50 %. A run that would delete 600 stops, one that would delete 40 goes through.

In the job file: `"brakePercent": 50`, `"changePercent": 50`, `"brakeFloor": 10`, `"emptyGuard": true`. A job written by hand that leaves them out has these values. See [The job file](reference/job-file.md#fields).

## Answer a held job {#held}

A brake holds the job until you answer. Your other jobs keep running.

1. Open **Anomalies** and click **Show more** on the job to see the files.
2. Pick an answer:

| Answer | What happens |
|---|---|
| **Run anyway** | The change runs as shown. If more has changed since, the job is held again. |
| **Take back** | The files are copied back from the other side. Nothing is deleted, and replaced content is kept as a version. |

If the cause goes away, such as a drive you plug in again, the job carries on by itself.

!!! warning
    For an empty side, **Take back** copies everything onto it. Check first that it is the right folder and that it is connected.

## Confirm deletions yourself {#confirm}

No deletion runs until you say so. Everything else runs as usual.

1. In the job's settings, open **Deleted files** and switch on **Confirm deletions first**.
2. When the job gets a note that deletions wait, open its [preview](jobs/preview.md).
3. Mark the deletions that should go ahead and click **Run**.

What you leave unmarked keeps waiting. Files that a [Move](jobs/modes.md#move) job takes off its source do not wait. The mass-delete brake is off meanwhile.

In the job file: `"confirmDeletes": true`.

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

**Acknowledge** closes a note. It comes back only after its cause has gone and returned.

ArrowLoop judges what is unusual after ten successful runs of a job. **Learning progress** shows how far each job is.

You change the limits under **Settings > Safety net**. Switching **Anomalies** off there hides the page and the notes, and the brakes keep working.

![The Anomalies card in the settings with its limits and what gets reported.](assets/screenshots/safety-settings.webp)

## Names left out by default {#default-excludes}

No job takes half-written files or Android's own trash:

```text
~$*   .~lock.*#   *.tmp   *.temp   *.part   *.partial   *.crdownload   *.download   .pending-*   .trashed-*
```

To sync them anyway, add `"noDefaultExcludes": true` to the job in the [job file](reference/job-file.md).

## When something is interrupted {#interrupted}

- **ArrowLoop or the computer stops**: finished files are noted, and the next run does the rest.
- **One file fails**: the run goes on, and the next run tries the file again.
- **The connection drops**: the run waits and picks up where it stopped, see [Lost connection](jobs/transfer.md#connection).
- **A file is open in another program on Windows**: ArrowLoop copies it from a shadow copy. The desktop app asks for administrator rights once per run, or not at all with **Copy open files without asking** under **Settings > General**.

!!! note "Databases"
    A copy of an open database can be incomplete. Let a [command before the run](reference/commands.md) write a dump and sync that.

To see whether both sides really match, click **More > Check this job**. It changes nothing.
