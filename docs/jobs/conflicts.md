# Conflicts

A conflict is a file that changed on both sides before a run could carry either change over. It happens only on jobs that run **Both ways**, and no version is lost.

A run keeps both versions on both sides. The newer one keeps its name, the older one stands beside it with a name such as `Budget.conflict-right-20261012-223200.xlsx`. `right` means that it comes from the right side. The date and time of the run follow (UTC).

## Settle a conflict {#settle}

1. Open **Conflicts**. The number beside it says how many wait.
2. Compare the size and the date of the two versions. **Compare** opens both side by side.
3. Click **Keep this one** below the version you want, or **Keep both files**.

![A conflict for Budget 2026.xlsx: the left version is newer, with Keep this one below each side and Keep both files.](../assets/screenshots/conflicts.webp)

The version you keep gets the plain name on both sides. The other goes to the [trash](trash.md). If the job keeps no trash, it is deleted for good.

**Keep both files** leaves both where they are and takes the conflict off the list.

## Settle many at once {#all}

1. Click a tile at the top, such as **Changed on both sides**, or the ▾ beside **Job** to show only some of them.
2. Click **More** at the bottom right and pick **Keep left for all**, **Keep both for all** or **Keep right for all**.
3. Confirm. The answer counts for every conflict shown.

## Let the newer version win {#newer}

If you always want the latest version, ArrowLoop can decide for you.

1. On **Jobs**, click **More > Edit** on the job.
2. On the **Deleted files** tab, switch on **Let the newer version win a conflict** and click **Save**.

The version saved last then stays, and the other goes to the trash.

!!! warning
    This goes by the clocks of both sides. If one of them is wrong, the wrong version can win.

Two versions saved within about two seconds of each other still become a conflict.

Only if you write jobs [as a file](../reference/job-file.md#fields): `"newerWins": true`

## Upper and lower case {#case}

For Windows, `Photo.jpg` and `photo.jpg` are one file. For Linux they are two. ArrowLoop finds out what each side can do and treats them as one file if either side cannot tell them apart. This also works for a Windows share mounted on Linux.

If every run still adds one more copy of a file, ArrowLoop has misjudged a side. A line in the file `arrowloop.json` fixes that:

1. Stop ArrowLoop and [open the file](../reference/job-file.md#edit). [This is where it lies](../reference/job-file.md#where).
2. Put the line with `foldCase` right below the name of your job, with the comma at the end:

    ```json
    "name": "Photos to NAS",
    "foldCase": true,
    ```

3. Save the file and start ArrowLoop.

With `true` both spellings count as one file, with `false` as two.
