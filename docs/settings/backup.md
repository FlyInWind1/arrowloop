# Back up the settings

One file holds all your jobs and settings, so a new machine is ready in a minute. It does not contain your synced files.

![The Automatic backups card with its schedule, the last backup and the buttons to export and import.](../assets/screenshots/backup.webp)

## Export the settings {#export}

1. Open **Settings > General**.
2. On the **Automatic backups** card, click **Export settings**. On the phone, the **Settings backup** card has **Export**, and Android asks where to save the file.

What goes in depends on your [password](security.md#password):

| | With a password | Without a password |
|---|---|---|
| Jobs and settings | Yes | Yes |
| Targets with their logins | Yes, while the switch **Sign-ins** on the **Automatic backups** card is on (**Include credentials** on the phone) | No |
| The file | Encrypted | Plain text |

!!! warning
    Without a password, the file still contains the tokens of your notification channels in plain text. Keep it where only you can open it.

The password itself, two-factor authentication, passkeys, API tokens and VPN logins are never in a backup.

## Restore the settings {#restore}

1. Open **Settings > General** and click **Import settings**. On the phone, the button is **Import** on the **Settings backup** card. On a new ArrowLoop you can also click **Restore settings** on the welcome page.
2. Choose the file.
3. If it is encrypted, enter the password that was set when the file was made, or a [recovery code](security.md#codes), and click **Continue**.
4. A window lists the jobs you will have afterwards and the targets that are added or changed. If that is what you want, click **Import settings**.

If ArrowLoop has a password but the file was made without one, the window warns you. Anyone who had the file could have changed its jobs, so check the folders and targets in the list first.

!!! warning "This replaces all jobs and settings"
    If you still need the current setup, export it first. While the switch **Back up automatically** is on, ArrowLoop also puts a copy of it into the backup folder before the import. Later backups delete that copy at some point.

Targets from the file replace those with the same name. Your other targets stay. A file made without a password holds no targets. On a new machine, create them again under **Settings > Targets** with the same names. Until then, their jobs fail. Commands before and after a run never come from the file. Jobs that already exist on this machine keep theirs.

## Automatic backups {#automatic}

They are on from the start. Every night at 03:00, ArrowLoop makes a copy if something changed.

| Setting | At first |
|---|---|
| **Interval** | 1 day |
| **At** | 03:00 |
| **Keep** | 7 backups |
| **Folder** | `backups` in the [settings folder](../reference/job-file.md#where), in a container `/config/backups` |

Example: enter a folder on your NAS that this machine sees as a drive, such as `N:\ArrowLoop`. The copies then survive a broken disk.

If the machine was off, the backup is made as soon as it is back.

To restore a copy, click **Import settings** and choose it in this folder. Its name starts with `arrowloop-auto-`, followed by the date and time. If ArrowLoop runs on a server, first copy the file to the computer you sit at.

On the phone, tap **Restore a backup** on the **Automatic backups** card and pick one by its date. The copies stay inside the app there and are gone when you uninstall it. To keep them, first [set a password](security.md#password), which encrypts the copies, then choose a folder in Download or Documents. Without a password, other apps with access to your files can read them, including the passwords and tokens of your notification channels.

## Move over from FolderSync or luckyBackup {#import}

**Import settings** reads their files too and adds the jobs to yours.

| From | Which file |
|---|---|
| FolderSync | The zip made by **Backup database** in its settings. Leave the password empty there. |
| luckyBackup | A `.profile` file from `~/.luckyBackup/profiles/`. |

1. Click **Import settings** and choose the file.
2. A window lists the new jobs and targets, what you still have to fill in and what is left out. Click **Add**.
3. Under **Settings > Targets**, enter the passwords or sign in again. They are never carried over.
4. The new jobs are paused. Check the folders of each one, then click **Resume**.

Jobs from luckyBackup come without a schedule. Commands, webhooks and FolderSync's network and charging rules are left out.
