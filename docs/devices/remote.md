# Other devices from here

After [pairing](pairing.md), you see the jobs of your other devices, start them and open their whole interface.

## See and start the jobs of another device {#jobs}

1. Open **Settings > Instances**. Every paired device has a card with its number of jobs, how many run and when the next one starts.
2. Open **Jobs** on a card.
3. Click **Run now** on a job. While it runs, the same button is **Cancel the run**.

![The Instances page: this device first, then the paired laptop with its state and its jobs.](../assets/screenshots/instances.webp)

If the other device has a password, yours needs one too. [Set it](../settings/security.md#password) on your device, it can be a different one. Until then you neither see nor start the other device's jobs.

Example: you are on the road with the laptop and start `Photos` on the server at home.

To have the page in the sidebar, switch on **Instances** on the **Sidebar** card under **Settings > Look**.

## Open the whole device {#open}

Click **Open** on the card. A window shows that device's interface as if you sat in front of it, with its preview, trash and settings. The password, the backup folder and the allowed host names can only be changed on the device itself.

This also needs a password on your device if the other one has one.

## Edit a job on another device {#edit}

In the browser and the desktop app you can edit a job without opening the device:

1. Click the job's name on the card. Its page says which device it belongs to, for example "On Laptop".
2. Click **More > Edit**, change it and click **Save**. **Pause** is in the same menu.

![The page of a job on another device, with its last runs and the name of the device it belongs to.](../assets/screenshots/remote-job.webp)

Here you can pick that device's targets, the [drives](../storage/drives.md) registered there and the folders its jobs already use. For any other folder, a new job, the preview or the trash, use **Open**.

If a job runs commands before or after a run, you can change its name and its sides only on the device itself.

## When a device does not answer {#away}

| It says | What to do |
|---|---|
| **Not reachable** | Switch it on and check its connection. |
| **Needs a password** | The other device has a password and yours has none. Click **Set a password** on the card. If yours has one already, update ArrowLoop on your device. |
| **Waiting for approval** | Click **Approve** under **Settings > Pairing**, on both devices. This is only needed when one of them has an older version. |
| "This instance runs an older ArrowLoop", after you click **Open** | There is nothing to approve here. Update the other device, see [Updates](../installing.md#updates). |
