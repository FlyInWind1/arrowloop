# Transfer

The **Transfer** tab of the job window sets how a job compares and copies files. The values it starts with suit most jobs.

![The Transfer tab: Files at once, Compare files, Wait after a lost connection and the switches below.](../assets/screenshots/tab-transfer.webp)

## Stop the same files from being copied every time {#compare}

Some storage reports a wrong time for its files, so every file looks changed on every run. Pick another way under **Compare files**:

| Compare files | A file counts as changed when | Keep in mind |
|---|---|---|
| **Automatic** | Its checksum differs, or its size and time where a side has no checksums. | Right for most jobs |
| **Size only** | Its size differs. | Misses an edit that keeps the size |
| **Content only** | Its content differs. | Reads whole files where a side has no checksums, so it takes longest |
| **Name only** | It is missing on one side. | Edits are never copied |

Example: a WebDAV server gives every file the time of the listing. With **Size only**, a run copies only what is new or has another size.

In the job file: `"compareBy": "size"`. See [Job file](../reference/job-file.md#fields).

## Copy more files at once {#at-once}

**Files at once** is 4 at first. More helps with many small files on a fast connection. Fewer is kinder to a slow disk or a server that limits you.

The speed limit counts for all jobs together. You find it under **Settings > General > Bandwidth limit**.

In the job file: `"transfers": 8`

## Wait until a file is finished {#quiet}

ArrowLoop copies a file only after it has not changed for a while, so it does not take a half-saved one. This is the **Quiet period** on the **When** tab, 5 seconds at first.

Example: a camera writes long videos into the folder. Set it to 2 minutes.

In the job file: `"quietPeriod": "2m"`

## When the connection drops {#connection}

A run waits, tries again and carries on where it stopped. **Wait after a lost connection** sets for how long, 3 minutes at first and up to 100 hours. After that the run stops.

Example: your line drops at night for hours. Set it to 10 hours.

In the job file: `"reconnectFor": "10h"`

## Check both sides after a run {#check}

A file you save while a run is going may be missing from that run. The next run takes it. To have it done at once, switch on **Check both sides after each run**.

ArrowLoop then compares both sides again when the run is done and carries over what is left, one time. If something still differs, the job shows **Needs a look** and the run lists the files.

This takes about as long again as the comparison at the start of a run.

In the job file: `"checkAfterRun": true`
