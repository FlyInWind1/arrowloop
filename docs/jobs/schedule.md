# Schedule

A job runs when you click **Run now**, on a schedule, or as soon as a file changes.

## Set a schedule {#set}

1. On **Jobs**, click **More > Edit** on the job and open the **When** tab.
2. Under **Runs**, pick when the job starts.
3. Click **Save**.

![The When tab with the choice of schedules, the quiet period, At program start and Then start.](../assets/screenshots/tab-when.webp)

| Runs | What it does | Example |
|---|---|---|
| **Manual** | Only when you start it. | A USB drive you plug in by hand |
| **Every N** | Every so many minutes, hours, days or weeks. | Every 6 hours |
| **Every day** | Once a day at a time. | Daily at 03:00 |
| **Weekdays** | On the days you pick, at a time. | Mon and Fri at 04:15 |
| **Real time** | When a file changes, see below. | Documents you work on |
| **Cron** | A cron expression you type. | `0 */6 * * *` |

Times follow the clock of the machine ArrowLoop runs on. In the container, the `TZ` variable sets it. The phone app wakes about every fifteen minutes, so a job there runs no more often than that.

In the job file: `"schedule": "0 3 * * *"`. See [Job file](../reference/job-file.md#fields).

## Run as soon as something changes {#watch}

Pick **Real time**. ArrowLoop then watches the folder and starts a run shortly after a change.

- **Settle time**: how long the folder has to be quiet before the run starts. Copying in 50 photos then gives one run.
- **Backstop**: how often the job also runs by the clock, every hour at first.

Only a folder on the machine ArrowLoop runs on can be watched. A change on a cloud or a server arrives with the backstop run.

??? note "On Windows, a watched folder is in use"
    You cannot rename or move the folders above it while the job watches. Pick another schedule first or close ArrowLoop. **Safely Remove Hardware** still works.

In the job file: `"watch": true` together with a `schedule`

## Run at program start {#start}

A computer that was off at night missed its run. **At program start** makes up for it:

| Choice | What it does |
|---|---|
| **Off** | The job waits for its schedule. |
| **Always** | The job runs once at every start. |
| **When due** | The job runs only if it missed its turn or has never run. |

With several long jobs, pick **When due**. Jobs that start this way run one after another. The phone app catches up by itself and has no such setting.

In the job file: `"runAtStart": true` or `"runAtStart": "due"`

## Start one job after another {#chain}

Under **Then start**, pick the job that comes next.

Example: `SSD to HDD` runs at 02:00 and starts `HDD to cloud`. The second job stays on **Manual**.

The next job starts only if the run ends well. After a failed or stopped run, or if the next job is paused, the chain ends there.

To start several jobs by hand, use [Run group](list.md#groups).

In the job file: `"then": "HDD to cloud"`

## Run only on certain networks {#network}

This is for jobs with a side on a cloud or server, in the phone app and in the desktop app on a laptop.

1. Open the **Transfer** tab and go to **Network**.
2. Under **Wifis**, pick **Only certain ones**.
3. Type the name under **Wifi name** and click **Add**, or use **Add the current wifi**.

On the phone you can also switch off **Mobile data** and **Roaming**. These settings hold back timed runs only. A run you start yourself goes ahead.

With certain wifis set, a laptop on a network cable waits. ArrowLoop needs location access to see the wifi's name.

In the job file: `"wifis": ["Home"]`, `"noMobile": true`, `"noRoaming": true`

## What happens after a failure {#failure}

A scheduled job that fails is tried again three times: after 5, 10 and 20 minutes. Then it waits for its next scheduled time.

Change this under **Settings > Sync** with **Further attempts** and **Wait before the next try**. It counts for all jobs.

![The Automatic runs card with Pause automatic runs, Further attempts and Wait before the next try.](../assets/screenshots/sync-settings.webp)

A phone that cannot reach its server, such as the NAS at home while you are out, sends no message at first. It tells you once the job is two days late.

## When a run takes longer than its schedule {#overlap}

A job never runs twice at the same time. If it is still running at its next turn, that turn is left out.

Different jobs also wait for each other. **Settings > General > Jobs at once** lets more than one run at a time.
