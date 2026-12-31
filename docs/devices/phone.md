# On the phone

The Android app runs the jobs on the phone itself. Most of it works as in the browser. This page is about what is different.

![The phone app: the overview, the jobs with one of them running, and the preview of a job.](../assets/screenshots/phone-jobs.webp)

**Overview**, **Jobs**, **Conflicts** and **History** are on the bar. The gear at the top opens the settings. **Trash**, **Anomalies**, **Targets** and **Instances** are in there too. Hold a job to move it in the list.

## Let jobs run in the background {#background}

Android puts apps to sleep. This keeps your jobs on time:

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

The [monthly check of your files](../safety.md#monthly-check) runs only while the phone charges and is on Wi-Fi, whatever is set here.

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
2. Pick `DCIM/Camera` on the phone for one side and your NAS or cloud for the other. If it is not in the list, tap the gear and [add it](../storage/targets.md) under **Targets** first.
3. Tap the arrow between the two folders until it points to the NAS. Nothing then comes back to the phone. On the **What happens** tab, keep **Copy only**: photos you delete on the phone then stay on the NAS.
4. On the **When** tab, pick **Real time**. A new photo then starts the job, even while the app is closed.

To free up space, pick **Move** on the **What happens** tab instead. The space is free once you empty ArrowLoop's trash on the phone. **Hold back new files** on the **Deleted files** tab keeps new photos on the phone for a while, see [Modes](../jobs/modes.md#move).

## Folders of other apps {#apps}

- **Add a folder from an app**, under **Settings > General**, takes folders other apps offer in Android's file picker. They appear in a target called **Apps**.
- Android closes the folders in `Android/data` to other apps. ArrowLoop gets in only in two ways: with root, if your phone is unlocked for full access, or with the extra app Shizuku, which only lets it read. You set both up there on the **Root and Shizuku** card. The folders then appear in a target called **Android**.

## Lock the app {#lock}

1. Set up a screen lock in Android, such as a PIN, if your phone has none.
2. In ArrowLoop, open **Settings > General**. Under **This phone**, switch on **Lock the app**.
3. Confirm with your fingerprint, your face or your PIN.

ArrowLoop asks for it again when you come back after more than a minute. Your jobs keep running while the app is locked.

**Sign-in screen**, right below the switch, picks the picture you see on the locked app. Tap it, then tap the arrows until you see the one you like. ArrowLoop keeps it right away.

## Tasker and MacroDroid {#tasker}

An automation app can start a job, for example when you come home.

1. In **MacroDroid**, add the action **Tasker/Locale Plugin** and pick ArrowLoop. In **Tasker**, add the action **Plugin**, pick ArrowLoop and tap the pencil.
2. ArrowLoop shows which app is asking. If it is the one you came from, tap a job, or **All jobs**. From then on that app may start what you picked.

In MacroDroid it looks like this when `Photos` should start once the phone is on the wifi "Home" and charging:

```text
Trigger      Wifi SSID transition: connected to "Home"
Constraints  Power connected
Action       Tasker/Locale Plugin: ArrowLoop, Start Photos
```

Such a start counts as your own, so the battery and network rules above do not hold it back. **All jobs** leaves out paused jobs. A single job starts even while paused.

Switch on **Background activity**, or Android may delay the start. After you reinstall ArrowLoop, open each action once and pick the job again.

To take the permission to start jobs back from all these apps, open **Settings > General** and tap **Take back automation permissions** on the **This phone** card. The actions then start nothing until you pick the job again in them.
