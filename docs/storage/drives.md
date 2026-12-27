# Drives

Register a USB disk and a job finds it again, even when it comes back under another drive letter.

![The Drives card: each registered drive with its name and whether it is attached.](../assets/screenshots/drives.webp)

## Register a drive {#register}

1. Plug the drive in and open **Settings > Targets**.
2. Click **Register a drive**.
3. Pick the drive under **Where it is now**, check the **Name** and click **Save**.
4. In a job, pick the drive in **Choose a folder**, then a folder on it, such as `Music`.

ArrowLoop puts a small identity file on the drive.

## When the drive is not there {#missing}

The job waits. If it missed its turn, it runs within a minute after you plug the drive in.

## Remove a drive {#remove}

**Delete** takes the drive off the list and removes the identity file. Your files stay, but jobs that use the drive cannot find it any more.

In the job file: `"right": "volume:<id>/Music"`. **Copy the job path** on the drive's row gives you the start of it. See [Job file](../reference/job-file.md#fields).
