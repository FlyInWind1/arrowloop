# Back up the settings

One file holds all your jobs and settings, so a new machine is ready in a minute. It does not contain your synced files.

![The Automatic backups card with its schedule, the last backup and the buttons to export and import.](../assets/screenshots/backup.webp)

## Export the settings {#export}

1. Open **Settings > General**.
2. On the **Automatic backups** card, click **Export settings**. On the phone, the **Settings backup** card has **Export**.

What goes in depends on your [password](security.md#password):

| | With a password | Without a password |
|---|---|---|
| Jobs and settings | Yes | Yes |
| Targets with their logins | Yes, unless **Sign-ins** is off (**Include credentials** on the phone) | No |
| The file | Encrypted | Plain text |

!!! warning
    Without a password, the file still contains the tokens of your notification channels in plain text. Keep it where only you can open it.

The password itself, two-factor authentication, passkeys, API tokens and VPN logins are never in a backup.

## Restore the settings {#restore}

1. Open **Settings > General** and click **Import settings**.
2. Choose the file.
3. If it is encrypted, enter the password that was set when the file was made.
4. Confirm.

!!! warning "This replaces all jobs and settings"
    ArrowLoop puts a copy of the current setup into the backup folder first. Export it yourself too if you still need it.

Targets from the file replace those with the same name. Your other targets stay. Commands before and after a run are kept only for jobs that already have them on this machine.

## Automatic backups {#automatic}

They are on from the start. Every night at 03:00, ArrowLoop makes a copy if something changed.

| Setting | At first |
|---|---|
| **Interval** | 1 day |
| **At** | 03:00 |
| **Keep** | 7 backups |
| **Folder** | `backups` next to the settings |

Example: enter a folder on your NAS that is mounted on this machine, and the copies survive a broken disk.

If the machine was off, the backup is made as soon as it is back. To restore a copy, choose it with **Import settings**.

On the phone the copies stay inside the app and are gone when you uninstall it. Choose a folder in Download or Documents to keep them.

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
