# Pair your devices

Paired ArrowLoops see each other's jobs and can sync folders with each other, without a server or a cloud in between. It works for the container, the desktop app and the phone app.

!!! warning "Paired devices trust each other"
    A paired device can open the whole interface of the others and change everything there. Pair only devices that are yours.

## Pair two devices {#words}

1. On the first device, open **Settings > Pairing** and click **Make a phrase**. Twelve words appear.
2. On the other device, open the same page, click **Enter phrase** and paste the words.
3. Click **Pair**. The devices find each other within a few seconds.

For a phone, scan the QR code next to the words with the phone's camera, copy the words and paste them in the app.

![The Pairing page: three steps that explain it, and below them Make a phrase and Enter phrase.](../assets/screenshots/pairing.webp)

![The window with the twelve words and the QR code.](../assets/screenshots/pairing-words.webp)

Every further device joins with the same words. **Show phrase** shows them again.

!!! warning
    Whoever has the twelve words can join your group. Keep them as safe as a password. On a server, [set a password](../settings/security.md#password) too, or anyone who opens the page can read them.

If a device shows **Not reached yet**, check both clocks. They may be two minutes apart at most.

## Sync with a folder on another device {#share}

Example: the laptop backs up `Documents` to the desktop computer.

1. On the desktop computer, open **Settings > Targets** and click **Share a folder**.
2. Enter a **Name**, pick the **Folder** and choose the **Access**:

    | Access | What the others may do |
    |---|---|
    | **Read only** | Copy files from the folder. |
    | **Read and write** | Also add, change and delete files in it. |

3. On the laptop, open **Settings > Targets**, click **Server**, then **Paired device**.
4. Pick the device and the **Shared folder**, then click **Save**.
5. Create a job with `Documents` on one side and that target on the other.

If the other device is off, the run fails and says so. The next run that reaches it catches up.

**Remove** on the shared folder ends the access at once. The files in it stay.

!!! note
    Such a job needs the open app or the web interface. It does not run from the [command line](../reference/cli.md).

## Sync between two places {#relay}

Paired devices find each other over the internet through a relay. You set nothing up: ParleyPort, the project's free relay, is on from the start.

Files take the first way that works:

1. straight across the same network,
2. straight between the two places, over an encrypted Yggdrasil connection,
3. through the relay.

ParleyPort carries up to 5 MB/s and 2 GB a day for all your devices together. Files that go directly do not count.

Everything is encrypted between your devices. The relay cannot read it. It sees which device a message is for, its size and time, and the IP addresses.

For a server or NAS without ArrowLoop, put both ends into one private network, such as Tailscale, NetBird or WireGuard. Then [add the server](../storage/targets.md) with its address in that network. You can also use the [built-in VPN](../storage/vpn.md).

## Use your own relay {#own-relay}

Your own relay has no limit. Pick it on the **Relay** card under **Settings > Pairing**:

| Choice | What you need |
|---|---|
| **ParleyPort** | Nothing. |
| **Self-hosted** | A ParleyPort on your server, reachable from outside. Enter its address once, and the other devices take it over. |
| **This instance** | An ArrowLoop server reachable from outside. The others switch to it on their own. |

**Info & setup** on the card shows the steps, the Docker command and what to check when the relay does not answer.

## Remove a device {#remove}

Click **Remove** next to it on the **Instances** card. It loses access on every device and forgets the words. Your files stay.

Someone who still knows the words can join again. If a device was lost or stolen, click **Leave group** on all the others, make a new phrase and pair them again.

**Leave group** also takes the device you sit at out of the group.

## Other apps in your fortress {#fortress}

BombVault, KnightLoader and other apps of the same family can share one phrase with ArrowLoop. Together they are your fortress. Another app that has your twelve words is in it.

- **Show the other apps of the fortress** lists them, with one switch per permission: see and start jobs, add a job, fetch a backup and so on.
- Everything is allowed at first, except putting a backup back. That replaces your settings, so you switch it on yourself.
- **Leave fortress** takes ArrowLoop out. Your pairing stays.
- **Join a fortress** moves an ArrowLoop into a fortress that has a different phrase, along with its paired devices.

You find this on the **Fortress** card under **Settings > Pairing**, and on the phone under **Settings > Integrations**.
