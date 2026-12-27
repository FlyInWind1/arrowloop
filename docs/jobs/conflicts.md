# Conflicts

A conflict is a file that changed on both sides before a run could carry either change over. It happens only on jobs that run **Both ways**, and no version is lost.

A run keeps both versions on both sides. The newer one keeps its name, the older one stands beside it with a name such as `Budget.conflict-right-20261012-223200.xlsx`.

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

1. In the job window, open **Deleted files**.
2. Switch on **Let the newer version win a conflict**.

The version saved last then stays, and the other goes to the trash.

!!! warning
    This goes by the clocks of both sides. If one of them is wrong, the wrong version can win.

Two versions saved within about two seconds of each other still become a conflict.

In the job file: `"newerWins": true`. See [Job file](../reference/job-file.md#fields).

## Upper and lower case {#case}

For Windows, `Photo.jpg` and `photo.jpg` are one file. For Linux they are two. ArrowLoop finds out what each side can do and treats them as one file if either side cannot tell them apart.

Sometimes a side gets it wrong, such as a Windows share mounted on Linux. You notice it when every run adds one more copy of a file. Then set it in the job file:

```json
"foldCase": true
```

`true` means one file, `false` means two. The job window has no switch for this.
