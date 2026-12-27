# Your first job

A job keeps two folders in step. This example copies a Photos folder from your computer to a NAS every night.

You need the address of your NAS (here `nas.local`), the name of a shared folder on it (here `backup`), and your user name and password there. ArrowLoop has to be [installed](installing.md) on your computer and open. If it runs on the NAS instead, it does not see your computer's folders until you [pair the two](devices/pairing.md).

![The welcome page with its three steps: add a target or pick a folder, create a job, run the preview.](assets/screenshots/welcome.webp)

## Add the NAS as a target {#target}

Skip this step if both folders are on the machine ArrowLoop runs on.

1. On the welcome page, click **Add a target or pick a folder**.
2. Click **Server**, then **SMB**. That is the kind of network share almost every NAS offers.
3. Enter a name such as `NAS`, the address of your NAS as the **Server**, your **User name** and your **Password**.
4. Click **Test connection**. When it says **Connected**, click **Save**.

For a cloud or another kind of storage, see [Targets](storage/targets.md).

## Create the job {#create}

1. Open **Jobs** and click **Add a job**.
2. Click the folder symbol on the left side, go to your Photos folder and click **Use this folder**. If ArrowLoop runs as a Docker container on a server or NAS, you see the folders of that device here, under `/data`, and not those of your computer.
3. Do the same on the right side: pick **NAS**, then `backup`, then the folder for the copies. **New folder** creates one.
4. Click the arrow between the two sides until it says **Only to the right**.
5. Under **What happens**, leave **Copy only** selected. It never deletes anything on the NAS.
6. The name of the job is at the top left: Photos, after the folder. For another name, click it and type over it.
7. Click **Save**.

![The job window with the Photos folder on the left, the NAS on the right and the arrow pointing to the NAS.](assets/screenshots/job-window.webp)

The other choices are in [What a job does](jobs/modes.md).

## Look at the preview {#preview}

1. On **Jobs**, click **More > Preview** on the job.
2. Read what would be copied. Nothing has moved yet.
3. Click the mark in front of a file you want to leave out this time.

![The preview of a job: every file with its two sides and the button that starts the run.](assets/screenshots/preview.webp)

## Run it {#run}

Click the button with the number of files, such as **Run 240 of 240**. The job shows its progress, and **History** lists each file once the run is done.

## Run it every night {#schedule}

1. On the job, click **More > Edit** and open the **When** tab.
2. Next to **Runs**, pick **Every day** and set **At** to 03:00.
3. Click **Save**.

ArrowLoop has to be running at that time. On a computer, let it [start with the system](installing/desktop.md#autostart). More choices are in [When a job runs](jobs/schedule.md).
