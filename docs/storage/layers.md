# Targets on top of a target

Some targets store nothing themselves. They add something to a target you already have, such as encryption.

## Encrypt what you store in a cloud {#encryption}

File names and contents are encrypted before they leave your machine. The provider sees neither.

1. [Add the cloud](targets.md#add) as a target first.
2. Under **Settings > Targets**, click **Server**. In that window, **Encrypted** is in the group **On another target**. Click it.
3. **Target to wrap**: pick the cloud.
4. **Folder in it**: a folder for the encrypted files, such as `encrypted`. It does not have to exist.
5. Enter a **Password**, name the target, for example `Cloud encrypted`, and click **Save**.
6. In your job, choose `Cloud encrypted` as the side.

!!! warning "Keep the password somewhere safe"
    Without it nobody can read the files again, ArrowLoop included.

Do not point the job at the cloud itself or at the folder inside it. Files would land there unencrypted.

To encrypt a folder on a disk, pick **A folder on this machine** under **Target to wrap** and enter its full path, such as `/mnt/backup`.

## The other layers {#kinds}

You add them the same way.

| Target | What it does |
|---|---|
| **Compressed** | Compresses what goes into the target. |
| **Split into pieces** | Cuts large files up for a service that limits the file size. |
| **Checksums** | Remembers a checksum for each file if the service does not. This fingerprint shows whether a file has changed. |
| **Merged targets** | Mixes the files of several targets in one shared folder. |
| **Combined targets** | Shows each target as a folder of its own in one shared target. You name the folder under **Shown as**. |
| **Alias** | A second name for a target or a folder in it. |
| **Archive files** | Reads zip and squashfs files without unpacking them. |
| **Cache** | Keeps a local copy of what the target holds. rclone does not develop it any further. |

The form for merged and combined targets has its own **Add a target** button. It adds a row where you pick another of your targets.

A target on top of another one cannot go [through a VPN](vpn.md).
