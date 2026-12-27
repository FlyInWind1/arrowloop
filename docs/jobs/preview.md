# The preview

The preview lists everything a run would do before it does it. Use it before a job's first run and after you change its settings.

## Look before you run {#look}

1. On **Jobs**, click **More > Preview** on the job.
2. Read the rows. The arrow shows which way a file goes, and the text says what happens to it, such as "will be copied to NAS".
3. Click the mark in front of a row to leave it out this time.
4. Click **Run 12 of 14**. The button counts the rows you kept.

![The preview of a job: one row per file with both sides, the arrow between them and what will happen.](../assets/screenshots/preview.webp)

Nothing changes until you click **Run 12 of 14**. If a file changes while you read, the run leaves it for the next one.

A row you left out comes back with the next run. To keep a file out for good, [exclude it](files.md#exclude).

Below the rows stand the number of unchanged files and, under **Left for later**, each file the run cannot take yet with the reason.

## Let the other side win {#turn}

On a job that runs both ways, click the arrow of a row to turn it around.

| What happened | What the turned row does |
|---|---|
| A new file on one side | It goes to the trash there. |
| A file was edited | The other side's version replaces the edit. |
| A file was deleted | It is copied back. |
| A file was renamed | It gets its old name back. |

![The preview with one row turned around, so a new file goes to the trash.](../assets/screenshots/preview-turned.webp)

For all rows at once, use the two buttons at the bottom, such as **NAS wins for all**. These buttons do not change conflicts. What you picked below such a row still counts.

!!! warning
    An edit you turn around is gone, unless the job [keeps old versions](trash.md#versions).

## Confirm deletions {#deletions}

If the job has **Confirm deletions first** switched on, its deletions start without a mark. Mark the ones that should go ahead. See [Safety](../safety.md#confirm).

## Settle a conflict {#conflicts}

A file that changed on both sides shows three buttons below its row: keep one side, keep the other, or **Keep both files**. **Keep both files** is picked at first. See [Conflicts](conflicts.md).
