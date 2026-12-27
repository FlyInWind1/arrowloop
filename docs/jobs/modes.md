# Direction and mode

The direction says which side ArrowLoop may change. The mode says what happens to files that were deleted or already copied.

## Choose what a job does {#choose}

1. On **Jobs**, click **More > Edit** on the job.
2. Click the arrow between the two sides until it says **Both ways**, **Only to the right** or **Only to the left**.
3. On the **What happens** tab, pick a picture.
4. Click **Save**.

![The What happens tab: one picture each for Both ways, Mirror, Move, Copy only and Copy once.](../assets/screenshots/tab-what.webp)

The arrow starts at the source and points at the destination. A one-way job never adds or changes a file on the source, and only **Move** removes files there.

| Mode | You delete a file on the source | You change or delete a file at the destination | Good for |
|---|---|---|---|
| **Both ways** | Deleted on the other side too. | Carried over to the other side. | Documents on two computers |
| **Copy only** | The copy stays. | The source's version comes back. | A backup that never shrinks |
| **Copy once** | The copy stays. | It stays as you left it. | Photos you sort at the destination |
| **Mirror** | Deleted at the destination. | The source's version comes back. | An exact copy |
| **Move** | The copy stays. | It stays as you left it. | Freeing up space on a phone |

On the first run of a **Both ways** job, everything on either side is copied to the other. Nothing is deleted.

!!! warning
    In **Copy only** and **Mirror**, an edit at the destination is overwritten. It is gone unless the job [keeps old versions](trash.md#versions).

In the job file: `"direction": "leftToRight"`. See [Job file](../reference/job-file.md#fields).

## Copy only {#copy-only}

New and changed files go to the destination, and nothing is deleted there.

Example: `Documents` goes to the NAS every night. You delete an old letter on the computer, and the NAS keeps it.

In the job file: `"mode": "sync"`

## Copy once {#once}

Each file is sent one time. It is sent again only after it changes on the source.

Example: `Camera` goes to `Sort me` on the NAS. You move the good photos into albums and delete the rest, and the next run does not bring them back.

If a file changed on both sides, the new version takes the name and yours stays beside it under a conflict name.

In the job file: `"mode": "once"`

## Mirror {#mirror}

The destination becomes an exact copy of the source.

Example: `Music` is mirrored to a USB drive. You delete an album on the computer, and the next run removes it from the drive.

!!! warning
    Files that only the destination has are deleted there, on the first run too. Look at the [preview](preview.md) first and check that the arrow points the right way.

Deleted files go to the [trash](trash.md) unless you switched it off. A new job does not stop when its source is suddenly empty, so switch on **Guard against an empty side**, see [Safety](../safety.md#brakes).

In the job file: `"mode": "mirror"`

## Move {#move}

A file is copied and then removed from the source, once the copy has arrived. The original goes to the source's trash.

Example: photos move from the phone to the NAS and stop filling the phone. Empty the trash on the phone to get the space back.

A file that is already on both sides leaves the source only if both copies are the same.

In the job file: `"mode": "move"`

## Hold back new files {#hold-back}

A one-way job can leave files on the source until they are old enough.

1. In the job window, open **Deleted files**.
2. Under **Hold back new files**, pick 7, 30, 60 or 120 days, or **Custom**.

Example: with **Move** and 30 days, last week's photos stay on the phone, and older ones go to the NAS.

The age counts from when the file was last changed. The preview counts waiting files as **Not old enough yet**.

In the job file: `"minAgeDays": 30`
