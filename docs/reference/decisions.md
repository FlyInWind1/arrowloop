# How a run decides

A run compares three things: the left side, the right side, and how both sides looked after the last sync. This page shows what it does with the result in a job that runs both ways.

## What happens to a file {#table}

| Left | Right | What the run does |
|---|---|---|
| unchanged | unchanged | nothing |
| changed | unchanged | copies it to the right |
| unchanged | changed | copies it to the left |
| deleted | unchanged | deletes it on the right |
| unchanged | deleted | deletes it on the left |
| changed | deleted | copies it back to the right |
| deleted | changed | copies it back to the left |
| changed | changed | [conflict](../jobs/conflicts.md): keeps both versions |
| new | not there | copies it to the right |
| not there | new | copies it to the left |
| new | new, same content | nothing |
| new | new, different content | conflict: keeps both versions |
| deleted | deleted | nothing |

An edit beats a deletion. Example: you delete `Budget.xlsx` on the laptop while someone edits it on the NAS. The next run brings the edited file back to the laptop.

In a conflict the newer version keeps the name. The older one stays beside it on both sides, such as `Budget.conflict-left-20260114-093000.xlsx`.

One-way jobs follow their [mode](../jobs/modes.md).

## Renamed files {#renames}

A file you rename or move to another folder is renamed on the other side too, without copying it again. ArrowLoop recognizes it by its MD5 checksum, a short fingerprint of its content. The storage where you renamed it has to provide that. A folder on the computer, S3 and Google Drive do, SMB, FTP and Dropbox do not. Without a checksum, the file is copied under its new name and the old one is deleted. The result is the same and takes longer.

## Two names for one file {#names}

- **Accents and umlauts**: macOS can store `Müller.txt` differently from Windows and Linux. ArrowLoop treats both as the same file.
- **Upper and lower case**: if one side cannot tell `Photo.jpg` from `photo.jpg`, the whole job treats them as one name. If the other side holds both files, neither is synced, and the run names them. Rename one of them. See [Upper and lower case](../jobs/conflicts.md#case).

## What is not carried {#not-carried}

| Item | What happens |
|---|---|
| Symbolic links in a local folder | They are named in the run and left alone, unless the job [keeps links](../jobs/files.md#links). |
| Windows junctions, sockets, pipes and devices | They are named in the run and left alone. |
| Hard links | Each name arrives as a file of its own. |
| Empty folders | They stay behind unless **Carry empty folders** is on. |

S3 and other bucket storage has no real folders, so empty folders are never carried there. For S3 you can change that: open **Settings > Targets**, click **Edit** on the target and turn on **Mark empty folders** under **Other settings**.
