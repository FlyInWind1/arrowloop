# Which files

A job takes every file in its folder unless you tell it otherwise. You do that on the **Which files** tab of the job window.

![The Which files tab: under Inclusions a picker for shared lists and the box Own inclusions, below it the Exclusions.](../assets/screenshots/tab-files.webp)

## Take only certain folders {#include}

1. On **Jobs**, click **More > Edit** on the job and open **Which files**.
2. Under **Inclusions**, go to **Own inclusions** and write one folder per line, with a slash before and after the name:

    ```text
    /Folder1/
    /Folder2/
    /.folder3/
    ```

3. Click **Save**.
4. Open the [preview](preview.md) to check that only these folders show up.

The job takes these three folders with everything in them, and nothing else. They have to be directly in the folder you chose for the side. Type the names as they are, with the same upper and lower case.

- A folder inside another one: `/Photos/2026/`
- One kind of file: `*.jpg` takes everything that ends in `.jpg`, in every folder. Cameras often write `.JPG`, so add a second line `*.JPG`.

What you do not include stays where it is on both sides. It is not deleted, even if it was synced before.

Only if you write jobs [as a file](../reference/job-file.md#fields): `"include": ["/Folder1/", "/Folder2/"]`

## Leave files out {#exclude}

Under **Exclusions**, write one pattern per line into **Own exclusions**.

Example: `/Folder1/` under **Own inclusions** and `/Folder1/old/` under **Own exclusions** takes `Folder1` without its folder `old`. An exclusion always wins.

Excluding a file never deletes it. It stays on both sides, and ArrowLoop leaves it alone.

A new job already has some exclusions, such as `Thumbs.db`, `.DS_Store` and the folders `node_modules` and `.git`. Remove a line to sync those too. Half-written files such as `*.part` are always left out, see [Safety](../safety.md#default-excludes).

Only if you write jobs [as a file](../reference/job-file.md#fields): `"exclude": ["*.tmp", "Cache/"]`

## Patterns {#patterns}

A pattern is one line that stands for a file, a folder or many files at once. You write patterns into inclusions, exclusions and shared lists, and they work the same in all three. The rules are ArrowLoop's own, and this section has all of them. If you know `.gitignore`, see [what is different](#patterns-gitignore).

| You write | You get |
|---|---|
| `/Folder1/` | Everything in the folder `Folder1`. The `/` in front means that it is directly in the folder you chose for the side. |
| `Folder1/` | No `/` in front: everything in every folder called `Folder1`, even deep inside other folders |
| `Folder1` | No `/` at all: the same, and also every file called `Folder1` |
| `/Photos/2026/` | Everything in the folder `2026` that is inside `Photos` |
| `cache*/` | Everything in every folder whose name starts with `cache` |
| `/Folder1/*` | The files directly in `Folder1`. One `*` leaves out the subfolders. |
| `/*` | The files directly in the folder you chose, without its subfolders |
| `/notes.txt` | Only the `notes.txt` that is directly in the folder you chose |
| `*.jpg` | All files that end in `.jpg`, in every folder |
| `photo-??.jpg` | Each `?` stands for one character: `photo-01.jpg` matches, `photo-1.jpg` does not |
| `/Docs/*.pdf` | The PDFs directly in `Docs` |
| `/Docs/**/*.pdf` | All PDFs in `Docs`. Two `**` take the subfolders too. |

### Where a pattern looks {#patterns-place}

That depends on where you put a `/`:

| Where the `/` is | Where ArrowLoop looks | Example |
|---|---|---|
| Nowhere | In every folder | `notes.txt` |
| Only at the end | In every folder, for folders of that name | `Cache/` |
| At the start or in the middle | From the folder you chose | `/notes.txt`, `Docs/notes.txt` |

With a `/` in the middle, the one at the start makes no difference: `Docs/notes.txt` and `/Docs/notes.txt` are the same.

### What the characters mean {#patterns-characters}

| Character | Stands for |
|---|---|
| `*` | Any number of characters in one name, or none. It stops at a `/`. |
| `?` | Exactly one character, but no `/` |
| `**` | Any number of characters, `/` included |
| `**/` | Any number of folders, or none |

Every other character stands for itself.

- Upper and lower case count: `*.jpg` does not match `PHOTO.JPG`. Write a second line for it.
- If a pattern with `*` or `?` should find folders, it has to end with a `/`. `cache*` finds files only, `cache*/` finds folders.
- Use `/` on Windows too.
- Spaces inside a name stay as you type them. The app drops empty lines and spaces at the start or end of a line.
- The order of the lines does not matter. If a file matches an inclusion and an exclusion, it is not synced.

### Different from .gitignore {#patterns-gitignore}

| You write | `.gitignore` | ArrowLoop |
|---|---|---|
| `!notes.txt` | Takes `notes.txt` back in | A file called `!notes.txt`. No line can undo another one. |
| `# photos` | A comment | A file or folder called `# photos` |
| `[ab].txt` | `a.txt` and `b.txt` | A file called `[ab].txt` |
| `\` | Takes away the meaning of the next character | A backslash |
| `/Folder1/*` | Everything in `Folder1`, subfolders too | Only the files directly in `Folder1` |
| `*.tmp` | Files and folders | Files only |

## Use one list in several jobs {#shared-lists}

1. Open **Settings > Sync** and click **New list** under **Shared lists**.
2. Enter a name such as `photos` and the patterns, then click **Add this list**.
3. In the job, pick it under **Inclusions** or **Exclusions**.

![The shared lists in the settings, each with its name, its patterns and Delete.](../assets/screenshots/shared-lists.webp)

Example: one job includes `photos`, another excludes it. The first takes the photos and the second everything else.

A change to the list counts for every job that uses it. If you delete a list, its jobs keep the patterns as their own.

Only if you write jobs [as a file](../reference/job-file.md#fields): `"includeSets": ["photos"]`, `"excludeSets": ["junk"]`

??? note "Lists from files"
    Every `.txt` file in the `lists` folder next to `arrowloop.json` is a shared list too. In the container that is `/config/lists`. `lists/junk.txt` becomes the list `junk`.

    ArrowLoop reads these files the way rsync reads an exclude file, so you can use yours as they are. Lines with `#` or `;` at the start are comments. Lines with `+`, `!`, `[ ]` or a backslash are refused with their line number.

    The next run uses a changed file. The settings backup does not hold these files, so copy the folder yourself when you move.

## Empty folders {#empty-folders}

ArrowLoop makes folders as files need them. To sync folders without files too, switch on **Carry empty folders** at the bottom of the **Which files** tab.

Only if you write jobs [as a file](../reference/job-file.md#fields): `"emptyDirs": true`

## Symbolic links {#links}

A symbolic link is a pointer to a file or folder in another place. The switch **Keep symbolic links** at the bottom of the **Which files** tab sets what happens to it.

| **Keep symbolic links** | A link in a local folder | A link on an SFTP server |
|---|---|---|
| Off | Is left out and listed in the run | Arrives as a copy of the file it points to |
| On | Arrives as a link | Arrives as a link |

The path in the link stays exactly as it is. A link that points outside the folder points there on the other side too. Clouds and other targets store it as a small `.rclonelink` file.

Only if you write jobs [as a file](../reference/job-file.md#fields): `"links": true`

## Permissions and owners {#permissions}

They say who a file belongs to and who may read or change it. **Carry permissions and ownership**, also at the bottom of the **Which files** tab, takes them along where both sides can store them, usually between Linux servers or NAS devices.

Only if you write jobs [as a file](../reference/job-file.md#fields): `"metadata": true`

## Files ArrowLoop may not read {#no-access}

ArrowLoop leaves such a file for later. If the next run cannot read it either, that run counts as failed. You can:

- give ArrowLoop access to the file,
- exclude it, or
- switch on **Ignore files ArrowLoop may not access** on the **Transfer** tab. The run still lists the file but does not fail because of it.

Only if you write jobs [as a file](../reference/job-file.md#fields): `"ignoreDenied": true`
