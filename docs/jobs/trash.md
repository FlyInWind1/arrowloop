# Trash and old versions

What a job deletes goes to a trash first, one on each side. You get it back with one click.

## Get a file back {#restore}

1. Open **Trash**.
2. Find the file. Start typing to search, or click a tile to see one side only.
3. Click **Put this file back**.

![The trash: a card per job with the files of both sides, their size and age, and the buttons to put them back or delete them.](../assets/screenshots/trash.webp)

The file goes back to its old place. If a file with that name is there again, ArrowLoop refuses and changes nothing.

On a **Mirror** job, if you put a file back at the destination, copy it to the source as well before the next run. Otherwise the run deletes it at the destination again.

## Make room {#empty}

The trash is not emptied by itself.

| Button | What it deletes for good |
|---|---|
| **Delete for good** | One file |
| **Empty this side** | One side of a job |
| **Delete old entries** | Everything older than the days you enter |
| **Empty the trash** | Everything shown |

!!! warning
    The trash holds the last copy. What you delete here cannot be brought back.

## Where the files are {#where}

Each side has its own trash, the folder `.arrowloop/trash`. ArrowLoop never syncs it. On a computer it is hidden, but in a cloud you can see it.

## Delete without a trash {#off}

On **Jobs**, click **More > Edit** on the job. On the **Deleted files** tab, switch off **Keep a trash on each side**.

![The Deleted files tab with Keep a trash on each side, Hold back new files and the safety brakes.](../assets/screenshots/tab-deleted.webp)

!!! warning
    Deletions are then final. So is the version that loses a conflict.

Only if you write jobs [as a file](../reference/job-file.md#fields): `"noTrash": true`

## Keep old versions {#versions}

The trash holds deleted files. It does not hold the old content of a file that a run overwrites. To keep that too, add a line to the file `arrowloop.json`. The job window has no setting for it.

1. [Open the job file](../reference/job-file.md#edit). The steps there also cover a file that is encrypted with your password.
2. Put the line with `keepVersions` right below the name of your job, with the comma at the end:

    ```json
    "name": "Photos to NAS",
    "keepVersions": 5,
    ```

3. Save the file and start ArrowLoop.

ArrowLoop then keeps the last five versions of each file, on the side where it was overwritten.

To get one back, turn on hidden files in your file manager and open the folder `.arrowloop/versions` on that side. The versions of `Letters/offer.docx` are in `.arrowloop/versions/Letters/offer.docx/`, each named after the time of the run. Copy the one you want back to its place.
