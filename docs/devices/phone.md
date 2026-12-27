# On the phone

The Android app runs the jobs on the phone itself. Most of it works as in the browser. This page is about what is different.

![The phone app: the overview, the jobs with one of them running, and the preview of a job.](../assets/screenshots/phone-jobs.webp)

**Overview**, **Jobs**, **Conflicts** and **History** are on the bar. The gear at the top opens the settings, with **Trash**, **Anomalies** and **Targets**. Hold a job to move it in the list.

## Let jobs run in the background {#background}

Android puts apps to sleep. Two switches keep your jobs on time:

1. Tap the gear, then **General**.
2. Under **This phone**, switch on **Background activity**. This turns battery optimisation off for ArrowLoop.
3. If there is a button **Phone background rules**, tap it and allow ArrowLoop there. Phones from Xiaomi, OnePlus, OPPO, vivo, Huawei, Samsung and Asus have such rules.
4. Switch on **File access** and **Notifications** too.

Android wakes ArrowLoop about every 15 minutes, so with the app closed a schedule runs no more often than that.

![The settings on the phone: the list, General with the switches of this phone, and Targets.](../assets/screenshots/phone-settings.webp)

## Save battery {#battery}

Under **Settings > Sync**, on the **Battery and charging** card:

- **Only while charging**: automatic runs wait for the charger.
- **Not below this charge**: automatic runs wait while the battery is below this percentage and the phone is not charging.

A run you start yourself always goes ahead.

## Choose the network {#network}

Each job has its own rule, in its **Edit** window under **Transfer**:

| Setting | What it does |
|---|---|
| **Mobile data** | Off: automatic runs wait for wifi. |
| **Roaming** | Off: automatic runs wait while you are abroad. |
| **Wifis** | **Only certain ones**: automatic runs start only on the wifis you name. This needs location access. |

The settings show up when one side of the job is a target.

## Back up your photos {#photos}

1. Tap the plus button on **Jobs** and add a job.
2. Pick `DCIM/Camera` on the phone for one side and your NAS or cloud for the other.
3. Set the direction towards the NAS, so nothing comes back to the phone.
4. On the **When** tab, pick **Real time**. A new photo then starts the job, even while the app is closed.

To free up space, use **Move** and hold back new photos for a while, see [Modes](../jobs/modes.md#move).

## Folders of other apps {#apps}

- **Add a folder from an app**, under **Settings > General**, takes folders other apps offer in Android's file picker. They appear in a target called **Apps**.
- Folders in `Android/data` need root or Shizuku. You set both up on the **Root and Shizuku** card. The folders then appear in a target called **Android**. With Shizuku, ArrowLoop can only read them.

## Tasker and MacroDroid {#tasker}

An automation app can start a job, for example when you come home.

1. In **MacroDroid**, add the action **Tasker/Locale Plugin** and pick ArrowLoop. In **Tasker**, add the action **Plugin**, pick ArrowLoop and tap the pencil.
2. Tap a job, or **All jobs**.

```text
Trigger      Wifi SSID transition: connected to "Home"
Constraints  Power connected
Action       Tasker/Locale Plugin: ArrowLoop, Start Photos
```

Such a start counts as your own, so the battery and network rules above do not hold it back. **All jobs** leaves out paused jobs. A single job starts even while paused.

Switch on **Background activity**, or Android may delay the start. After you reinstall ArrowLoop, open each action once and pick the job again.
