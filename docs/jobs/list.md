# The job list

The **Jobs** page shows every job, how its last run went and when it runs next.

![The Jobs page: five jobs as cards, each with its two sides, its schedule, its status, bars for the last ten runs and Run now.](../assets/screenshots/jobs.webp)

## See how a job is doing {#status}

Each card shows one status. Click **Held**, **Conflict waiting** or **Needs a look** to get to what waits for you.

| Status | What it means |
|---|---|
| Green dot and a time | The last run worked. |
| **Running** | A run is going. **Waiting its turn** means another job has to finish first. |
| **Held** | ArrowLoop stopped to be safe, for example because the run would have deleted a great many files. Click it and [decide](../safety.md#held) whether it should run anyway. |
| **Failed** | The last run failed. The reason stands on the card. |
| **Conflict waiting** | A file changed on both sides, see [Conflicts](conflicts.md). |
| **Needs a look** | There is a note about the job. |
| **Waiting for drive** | A drive or folder is not there. The job carries on once it is back. |
| **Takes no files** | The [shared lists](files.md#shared-lists) it includes are empty. |

## Run jobs {#run}

- **Run now** starts a job. While it runs, the same button is **Cancel the run**.
- **More > Run all** at the bottom right starts every job that is not paused.
- **More > Stop all runs** ends every run.

## Edit, copy or delete a job {#menu}

**More**, the button with three dots on a card, has everything else, such as **Edit**, **Preview**, **Check this job** and **Find duplicates**.

![The More menu of a job with Pause, Edit, Duplicate, Run log, Preview and the other entries.](../assets/screenshots/job-menu.webp)

- **Duplicate** opens a copy with the same two folders. It starts paused, so that two jobs do not do the same work. Pick another folder for one of its sides, then click **More > Resume**.
- **Start over** makes the next run compare both sides as if it were the first. See [when that helps](../troubleshooting.md#start-over).
- **Delete** takes the job out of ArrowLoop. Your files stay on both sides.

## Pause {#pause}

- One job: **More > Pause** on its card. This also stops a run that is going.
- All jobs: **More > Pause automatic runs** at the bottom right. Runs already going finish.

You can still start a paused job by hand.

## Change the order {#order}

Hold a job until it lifts and drag it, or press Alt and an arrow key. **Filter** and **Sort** at the bottom right narrow or order the list. While either is on, jobs cannot be dragged.

**Settings > Look > Job list** switches between **Detailed** and **Compact**.

## Group jobs {#groups}

1. Click **More > New group** at the bottom right.
2. Enter a name such as `Backup`, pick a **Colour** and click **Save**.
3. Drag jobs into the group's card.

![A group's card with its jobs and the open menu: Edit group, Delete group, Move up, Move down.](../assets/screenshots/group-menu.webp)

The **Run group** button at the top right of the group's card runs its jobs one after another. If one fails, the rest do not start. Paused jobs are left out. **Delete group** keeps the jobs.

A job takes its group's colour unless you give it one of its own, next to its name in the job window.

## Open a job's page {#page}

Click a card. The page shows the job's **Runs**, its **Files**, the [**Preview**](preview.md), **Check** and **Duplicates**. After ten good runs, **Usual run** joins them: how many files a run of this job usually copies and deletes and how long it takes.

![A job's page: its name and sides at the top, below them the list of its runs.](../assets/screenshots/job-page.webp)

**Check this job** compares both sides with what ArrowLoop remembers and reports what does not fit. It changes nothing. Once a month ArrowLoop also [checks the content of all files](../safety.md#monthly-check) by itself, and the result stands here too.

## See everything at a glance {#overview}

**Overview** says in one line whether all is well or something waits for you. Below it are all jobs and the five newest runs.

![The Overview: one conflict waits, with the jobs and the last runs below.](../assets/screenshots/overview.webp)
